import { initEngine, type Engine, type Lang } from './engine';

let engine: Engine | null = null;

const post = (msg: unknown) => (self as unknown as Worker).postMessage(msg);

async function cleanLegacyJosaCaches() {
  if (typeof caches === 'undefined') return;
  for (const name of await caches.keys()) {
    if (name.startsWith('josa-v')) await caches.delete(name);
  }
}

self.onmessage = async (ev: MessageEvent) => {
  const msg = ev.data;
  try {
    if (msg.type === 'init') {
      if (msg.cache !== false) await cleanLegacyJosaCaches();
      engine = await initEngine({
        baseUrl: msg.baseUrl,
        kiwiUrl: msg.kiwiUrl,
        cache: msg.cache,
        onProgress: (p) => post({ type: 'progress', ...p }),
      });
      post({
        type: 'ready',
        loadMs: engine.meta.loadMs,
        hasFrench: engine.meta.hasFrench,
        entryCount: engine.meta.entryCount,
      });
    } else if (msg.type === 'passage') {
      if (!engine) throw new Error('Engine not initialized');
      const t0 = performance.now();
      const sentences = engine.splitSentences(msg.text);
      const first = sentences[0] ?? String(msg.text).trim();
      const breakdowns = engine.analyzeSentence(first, msg.lang as Lang);
      post({
        type: 'passage',
        id: msg.id,
        sentences,
        activeIndex: 0,
        sentence: first,
        breakdowns,
        elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
      });
    } else if (msg.type === 'analyze') {
      if (!engine) throw new Error('Engine not initialized');
      const t0 = performance.now();
      const breakdowns = engine.analyzeSentence(msg.sentence, msg.lang as Lang);
      post({
        type: 'analyzed',
        id: msg.id,
        activeIndex: msg.activeIndex ?? 0,
        sentence: msg.sentence,
        breakdowns,
        elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
      });
    } else if (msg.type === 'detail') {
      if (!engine) throw new Error('Engine not initialized');
      post({ type: 'detail', id: msg.id, detail: engine.loadDetail(msg.entryId) });
    } else if (msg.type === 'hanja') {
      if (!engine) throw new Error('Engine not initialized');
      post({ type: 'hanja', id: msg.id, entries: engine.findByHanja(msg.char, msg.limit) });
    }
  } catch (err) {
    post({
      type: 'error',
      id: msg.id ?? 0,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
