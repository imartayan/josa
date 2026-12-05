import { KiwiBuilder, type Kiwi } from 'kiwi-nlp';
import initSqlJs, { type Database } from 'sql.js';
import {
  JsDictSummary,
  JsRawToken,
  analyzeTokens,
} from 'josa-core';

const MODEL_CACHE = 'josa-kiwi-v0.25.0';
const DB_CACHE = 'josa-krdict-v8';
const MODEL_FILES = [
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

let kiwi: Kiwi | null = null;
let db: Database | null = null;

const post = (msg: unknown) => (self as unknown as Worker).postMessage(msg);

type ProgressCb = (delta: number, totalDelta: number) => void;

async function fetchCached(cacheName: string, url: string, onChunk: ProgressCb): Promise<Uint8Array> {
  const cache = typeof caches !== 'undefined' ? await caches.open(cacheName) : null;
  let resp = cache ? await cache.match(url) : undefined;
  if (!resp) {
    const netResp = await fetch(url);
    if (!netResp.ok) throw new Error(`HTTP ${netResp.status} for ${url}`);
    if (cache) await cache.put(url, netResp.clone());
    resp = netResp;
  }

  const lenHeader = resp.headers.get('content-length');
  const expected = lenHeader ? Number(lenHeader) : 0;
  if (expected > 0) onChunk(0, expected);

  if (!resp.body) {
    const buf = new Uint8Array(await resp.arrayBuffer());
    onChunk(buf.byteLength, expected > 0 ? 0 : buf.byteLength);
    return buf;
  }

  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onChunk(value.byteLength, 0);
  }
  if (expected === 0) onChunk(0, loaded);

  const out = new Uint8Array(loaded);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

async function gunzipIfNeeded(bytes: Uint8Array): Promise<Uint8Array> {
  // Some servers (e.g. vite preview) send Content-Encoding: gzip on .gz files,
  // so fetch() already decompressed them; GitHub Pages serves raw gzip bytes.
  if (bytes.length < 2 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const ds = new DecompressionStream('gzip');
  const stream = new Response(bytes as BufferSource).body!.pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function queryByTerms(terms: string[]): JsDictSummary[] {
  if (!db || terms.length === 0) return [];
  const results: JsDictSummary[] = [];
  for (let i = 0; i < terms.length; i += 500) {
    const chunk = terms.slice(i, i + 500);
    const placeholders = chunk.map(() => '?').join(',');
    const stmt = db.prepare(
      `SELECT id, term, homonym, pos, unit, level, origin, pron,
              en_gloss, en_defn, fr_gloss, fr_defn
       FROM entries
       WHERE term IN (${placeholders})
       ORDER BY level DESC, homonym ASC`,
    );
    try {
      stmt.bind(chunk);
      while (stmt.step()) {
        const r = stmt.get();
        results.push(
          new JsDictSummary(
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
          ),
        );
      }
    } finally {
      stmt.free();
    }
  }
  return results;
}

function queryPatterns(compacts: string[]): JsDictSummary[] {
  if (!db || compacts.length === 0) return [];
  const results: JsDictSummary[] = [];
  for (let i = 0; i < compacts.length; i += 500) {
    const chunk = compacts.slice(i, i + 500);
    const placeholders = chunk.map(() => '?').join(',');
    const stmt = db.prepare(
      `SELECT e.id, e.term, e.homonym, e.pos, e.unit, e.level, e.origin, e.pron,
              e.en_gloss, e.en_defn, e.fr_gloss, e.fr_defn
       FROM patterns p
       JOIN entries e ON e.id = p.entry_id
       WHERE p.compact IN (${placeholders})`,
    );
    try {
      stmt.bind(chunk);
      while (stmt.step()) {
        const r = stmt.get();
        results.push(
          new JsDictSummary(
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
          ),
        );
      }
    } finally {
      stmt.free();
    }
  }
  return results;
}

function loadDetail(entryId: number) {
  if (!db) return null;
  const stmt = db.prepare(
    `SELECT id, term, homonym, pos, unit, level, origin, pron, forms,
            en_gloss, en_defn, fr_gloss, fr_defn, detail_json, conj_json
     FROM entries WHERE id = ?`,
  );
  try {
    stmt.bind([entryId]);
    if (!stmt.step()) return null;
    const r = stmt.get();
    const conjRaw = String(r[14] || '');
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
      senses: JSON.parse(String(r[13])),
      conjugations: conjRaw ? (JSON.parse(conjRaw) as [string, string][]) : [],
    };
  } finally {
    stmt.free();
  }
}

async function initEngine(baseUrl: string) {
  const t0 = performance.now();
  let loaded = 0;
  let total = 0;
  let lastPost = 0;

  const onProgress: ProgressCb = (dLoaded, dTotal) => {
    loaded += dLoaded;
    total = Math.max(total + dTotal, loaded);
    const now = performance.now();
    if (now - lastPost > 80) {
      lastPost = now;
      post({ type: 'progress', stage: 'Downloading model & dictionary', loaded, total });
    }
  };

  if (typeof caches !== 'undefined') {
    const keep = new Set([MODEL_CACHE, DB_CACHE]);
    for (const name of await caches.keys()) {
      const isWorkerCache =
        name.startsWith('josa-kiwi-') ||
        name.startsWith('josa-krdict-') ||
        name.startsWith('josa-v');
      if (isWorkerCache && !keep.has(name)) await caches.delete(name);
    }
  }

  const modelEntriesPromise = Promise.all(
    MODEL_FILES.map(async (name) => {
      const url = new URL(`kiwi_model/${name}?v=${MODEL_CACHE}`, baseUrl).href;
      return [name, await fetchCached(MODEL_CACHE, url, onProgress)] as const;
    }),
  );
  const dbGzPromise = fetchCached(
    DB_CACHE,
    new URL(`data/krdict.db.gz?v=${DB_CACHE}`, baseUrl).href,
    onProgress,
  );

  const [modelEntries, dbGz, SQL, builder] = await Promise.all([
    modelEntriesPromise,
    dbGzPromise,
    initSqlJs({ locateFile: () => new URL('wasm/sql-wasm.wasm', baseUrl).href }),
    KiwiBuilder.create(new URL('wasm/kiwi-wasm.wasm', baseUrl).href),
  ]);

  post({ type: 'progress', stage: 'Decompressing KRDict SQLite…', loaded: total, total });
  const dbBytes = await gunzipIfNeeded(dbGz);
  db = new SQL.Database(dbBytes);

  post({ type: 'progress', stage: 'Initializing Kiwi cong model…', loaded: total, total });
  const modelFiles: Record<string, Uint8Array> = Object.fromEntries(modelEntries);
  kiwi = await builder.build({ modelFiles, modelType: 'cong' });

  const meta: Record<string, string> = {};
  const metaStmt = db.prepare('SELECT key, value FROM meta');
  try {
    while (metaStmt.step()) {
      const r = metaStmt.get();
      meta[String(r[0])] = String(r[1]);
    }
  } finally {
    metaStmt.free();
  }

  post({
    type: 'ready',
    loadMs: Math.round(performance.now() - t0),
    hasFrench: meta['has_fr'] === '1',
    entryCount: Number(meta['count'] || 0),
  });
}

function analyzeOneSentence(sentence: string, lang: string) {
  if (!kiwi || !db) throw new Error('Engine not initialized');
  const candidates = kiwi.analyzeTopN(sentence, 2);
  const topScore = candidates[0]?.score ?? 0;
  const seen = new Set<string>();
  const breakdowns = [];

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
        pieces: g.pieces.map((p) => ({
          form: p.form,
          tag: p.tag,
          start: p.start,
          length: p.length,
          role: p.role,
          entryId: p.entryId,
          term: p.term,
          posLabel: p.posLabel,
          level: p.level,
          levelStars: p.levelStars,
          meaning: p.meaning,
          isGrammar: p.isGrammar,
        })),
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

function handlePassage(id: number, text: string, lang: string) {
  if (!kiwi || !db) throw new Error('Engine not initialized');
  const t0 = performance.now();
  const split = kiwi.splitIntoSents(text);
  // kiwi-nlp's splitIntoSents returns UTF-8 byte offsets, not UTF-16 indices.
  const utf8 = new TextEncoder().encode(text);
  const decoder = new TextDecoder();
  const sentences = split.spans
    .map((s) => decoder.decode(utf8.subarray(s.start, s.end)).trim())
    .filter((s) => s.length > 0);
  const list = sentences.length > 0 ? sentences : [text.trim()];
  const breakdowns = analyzeOneSentence(list[0], lang);
  post({
    type: 'passage',
    id,
    sentences: list,
    activeIndex: 0,
    sentence: list[0],
    breakdowns,
    elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
  });
}

function handleAnalyze(id: number, sentence: string, lang: string, activeIndex: number) {
  const t0 = performance.now();
  const breakdowns = analyzeOneSentence(sentence, lang);
  post({
    type: 'analyzed',
    id,
    activeIndex,
    sentence,
    breakdowns,
    elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
  });
}

self.onmessage = async (ev: MessageEvent) => {
  const msg = ev.data;
  try {
    if (msg.type === 'init') {
      await initEngine(msg.baseUrl);
    } else if (msg.type === 'passage') {
      handlePassage(msg.id, msg.text, msg.lang);
    } else if (msg.type === 'analyze') {
      handleAnalyze(msg.id, msg.sentence, msg.lang, msg.activeIndex ?? 0);
    } else if (msg.type === 'detail') {
      post({ type: 'detail', id: msg.id, detail: loadDetail(msg.entryId) });
    }
  } catch (err) {
    post({
      type: 'error',
      id: msg.id ?? 0,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
