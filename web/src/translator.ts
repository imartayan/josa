import {
  fetchCached,
  gunzipIfNeeded,
  resolveCacheKey,
  withTrailingSlash,
  type ChunkCb,
  type InitProgress,
} from './fetch-cache';

export type TranslatorDirection = 'ko-en' | 'en-ko';

export const TRANSLATOR_CACHE = 'josa-bergamot-koen-v3.0';
export const ENKO_TRANSLATOR_CACHE = 'josa-bergamot-enko-v3.1';

export const TRANSLATOR_FILES = {
  glue: 'bergamot-translator.js',
  wasm: 'bergamot-translator.wasm.gz',
  model: 'koen/model.koen.intgemm.alphas.bin.gz',
  lex: 'koen/lex.50.50.koen.s2t.bin.gz',
  vocab: 'koen/vocab.koen.spm.gz',
} as const;

export const ENKO_TRANSLATOR_FILES = {
  glue: 'bergamot-translator.js',
  wasm: 'bergamot-translator.wasm.gz',
  model: 'enko/model.enko.intgemm.alphas.bin.gz',
  lex: 'enko/lex.50.50.enko.s2t.bin.gz',
  srcVocab: 'enko/srcvocab.enko.spm.gz',
  trgVocab: 'enko/trgvocab.enko.spm.gz',
} as const;

export interface TranslatorInitOptions {
  baseUrl?: string;
  bergamotBaseUrl?: string;
  direction?: TranslatorDirection;
  cache?: boolean;
  onProgress?: (progress: InitProgress) => void;
}

export interface TranslatorMeta {
  loadMs: number;
  modelVersion: string;
  direction: TranslatorDirection;
}

export interface Translator {
  readonly meta: TranslatorMeta;
  translate(text: string): string;
  translateBatch(texts: string[]): string[];
  close(): void;
}

const HAS_HANGUL = /[\uAC00-\uD7A3\u3131-\u318E\u1100-\u11FF]/;
const HAS_LATIN = /[A-Za-z]/;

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

interface DirectionSpec {
  cacheName: string;
  cachePrefix: string;
  from: string;
  to: string;
  glue: string;
  wasm: string;
  model: string;
  lex: string;
  vocabs: readonly string[];
  hasSourceText: RegExp;
}

function specFor(direction: TranslatorDirection): DirectionSpec {
  if (direction === 'en-ko') {
    return {
      cacheName: ENKO_TRANSLATOR_CACHE,
      cachePrefix: 'josa-bergamot-enko-',
      from: 'en',
      to: 'ko',
      glue: ENKO_TRANSLATOR_FILES.glue,
      wasm: ENKO_TRANSLATOR_FILES.wasm,
      model: ENKO_TRANSLATOR_FILES.model,
      lex: ENKO_TRANSLATOR_FILES.lex,
      vocabs: [ENKO_TRANSLATOR_FILES.srcVocab, ENKO_TRANSLATOR_FILES.trgVocab],
      hasSourceText: HAS_LATIN,
    };
  }
  return {
    cacheName: TRANSLATOR_CACHE,
    cachePrefix: 'josa-bergamot-koen-',
    from: 'ko',
    to: 'en',
    glue: TRANSLATOR_FILES.glue,
    wasm: TRANSLATOR_FILES.wasm,
    model: TRANSLATOR_FILES.model,
    lex: TRANSLATOR_FILES.lex,
    vocabs: [TRANSLATOR_FILES.vocab],
    hasSourceText: HAS_HANGUL,
  };
}

function translatorCachePath(cacheName: string, rel: string): string {
  return `/__josa_cache__/bergamot/${cacheName}/${rel}`;
}

export async function isTranslatorCached(
  direction: TranslatorDirection = 'ko-en',
): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  const spec = specFor(direction);
  const allFiles = [spec.glue, spec.wasm, spec.model, spec.lex, ...spec.vocabs];
  try {
    const has = await caches.has(spec.cacheName);
    if (!has) return false;
    const cache = await caches.open(spec.cacheName);
    for (const rel of allFiles) {
      const hit = await cache.match(resolveCacheKey(translatorCachePath(spec.cacheName, rel)));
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
  const direction: TranslatorDirection = options.direction ?? 'ko-en';
  const spec = specFor(direction);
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
      if (name.startsWith(spec.cachePrefix) && name !== spec.cacheName) {
        await caches.delete(name);
      }
    }
  }

  const fetchFile = (rel: string) => {
    const fetchUrl = new URL(`${rel}?v=${spec.cacheName}`, bergamotBase).href;
    return fetchCached(
      spec.cacheName,
      translatorCachePath(spec.cacheName, rel),
      fetchUrl,
      useCache,
      onChunk,
    );
  };

  const [glueBytes, wasmGz, modelGz, lexGz, ...vocabGzs] = await Promise.all([
    fetchFile(spec.glue),
    fetchFile(spec.wasm),
    fetchFile(spec.model),
    fetchFile(spec.lex),
    ...spec.vocabs.map(fetchFile),
  ]);

  emitProgress('Decompressing translation model…', total, total);
  const [wasmBinary, modelBytes, lexBytes, ...vocabBytesList] = await Promise.all([
    gunzipIfNeeded(wasmGz),
    gunzipIfNeeded(modelGz),
    gunzipIfNeeded(lexGz),
    ...vocabGzs.map(gunzipIfNeeded),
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
  const mVocabs = vocabBytesList.map((b) => toAligned(b, 64));
  const vocabs = new bergamot.AlignedMemoryList();
  for (const mv of mVocabs) vocabs.push_back(mv);

  // Marian expects YAML config indented by 12 spaces.
  const indent = '            ';
  const yaml = `\n${Object.entries(BERGAMOT_CONFIG)
    .map(([k, v]) => `${indent}${k}: ${v}\n`)
    .join('')}${indent}`;

  let model: BergamotHandle | null = new bergamot.TranslationModel(
    spec.from,
    spec.to,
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
    modelVersion: spec.cacheName,
    direction,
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
        if (spec.hasSourceText.test(texts[i])) {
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
      for (const mv of mVocabs) mv.delete();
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
