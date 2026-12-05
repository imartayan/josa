interface Piece {
  form: string;
  tag: string;
  start: number;
  length: number;
  role: string;
  entryId: number;
  term: string;
  posLabel: string;
  level: number;
  levelStars: string;
  meaning: string;
  isGrammar: boolean;
}

interface WordGroup {
  surface: string;
  wordPosition: number;
  pieces: Piece[];
}

interface MatchedPattern {
  entryId: number;
  term: string;
  meaning: string;
  pieceKeys: string[];
}

interface Breakdown {
  words: WordGroup[];
  patterns: MatchedPattern[];
}

interface Sense {
  eg?: string;
  ed?: string;
  fg?: string;
  fd?: string;
  ko?: string;
  p?: string[];
  ex?: string[];
}

interface EntryDetail {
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

interface HistoryItem {
  text: string;
  date: string;
  starred: boolean;
}

const HISTORY_KEY = 'josa-history';

const SAMPLES = [
  '친구한테 김치찌개를 만들어 줬는데 너무 맛있었어요.',
  '한국어를 열심히 공부하고 있어요.',
  '주말에 친구를 만났어요. 같이 김치찌개를 먹었는데 정말 맛있었어요. 다음 주에도 또 만나고 싶어요.',
];

const normKey = (s: string) => s.replace(/\s+/g, '');
const SAMPLE_KEYS = new Set(SAMPLES.map(normKey));

const ROLE_LABELS: [string, string][] = [
  ['noun', 'Noun'],
  ['verb', 'Verb'],
  ['adjective', 'Adjective'],
  ['modifier', 'Adverb / Det'],
  ['particle', 'Particle'],
  ['ending', 'Ending'],
  ['affix', 'Affix'],
];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const statusEl = $('status');
const progressWrap = $('progress-wrap');
const progressFill = $('progress-fill');
const progressText = $('progress-text');
const inputEl = $<HTMLTextAreaElement>('sentence-input');
const analyzeBtn = $<HTMLButtonElement>('analyze-btn');
const clearBtn = $<HTMLButtonElement>('clear-btn');
const examplesMenu = $<HTMLDetailsElement>('examples-menu');
const samplesEl = $('samples');
const errorBox = $('error-box');
const sentencesCard = $('sentences-card');
const splitBar = $('split-bar');
const highlightedCard = $('highlighted-card');
const papagoBar = $<HTMLAnchorElement>('papago-bar');
const wordPane = $('word-pane');
const detailPane = $('detail-pane');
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
const helpBtn = $<HTMLButtonElement>('help-btn');
const helpDialog = $<HTMLDialogElement>('help-dialog');
const helpCloseBtn = $<HTMLButtonElement>('help-close-btn');

const initialQuery = new URLSearchParams(window.location.search).get('q')?.trim() || '';
if (initialQuery) inputEl.value = initialQuery;

let ready = false;
let lang: 'en' | 'fr' = 'en';
let reqId = 0;
let sentences: string[] = [];
let activeSentenceIdx = 0;
let currentSentence = '';
let breakdowns: Breakdown[] = [];
let selectedSplit = 0;
let selectedWordIdx = -1;
let focusedPieceIdx = -1;
let activeDetailEntryId = -1;
let historyItems: HistoryItem[] = loadHistory();
let historyStarredOnly = false;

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

// Firefox on macOS uses Apple's deprecated NSSpeechSynthesizer bridge, which emits
// loud audio clicks and truncates Korean utterances; disable Web TTS there.
const isFirefoxMac =
  typeof navigator !== 'undefined' &&
  /Firefox\//.test(navigator.userAgent) &&
  /Mac OS X|Macintosh/.test(navigator.userAgent);
const hasTts = typeof window !== 'undefined' && 'speechSynthesis' in window && !isFirefoxMac;
let cachedVoices: SpeechSynthesisVoice[] = [];
let activeUtterance: SpeechSynthesisUtterance | null = null;
let speakTimer: number | null = null;

if (hasTts) {
  const loadVoices = () => {
    cachedVoices = window.speechSynthesis.getVoices();
  };
  loadVoices();
  window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
}

function findKoreanVoice(): SpeechSynthesisVoice | null {
  const voices = cachedVoices.length ? cachedVoices : window.speechSynthesis.getVoices();
  const ko = voices.filter((v) => v.lang.toLowerCase().startsWith('ko'));
  if (ko.length === 0) return null;
  return (
    ko.find((v) => /premium/i.test(v.name)) ??
    ko.find((v) => /enhanced/i.test(v.name)) ??
    ko.find((v) => /natural|google/i.test(v.name)) ??
    ko.find((v) => /yuna|sora|heami/i.test(v.name)) ??
    ko.find((v) => v.localService) ??
    ko[0]
  );
}

function speakKorean(text: string, slow = false) {
  if (!hasTts) return;
  const clean = text.trim().replace(/^-+|-+$/g, '');
  if (!clean) return;
  const koVoice = findKoreanVoice();
  if (!koVoice) {
    showError('No Korean TTS voice available in this browser.');
    return;
  }
  showError(null);
  if (speakTimer !== null) {
    window.clearTimeout(speakTimer);
    speakTimer = null;
  }
  const start = () => {
    const utter = new SpeechSynthesisUtterance(clean);
    utter.voice = koVoice;
    utter.lang = koVoice.lang || 'ko-KR';
    utter.rate = slow ? 0.72 : 1.0;
    utter.onend = () => {
      if (activeUtterance === utter) activeUtterance = null;
    };
    utter.onerror = () => {
      if (activeUtterance === utter) activeUtterance = null;
    };
    activeUtterance = utter;
    window.speechSynthesis.speak(utter);
  };
  if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
    window.speechSynthesis.cancel();
    speakTimer = window.setTimeout(() => {
      speakTimer = null;
      start();
    }, 60);
  } else {
    start();
  }
}

function makeSpeakBtn(title: string, onClick: () => void, label?: string): HTMLButtonElement {
  const btn = el('button', label ? 'speak-btn speak-label' : 'speak-btn');
  btn.type = 'button';
  btn.title = title;
  btn.setAttribute('aria-label', title);
  if (label) {
    btn.textContent = label;
  } else {
    btn.innerHTML =
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
      '<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05A4.47 4.47 0 0 0 16.5 12zM14 3.23v2.06A7 7 0 0 1 19 12a7 7 0 0 1-5 6.71v2.06A9 9 0 0 0 21 12a9 9 0 0 0-7-8.77z"/>' +
      '</svg>';
  }
  btn.onclick = onClick;
  return btn;
}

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

function showError(msg: string | null) {
  if (!msg) {
    errorBox.classList.add('hidden');
    errorBox.textContent = '';
  } else {
    errorBox.classList.remove('hidden');
    errorBox.textContent = msg;
  }
}

function requestAnalyze(text: string, shouldRecord = true) {
  const trimmed = text.trim();
  showError(null);
  if (!trimmed) {
    sentences = [];
    activeSentenceIdx = 0;
    currentSentence = '';
    breakdowns = [];
    selectedWordIdx = -1;
    focusedPieceIdx = -1;
    closeDetail();
    renderSentences();
    renderSplitBar();
    renderHighlightedSentence();
    renderWordPane();
    return;
  }
  if (!ready) return;
  if (shouldRecord) recordHistory(trimmed);
  analyzeBtn.disabled = true;
  worker.postMessage({ type: 'passage', id: ++reqId, text: trimmed, lang });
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

function selectWord(wordIdx: number, pieceIdx = -1) {
  const words = breakdowns[selectedSplit]?.words ?? [];
  if (wordIdx < 0 || wordIdx >= words.length) return;
  selectedWordIdx = wordIdx;
  focusedPieceIdx = pieceIdx;
  closeDetail();
  updateWordHighlight();
  renderWordPane();
}

function openDictDetail(entryId: number, pieceIdx = -1) {
  if (entryId < 0) return;
  focusedPieceIdx = pieceIdx;
  activeDetailEntryId = entryId;
  renderWordPane();
  worker.postMessage({ type: 'detail', id: ++reqId, entryId });
}

function closeDetail() {
  activeDetailEntryId = -1;
  detailPane.classList.add('hidden');
  detailPane.replaceChildren();
}

function updateWordHighlight() {
  highlightedCard.querySelectorAll('.hl-word').forEach((node) => {
    const idx = Number(node.getAttribute('data-word-idx'));
    node.classList.toggle('is-selected', idx === selectedWordIdx);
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

function renderSplitBar() {
  if (breakdowns.length <= 1) {
    splitBar.classList.add('hidden');
    splitBar.replaceChildren();
    return;
  }
  splitBar.classList.remove('hidden');
  splitBar.replaceChildren(el('span', 'split-label', 'Split:'));
  breakdowns.forEach((_, idx) => {
    const btn = el(
      'button',
      idx === selectedSplit ? 'chip active' : 'chip',
      idx === 0 ? 'Primary' : `Alt ${idx}`,
    );
    btn.type = 'button';
    btn.onclick = () => {
      selectedSplit = idx;
      selectedWordIdx = breakdowns[idx]?.words.length ? 0 : -1;
      focusedPieceIdx = -1;
      closeDetail();
      renderSplitBar();
      renderHighlightedSentence();
      renderWordPane();
    };
    splitBar.appendChild(btn);
  });
}

function renderHighlightedSentence() {
  const groups = breakdowns[selectedSplit]?.words ?? [];
  if (!currentSentence || groups.length === 0) {
    highlightedCard.classList.add('hidden');
    highlightedCard.replaceChildren();
    papagoBar.classList.add('hidden');
    return;
  }

  // Collect pieces with non-empty spans, tracking their word group & piece index.
  const indexed: {
    piece: Piece;
    wordIdx: number;
    pieceIdx: number;
    start: number;
    end: number;
  }[] = [];
  groups.forEach((g, wordIdx) => {
    g.pieces.forEach((piece, pieceIdx) => {
      const start = Math.max(0, Math.min(currentSentence.length, piece.start));
      const end = Math.max(start, Math.min(currentSentence.length, piece.start + piece.length));
      if (end > start) {
        indexed.push({ piece, wordIdx, pieceIdx, start, end });
      }
    });
  });
  indexed.sort((a, b) => a.start - b.start || b.end - a.end);

  // Merge fused syllables (e.g. 줬 = 주 + 었) into one segment.
  interface Segment {
    start: number;
    end: number;
    wordIdx: number;
    items: typeof indexed;
  }
  const segments: Segment[] = [];
  for (const item of indexed) {
    const prev = segments[segments.length - 1];
    if (prev && item.start < prev.end) {
      prev.end = Math.max(prev.end, item.end);
      prev.items.push(item);
    } else {
      segments.push({ start: item.start, end: item.end, wordIdx: item.wordIdx, items: [item] });
    }
  }

  const sentenceLine = el('div', 'highlighted-sentence');
  let wordWrap: HTMLSpanElement | null = null;
  let currentWrapWordIdx = -1;

  const flushWord = () => {
    if (wordWrap && wordWrap.childNodes.length > 0) {
      sentenceLine.appendChild(wordWrap);
    }
    wordWrap = null;
    currentWrapWordIdx = -1;
  };

  const ensureWordWrap = (wordIdx: number) => {
    if (!wordWrap || (wordIdx >= 0 && currentWrapWordIdx >= 0 && currentWrapWordIdx !== wordIdx)) {
      flushWord();
      wordWrap = el('span', 'hl-word');
      if (wordIdx >= 0) {
        wordWrap.setAttribute('data-word-idx', String(wordIdx));
        if (wordIdx === selectedWordIdx) wordWrap.classList.add('is-selected');
        currentWrapWordIdx = wordIdx;
      }
    } else if (wordIdx >= 0 && currentWrapWordIdx < 0) {
      wordWrap.setAttribute('data-word-idx', String(wordIdx));
      if (wordIdx === selectedWordIdx) wordWrap.classList.add('is-selected');
      currentWrapWordIdx = wordIdx;
    }
    return wordWrap;
  };

  const appendPlain = (txt: string) => {
    const parts = txt.split(/(\s+)/);
    for (const part of parts) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        flushWord();
      } else {
        const target = wordWrap ?? sentenceLine;
        target.appendChild(el('span', 'hl-punct', part));
      }
    }
  };

  let cursor = 0;
  for (const seg of segments) {
    if (seg.start > cursor) {
      appendPlain(currentSentence.slice(cursor, seg.start));
    }
    const wrap = ensureWordWrap(seg.wordIdx);
    const text = currentSentence.slice(seg.start, seg.end);
    const primary = seg.items[0];
    const second = seg.items[seg.items.length - 1];
    const isFused = seg.items.length > 1 && second.piece.role !== primary.piece.role;

    const btn = el('button', `hl-span role-${primary.piece.role}`, text);
    btn.type = 'button';

    if (isFused) {
      btn.style.setProperty(
        '--ul-bg',
        `repeating-linear-gradient(125deg, var(--ul-${primary.piece.role}) 0 3.5px, var(--ul-${second.piece.role}) 3.5px 7px)`,
      );
    } else {
      btn.style.setProperty('--ul-bg', `var(--ul-${primary.piece.role})`);
    }

    btn.title = seg.items
      .map((it) => `${it.piece.term}${it.piece.meaning ? ` — ${it.piece.meaning}` : ''}`)
      .join(' + ');
    btn.onclick = () => selectWord(seg.wordIdx, primary.pieceIdx);
    wrap.appendChild(btn);
    cursor = seg.end;
  }
  if (cursor < currentSentence.length) {
    appendPlain(currentSentence.slice(cursor));
  }
  flushWord();

  const presentRoles = new Set(groups.flatMap((g) => g.pieces.map((p) => p.role)));
  const legendBar = el('div', 'hl-legend-bar');
  const legend = el('div', 'hl-legend');
  for (const [role, label] of ROLE_LABELS) {
    if (!presentRoles.has(role)) continue;
    legend.appendChild(el('span', `legend-pill role-${role}`, label));
  }
  legendBar.appendChild(legend);
  if (hasTts) {
    const ttsControls = el('div', 'tts-controls');
    const sent = currentSentence;
    ttsControls.append(
      makeSpeakBtn('Listen', () => speakKorean(sent, false)),
      makeSpeakBtn('Listen slowly', () => speakKorean(sent, true), '0.7×'),
    );
    legendBar.appendChild(ttsControls);
  }

  const hint = el(
    'div',
    'hl-hint',
    'Click any word above to inspect its breakdown (←/→ words, ↑/↓ entries, Shift+←/→ sentences).',
  );

  highlightedCard.classList.remove('hidden');
  highlightedCard.replaceChildren(sentenceLine, legendBar, hint);

  papagoBar.href = `https://papago.naver.com/?sk=ko&tk=${lang}&st=${encodeURIComponent(currentSentence)}`;
  papagoBar.textContent = `Translate sentence in Papago (KO → ${lang.toUpperCase()}) ↗`;
  papagoBar.classList.remove('hidden');
}

function patternsForWord(wordPosition: number): MatchedPattern[] {
  const patterns = breakdowns[selectedSplit]?.patterns ?? [];
  const prefix = `${wordPosition}:`;
  return patterns.filter((pat) => pat.pieceKeys.some((k) => k.startsWith(prefix)));
}

function renderWordPane() {
  const words = breakdowns[selectedSplit]?.words ?? [];
  const group = words[selectedWordIdx];
  if (!group) {
    wordPane.replaceChildren(
      el('div', 'detail-empty', 'Click any word in the sentence to see its breakdown.'),
    );
    return;
  }

  const card = el('div', 'card word-inspector');

  // Header: compact colored morpheme strip (no duplicate raw word) + word nav
  const head = el('div', 'word-inspector-head');
  const headLeft = el('div', 'word-head-left');
  const strip = el('div', 'mini-strip');
  group.pieces.forEach((p, idx) => {
    const seg = el('button', `mini-seg role-${p.role}`, p.form);
    seg.type = 'button';
    if (idx === focusedPieceIdx) seg.classList.add('is-focused');
    seg.disabled = p.entryId < 0;
    seg.onclick = () => openDictDetail(p.entryId, idx);
    strip.appendChild(seg);
  });
  headLeft.appendChild(strip);
  if (hasTts) {
    headLeft.appendChild(makeSpeakBtn('Pronounce word', () => speakKorean(group.surface)));
  }

  const nav = el('div', 'word-nav');
  nav.appendChild(el('span', 'word-counter', `${selectedWordIdx + 1} / ${words.length}`));
  const prev = el('button', 'chip', '←');
  prev.type = 'button';
  prev.disabled = selectedWordIdx <= 0;
  prev.onclick = () => selectWord(selectedWordIdx - 1);
  const next = el('button', 'chip', '→');
  next.type = 'button';
  next.disabled = selectedWordIdx >= words.length - 1;
  next.onclick = () => selectWord(selectedWordIdx + 1);
  nav.append(prev, next);

  head.append(headLeft, nav);
  card.appendChild(head);

  // Piece breakdown rows — clicking a row opens its KRDict dictionary entry below
  const rows = el('div', 'piece-rows');
  group.pieces.forEach((p, idx) => {
    const isOpen = activeDetailEntryId >= 0 && p.entryId === activeDetailEntryId && idx === focusedPieceIdx;
    const isFocused = idx === focusedPieceIdx && activeDetailEntryId < 0;
    const cls = [
      'piece-row',
      p.entryId >= 0 ? 'clickable' : '',
      isOpen ? 'is-selected' : '',
      isFocused ? 'is-focused' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const row = el('div', cls);
    if (p.entryId >= 0) row.onclick = () => openDictDetail(p.entryId, idx);

    const left = el('div', 'piece-left');
    const termLine = el('div', 'term-line');
    termLine.appendChild(el('span', `term role-text-${p.role}`, p.term));
    if (p.levelStars) {
      termLine.appendChild(el('span', `stars lv-${p.level}`, p.levelStars));
    }
    left.appendChild(termLine);
    left.appendChild(el('div', 'pos-label', p.posLabel));
    row.appendChild(left);

    const meaning = el(
      'div',
      p.entryId >= 0 ? 'meaning' : 'meaning miss',
      p.entryId >= 0 ? p.meaning || '—' : '(not in KRDict)',
    );
    row.appendChild(meaning);

    if (p.entryId >= 0) {
      row.appendChild(el('span', 'row-arrow', '›'));
    }
    rows.appendChild(row);
  });
  card.appendChild(rows);

  // Contextual cross-word grammar patterns touching this word
  const matchingPatterns = patternsForWord(group.wordPosition);
  if (matchingPatterns.length > 0) {
    const patSection = el('div', 'inline-patterns');
    patSection.appendChild(el('div', 'section-label', 'Grammar pattern'));
    for (const pat of matchingPatterns) {
      const isOpen = activeDetailEntryId === pat.entryId;
      const row = el('button', isOpen ? 'pattern-row is-selected' : 'pattern-row');
      row.type = 'button';
      row.appendChild(el('span', 'pattern-term', pat.term));
      row.appendChild(el('span', 'pattern-meaning', pat.meaning));
      row.appendChild(el('span', 'row-arrow', '›'));
      row.onclick = () => openDictDetail(pat.entryId, -1);
      patSection.appendChild(row);
    }
    card.appendChild(patSection);
  }

  card.appendChild(el('div', 'inspector-tip', 'Click any row above for the full KRDict entry.'));
  wordPane.replaceChildren(card);
}

function renderDetail(detail: EntryDetail | null) {
  if (!detail) {
    closeDetail();
    return;
  }
  detailPane.classList.remove('hidden');
  const wrap = el('div', 'card detail-card');

  const topRow = el('div', 'detail-top');
  const titleRow = el('div', 'detail-title');
  titleRow.appendChild(el('h3', '', detail.term + (detail.homonym > 0 ? ` ${detail.homonym}` : '')));
  if (hasTts) {
    titleRow.appendChild(makeSpeakBtn('Pronounce entry', () => speakKorean(detail.term)));
  }
  if (detail.origin) titleRow.appendChild(el('span', 'hanja', detail.origin));
  if (detail.level > 0) {
    const stars = ['', '★', '★★', '★★★'][detail.level] || '';
    titleRow.appendChild(el('span', `badge lv-bg-${detail.level}`, stars));
  }
  const closeBtn = el('button', 'close-btn', '✕');
  closeBtn.type = 'button';
  closeBtn.title = 'Close dictionary entry';
  closeBtn.onclick = () => {
    closeDetail();
    renderWordPane();
  };
  topRow.append(titleRow, closeBtn);
  wrap.appendChild(topRow);

  const subParts: string[] = [];
  if (detail.pos && detail.pos !== '품사 없음') subParts.push(detail.pos);
  else if (detail.unit && detail.unit !== '단어') subParts.push(detail.unit);
  if (detail.pron) subParts.push(`[${detail.pron}]`);
  if (subParts.length) wrap.appendChild(el('div', 'detail-sub', subParts.join(' · ')));
  if (detail.forms) wrap.appendChild(el('div', 'detail-forms', `Forms: ${detail.forms}`));

  if (detail.conjugations && detail.conjugations.length > 0) {
    const details = el('details', 'conj-box');
    details.open = true;
    details.appendChild(el('summary', '', 'Conjugation'));
    const table = el('table', 'conj-table');
    for (const [label, form] of detail.conjugations) {
      const tr = el('tr');
      tr.appendChild(el('td', 'conj-label', label));
      tr.appendChild(el('td', 'conj-form', form));
      table.appendChild(tr);
    }
    details.appendChild(table);
    wrap.appendChild(details);
  }

  const isGrammar =
    ['조사', '어미', '보조 동사', '보조 형용사', '접사'].includes(detail.pos) ||
    detail.unit === '문법‧표현';

  const sensesWrap = el('div', 'senses');
  detail.senses.forEach((s, idx) => {
    const block = el('div', 'sense');
    const num = detail.senses.length > 1 ? `${idx + 1}. ` : '';
    const gloss = (lang === 'fr' ? s.fg : s.eg) || s.eg || '';
    const defn = (lang === 'fr' ? s.fd : s.ed) || s.ed || '';

    if (gloss && !isGrammar) {
      block.appendChild(el('div', 'sense-gloss', `${num}${gloss}`));
    }
    if (defn) {
      block.appendChild(el('div', 'sense-defn', isGrammar || !gloss ? `${num}${defn}` : defn));
    }
    if (s.ko) block.appendChild(el('div', 'sense-ko', s.ko));
    if (s.p && s.p.length) block.appendChild(el('div', 'sense-pat', s.p.join(' · ')));
    if (s.ex && s.ex.length) {
      const ul = el('ul', 'sense-ex');
      for (const ex of s.ex) {
        const li = el('li');
        const exBtn = el('button', 'ex-link', ex);
        exBtn.type = 'button';
        exBtn.title = 'Click to break down this example';
        exBtn.onclick = () => {
          const first = ex.split(' / ')[0];
          inputEl.value = first;
          requestAnalyze(first, false);
        };
        li.appendChild(exBtn);
        ul.appendChild(li);
      }
      block.appendChild(ul);
    }
    sensesWrap.appendChild(block);
  });
  wrap.appendChild(sensesWrap);

  wrap.appendChild(
    el('div', 'detail-footer', 'Source: 한국어기초사전 (National Institute of Korean Language), CC BY-SA 2.0 KR'),
  );
  detailPane.replaceChildren(wrap);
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
    requestAnalyze(inputEl.value, Boolean(initialQuery));
  } else if (msg.type === 'passage' || msg.type === 'analyzed') {
    analyzeBtn.disabled = false;
    if (msg.type === 'passage') {
      sentences = msg.sentences;
      activeSentenceIdx = msg.activeIndex;
    } else {
      activeSentenceIdx = msg.activeIndex ?? activeSentenceIdx;
    }
    currentSentence = msg.sentence;
    breakdowns = msg.breakdowns;
    selectedSplit = 0;
    selectedWordIdx = breakdowns[0]?.words.length ? 0 : -1;
    focusedPieceIdx = -1;
    closeDetail();
    statusEl.textContent = `Analyzed in ${msg.elapsedMs} ms`;
    renderSentences();
    renderSplitBar();
    renderHighlightedSentence();
    renderWordPane();
  } else if (msg.type === 'detail') {
    renderDetail(msg.detail);
  } else if (msg.type === 'error') {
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

function stepEntryInWord(delta: 1 | -1): boolean {
  const group = breakdowns[selectedSplit]?.words[selectedWordIdx];
  if (!group) return false;
  const entries: { entryId: number; pieceIdx: number }[] = [];
  group.pieces.forEach((p, idx) => {
    if (p.entryId >= 0) entries.push({ entryId: p.entryId, pieceIdx: idx });
  });
  for (const pat of patternsForWord(group.wordPosition)) {
    entries.push({ entryId: pat.entryId, pieceIdx: -1 });
  }
  if (entries.length === 0) return false;

  let nextIdx: number;
  if (activeDetailEntryId < 0) {
    const focused = entries.findIndex((e) => e.pieceIdx === focusedPieceIdx && focusedPieceIdx >= 0);
    nextIdx = focused >= 0 ? focused : delta > 0 ? 0 : entries.length - 1;
  } else {
    const curIdx = entries.findIndex(
      (e) => e.entryId === activeDetailEntryId && e.pieceIdx === focusedPieceIdx,
    );
    const base = curIdx >= 0 ? curIdx : entries.findIndex((e) => e.entryId === activeDetailEntryId);
    nextIdx = Math.max(0, Math.min(entries.length - 1, base + delta));
  }
  openDictDetail(entries[nextIdx].entryId, entries[nextIdx].pieceIdx);
  return true;
}

// Arrow keys step through words, entries, and sentences when not focused in the textarea.
document.addEventListener('keydown', (e) => {
  if (document.activeElement === inputEl || historyDialog.open || helpDialog.open) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'ArrowRight') {
    if (e.shiftKey) {
      if (sentences.length > 1) {
        e.preventDefault();
        selectSentence(activeSentenceIdx + 1);
      }
    } else {
      selectWord(selectedWordIdx + 1);
    }
  } else if (e.key === 'ArrowLeft') {
    if (e.shiftKey) {
      if (sentences.length > 1) {
        e.preventDefault();
        selectSentence(activeSentenceIdx - 1);
      }
    } else {
      selectWord(selectedWordIdx - 1);
    }
  } else if (e.key === 'ArrowDown') {
    if (stepEntryInWord(1)) e.preventDefault();
  } else if (e.key === 'ArrowUp') {
    if (stepEntryInWord(-1)) e.preventDefault();
  } else if (e.key === 'Escape' && activeDetailEntryId >= 0) {
    closeDetail();
    renderWordPane();
  }
});

langToggle.querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => {
    lang = (btn as HTMLButtonElement).dataset.lang === 'fr' ? 'fr' : 'en';
    langToggle.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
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

helpBtn.onclick = () => helpDialog.showModal();
helpCloseBtn.onclick = () => helpDialog.close();
helpDialog.addEventListener('click', (e) => {
  if (e.target === helpDialog) helpDialog.close();
});

renderSamples();
const baseUrl = new URL('./', window.location.href).href;
worker.postMessage({ type: 'init', baseUrl });

const isDev = (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV;
if ('serviceWorker' in navigator && !isDev) {
  navigator.serviceWorker.register(new URL('sw.js', baseUrl)).catch(() => {});
}
navigator.storage?.persist?.().catch(() => {});
