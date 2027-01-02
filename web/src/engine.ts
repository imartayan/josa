import { KiwiBuilder, type Kiwi } from 'kiwi-nlp';
import initSqlJs, { type Database } from 'sql.js';
import { JsDictSummary, JsRawToken, analyzeTokens } from 'josa-core';
import {
  fetchCached,
  gunzipIfNeeded,
  withTrailingSlash,
  type ChunkCb,
  type InitProgress,
} from './fetch-cache';

export type { InitProgress } from './fetch-cache';
export {
  ENKO_TRANSLATOR_CACHE,
  ENKO_TRANSLATOR_FILES,
  TRANSLATOR_CACHE,
  TRANSLATOR_FILES,
  initTranslator,
  isTranslatorCached,
  type Translator,
  type TranslatorDirection,
  type TranslatorInitOptions,
  type TranslatorMeta,
} from './translator';

export const MODEL_CACHE = 'josa-kiwi-v0.26.0';
export const DB_CACHE = 'josa-krdict-v10';
export const DB_SCHEMA_VERSION = 1;

export const MODEL_FILES: readonly string[] = [
  'combiningRule.txt',
  'cong.mdl',
  'contraction.dict',
  'default.dict',
  'dialect.dict',
  'extract.mdl',
  'multi.dict',
  'nounchr.mdl',
  'sj.morph',
  'typo.dict',
];

export const ASSET_PATHS = {
  modelDir: 'kiwi_model',
  db: 'data/krdict.db.gz',
  kiwiWasm: 'wasm/kiwi-wasm.wasm',
  sqlWasm: 'wasm/sql-wasm.wasm',
  bergamotDir: 'bergamot',
} as const;

export type Lang = 'en' | 'fr';

export interface PieceAlternate {
  entryId: number;
  term: string;
  homonym: number;
  level: number;
  levelStars: string;
  meaning: string;
}

export interface Piece {
  form: string;
  tag: string;
  start: number;
  length: number;
  role: string;
  entryId: number;
  term: string;
  homonym?: number;
  posLabel: string;
  level: number;
  levelStars: string;
  meaning: string;
  isGrammar: boolean;
  alternates?: PieceAlternate[];
}

export interface WordGroup {
  surface: string;
  wordPosition: number;
  pieces: Piece[];
}

export interface MatchedPattern {
  entryId: number;
  term: string;
  meaning: string;
  pieceKeys: string[];
}

export interface Breakdown {
  words: WordGroup[];
  patterns: MatchedPattern[];
}

export interface SenseRelation {
  type: string;
  term: string;
  entryId: number;
}

export interface Sense {
  enGloss: string;
  enDefn: string;
  frGloss: string;
  frDefn: string;
  koDefn: string;
  patterns: string[];
  examples: string[];
  relations?: SenseRelation[];
}

export interface EntryDetail {
  id: number;
  term: string;
  homonym: number;
  pos: string;
  unit: string;
  level: number;
  origin: string;
  pron: string;
  forms: string;
  senses: Sense[];
  conjugations: [string, string][];
}

export interface DictSummary {
  id: number;
  term: string;
  homonym: number;
  pos: string;
  unit: string;
  level: number;
  origin: string;
  pron: string;
  enGloss: string;
  enDefn: string;
  frGloss: string;
  frDefn: string;
}

export interface RawToken {
  form: string;
  tag: string;
  wordPosition: number;
  start: number;
  length: number;
}

export interface NormalizedWord {
  term: string;
  entryId: number;
  pos: string;
}

export interface InitOptions {
  baseUrl?: string;
  modelBaseUrl?: string;
  dbUrl?: string;
  wasmBaseUrl?: string;
  kiwiUrl?: string;
  cache?: boolean;
  onProgress?: (progress: InitProgress) => void;
}

export interface EngineMeta {
  loadMs: number;
  hasFrench: boolean;
  entryCount: number;
  schemaVersion: number;
  modelVersion: string;
  dbVersion: string;
  kiwiBackend: 'native' | 'wasm';
}

export interface AnalyzeOptions {
  topN?: number;
}

export interface BatchAnalyzeOptions {
  topN?: number;
  onProgress?: (done: number, total: number) => void;
}

export interface Engine {
  readonly meta: EngineMeta;
  splitSentences(text: string): string[];
  tokenize(sentence: string): RawToken[];
  analyzeSentence(sentence: string, lang?: Lang, options?: AnalyzeOptions): Breakdown[];
  analyzeSentences(sentences: string[], lang?: Lang, options?: BatchAnalyzeOptions): Breakdown[];
  lookupTerms(terms: string[]): DictSummary[];
  findByHanja(char: string, limit?: number): DictSummary[];
  normalizeWord(word: string, lang?: Lang): NormalizedWord | null;
  loadDetail(entryId: number): EntryDetail | null;
  loadDetails(entryIds: number[]): Map<number, EntryDetail>;
  close(): void;
}

function rowToJsSummary(r: unknown[]): JsDictSummary {
  return new JsDictSummary(
    Number(r[0]),
    String(r[1]),
    Number(r[2]),
    String(r[3]),
    String(r[4]),
    Number(r[5]),
    String(r[6]),
    String(r[7]),
    String(r[8]),
    String(r[9]),
    String(r[10]),
    String(r[11]),
  );
}

function jsSummaryToPlain(s: JsDictSummary): DictSummary {
  return {
    id: s.id,
    term: s.term,
    homonym: s.homonym,
    pos: s.pos,
    unit: s.unit,
    level: s.level,
    origin: s.origin,
    pron: s.pron,
    enGloss: s.enGloss,
    enDefn: s.enDefn,
    frGloss: s.frGloss,
    frDefn: s.frDefn,
  };
}

interface RawSense {
  eg?: string;
  ed?: string;
  fg?: string;
  fd?: string;
  ko?: string;
  p?: string[];
  ex?: string[];
  r?: [string, string, number][];
}

function rowToDetail(r: unknown[]): EntryDetail {
  const conjRaw = String(r[14] || '');
  const rawSenses = JSON.parse(String(r[13])) as RawSense[];
  return {
    id: Number(r[0]),
    term: String(r[1]),
    homonym: Number(r[2]),
    pos: String(r[3]),
    unit: String(r[4]),
    level: Number(r[5]),
    origin: String(r[6]),
    pron: String(r[7]),
    forms: String(r[8]),
    senses: rawSenses.map((s) => ({
      enGloss: s.eg ?? '',
      enDefn: s.ed ?? '',
      frGloss: s.fg ?? '',
      frDefn: s.fd ?? '',
      koDefn: s.ko ?? '',
      patterns: s.p ?? [],
      examples: s.ex ?? [],
      ...(s.r?.length
        ? { relations: s.r.map(([type, term, entryId]) => ({ type, term, entryId })) }
        : {}),
    })),
    conjugations: conjRaw ? (JSON.parse(conjRaw) as [string, string][]) : [],
  };
}

interface KiwiTokenLike {
  str: string;
  tag: string;
  wordPosition: number;
  position: number;
  length: number;
}

interface KiwiCandidateLike {
  score: number;
  tokens: KiwiTokenLike[];
}

interface KiwiBackend {
  splitSentences(text: string): string[];
  tokenize(sentence: string): KiwiTokenLike[];
  analyzeTopN(sentence: string, topN: number): KiwiCandidateLike[];
  analyzeTopNBatch?(sentences: string[], topN: number): KiwiCandidateLike[][];
}

async function probeNativeKiwi(rawUrl: string): Promise<string | null> {
  if (typeof XMLHttpRequest === 'undefined') return null;
  const base = rawUrl.replace(/\/+$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 400);
  try {
    const resp = await fetch(`${base}/health`, { signal: ctrl.signal });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { ok?: boolean };
    return data?.ok === true ? base : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function createNativeKiwiBackend(base: string): KiwiBackend {
  const postSync = <T>(path: string, payload: unknown): T => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${base}${path}`, false);
    // text/plain skips CORS preflight across localhost ports.
    xhr.setRequestHeader('Content-Type', 'text/plain;charset=UTF-8');
    xhr.send(JSON.stringify(payload));
    if (xhr.status < 200 || xhr.status >= 300) {
      throw new Error(`josa-kiwid ${path} failed (${xhr.status}): ${xhr.responseText}`);
    }
    return JSON.parse(xhr.responseText) as T;
  };

  return {
    splitSentences(text) {
      const trimmed = text.trim();
      if (!trimmed) return [];
      const out = postSync<{ sentences: string[] }>('/split', { text: trimmed }).sentences;
      return out.length > 0 ? out : [trimmed];
    },
    tokenize(sentence) {
      const res = postSync<{ candidates: KiwiCandidateLike[] }>('/tokenize', {
        text: sentence,
        topN: 1,
      });
      return res.candidates[0]?.tokens ?? [];
    },
    analyzeTopN(sentence, topN) {
      return postSync<{ candidates: KiwiCandidateLike[] }>('/tokenize', {
        text: sentence,
        topN,
      }).candidates;
    },
    analyzeTopNBatch(sentences, topN) {
      return postSync<{ results: KiwiCandidateLike[][] }>('/tokenize', {
        texts: sentences,
        topN,
      }).results;
    },
  };
}

function createWasmKiwiBackend(kiwi: Kiwi): KiwiBackend {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  return {
    splitSentences(text) {
      const trimmed = text.trim();
      if (!trimmed) return [];
      const split = kiwi.splitIntoSents(trimmed);
      // kiwi-nlp's splitIntoSents returns UTF-8 byte offsets, not UTF-16 indices.
      const utf8 = encoder.encode(trimmed);
      const out = split.spans
        .map((s) => decoder.decode(utf8.subarray(s.start, s.end)).trim())
        .filter((s) => s.length > 0);
      return out.length > 0 ? out : [trimmed];
    },
    tokenize(sentence) {
      return kiwi.tokenize(sentence);
    },
    analyzeTopN(sentence, topN) {
      return kiwi.analyzeTopN(sentence, topN);
    },
  };
}

export async function initEngine(options: InitOptions = {}): Promise<Engine> {
  const t0 = performance.now();
  const baseUrl = withTrailingSlash(
    options.baseUrl ??
      (typeof self !== 'undefined' && self.location?.href
        ? new URL('./', self.location.href).href
        : 'http://localhost/'),
  );
  const modelBase = withTrailingSlash(
    options.modelBaseUrl ?? new URL(`${ASSET_PATHS.modelDir}/`, baseUrl).href,
  );
  const wasmBase = withTrailingSlash(
    options.wasmBaseUrl ?? new URL('wasm/', baseUrl).href,
  );
  const dbFetchUrl =
    options.dbUrl ?? new URL(`${ASSET_PATHS.db}?v=${DB_CACHE}`, baseUrl).href;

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
          emitProgress('Downloading model & dictionary', loaded, total);
        }
      }
    : undefined;

  // Clean up only stale shared data caches (never app-shell caches).
  if (useCache && typeof caches !== 'undefined') {
    const keep = new Set([MODEL_CACHE, DB_CACHE]);
    for (const name of await caches.keys()) {
      const isSharedDataCache =
        name.startsWith('josa-kiwi-') || name.startsWith('josa-krdict-');
      if (isSharedDataCache && !keep.has(name)) {
        await caches.delete(name);
      }
    }
  }

  const dbGzPromise = fetchCached(
    DB_CACHE,
    `/__josa_cache__/krdict/${DB_CACHE}/krdict.db.gz`,
    dbFetchUrl,
    useCache,
    onChunk,
  );
  const sqlPromise = initSqlJs({
    locateFile: () => new URL('sql-wasm.wasm', wasmBase).href,
  });

  const nativeBase = options.kiwiUrl ? await probeNativeKiwi(options.kiwiUrl) : null;
  let kiwiBackend: KiwiBackend;
  let kiwiBackendKind: 'native' | 'wasm';
  let db: Database | null;

  if (nativeBase) {
    const [dbGz, SQL] = await Promise.all([dbGzPromise, sqlPromise]);
    emitProgress('Decompressing KRDict SQLite…', total, total);
    const dbBytes = await gunzipIfNeeded(dbGz);
    db = new SQL.Database(dbBytes);
    kiwiBackend = createNativeKiwiBackend(nativeBase);
    kiwiBackendKind = 'native';
  } else {
    const modelEntriesPromise = Promise.all(
      MODEL_FILES.map(async (name) => {
        const fetchUrl = new URL(`${name}?v=${MODEL_CACHE}`, modelBase).href;
        const cachePath = `/__josa_cache__/kiwi/${MODEL_CACHE}/${name}`;
        return [
          name,
          await fetchCached(MODEL_CACHE, cachePath, fetchUrl, useCache, onChunk),
        ] as const;
      }),
    );

    const [modelEntries, dbGz, SQL, builder] = await Promise.all([
      modelEntriesPromise,
      dbGzPromise,
      sqlPromise,
      KiwiBuilder.create(new URL('kiwi-wasm.wasm', wasmBase).href),
    ]);

    emitProgress('Decompressing KRDict SQLite…', total, total);
    const dbBytes = await gunzipIfNeeded(dbGz);
    db = new SQL.Database(dbBytes);

    emitProgress('Initializing Kiwi cong model…', total, total);
    const modelFiles: Record<string, Uint8Array> = Object.fromEntries(modelEntries);
    const kiwi: Kiwi = await builder.build({ modelFiles, modelType: 'cong' });
    kiwiBackend = createWasmKiwiBackend(kiwi);
    kiwiBackendKind = 'wasm';
  }

  const metaMap: Record<string, string> = {};
  const metaStmt = db.prepare('SELECT key, value FROM meta');
  try {
    while (metaStmt.step()) {
      const r = metaStmt.get();
      metaMap[String(r[0])] = String(r[1]);
    }
  } finally {
    metaStmt.free();
  }

  const meta: EngineMeta = {
    loadMs: Math.round(performance.now() - t0),
    hasFrench: metaMap['has_fr'] === '1',
    entryCount: Number(metaMap['count'] || 0),
    schemaVersion: Number(metaMap['schema_version'] || 1),
    modelVersion: MODEL_CACHE,
    dbVersion: DB_CACHE,
    kiwiBackend: kiwiBackendKind,
  };

  // Per-engine in-memory caches avoid redundant SQLite round-trips across batch workloads.
  const termCache = new Map<string, JsDictSummary[]>();
  const patternCache = new Map<string, JsDictSummary | null>();

  const requireDb = (): Database => {
    if (!db) throw new Error('Engine has been closed');
    return db;
  };

  function queryByTerms(terms: string[]): JsDictSummary[] {
    if (terms.length === 0) return [];
    const activeDb = requireDb();
    const missing: string[] = [];
    const seenMissing = new Set<string>();
    for (const t of terms) {
      if (!termCache.has(t) && !seenMissing.has(t)) {
        seenMissing.add(t);
        missing.push(t);
      }
    }
    if (missing.length > 0) {
      for (const t of missing) termCache.set(t, []);
      for (let i = 0; i < missing.length; i += 500) {
        const chunk = missing.slice(i, i + 500);
        const placeholders = chunk.map(() => '?').join(',');
        const stmt = activeDb.prepare(
          `SELECT id, term, homonym, pos, unit, level, origin, pron,
                  en_gloss, en_defn, fr_gloss, fr_defn
           FROM entries
           WHERE term IN (${placeholders})
           ORDER BY level DESC, homonym ASC`,
        );
        try {
          stmt.bind(chunk);
          while (stmt.step()) {
            const summary = rowToJsSummary(stmt.get());
            termCache.get(summary.term)?.push(summary);
          }
        } finally {
          stmt.free();
        }
      }
    }

    const results: JsDictSummary[] = [];
    const emitted = new Set<string>();
    for (const t of terms) {
      if (emitted.has(t)) continue;
      emitted.add(t);
      const cached = termCache.get(t);
      if (cached) {
        for (const s of cached) results.push(s);
      }
    }
    return results;
  }

  function queryPatterns(compacts: string[]): JsDictSummary[] {
    if (compacts.length === 0) return [];
    const activeDb = requireDb();
    const missing: string[] = [];
    const seenMissing = new Set<string>();
    for (const c of compacts) {
      if (!patternCache.has(c) && !seenMissing.has(c)) {
        seenMissing.add(c);
        missing.push(c);
      }
    }
    if (missing.length > 0) {
      for (const c of missing) patternCache.set(c, null);
      for (let i = 0; i < missing.length; i += 500) {
        const chunk = missing.slice(i, i + 500);
        const placeholders = chunk.map(() => '?').join(',');
        const stmt = activeDb.prepare(
          `SELECT p.compact, e.id, e.term, e.homonym, e.pos, e.unit, e.level, e.origin, e.pron,
                  e.en_gloss, e.en_defn, e.fr_gloss, e.fr_defn
           FROM patterns p
           JOIN entries e ON e.id = p.entry_id
           WHERE p.compact IN (${placeholders})`,
        );
        try {
          stmt.bind(chunk);
          while (stmt.step()) {
            const r = stmt.get();
            const compact = String(r[0]);
            if (!patternCache.get(compact)) {
              patternCache.set(compact, rowToJsSummary(r.slice(1)));
            }
          }
        } finally {
          stmt.free();
        }
      }
    }

    const results: JsDictSummary[] = [];
    const emitted = new Set<string>();
    for (const c of compacts) {
      if (emitted.has(c)) continue;
      emitted.add(c);
      const hit = patternCache.get(c);
      if (hit) results.push(hit);
    }
    return results;
  }

  function splitSentences(text: string): string[] {
    return kiwiBackend.splitSentences(text);
  }

  function tokenize(sentence: string): RawToken[] {
    const tokens = kiwiBackend.tokenize(sentence);
    return tokens.map((t) => ({
      form: t.str,
      tag: t.tag,
      wordPosition: t.wordPosition,
      start: t.position,
      length: t.length,
    }));
  }

  function buildBreakdowns(
    sentence: string,
    candidates: KiwiCandidateLike[],
    lang: Lang,
  ): Breakdown[] {
    const topScore = candidates[0]?.score ?? 0;
    const seen = new Set<string>();
    const breakdowns: Breakdown[] = [];

    for (let i = 0; i < candidates.length; i++) {
      const cand = candidates[i];
      if (i > 0 && topScore - cand.score > 3.0) continue;
      const rawTokens = cand.tokens.map(
        (t) => new JsRawToken(t.str, t.tag, t.wordPosition, t.position, t.length),
      );
      const res = analyzeTokens(sentence, rawTokens, lang, queryByTerms, queryPatterns);
      const sig = res.words
        .flatMap((g) => g.pieces.map((p) => `${p.form}=${p.term}`))
        .join('|');
      if (seen.has(sig)) continue;
      seen.add(sig);
      breakdowns.push({
        words: res.words.map((g) => ({
          surface: g.surface,
          wordPosition: g.wordPosition,
          pieces: g.pieces.map((p) => {
            const alts: PieceAlternate[] = p.alternates.map((a) => ({
              entryId: a.entryId,
              term: a.term,
              homonym: a.homonym,
              level: a.level,
              levelStars: a.levelStars,
              meaning: a.meaning,
            }));
            return {
              form: p.form,
              tag: p.tag,
              start: p.start,
              length: p.length,
              role: p.role,
              entryId: p.entryId,
              term: p.term,
              ...(p.homonym > 0 ? { homonym: p.homonym } : {}),
              posLabel: p.posLabel,
              level: p.level,
              levelStars: p.levelStars,
              meaning: p.meaning,
              isGrammar: p.isGrammar,
              ...(alts.length > 0 ? { alternates: alts } : {}),
            };
          }),
        })),
        patterns: res.patterns.map((pat) => ({
          entryId: pat.entryId,
          term: pat.term,
          meaning: pat.meaning,
          pieceKeys: Array.from(pat.pieceKeys),
        })),
      });
    }
    return breakdowns;
  }

  function analyzeSentence(
    sentence: string,
    lang: Lang = 'en',
    analyzeOpts: AnalyzeOptions = {},
  ): Breakdown[] {
    const topN = Math.max(1, analyzeOpts.topN ?? 2);
    return buildBreakdowns(sentence, kiwiBackend.analyzeTopN(sentence, topN), lang);
  }

  function analyzeSentences(
    sentences: string[],
    lang: Lang = 'en',
    batchOpts: BatchAnalyzeOptions = {},
  ): Breakdown[] {
    const topN = Math.max(1, batchOpts.topN ?? 1);
    const totalSents = sentences.length;
    const out: Breakdown[] = new Array(totalSents);
    if (kiwiBackend.analyzeTopNBatch) {
      const chunkSize = 50;
      for (let start = 0; start < totalSents; start += chunkSize) {
        const end = Math.min(start + chunkSize, totalSents);
        const batch = kiwiBackend.analyzeTopNBatch(sentences.slice(start, end), topN);
        for (let i = 0; i < batch.length; i++) {
          const res = buildBreakdowns(sentences[start + i], batch[i] ?? [], lang);
          out[start + i] = res[0] ?? { words: [], patterns: [] };
        }
        batchOpts.onProgress?.(end, totalSents);
      }
      return out;
    }
    for (let i = 0; i < totalSents; i++) {
      const res = analyzeSentence(sentences[i], lang, { topN });
      out[i] = res[0] ?? { words: [], patterns: [] };
      if (batchOpts.onProgress && ((i + 1) % 20 === 0 || i + 1 === totalSents)) {
        batchOpts.onProgress(i + 1, totalSents);
      }
    }
    return out;
  }

  function lookupTerms(terms: string[]): DictSummary[] {
    return queryByTerms(terms).map(jsSummaryToPlain);
  }

  function findByHanja(char: string, limit = 15): DictSummary[] {
    const ch = Array.from(char.trim())[0];
    if (!ch || limit <= 0) return [];
    const activeDb = requireDb();
    const stmt = activeDb.prepare(
      `SELECT id, term, homonym, pos, unit, level, origin, pron,
              en_gloss, en_defn, fr_gloss, fr_defn
       FROM entries
       WHERE origin LIKE ?
       ORDER BY level DESC, homonym ASC
       LIMIT ?`,
    );
    const out: DictSummary[] = [];
    const seen = new Set<string>();
    try {
      stmt.bind([`%${ch}%`, limit * 2]);
      while (stmt.step() && out.length < limit) {
        const s = jsSummaryToPlain(rowToJsSummary(stmt.get()));
        const key = `${s.term}#${s.homonym}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(s);
      }
    } finally {
      stmt.free();
    }
    return out;
  }

  function normalizeWord(word: string, lang: Lang = 'en'): NormalizedWord | null {
    const clean = word.trim();
    if (!clean) return null;
    const direct = queryByTerms([clean]);
    if (direct.length > 0) {
      return { term: direct[0].term, entryId: direct[0].id, pos: direct[0].pos };
    }
    const res = analyzeSentence(clean, lang, { topN: 1 })[0];
    if (!res) return null;
    const pieces = res.words.flatMap((g) => g.pieces);
    const pick =
      pieces.find((p) => p.entryId >= 0 && !p.isGrammar) ??
      pieces.find((p) => p.entryId >= 0);
    if (!pick) return null;
    const matched = queryByTerms([pick.term]).find((s) => s.id === pick.entryId);
    return {
      term: pick.term,
      entryId: pick.entryId,
      pos: matched?.pos || pick.posLabel,
    };
  }

  function loadDetail(entryId: number): EntryDetail | null {
    return loadDetails([entryId]).get(entryId) ?? null;
  }

  function loadDetails(entryIds: number[]): Map<number, EntryDetail> {
    const out = new Map<number, EntryDetail>();
    if (entryIds.length === 0) return out;
    const activeDb = requireDb();
    const unique = Array.from(new Set(entryIds.filter((id) => id >= 0)));
    for (let i = 0; i < unique.length; i += 500) {
      const chunk = unique.slice(i, i + 500);
      const placeholders = chunk.map(() => '?').join(',');
      const stmt = activeDb.prepare(
        `SELECT id, term, homonym, pos, unit, level, origin, pron, forms,
                en_gloss, en_defn, fr_gloss, fr_defn, senses_json, conj_json
         FROM entries WHERE id IN (${placeholders})`,
      );
      try {
        stmt.bind(chunk);
        while (stmt.step()) {
          const detail = rowToDetail(stmt.get());
          out.set(detail.id, detail);
        }
      } finally {
        stmt.free();
      }
    }
    return out;
  }

  function close() {
    termCache.clear();
    patternCache.clear();
    if (db) {
      db.close();
      db = null;
    }
  }

  return {
    meta,
    splitSentences,
    tokenize,
    analyzeSentence,
    analyzeSentences,
    lookupTerms,
    findByHanja,
    normalizeWord,
    loadDetail,
    loadDetails,
    close,
  };
}
