import { initTranslator, type Translator, type TranslatorDirection } from './translator';

let translator: Translator | null = null;

const post = (msg: unknown) => (self as unknown as Worker).postMessage(msg);

self.onmessage = async (ev: MessageEvent) => {
  const msg = ev.data;
  try {
    if (msg.type === 'init') {
      if (!translator) {
        translator = await initTranslator({
          baseUrl: msg.baseUrl,
          direction: (msg.direction as TranslatorDirection | undefined) ?? 'ko-en',
          cache: msg.cache,
          onProgress: (p) => post({ type: 'progress', ...p }),
        });
      }
      post({ type: 'ready', loadMs: translator.meta.loadMs });
    } else if (msg.type === 'translate') {
      if (!translator) throw new Error('Translator not initialized');
      const t0 = performance.now();
      const translation = translator.translate(String(msg.text ?? ''));
      post({
        type: 'translated',
        id: msg.id,
        text: msg.text,
        translation,
        elapsedMs: Math.round(performance.now() - t0),
      });
    }
  } catch (err) {
    post({
      type: 'error',
      id: msg.id ?? 0,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
