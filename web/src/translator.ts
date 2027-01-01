import {
  fetchCached,
  gunzipIfNeeded,
  resolveCacheKey,
  withTrailingSlash,
  type ChunkCb,
  type InitProgress,
} from './fetch-cache';

export const TRANSLATOR_CACHE = 'josa-bergamot-koen-v3.0';

export const TRANSLATOR_FILES = {
  glue: 'bergamot-translator.js',
  wasm: 'bergamot-translator.wasm.gz',
  model: 'koen/model.koen.intgemm.alphas.bin.gz',
  lex: 'koen/lex.50.50.koen.s2t.bin.gz',
  vocab: 'koen/vocab.koen.spm.gz',
} as const;

export interface TranslatorInitOptions {
  baseUrl?: string;
  bergamotBaseUrl?: string;
  cache?: boolean;
  onProgress?: (progress: InitProgress) => void;
}

export interface TranslatorMeta {
  loadMs: number;
  modelVersion: string;
}

export interface Translator {
  readonly meta: TranslatorMeta;
  translate(text: string): string;
  translateBatch(texts: string[]): string[];
  close(): void;
}

const HAS_HANGUL = /[\uAC00-\uD7A3\u3131-\u318E\u1100-\u11FF]/;

const BERGAMOT_CONFIG: Record<string, string> = {
  'beam-size': '1',
  normalize: '1.0',
  'word-penalty': '0',
  'max-length-break': '128',
  'mini-batch-words': '1024',
  workspace: '128',
  'max-length-factor': '2.0',
  'skip-cost': 'true',
  'cpu-threads': '0',
  quiet: 'true',
  'quiet-translation': 'true',
  'gemm-precision': 'int8shiftAlphaAll',
};

interface BergamotHandle {
  delete(): void;
}

interface BergamotAlignedMemory extends BergamotHandle {
  getByteArrayView(): Uint8Array;
}

interface BergamotVector<T> extends BergamotHandle {
  push_back(v: T): void;
  get(i: number): T;
}

interface BergamotResponse {
  getTranslatedText(): string;
}

interface BergamotModule {
  AlignedMemory: new (size: number, alignment: number) => BergamotAlignedMemory;
  AlignedMemoryList: new () => BergamotVector<BergamotAlignedMemory>;
  TranslationModel: new (
    from: string,
    to: string,
    config: string,
    model: BergamotAlignedMemory,
    lex: BergamotAlignedMemory,
    vocabs: BergamotVector<BergamotAlignedMemory>,
    quality: null,
  ) => BergamotHandle;
  BlockingService: new (opts: { cacheSize: number }) => BergamotHandle & {
    translate(
      model: BergamotHandle,
      msgs: BergamotVector<string>,
      opts: BergamotVector<{ qualityScores: boolean; alignment: boolean; html: boolean }>,
    ): BergamotVector<BergamotResponse>;
  };
  VectorString: new () => BergamotVector<string>;
  VectorResponseOptions: new () => BergamotVector<{
    qualityScores: boolean;
    alignment: boolean;
    html: boolean;
  }>;
}

function translatorCachePath(rel: string): string {
  return `/__josa_cache__/bergamot/${TRANSLATOR_CACHE}/${rel}`;
}

export async function isTranslatorCached(): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  try {
    const has = await caches.has(TRANSLATOR_CACHE);
    if (!has) return false;
    const cache = await caches.open(TRANSLATOR_CACHE);
    for (const rel of Object.values(TRANSLATOR_FILES)) {
      const hit = await cache.match(resolveCacheKey(translatorCachePath(rel)));
      if (!hit) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function initTranslator(
  options: TranslatorInitOptions = {},
): Promise<Translator> {
  const t0 = performance.now();
  const baseUrl = withTrailingSlash(
    options.baseUrl ??
      (typeof self !== 'undefined' && self.location?.href
        ? new URL('./', self.location.href).href
        : 'http://localhost/'),
  );
  const bergamotBase = withTrailingSlash(
    options.bergamotBaseUrl ?? new URL('bergamot/', baseUrl).href,
  );
  const useCache = options.cache ?? true;

  let loaded = 0;
  let total = 0;
  let lastProgress = 0;
  const emitProgress = (stage: string, curLoaded: number, curTotal: number) => {
    options.onProgress?.({ stage, loaded: curLoaded, total: curTotal });
  };
  const onChunk: ChunkCb | undefined = options.onProgress
    ? (dLoaded, dTotal) => {
        loaded += dLoaded;
        total = Math.max(total + dTotal, loaded);
        const now = performance.now();
        if (now - lastProgress > 80) {
          lastProgress = now;
          emitProgress('Downloading translation model', loaded, total);
        }
      }
    : undefined;

  if (useCache && typeof caches !== 'undefined') {
    for (const name of await caches.keys()) {
      if (name.startsWith('josa-bergamot-') && name !== TRANSLATOR_CACHE) {
        await caches.delete(name);
      }
    }
  }

  const fetchFile = (rel: string) => {
    const fetchUrl = new URL(`${rel}?v=${TRANSLATOR_CACHE}`, bergamotBase).href;
    return fetchCached(
      TRANSLATOR_CACHE,
      translatorCachePath(rel),
      fetchUrl,
      useCache,
      onChunk,
    );
  };

  const [glueBytes, wasmGz, modelGz, lexGz, vocabGz] = await Promise.all([
    fetchFile(TRANSLATOR_FILES.glue),
    fetchFile(TRANSLATOR_FILES.wasm),
    fetchFile(TRANSLATOR_FILES.model),
    fetchFile(TRANSLATOR_FILES.lex),
    fetchFile(TRANSLATOR_FILES.vocab),
  ]);

  emitProgress('Decompressing translation model…', total, total);
  const [wasmBinary, modelBytes, lexBytes, vocabBytes] = await Promise.all([
    gunzipIfNeeded(wasmGz),
    gunzipIfNeeded(modelGz),
    gunzipIfNeeded(lexGz),
    gunzipIfNeeded(vocabGz),
  ]);

  emitProgress('Initializing translator…', total, total);
  const glueText = new TextDecoder().decode(glueBytes);
  const loadBergamot = new Function(`${glueText}\nreturn loadBergamot;`)() as (
    cfg: Record<string, unknown>,
  ) => BergamotModule;

  const bergamot = await new Promise<BergamotModule>((resolve, reject) => {
    const mod = loadBergamot({
      INITIAL_MEMORY: 41_943_040,
      print: () => {},
      printErr: () => {},
      onAbort: (reason: unknown) =>
        reject(new Error(`Bergamot aborted: ${String(reason)}`)),
      onRuntimeInitialized: () => Promise.resolve().then(() => resolve(mod)),
      wasmBinary,
    });
  });

  const toAligned = (bytes: Uint8Array, align: number): BergamotAlignedMemory => {
    const mem = new bergamot.AlignedMemory(bytes.byteLength, align);
    mem.getByteArrayView().set(bytes);
    return mem;
  };
  const mModel = toAligned(modelBytes, 256);
  const mLex = toAligned(lexBytes, 64);
  const mVocab = toAligned(vocabBytes, 64);
  const vocabs = new bergamot.AlignedMemoryList();
  vocabs.push_back(mVocab);

  // Marian expects YAML config indented by 12 spaces.
  const indent = '            ';
  const yaml = `\n${Object.entries(BERGAMOT_CONFIG)
    .map(([k, v]) => `${indent}${k}: ${v}\n`)
    .join('')}${indent}`;

  let model: BergamotHandle | null = new bergamot.TranslationModel(
    'ko',
    'en',
    yaml,
    mModel,
    mLex,
    vocabs,
    null,
  );
  let service:
    | (BergamotHandle & {
        translate(
          m: BergamotHandle,
          msgs: BergamotVector<string>,
          opts: BergamotVector<{ qualityScores: boolean; alignment: boolean; html: boolean }>,
        ): BergamotVector<BergamotResponse>;
      })
    | null = new bergamot.BlockingService({ cacheSize: 0 });

  const meta: TranslatorMeta = {
    loadMs: Math.round(performance.now() - t0),
    modelVersion: TRANSLATOR_CACHE,
  };

  function translateBatch(texts: string[]): string[] {
    if (!model || !service) throw new Error('Translator has been closed');
    if (texts.length === 0) return [];
    const out = texts.slice();
    const indices: number[] = [];
    const msgs = new bergamot.VectorString();
    const opts = new bergamot.VectorResponseOptions();
    let responses: BergamotVector<BergamotResponse> | null = null;
    try {
      for (let i = 0; i < texts.length; i++) {
        if (HAS_HANGUL.test(texts[i])) {
          indices.push(i);
          msgs.push_back(texts[i]);
          opts.push_back({ qualityScores: false, alignment: false, html: false });
        }
      }
      if (indices.length === 0) return out;
      responses = service.translate(model, msgs, opts);
      for (let j = 0; j < indices.length; j++) {
        out[indices[j]] = responses.get(j).getTranslatedText();
      }
      return out;
    } finally {
      msgs.delete();
      opts.delete();
      responses?.delete();
    }
  }

  function translate(text: string): string {
    return translateBatch([text])[0] ?? text;
  }

  function close() {
    if (model) {
      model.delete();
      model = null;
    }
    if (service) {
      service.delete();
      service = null;
    }
    try {
      mModel.delete();
      mLex.delete();
      mVocab.delete();
      vocabs.delete();
    } catch {
      // Ignore already-deleted handles.
    }
  }

  return {
    meta,
    translate,
    translateBatch,
    close,
  };
}
