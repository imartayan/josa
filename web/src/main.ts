import type { DictSummary, EntryDetail, Lang } from './engine';
import { createSentenceInspector, setCustomSpeaker, speakKorean } from './inspector';
import { isTranslatorCached } from './translator';

interface HistoryItem {
  text: string;
  date: string;
  starred: boolean;
}

const HISTORY_KEY = 'josa-history';

const SAMPLES = [
  '친구한테 저녁을 만들어 줬는데 너무 맛있었어요.',
  '한국어를 열심히 공부하고 있어요.',
  '주말에 친구를 만났어요. 같이 저녁을 먹었는데 정말 맛있었어요. 다음 주에도 또 만나고 싶어요.',
];

const normKey = (s: string) => s.replace(/\s+/g, '');
const SAMPLE_KEYS = new Set(SAMPLES.map(normKey));

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const statusEl = $('status');
const progressWrap = $('progress-wrap');
const progressFill = $('progress-fill');
const progressText = $('progress-text');
const mainLayout = $('main-layout');
const leftPane = $('left-pane');
const rightPane = $('right-pane');
const inputEl = $<HTMLTextAreaElement>('sentence-input');
const inputModeToggle = $('input-mode-toggle');
const enkoBar = $('enko-bar');
const enkoDownloadBtn = $<HTMLButtonElement>('enko-download-btn');
const enkoStatus = $('enko-status');
const enkoUnloadBtn = $<HTMLButtonElement>('enko-unload-btn');
const analyzeBtn = $<HTMLButtonElement>('analyze-btn');
const clearBtn = $<HTMLButtonElement>('clear-btn');
const examplesMenu = $<HTMLDetailsElement>('examples-menu');
const samplesEl = $('samples');
const errorBox = $('error-box');
const sentencesCard = $('sentences-card');
const langToggle = $('lang-toggle');
const historyBtn = $<HTMLButtonElement>('history-btn');
const historyDialog = $<HTMLDialogElement>('history-dialog');
const historyTitle = $('history-title');
const historyStarredBtn = $<HTMLButtonElement>('history-starred-btn');
const historyExportBtn = $<HTMLButtonElement>('history-export-btn');
const historyImportBtn = $<HTMLButtonElement>('history-import-btn');
const historyClearBtn = $<HTMLButtonElement>('history-clear-btn');
const historyCloseBtn = $<HTMLButtonElement>('history-close-btn');
const historyStatus = $('history-status');
const historyList = $('history-list');
const historyImportInput = $<HTMLInputElement>('history-import-input');
const settingsBtn = $<HTMLButtonElement>('settings-btn');
const settingsDialog = $<HTMLDialogElement>('settings-dialog');
const settingsCloseBtn = $<HTMLButtonElement>('settings-close-btn');
const helpBtn = $<HTMLButtonElement>('help-btn');
const helpDialog = $<HTMLDialogElement>('help-dialog');
const helpCloseBtn = $<HTMLButtonElement>('help-close-btn');
const updatePill = $('update-pill');
const updatePillLink = $<HTMLAnchorElement>('update-pill-link');
const updatePillDismiss = $<HTMLButtonElement>('update-pill-dismiss');
const updateCurrentVersion = $('update-current-version');
const updateCheckBtn = $<HTMLButtonElement>('update-check-btn');
const updateStatus = $('update-status');
const updateAutoCheck = $<HTMLInputElement>('update-auto-check');
const voicePickerSection = $('voice-picker-section');
const voiceSelect = $<HTMLSelectElement>('voice-select');
const voiceTestBtn = $<HTMLButtonElement>('voice-test-btn');
const exampleDialog = $<HTMLDialogElement>('example-dialog');
const exampleBackBtn = $<HTMLButtonElement>('example-back-btn');
const exampleCloseBtn = $<HTMLButtonElement>('example-close-btn');
const exampleMount = $('example-mount');

const initialQuery = new URLSearchParams(window.location.search).get('q')?.trim() || '';
if (initialQuery) inputEl.value = initialQuery;

let ready = false;
let desktopMode = false;
let pendingIncomingQuery = '';
let selectedVoiceId = '';
let lang: Lang = 'en';
let reqId = 0;
let pendingExampleReqId = -1;
let currentExampleSentence = '';
let exampleStack: string[] = [];
let sentences: string[] = [];
let activeSentenceIdx = 0;
let activeSentenceText = '';
let historyItems: HistoryItem[] = loadHistory();
let historyStarredOnly = false;

let translatorWorker: Worker | null = null;
let translatorCached = false;
let translatorReady = false;
let translatorLoading = false;
let translateReqId = 0;
const translationCache = new Map<string, string>();

type InputMode = 'ko' | 'en';
let inputMode: InputMode = 'ko';
let enKoWorker: Worker | null = null;
let enKoCached = false;
let enKoReady = false;
let enKoLoading = false;
let enKoReqId = 0;
let pendingEnKoText = '';
let lastTranslatedKo = '';
const enKoCache = new Map<string, string>();

const HAS_HANGUL_RE = /[\uAC00-\uD7A3\u3131-\u318E\u1100-\u11FF]/;
const HAS_LATIN_RE = /[A-Za-z]/;
const KO_PLACEHOLDER = 'Paste or type a Korean sentence… (Ctrl/Cmd + Enter to break down)';
const EN_PLACEHOLDER = 'Type an English sentence to translate and break down… (Ctrl/Cmd + Enter)';

const pendingDetails = new Map<number, (detail: EntryDetail | null) => void>();
const pendingHanja = new Map<number, (entries: DictSummary[]) => void>();

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function parseTimestamp(raw: unknown): number {
  if (typeof raw === 'string' && raw) {
    const ms = Date.parse(raw);
    if (!Number.isNaN(ms)) return ms;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  return Date.now();
}

function mergeHistoryLists(base: HistoryItem[], incoming: HistoryItem[]): HistoryItem[] {
  const map = new Map<string, { item: HistoryItem; ts: number }>();
  const add = (item: HistoryItem) => {
    const clean = item.text.trim();
    const key = normKey(clean);
    if (!key) return;
    const ts = parseTimestamp(item.date);
    const normalized: HistoryItem = {
      text: clean,
      date: new Date(ts).toISOString(),
      starred: Boolean(item.starred),
    };
    const prev = map.get(key);
    if (!prev) {
      map.set(key, { item: normalized, ts });
    } else {
      const newer = ts >= prev.ts ? normalized : prev.item;
      map.set(key, {
        item: { ...newer, starred: prev.item.starred || normalized.starred },
        ts: Math.max(ts, prev.ts),
      });
    }
  };
  for (const item of base) add(item);
  for (const item of incoming) add(item);
  return [...map.values()].sort((a, b) => b.ts - a.ts).map((v) => v.item);
}

function parseHistoryJson(raw: string): HistoryItem[] {
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error('Expected a JSON array');
  const out: HistoryItem[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const text = typeof obj.text === 'string' ? obj.text.trim() : '';
    if (!normKey(text)) continue;
    const ts = parseTimestamp(obj.date ?? obj.timestamp);
    out.push({ text, date: new Date(ts).toISOString(), starred: Boolean(obj.starred) });
  }
  return mergeHistoryLists([], out);
}

function loadHistory(): HistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? parseHistoryJson(raw) : [];
  } catch {
    return [];
  }
}

function saveHistory(items: HistoryItem[]) {
  historyItems = items;
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors.
  }
  if (desktopMode) {
    fetch('/api/history', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(items),
    }).catch(() => {});
  }
}

function recordHistory(text: string) {
  const clean = text.trim();
  const key = normKey(clean);
  if (!key || SAMPLE_KEYS.has(key)) return;
  const nowIso = new Date().toISOString();
  const existing = historyItems.find((h) => normKey(h.text) === key);
  const next = mergeHistoryLists(historyItems, [
    { text: clean, date: nowIso, starred: existing?.starred ?? false },
  ]);
  saveHistory(next);
}

function formatHistoryDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function setHistoryStatus(msg: string | null) {
  if (!msg) {
    historyStatus.classList.add('hidden');
    historyStatus.textContent = '';
  } else {
    historyStatus.classList.remove('hidden');
    historyStatus.textContent = msg;
  }
}

function renderHistory() {
  const visible = historyStarredOnly ? historyItems.filter((h) => h.starred) : historyItems;
  historyTitle.textContent = `History (${visible.length})`;
  historyStarredBtn.classList.toggle('active', historyStarredOnly);
  historyStarredBtn.textContent = historyStarredOnly ? '★ Starred' : '☆ Starred';
  historyExportBtn.disabled = historyItems.length === 0;
  historyClearBtn.disabled = !historyItems.some((h) => !h.starred);

  historyList.replaceChildren();
  if (visible.length === 0) {
    historyList.appendChild(
      el('div', 'history-empty', historyStarredOnly ? 'No starred sentences.' : 'No history yet.'),
    );
    return;
  }
  for (const item of visible) {
    const row = el('div', 'history-row');
    const main = el('button', 'history-main');
    main.type = 'button';
    main.appendChild(el('div', 'history-text', item.text));
    main.appendChild(el('div', 'history-date', formatHistoryDate(item.date)));
    main.onclick = () => {
      historyDialog.close();
      inputEl.value = item.text;
      requestAnalyze(item.text, false);
    };

    const starBtn = el(
      'button',
      item.starred ? 'icon-btn starred' : 'icon-btn',
      item.starred ? '★' : '☆',
    );
    starBtn.type = 'button';
    starBtn.title = item.starred ? 'Unstar' : 'Star';
    starBtn.onclick = () => {
      const key = normKey(item.text);
      saveHistory(
        historyItems.map((h) => (normKey(h.text) === key ? { ...h, starred: !h.starred } : h)),
      );
      renderHistory();
    };

    const delBtn = el('button', 'icon-btn', '✕');
    delBtn.type = 'button';
    delBtn.title = 'Delete';
    delBtn.onclick = () => {
      const key = normKey(item.text);
      saveHistory(historyItems.filter((h) => normKey(h.text) !== key));
      renderHistory();
    };

    row.append(main, starBtn, delBtn);
    historyList.appendChild(row);
  }
}

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

function showError(msg: string | null) {
  if (!msg) {
    errorBox.classList.add('hidden');
    errorBox.textContent = '';
  } else {
    errorBox.classList.remove('hidden');
    errorBox.textContent = msg;
  }
}

function loadDetail(entryId: number): Promise<EntryDetail | null> {
  return new Promise((resolve) => {
    const id = ++reqId;
    pendingDetails.set(id, resolve);
    worker.postMessage({ type: 'detail', id, entryId });
  });
}

function findByHanja(char: string): Promise<DictSummary[]> {
  return new Promise((resolve) => {
    const id = ++reqId;
    pendingHanja.set(id, resolve);
    worker.postMessage({ type: 'hanja', id, char, limit: 15 });
  });
}

function openExamplePopup(sentence: string, pushCurrent = false) {
  const clean = sentence.trim();
  if (!clean || !ready) return;
  if (pushCurrent && currentExampleSentence && currentExampleSentence !== clean) {
    exampleStack.push(currentExampleSentence);
  } else if (!pushCurrent) {
    exampleStack = [];
  }
  exampleBackBtn.classList.toggle('hidden', exampleStack.length === 0);
  pendingExampleReqId = ++reqId;
  worker.postMessage({
    type: 'analyze',
    id: pendingExampleReqId,
    sentence: clean,
    activeIndex: 0,
    lang,
  });
}

const inspector = createSentenceInspector(mainLayout, {
  slots: {
    sentence: leftPane,
    inspector: rightPane,
    footer: mainLayout,
  },
  showPapago: false,
  loadDetail,
  findByHanja,
  lang,
  onExampleClick: (ex) => openExamplePopup(ex, false),
  onTtsError: (msg) => showError(msg),
});

const translationCard = el('details', 'web-translation-box hidden');
const translationSummary = el('summary', 'web-translation-summary', 'Sentence translation');
const translationBody = el('div', 'web-translation-body');
const translationOutput = el('div', 'web-translation-text hidden');
const translationNote = el('div', 'web-translation-note hidden', 'Approximate offline translation.');
const translationStatus = el('div', 'web-translation-status hidden');
const translationDownloadBtn = el(
  'button',
  'btn secondary web-translation-dl',
  'Download offline translation (~48 MB)',
);
translationDownloadBtn.type = 'button';
const translationFooter = el('div', 'web-translation-footer');
const papagoLink = el('a', 'web-papago-link', 'Translate sentence in Papago ↗');
papagoLink.target = '_blank';
papagoLink.rel = 'noopener';
const translatorUnloadBtn = el('button', 'web-translation-unload hidden', 'Unload model');
translatorUnloadBtn.type = 'button';
translatorUnloadBtn.title = 'Free ~430 MB translator memory (stays cached on disk)';
translationFooter.append(papagoLink, translatorUnloadBtn);
translationBody.append(
  translationOutput,
  translationNote,
  translationStatus,
  translationDownloadBtn,
  translationFooter,
);
translationCard.append(translationSummary, translationBody);
mainLayout.appendChild(translationCard);

function renderTranslationBox() {
  if (!activeSentenceText) {
    translationCard.classList.add('hidden');
    return;
  }
  translationCard.classList.remove('hidden');
  papagoLink.href = `https://papago.naver.com/?sk=ko&tk=${lang}&st=${encodeURIComponent(activeSentenceText)}`;
  translatorUnloadBtn.classList.toggle('hidden', !translatorWorker);

  const cachedText = translationCache.get(activeSentenceText);
  if (cachedText !== undefined) {
    translationOutput.textContent = cachedText;
    translationOutput.classList.remove('hidden');
    translationNote.classList.remove('hidden');
    translationStatus.classList.add('hidden');
    translationDownloadBtn.classList.add('hidden');
    return;
  }

  translationOutput.classList.add('hidden');
  translationNote.classList.add('hidden');
  if (translatorLoading) {
    translationStatus.classList.remove('hidden');
    translationDownloadBtn.classList.add('hidden');
  } else if (translatorReady) {
    translationStatus.textContent = 'Translating…';
    translationStatus.classList.remove('hidden');
    translationDownloadBtn.classList.add('hidden');
  } else if (translatorCached) {
    translationStatus.textContent = 'Loading offline translator…';
    translationStatus.classList.remove('hidden');
    translationDownloadBtn.classList.add('hidden');
  } else {
    translationStatus.classList.add('hidden');
    translationDownloadBtn.classList.remove('hidden');
  }
}

function requestCurrentTranslation() {
  if (!activeSentenceText || translationCache.has(activeSentenceText)) {
    renderTranslationBox();
    return;
  }
  if (!translatorReady || !translatorWorker) return;
  renderTranslationBox();
  translatorWorker.postMessage({
    type: 'translate',
    id: ++translateReqId,
    text: activeSentenceText,
  });
}

function startTranslatorWorker() {
  if (translatorLoading || translatorReady) return;
  translatorLoading = true;
  translationStatus.textContent = translatorCached
    ? 'Loading offline translator…'
    : 'Downloading translation model…';
  renderTranslationBox();
  const tw = new Worker(new URL('./translator-worker.ts', import.meta.url), { type: 'module' });
  translatorWorker = tw;
  tw.onmessage = (ev: MessageEvent) => {
    if (tw !== translatorWorker) return;
    const msg = ev.data;
    if (msg.type === 'progress') {
      const mbLoaded = (msg.loaded / 1048576).toFixed(1);
      const mbTotal = msg.total > 0 ? (msg.total / 1048576).toFixed(1) : '?';
      translationStatus.textContent =
        msg.total > 0 ? `${msg.stage} (${mbLoaded} / ${mbTotal} MB)` : msg.stage;
      renderTranslationBox();
    } else if (msg.type === 'ready') {
      translatorLoading = false;
      translatorReady = true;
      translatorCached = true;
      if (translationCard.open && activeSentenceText) {
        requestCurrentTranslation();
      } else {
        renderTranslationBox();
      }
    } else if (msg.type === 'translated') {
      translationCache.set(msg.text, msg.translation);
      renderTranslationBox();
    } else if (msg.type === 'error') {
      translatorLoading = false;
      if (!translatorReady) {
        tw.terminate();
        translatorWorker = null;
      }
      translationStatus.textContent = `Translation failed: ${msg.message}`;
      translationStatus.classList.remove('hidden');
      translationDownloadBtn.classList.toggle('hidden', translatorReady);
    }
  };
  tw.postMessage({ type: 'init', baseUrl, cache: !desktopMode });
}

translationDownloadBtn.onclick = () => startTranslatorWorker();

translatorUnloadBtn.onclick = () => {
  translatorWorker?.terminate();
  translatorWorker = null;
  translatorReady = false;
  translatorLoading = false;
  renderTranslationBox();
};

translationCard.addEventListener('toggle', () => {
  if (!translationCard.open || !activeSentenceText) return;
  if (translationCache.has(activeSentenceText)) {
    renderTranslationBox();
  } else if (translatorReady) {
    requestCurrentTranslation();
  } else if (translatorCached) {
    startTranslatorWorker();
  } else {
    renderTranslationBox();
  }
});

const exampleInspector = createSentenceInspector(exampleMount, {
  loadDetail,
  findByHanja,
  lang,
  showHint: false,
  onExampleClick: (ex) => openExamplePopup(ex, true),
  onTtsError: (msg) => showError(msg),
});

function renderEnKoBar() {
  const showBar =
    inputMode === 'en' || enKoLoading || Boolean(lastTranslatedKo) || Boolean(enKoWorker);
  enkoBar.classList.toggle('hidden', !showBar);
  enkoUnloadBtn.classList.toggle('hidden', !enKoWorker);
  if (!showBar) return;

  if (enKoLoading) {
    enkoDownloadBtn.classList.add('hidden');
    enkoStatus.classList.remove('hidden');
    return;
  }
  if (inputMode === 'en' && !enKoReady && !enKoCached) {
    enkoDownloadBtn.classList.remove('hidden');
    if (!enkoStatus.textContent) enkoStatus.classList.add('hidden');
    return;
  }
  enkoDownloadBtn.classList.add('hidden');
  if (lastTranslatedKo) {
    enkoStatus.textContent = `Approximate Korean: ${lastTranslatedKo}`;
    enkoStatus.classList.remove('hidden');
  } else if (inputMode === 'en') {
    enkoStatus.textContent = 'Offline EN → KO ready (approximate translation).';
    enkoStatus.classList.remove('hidden');
  } else {
    enkoStatus.classList.add('hidden');
  }
}

function setInputMode(mode: InputMode) {
  if (inputMode === mode) {
    renderEnKoBar();
    return;
  }
  inputMode = mode;
  inputModeToggle.querySelectorAll('button').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-mode') === mode);
  });
  inputEl.placeholder = mode === 'en' ? EN_PLACEHOLDER : KO_PLACEHOLDER;
  examplesMenu.classList.toggle('hidden', mode === 'en');
  if (mode === 'ko') {
    pendingEnKoText = '';
    lastTranslatedKo = '';
  } else {
    const cur = inputEl.value.trim();
    if (cur && HAS_HANGUL_RE.test(cur)) inputEl.value = '';
  }
  renderEnKoBar();
}

function sendEnKoTranslate(text: string) {
  const cached = enKoCache.get(text);
  if (cached !== undefined) {
    lastTranslatedKo = cached;
    renderEnKoBar();
    requestAnalyzeKorean(cached, true);
    return;
  }
  if (!enKoReady || !enKoWorker) {
    pendingEnKoText = text;
    if (enKoCached || enKoLoading) {
      startEnKoWorker();
    } else {
      enkoStatus.textContent = 'Download the offline EN → KO model first.';
      enkoStatus.classList.remove('hidden');
      renderEnKoBar();
    }
    return;
  }
  pendingEnKoText = '';
  enkoStatus.textContent = 'Translating to Korean…';
  enkoStatus.classList.remove('hidden');
  analyzeBtn.disabled = true;
  enKoWorker.postMessage({ type: 'translate', id: ++enKoReqId, text });
}

function startEnKoWorker() {
  if (enKoLoading || enKoReady) return;
  enKoLoading = true;
  enkoStatus.textContent = enKoCached
    ? 'Loading offline EN → KO translator…'
    : 'Downloading EN → KO model…';
  renderEnKoBar();
  const tw = new Worker(new URL('./translator-worker.ts', import.meta.url), { type: 'module' });
  enKoWorker = tw;
  tw.onmessage = (ev: MessageEvent) => {
    if (tw !== enKoWorker) return;
    const msg = ev.data;
    if (msg.type === 'progress') {
      const mbLoaded = (msg.loaded / 1048576).toFixed(1);
      const mbTotal = msg.total > 0 ? (msg.total / 1048576).toFixed(1) : '?';
      enkoStatus.textContent =
        msg.total > 0 ? `${msg.stage} (${mbLoaded} / ${mbTotal} MB)` : msg.stage;
      renderEnKoBar();
    } else if (msg.type === 'ready') {
      enKoLoading = false;
      enKoReady = true;
      enKoCached = true;
      if (pendingEnKoText) {
        const queued = pendingEnKoText;
        pendingEnKoText = '';
        sendEnKoTranslate(queued);
      } else {
        renderEnKoBar();
      }
    } else if (msg.type === 'translated') {
      const ko = String(msg.translation ?? '').trim();
      enKoCache.set(msg.text, ko);
      lastTranslatedKo = ko;
      renderEnKoBar();
      if (ko) {
        requestAnalyzeKorean(ko, true);
      } else {
        analyzeBtn.disabled = !ready;
      }
    } else if (msg.type === 'error') {
      enKoLoading = false;
      pendingEnKoText = '';
      analyzeBtn.disabled = !ready;
      if (!enKoReady) {
        tw.terminate();
        enKoWorker = null;
      }
      enkoStatus.textContent = `EN → KO failed: ${msg.message}`;
      enkoStatus.classList.remove('hidden');
      renderEnKoBar();
    }
  };
  tw.postMessage({ type: 'init', baseUrl, direction: 'en-ko', cache: !desktopMode });
}

inputModeToggle.querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => {
    const mode = btn.getAttribute('data-mode') === 'en' ? 'en' : 'ko';
    setInputMode(mode);
    inputEl.focus();
  });
});

enkoDownloadBtn.onclick = () => {
  const cur = inputEl.value.trim();
  if (inputMode === 'en' && cur && HAS_LATIN_RE.test(cur)) {
    pendingEnKoText = cur;
  }
  startEnKoWorker();
};

enkoUnloadBtn.onclick = () => {
  enKoWorker?.terminate();
  enKoWorker = null;
  enKoReady = false;
  enKoLoading = false;
  pendingEnKoText = '';
  renderEnKoBar();
};

function requestAnalyzeKorean(trimmed: string, shouldRecord: boolean) {
  if (!ready) return;
  if (shouldRecord) recordHistory(trimmed);
  analyzeBtn.disabled = true;
  worker.postMessage({ type: 'passage', id: ++reqId, text: trimmed, lang });
}

function requestAnalyze(text: string, shouldRecord = true) {
  const trimmed = text.trim();
  showError(null);
  if (!trimmed) {
    lastTranslatedKo = '';
    sentences = [];
    activeSentenceIdx = 0;
    activeSentenceText = '';
    translationCard.open = false;
    renderTranslationBox();
    renderEnKoBar();
    renderSentences();
    inspector.clear();
    return;
  }
  if (!ready) return;
  const looksEnglish = !HAS_HANGUL_RE.test(trimmed) && HAS_LATIN_RE.test(trimmed);
  if (inputMode === 'en' && looksEnglish) {
    sendEnKoTranslate(trimmed);
    return;
  }
  if (inputMode === 'ko' && looksEnglish) {
    setInputMode('en');
    sendEnKoTranslate(trimmed);
    return;
  }
  if (inputMode === 'en' && HAS_HANGUL_RE.test(trimmed)) {
    setInputMode('ko');
  }
  lastTranslatedKo = '';
  renderEnKoBar();
  requestAnalyzeKorean(trimmed, shouldRecord);
}

function selectSentence(index: number) {
  if (index < 0 || index >= sentences.length || !ready) return;
  activeSentenceIdx = index;
  renderSentences();
  worker.postMessage({
    type: 'analyze',
    id: ++reqId,
    sentence: sentences[index],
    activeIndex: index,
    lang,
  });
}

function renderSamples() {
  samplesEl.replaceChildren();
  for (const s of SAMPLES) {
    const btn = el('button', 'example-option', s);
    btn.type = 'button';
    btn.onclick = () => {
      examplesMenu.open = false;
      inputEl.value = s;
      requestAnalyze(s, false);
    };
    samplesEl.appendChild(btn);
  }
}

function renderSentences() {
  if (sentences.length <= 1) {
    sentencesCard.classList.add('hidden');
    sentencesCard.replaceChildren();
    return;
  }
  sentencesCard.classList.remove('hidden');

  const head = el('div', 'sentences-head');
  head.appendChild(
    el('span', 'section-label', `Sentences (${activeSentenceIdx + 1} / ${sentences.length})`),
  );
  const nav = el('div', 'sentences-nav');
  const prevBtn = el('button', 'chip', '← Prev');
  prevBtn.type = 'button';
  prevBtn.disabled = activeSentenceIdx <= 0;
  prevBtn.onclick = () => selectSentence(activeSentenceIdx - 1);
  const nextBtn = el('button', 'chip', 'Next →');
  nextBtn.type = 'button';
  nextBtn.disabled = activeSentenceIdx >= sentences.length - 1;
  nextBtn.onclick = () => selectSentence(activeSentenceIdx + 1);
  nav.append(prevBtn, nextBtn);
  head.appendChild(nav);

  const list = el('div', 'sentences-list');
  sentences.forEach((sent, idx) => {
    const item = el(
      'button',
      idx === activeSentenceIdx ? 'sentence-item active' : 'sentence-item',
    );
    item.type = 'button';
    item.appendChild(el('span', 'sentence-num', `${idx + 1}`));
    item.appendChild(el('span', 'sentence-text', sent));
    item.onclick = () => selectSentence(idx);
    list.appendChild(item);
  });

  sentencesCard.replaceChildren(head, list);
}

worker.onmessage = (ev: MessageEvent) => {
  const msg = ev.data;
  if (msg.type === 'progress') {
    const mbLoaded = (msg.loaded / 1048576).toFixed(1);
    const mbTotal = msg.total > 0 ? (msg.total / 1048576).toFixed(1) : '?';
    const pct = msg.total > 0 ? Math.min(100, Math.round((msg.loaded / msg.total) * 100)) : 0;
    progressFill.style.width = `${pct}%`;
    progressText.textContent =
      msg.total > 0 ? `${msg.stage} (${mbLoaded} / ${mbTotal} MB)` : msg.stage;
  } else if (msg.type === 'ready') {
    ready = true;
    progressWrap.classList.add('hidden');
    analyzeBtn.disabled = false;
    statusEl.textContent = `Offline ready · ${msg.entryCount.toLocaleString()} entries · loaded in ${(msg.loadMs / 1000).toFixed(1)}s`;
    if (msg.hasFrench) langToggle.classList.remove('hidden');
    if (pendingIncomingQuery) {
      inputEl.value = pendingIncomingQuery;
      pendingIncomingQuery = '';
      requestAnalyze(inputEl.value, true);
    } else {
      requestAnalyze(inputEl.value, Boolean(initialQuery));
    }
  } else if (msg.type === 'passage' || msg.type === 'analyzed') {
    if (msg.type === 'analyzed' && msg.id === pendingExampleReqId) {
      pendingExampleReqId = -1;
      currentExampleSentence = msg.sentence;
      exampleInspector.setSentence(msg.sentence, msg.breakdowns);
      if (!exampleDialog.open) exampleDialog.showModal();
      return;
    }
    analyzeBtn.disabled = false;
    if (msg.type === 'passage') {
      sentences = msg.sentences;
      activeSentenceIdx = msg.activeIndex;
    } else {
      activeSentenceIdx = msg.activeIndex ?? activeSentenceIdx;
    }
    statusEl.textContent = `Analyzed in ${msg.elapsedMs} ms`;
    activeSentenceText = msg.sentence;
    translationCard.open = false;
    renderSentences();
    inspector.setSentence(msg.sentence, msg.breakdowns);
    renderTranslationBox();
  } else if (msg.type === 'detail') {
    const resolve = pendingDetails.get(msg.id);
    if (resolve) {
      pendingDetails.delete(msg.id);
      resolve(msg.detail);
    }
  } else if (msg.type === 'hanja') {
    const resolve = pendingHanja.get(msg.id);
    if (resolve) {
      pendingHanja.delete(msg.id);
      resolve(msg.entries);
    }
  } else if (msg.type === 'error') {
    const resolveDetail = pendingDetails.get(msg.id);
    if (resolveDetail) {
      pendingDetails.delete(msg.id);
      resolveDetail(null);
    }
    const resolveHanja = pendingHanja.get(msg.id);
    if (resolveHanja) {
      pendingHanja.delete(msg.id);
      resolveHanja([]);
    }
    analyzeBtn.disabled = !ready;
    showError(msg.message);
  }
};

analyzeBtn.onclick = () => requestAnalyze(inputEl.value);
clearBtn.onclick = () => {
  inputEl.value = '';
  inputEl.focus();
  requestAnalyze('');
};
inputEl.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    e.preventDefault();
    requestAnalyze(inputEl.value);
  }
});

// Close examples menu when clicking outside.
document.addEventListener('click', (e) => {
  if (examplesMenu.open && !examplesMenu.contains(e.target as Node)) {
    examplesMenu.open = false;
  }
});

// Arrow keys step through words, sentences, and entries when not focused in the textarea.
document.addEventListener('keydown', (e) => {
  if (
    document.activeElement === inputEl ||
    historyDialog.open ||
    settingsDialog.open ||
    helpDialog.open
  ) {
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (exampleDialog.open) {
    if (e.key === 'ArrowRight' && !e.shiftKey) {
      exampleInspector.stepWord(1);
    } else if (e.key === 'ArrowLeft' && !e.shiftKey) {
      exampleInspector.stepWord(-1);
    } else if (e.key === 'ArrowDown' && e.shiftKey) {
      if (exampleInspector.stepEntry(1)) e.preventDefault();
    } else if (e.key === 'ArrowUp' && e.shiftKey) {
      if (exampleInspector.stepEntry(-1)) e.preventDefault();
    }
    return;
  }
  if (e.key === 'ArrowRight' && !e.shiftKey) {
    inspector.stepWord(1);
  } else if (e.key === 'ArrowLeft' && !e.shiftKey) {
    inspector.stepWord(-1);
  } else if (e.key === 'ArrowDown') {
    if (e.shiftKey) {
      if (inspector.stepEntry(1)) e.preventDefault();
    } else if (sentences.length > 1) {
      e.preventDefault();
      selectSentence(activeSentenceIdx + 1);
    }
  } else if (e.key === 'ArrowUp') {
    if (e.shiftKey) {
      if (inspector.stepEntry(-1)) e.preventDefault();
    } else if (sentences.length > 1) {
      e.preventDefault();
      selectSentence(activeSentenceIdx - 1);
    }
  } else if (e.key === 'Enter' && !e.shiftKey) {
    const target = e.target as HTMLElement | null;
    if (
      target?.closest('button:not(.hl-span), a, summary, [role="button"], input, textarea, select')
    ) {
      return;
    }
    if (inspector.stepEntry(1)) e.preventDefault();
  } else if (e.key === 'Escape') {
    inspector.closeDetail();
  }
});

langToggle.querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => {
    lang = (btn as HTMLButtonElement).dataset.lang === 'fr' ? 'fr' : 'en';
    langToggle.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
    inspector.setLang(lang);
    exampleInspector.setLang(lang);
    renderTranslationBox();
    requestAnalyze(inputEl.value, false);
  });
});

historyBtn.onclick = () => {
  setHistoryStatus(null);
  renderHistory();
  historyDialog.showModal();
};
historyCloseBtn.onclick = () => historyDialog.close();
historyDialog.addEventListener('click', (e) => {
  if (e.target === historyDialog) historyDialog.close();
});
historyStarredBtn.onclick = () => {
  historyStarredOnly = !historyStarredOnly;
  renderHistory();
};
historyExportBtn.onclick = () => {
  const blob = new Blob([JSON.stringify(historyItems, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'josa-history.json';
  a.click();
  URL.revokeObjectURL(url);
  setHistoryStatus(`Exported ${historyItems.length} entries`);
};
historyImportBtn.onclick = () => {
  historyImportInput.value = '';
  historyImportInput.click();
};
historyImportInput.onchange = async () => {
  const file = historyImportInput.files?.[0];
  if (!file) return;
  try {
    const incoming = parseHistoryJson(await file.text());
    saveHistory(mergeHistoryLists(historyItems, incoming));
    setHistoryStatus(`Imported ${incoming.length} entries`);
    renderHistory();
  } catch (err) {
    setHistoryStatus(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
  }
};
historyClearBtn.onclick = () => {
  if (!window.confirm('Clear unstarred history? Starred sentences will be kept.')) return;
  saveHistory(historyItems.filter((h) => h.starred));
  setHistoryStatus('Cleared unstarred entries');
  renderHistory();
};

settingsBtn.onclick = () => settingsDialog.showModal();
settingsCloseBtn.onclick = () => settingsDialog.close();
settingsDialog.addEventListener('click', (e) => {
  if (e.target === settingsDialog) settingsDialog.close();
});

helpBtn.onclick = () => helpDialog.showModal();
helpCloseBtn.onclick = () => helpDialog.close();
helpDialog.addEventListener('click', (e) => {
  if (e.target === helpDialog) helpDialog.close();
});

exampleBackBtn.onclick = () => {
  const prev = exampleStack.pop();
  if (!prev) return;
  exampleBackBtn.classList.toggle('hidden', exampleStack.length === 0);
  pendingExampleReqId = ++reqId;
  worker.postMessage({
    type: 'analyze',
    id: pendingExampleReqId,
    sentence: prev,
    activeIndex: 0,
    lang,
  });
};
exampleCloseBtn.onclick = () => exampleDialog.close();
exampleDialog.addEventListener('click', (e) => {
  if (e.target === exampleDialog) exampleDialog.close();
});
exampleDialog.addEventListener('close', () => {
  currentExampleSentence = '';
  exampleStack = [];
  exampleBackBtn.classList.add('hidden');
  exampleInspector.clear();
});

interface DesktopSettings {
  schemaVersion: number;
  voiceId: string;
  checkUpdatesOnStartup: boolean;
  lastUpdateCheckMs: number;
  skippedVersion: string;
}

interface DesktopCapabilities {
  desktop?: boolean;
  appVersion?: string;
  nativeTts?: boolean;
  ttsVoices?: { id: string; label: string }[];
  translatorCached?: boolean;
  enKoTranslatorCached?: boolean;
  kiwiUrl?: string | null;
  settings?: DesktopSettings;
  settingsExists?: boolean;
  history?: unknown[];
  historyExists?: boolean;
  pendingQuery?: string;
}

interface UpdateCheckResponse {
  currentVersion: string;
  latestVersion?: string | null;
  updateAvailable: boolean;
  releaseUrl?: string | null;
  checked: boolean;
  error?: string;
}

const VOICE_KEY = 'josa-tts-voice';

function patchDesktopSettings(patch: Partial<DesktopSettings>) {
  fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  }).catch(() => {});
}

function setupNativeTts(
  voices: { id: string; label: string }[],
  savedVoiceId?: string,
  settingsExists?: boolean,
) {
  let saved = savedVoiceId || '';
  if (!saved) {
    try {
      saved = localStorage.getItem(VOICE_KEY) || '';
    } catch {
      // Ignore storage errors.
    }
    if (saved && !settingsExists) {
      patchDesktopSettings({ voiceId: saved });
    }
  }
  selectedVoiceId = voices.some((v) => v.id === saved) ? saved : (voices[0]?.id ?? '');
  setCustomSpeaker((text, slow) => {
    fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, slow, voice: selectedVoiceId || undefined }),
    }).catch(() => {});
    return true;
  });
  if (voices.length > 0) {
    voiceSelect.replaceChildren();
    for (const v of voices) {
      const opt = document.createElement('option');
      opt.value = v.id;
      opt.textContent = v.label;
      if (v.id === selectedVoiceId) opt.selected = true;
      voiceSelect.appendChild(opt);
    }
    voiceSelect.onchange = () => {
      selectedVoiceId = voiceSelect.value;
      try {
        localStorage.setItem(VOICE_KEY, selectedVoiceId);
      } catch {
        // Ignore storage errors.
      }
      if (desktopMode) patchDesktopSettings({ voiceId: selectedVoiceId });
    };
    voiceTestBtn.onclick = () => {
      speakKorean('안녕하세요. 한국어 발음 테스트입니다.', false);
    };
    voicePickerSection.classList.remove('hidden');
  }
}

function setupDesktopUpdates(caps: DesktopCapabilities) {
  const settings = caps.settings;
  let skippedVersion = settings?.skippedVersion || '';
  let latestBannerVersion = '';

  updateCurrentVersion.textContent = caps.appVersion ? `Installed: v${caps.appVersion}` : '';
  updateAutoCheck.checked = Boolean(settings?.checkUpdatesOnStartup);

  updateAutoCheck.onchange = () => {
    patchDesktopSettings({ checkUpdatesOnStartup: updateAutoCheck.checked });
  };

  updatePillDismiss.onclick = () => {
    if (latestBannerVersion) {
      skippedVersion = latestBannerVersion;
      patchDesktopSettings({ skippedVersion });
    }
    updatePill.classList.add('hidden');
  };

  const renderUpdateStatus = (res: UpdateCheckResponse, manual: boolean) => {
    if (res.error) {
      if (manual) {
        updateStatus.textContent = res.error;
        updateStatus.classList.remove('hidden');
      }
      return;
    }
    if (res.updateAvailable && res.latestVersion && res.releaseUrl) {
      latestBannerVersion = res.latestVersion;
      updateStatus.replaceChildren(
        document.createTextNode(`Josa v${res.latestVersion} is available — `),
      );
      const link = el('a', '', 'View release ↗');
      link.href = res.releaseUrl;
      link.target = '_blank';
      link.rel = 'noopener';
      updateStatus.appendChild(link);
      updateStatus.classList.remove('hidden');

      if (manual || res.latestVersion !== skippedVersion) {
        updatePillLink.textContent = `Update v${res.latestVersion} ↗`;
        updatePillLink.href = res.releaseUrl;
        updatePill.classList.remove('hidden');
      }
    } else if (manual && res.checked) {
      updateStatus.textContent = `Up to date (v${res.currentVersion}).`;
      updateStatus.classList.remove('hidden');
    }
  };

  const runCheck = async (force: boolean) => {
    if (force) {
      updateCheckBtn.disabled = true;
      updateStatus.textContent = 'Checking GitHub Releases…';
      updateStatus.classList.remove('hidden');
    }
    try {
      const resp = await fetch('/api/update-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force }),
      });
      const data = (await resp.json()) as UpdateCheckResponse;
      renderUpdateStatus(data, force);
    } catch (err) {
      if (force) {
        updateStatus.textContent =
          err instanceof Error ? err.message : 'Update check failed.';
        updateStatus.classList.remove('hidden');
      }
    } finally {
      if (force) updateCheckBtn.disabled = false;
    }
  };

  updateCheckBtn.onclick = () => {
    void runCheck(true);
  };

  if (settings?.checkUpdatesOnStartup) {
    void runCheck(false);
  }
}

(window as unknown as { __josaOpenQuery?: (text: string) => void }).__josaOpenQuery = (
  text: string,
) => {
  const clean = text.trim();
  if (!clean) return;
  if (historyDialog.open) historyDialog.close();
  if (settingsDialog.open) settingsDialog.close();
  if (helpDialog.open) helpDialog.close();
  if (exampleDialog.open) exampleDialog.close();
  inputEl.value = clean;
  if (ready) {
    requestAnalyze(clean, true);
  } else {
    pendingIncomingQuery = clean;
  }
};

renderSamples();
const baseUrl = new URL('./', window.location.href).href;

async function boot() {
  let caps: DesktopCapabilities | null = null;
  try {
    const resp = await fetch('/api/capabilities');
    if (resp.ok && resp.headers.get('content-type')?.includes('application/json')) {
      caps = (await resp.json()) as DesktopCapabilities;
    }
  } catch {
    // Normal web mode (no local desktop server).
  }

  if (caps?.desktop) {
    desktopMode = true;
    settingsBtn.classList.remove('hidden');
    document.querySelectorAll('.web-only').forEach((n) => n.classList.add('hidden'));
    document.querySelectorAll('.desktop-only').forEach((n) => n.classList.remove('hidden'));
    if (caps.historyExists && Array.isArray(caps.history)) {
      const fromDisk = parseHistoryJson(JSON.stringify(caps.history));
      const merged = mergeHistoryLists(fromDisk, historyItems);
      historyItems = merged;
      if (merged.length !== fromDisk.length) saveHistory(merged);
    } else if (historyItems.length > 0) {
      saveHistory(historyItems);
    }
    if (caps.nativeTts) {
      setupNativeTts(caps.ttsVoices ?? [], caps.settings?.voiceId, caps.settingsExists);
    }
    setupDesktopUpdates(caps);
    if (caps.pendingQuery && !initialQuery) {
      inputEl.value = caps.pendingQuery;
      pendingIncomingQuery = caps.pendingQuery;
    }
    translatorCached = Boolean(caps.translatorCached);
    enKoCached = Boolean(caps.enKoTranslatorCached);
    const kiwiUrl = caps.kiwiUrl || undefined;
    if (kiwiUrl) {
      // Keep shared josa-kiwid alive while this window stays open; it auto-exits after idle once all apps close.
      window.setInterval(() => {
        fetch(`${kiwiUrl}/health`).catch(() => {});
      }, 10 * 60_000);
    }
    worker.postMessage({ type: 'init', baseUrl, cache: false, kiwiUrl });
    renderTranslationBox();
    renderEnKoBar();
    return;
  }

  worker.postMessage({ type: 'init', baseUrl });
  isTranslatorCached('ko-en').then((hit) => {
    translatorCached = hit;
    if (translationCard.open && hit && !translatorReady && !translatorLoading) {
      startTranslatorWorker();
    } else {
      renderTranslationBox();
    }
  });
  isTranslatorCached('en-ko').then((hit) => {
    enKoCached = hit;
    renderEnKoBar();
  });

  const isDev = (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV;
  if ('serviceWorker' in navigator && !isDev) {
    navigator.serviceWorker.register(new URL('sw.js', baseUrl)).catch(() => {});
  }
  navigator.storage?.persist?.().catch(() => {});
}

void boot();
