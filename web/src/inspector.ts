import type {
  Breakdown,
  DictSummary,
  EntryDetail,
  Lang,
  MatchedPattern,
  Piece,
  PieceAlternate,
  SenseRelation,
  WordGroup,
} from './engine';

export interface InspectorSlots {
  sentence?: HTMLElement;
  inspector?: HTMLElement;
  footer?: HTMLElement;
}

export interface InspectorOptions {
  loadDetail: (entryId: number) => Promise<EntryDetail | null>;
  lang?: Lang;
  autoSelectFirst?: boolean;
  showLegend?: boolean;
  showSplitBar?: boolean;
  showPapago?: boolean;
  showHint?: boolean;
  slots?: InspectorSlots;
  onWordSelect?: (group: WordGroup, pieceIndex: number) => void;
  onSelectEntry?: (entryId: number) => void;
  findByHanja?: (char: string) => Promise<DictSummary[]>;
  onExampleClick?: (sentence: string) => void;
  onTtsError?: (message: string) => void;
  renderPieceAction?: (piece: Piece) => HTMLElement | null;
  renderPatternAction?: (pattern: MatchedPattern) => HTMLElement | null;
}

export interface EntryDetailOptions {
  lang?: Lang;
  onClose?: () => void;
  onBack?: () => void;
  onSelectEntry?: (entryId: number) => void;
  homonyms?: PieceAlternate[];
  onSelectHomonym?: (entryId: number) => void;
  findByHanja?: (char: string) => Promise<DictSummary[]>;
  onExampleClick?: (sentence: string) => void;
  onTtsError?: (message: string) => void;
  headerAction?: HTMLElement | null;
}

export interface SetSentenceOptions {
  highlightTerms?: ReadonlySet<string>;
  translation?: string;
  translationLabel?: string;
}

export interface SentenceInspector {
  setSentence(sentence: string, breakdowns: Breakdown[], opts?: SetSentenceOptions): void;
  setHighlightTerms(terms: ReadonlySet<string> | null): void;
  setLang(lang: Lang): void;
  toggleTranslation(): boolean;
  stepWord(delta: -1 | 1): void;
  stepEntry(delta: -1 | 1): boolean;
  closeDetail(): boolean;
  clear(): void;
  destroy(): void;
}

const ROLE_LABELS: readonly [string, string][] = [
  ['noun', 'Noun'],
  ['verb', 'Verb'],
  ['adjective', 'Adjective'],
  ['modifier', 'Adverb / Det'],
  ['particle', 'Particle'],
  ['ending', 'Ending'],
  ['affix', 'Affix'],
];

// Firefox on macOS uses Apple's deprecated NSSpeechSynthesizer bridge, which emits
// loud audio clicks and truncates Korean utterances; disable Web TTS there.
const isFirefoxMac =
  typeof navigator !== 'undefined' &&
  /Firefox\//.test(navigator.userAgent) &&
  /Mac OS X|Macintosh/.test(navigator.userAgent);

export const hasTts =
  typeof window !== 'undefined' && 'speechSynthesis' in window && !isFirefoxMac;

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

export type SpeakHandler = (text: string, slow: boolean) => boolean;

let customSpeaker: SpeakHandler | null = null;

export function setCustomSpeaker(fn: SpeakHandler | null): void {
  customSpeaker = fn;
}

export function speakKorean(text: string, slow = false): boolean {
  const clean = text.trim().replace(/^-+|-+$/g, '');
  if (!clean) return false;
  if (customSpeaker) return customSpeaker(clean, slow);
  if (!hasTts) return false;
  const koVoice = findKoreanVoice();
  if (!koVoice) return false;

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
  return true;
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

const HANJA_CHAR = /[\u4E00-\u9FFF\uF900-\uFAFF]/;

const RELATION_LABELS: Record<string, [string, string]> = {
  유의어: ['Synonym', 'Synonyme'],
  반대말: ['Antonym', 'Antonyme'],
  반의어: ['Antonym', 'Antonyme'],
  높임말: ['Honorific', 'Honorifique'],
  낮춤말: ['Humble', 'Humble'],
  참고어: ['Related', 'Voir aussi'],
  관련어: ['Related', 'Lié'],
  준말: ['Short form', 'Forme abrégée'],
  본말: ['Full form', 'Forme complète'],
  큰말: ['Strong vowel', 'Voyelle forte'],
  작은말: ['Light vowel', 'Voyelle légère'],
  센말: ['Tense form', 'Forme tendue'],
  여린말: ['Soft form', 'Forme douce'],
};

function relationLabel(type: string, lang: Lang): string {
  const pair = RELATION_LABELS[type];
  if (!pair) return type;
  return lang === 'fr' ? pair[1] : pair[0];
}

function groupRelations(
  relations: SenseRelation[],
  lang: Lang,
): [string, SenseRelation[]][] {
  const groups = new Map<string, SenseRelation[]>();
  for (const rel of relations) {
    const label = relationLabel(rel.type, lang);
    let list = groups.get(label);
    if (!list) {
      list = [];
      groups.set(label, list);
    }
    if (!list.some((r) => r.entryId === rel.entryId)) {
      list.push(rel);
    }
  }
  return Array.from(groups.entries());
}

function cleanGloss(raw: string): string {
  const t = raw.trim();
  return !t || /^\(?\s*no equivalent expression\s*\)?$/i.test(t) ? '' : raw;
}

function summaryShortGloss(item: DictSummary, lang: Lang): string {
  const g = cleanGloss(lang === 'fr' ? item.frGloss : item.enGloss) || cleanGloss(item.enGloss);
  if (g) return g;
  return (lang === 'fr' ? item.frDefn : item.enDefn) || item.enDefn || '';
}

export function renderEntryDetail(
  container: HTMLElement,
  detail: EntryDetail,
  options: EntryDetailOptions = {},
): void {
  const lang: Lang = options.lang ?? 'en';
  if (!container.closest('.josa-inspector')) {
    container.classList.add('josa-inspector');
  }

  const speak = (text: string) => {
    if (!speakKorean(text, false)) {
      options.onTtsError?.('No Korean TTS voice available in this browser.');
    }
  };

  const wrap = el('div', 'ji-card detail-card');

  const topRow = el('div', 'detail-top');
  const titleRow = el('div', 'detail-title');
  if (options.onBack) {
    const backBtn = el('button', 'ji-close-btn detail-back-btn', '←');
    backBtn.type = 'button';
    backBtn.title = 'Back to previous entry';
    backBtn.onclick = options.onBack;
    titleRow.appendChild(backBtn);
  }
  titleRow.appendChild(
    el('h3', '', detail.term + (detail.homonym > 0 ? ` ${detail.homonym}` : '')),
  );
  if (hasTts) {
    titleRow.appendChild(makeSpeakBtn('Pronounce entry', () => speak(detail.term)));
  }

  let hanjaPanel: HTMLDivElement | null = null;
  if (detail.origin) {
    if (options.findByHanja && HANJA_CHAR.test(detail.origin)) {
      const findByHanja = options.findByHanja;
      const hanjaWrap = el('span', 'hanja hanja-group');
      hanjaPanel = el('div', 'hanja-panel ji-hidden');
      let activeChar = '';
      let hanjaSeq = 0;
      const charButtons: HTMLButtonElement[] = [];

      const closeHanja = () => {
        hanjaSeq++;
        activeChar = '';
        charButtons.forEach((b) => b.classList.remove('active'));
        hanjaPanel?.classList.add('ji-hidden');
        hanjaPanel?.replaceChildren();
      };

      const openHanja = (ch: string, btn: HTMLButtonElement) => {
        if (activeChar === ch) {
          closeHanja();
          return;
        }
        activeChar = ch;
        const seq = ++hanjaSeq;
        charButtons.forEach((b) => b.classList.toggle('active', b === btn));
        hanjaPanel?.classList.remove('ji-hidden');
        hanjaPanel?.replaceChildren(el('div', 'hanja-loading', `Loading words with ${ch}…`));
        findByHanja(ch).then(
          (entries) => {
            if (seq !== hanjaSeq || !hanjaPanel) return;
            const others = entries.filter((e) => e.id !== detail.id);
            const head = el('div', 'hanja-head');
            head.appendChild(
              el('span', 'ji-section-label', `Words with ${ch} (${others.length})`),
            );
            const xBtn = el('button', 'ji-close-btn', '✕');
            xBtn.type = 'button';
            xBtn.title = 'Close Hanja family';
            xBtn.onclick = closeHanja;
            head.appendChild(xBtn);

            if (others.length === 0) {
              hanjaPanel.replaceChildren(
                head,
                el('div', 'hanja-empty', `No other KRDict entries with ${ch}.`),
              );
              return;
            }

            const list = el('div', 'hanja-list');
            for (const item of others) {
              const row = options.onSelectEntry
                ? el('button', 'hanja-item clickable')
                : el('div', 'hanja-item');
              if (row instanceof HTMLButtonElement) {
                row.type = 'button';
                row.onclick = () => options.onSelectEntry?.(item.id);
              }
              const left = el('span', 'hanja-item-main');
              left.appendChild(
                el('span', 'hanja-item-term', item.term + (item.homonym > 0 ? ` ${item.homonym}` : '')),
              );
              if (item.origin) left.appendChild(el('span', 'hanja-item-origin', item.origin));
              if (item.level > 0) {
                const stars = ['', '★', '★★', '★★★'][item.level] || '';
                left.appendChild(el('span', `stars lv-${item.level}`, stars));
              }
              row.appendChild(left);
              const gloss = summaryShortGloss(item, lang);
              if (gloss) row.appendChild(el('span', 'hanja-item-gloss', gloss));
              list.appendChild(row);
            }
            hanjaPanel.replaceChildren(head, list);
          },
          () => {
            if (seq !== hanjaSeq) return;
            closeHanja();
          },
        );
      };

      for (const ch of Array.from(detail.origin)) {
        if (HANJA_CHAR.test(ch)) {
          const btn = el('button', 'hanja-char', ch);
          btn.type = 'button';
          btn.title = `Show words with ${ch}`;
          btn.onclick = () => openHanja(ch, btn);
          charButtons.push(btn);
          hanjaWrap.appendChild(btn);
        } else {
          hanjaWrap.appendChild(document.createTextNode(ch));
        }
      }
      titleRow.appendChild(hanjaWrap);
    } else {
      titleRow.appendChild(el('span', 'hanja', detail.origin));
    }
  }
  if (detail.level > 0) {
    const stars = ['', '★', '★★', '★★★'][detail.level] || '';
    titleRow.appendChild(el('span', `badge lv-bg-${detail.level}`, stars));
  }
  topRow.appendChild(titleRow);

  if (options.headerAction || options.onClose) {
    const actions = el('div', 'detail-actions');
    if (options.headerAction) actions.appendChild(options.headerAction);
    if (options.onClose) {
      const closeBtn = el('button', 'ji-close-btn', '✕');
      closeBtn.type = 'button';
      closeBtn.title = 'Close dictionary entry';
      closeBtn.onclick = options.onClose;
      actions.appendChild(closeBtn);
    }
    topRow.appendChild(actions);
  }
  wrap.appendChild(topRow);

  const subParts: string[] = [];
  if (detail.pos && detail.pos !== '품사 없음') subParts.push(detail.pos);
  else if (detail.unit && detail.unit !== '단어') subParts.push(detail.unit);
  if (detail.pron) subParts.push(`[${detail.pron}]`);
  if (subParts.length) wrap.appendChild(el('div', 'detail-sub', subParts.join(' · ')));
  if (detail.forms) wrap.appendChild(el('div', 'detail-forms', `Forms: ${detail.forms}`));
  if (options.homonyms && options.homonyms.length > 1) {
    const homBar = el('div', 'homonym-bar');
    for (const h of options.homonyms) {
      const isCur = h.entryId === detail.id;
      const chip = el('button', isCur ? 'homonym-chip is-active' : 'homonym-chip');
      chip.type = 'button';
      const label = h.homonym > 0 ? `${h.term} ${h.homonym}` : h.term;
      chip.appendChild(el('span', 'homonym-chip-term', label));
      if (h.meaning) {
        const short = h.meaning.split(/[;,]/)[0].trim();
        if (short) chip.appendChild(el('span', 'homonym-chip-gloss', short));
      }
      if (!isCur) {
        chip.onclick = () =>
          (options.onSelectHomonym ?? options.onSelectEntry)?.(h.entryId);
      }
      homBar.appendChild(chip);
    }
    wrap.appendChild(homBar);
  }
  if (hanjaPanel) wrap.appendChild(hanjaPanel);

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
    const gloss = cleanGloss(lang === 'fr' ? s.frGloss : s.enGloss) || cleanGloss(s.enGloss);
    const defn = (lang === 'fr' ? s.frDefn : s.enDefn) || s.enDefn;

    if (gloss && !isGrammar) {
      block.appendChild(el('div', 'sense-gloss', `${num}${gloss}`));
    }
    if (defn) {
      block.appendChild(el('div', 'sense-defn', isGrammar || !gloss ? `${num}${defn}` : defn));
    }
    if (s.koDefn) block.appendChild(el('div', 'sense-ko', s.koDefn));
    if (s.patterns.length) block.appendChild(el('div', 'sense-pat', s.patterns.join(' · ')));
    if (s.relations && s.relations.length > 0) {
      const relsWrap = el('div', 'sense-rels');
      for (const [label, items] of groupRelations(s.relations, lang)) {
        const groupEl = el('div', 'rel-group');
        groupEl.appendChild(el('span', 'rel-label', label));
        for (const rel of items) {
          if (options.onSelectEntry) {
            const chip = el('button', 'rel-chip', rel.term);
            chip.type = 'button';
            chip.onclick = () => options.onSelectEntry?.(rel.entryId);
            groupEl.appendChild(chip);
          } else {
            groupEl.appendChild(el('span', 'rel-chip is-static', rel.term));
          }
        }
        relsWrap.appendChild(groupEl);
      }
      block.appendChild(relsWrap);
    }
    if (s.examples.length) {
      const exBox = el('details', 'sense-ex-box');
      const exLabel = lang === 'fr' ? 'Exemples' : 'Examples';
      exBox.appendChild(el('summary', 'sense-ex-summary', `${exLabel} (${s.examples.length})`));
      const ul = el('ul', 'sense-ex');
      for (const ex of s.examples) {
        const li = el('li');
        if (options.onExampleClick) {
          const exBtn = el('button', 'ex-link', ex);
          exBtn.type = 'button';
          exBtn.title = 'Click to break down this example';
          exBtn.onclick = () => options.onExampleClick?.(ex.split(' / ')[0]);
          li.appendChild(exBtn);
        } else {
          li.textContent = ex;
        }
        ul.appendChild(li);
      }
      exBox.appendChild(ul);
      block.appendChild(exBox);
    }
    sensesWrap.appendChild(block);
  });
  wrap.appendChild(sensesWrap);

  wrap.appendChild(
    el(
      'div',
      'detail-footer',
      'Source: 한국어기초사전 (National Institute of Korean Language), CC BY-SA 2.0 KR',
    ),
  );
  container.replaceChildren(wrap);
}

export function createSentenceInspector(
  container: HTMLElement,
  options: InspectorOptions,
): SentenceInspector {
  let lang: Lang = options.lang ?? 'en';
  const autoSelectFirst = options.autoSelectFirst ?? true;
  const showLegend = options.showLegend ?? true;
  const showSplitBar = options.showSplitBar ?? true;
  const showPapago = options.showPapago ?? true;
  const showHint = options.showHint ?? true;

  let currentSentence = '';
  let breakdowns: Breakdown[] = [];
  let highlightTerms: ReadonlySet<string> | null = null;
  let currentTranslation = '';
  let currentTranslationLabel = 'Translation';
  let selectedSplit = 0;
  let selectedWordIdx = -1;
  let focusedPieceIdx = -1;
  let activeDetailEntryId = -1;
  let activeDetail: EntryDetail | null = null;
  let activeHomonyms: PieceAlternate[] = [];
  let detailHistory: EntryDetail[] = [];
  let detailSeq = 0;

  const addedRootClass = !container.classList.contains('josa-inspector');
  container.classList.add('josa-inspector');

  const hasCustomSlots = Boolean(
    options.slots?.sentence || options.slots?.inspector || options.slots?.footer,
  );
  const stackWrap = hasCustomSlots ? null : el('div', 'ji-stack');
  if (stackWrap) container.appendChild(stackWrap);

  const sentenceHost = options.slots?.sentence ?? stackWrap ?? container;
  const inspectorHost = options.slots?.inspector ?? stackWrap ?? container;
  const footerHost = options.slots?.footer ?? stackWrap ?? container;

  const splitBar = el('div', 'split-bar ji-hidden');
  const highlightedCard = el('div', 'ji-card highlighted-card ji-hidden');
  const wordPane = el('div', 'word-pane');
  const detailPane = el('div', 'detail-pane ji-hidden');
  const papagoBar = el('a', 'papago-bar ji-hidden', 'Translate sentence in Papago ↗');
  papagoBar.target = '_blank';
  papagoBar.rel = 'noopener';
  const translationBox = el('details', 'translation-box ji-hidden');
  const translationSummary = el('summary', 'translation-summary', 'Translation');
  const translationBody = el('div', 'translation-body');
  const translationText = el('div', 'translation-text');
  translationBody.appendChild(translationText);
  translationBox.append(translationSummary, translationBody);

  sentenceHost.append(splitBar, highlightedCard);
  inspectorHost.append(wordPane, detailPane);
  footerHost.append(papagoBar, translationBox);

  function speak(text: string, slow = false) {
    if (!speakKorean(text, slow)) {
      options.onTtsError?.('No Korean TTS voice available in this browser.');
    }
  }

  function patternsForWord(wordPosition: number): MatchedPattern[] {
    const patterns = breakdowns[selectedSplit]?.patterns ?? [];
    const prefix = `${wordPosition}:`;
    return patterns.filter((pat) => pat.pieceKeys.some((k) => k.startsWith(prefix)));
  }

  function hideDetail() {
    detailSeq++;
    activeDetailEntryId = -1;
    focusedPieceIdx = -1;
    activeDetail = null;
    activeHomonyms = [];
    detailHistory = [];
    detailPane.classList.add('ji-hidden');
    detailPane.replaceChildren();
  }

  function updateWordHighlight() {
    highlightedCard.querySelectorAll('.hl-word').forEach((node) => {
      const idx = Number(node.getAttribute('data-word-idx'));
      node.classList.toggle('is-selected', idx === selectedWordIdx);
    });
  }

  function selectWord(wordIdx: number, pieceIdx = -1, notify = true) {
    const words = breakdowns[selectedSplit]?.words ?? [];
    if (wordIdx < 0 || wordIdx >= words.length) return;
    selectedWordIdx = wordIdx;
    hideDetail();
    focusedPieceIdx = pieceIdx;
    updateWordHighlight();
    renderWordPane();
    if (notify) {
      options.onWordSelect?.(words[wordIdx], pieceIdx);
    }
  }

  function homonymsForPiece(p: Piece): PieceAlternate[] {
    if (!p.alternates?.length || p.entryId < 0) return [];
    return [
      {
        entryId: p.entryId,
        term: p.term,
        homonym: p.homonym ?? 0,
        level: p.level,
        levelStars: p.levelStars,
        meaning: p.meaning,
      },
      ...p.alternates,
    ];
  }

  function openDictDetail(
    entryId: number,
    pieceIdx = -1,
    pushHistory = false,
    homonyms: PieceAlternate[] = [],
  ) {
    if (entryId < 0) return;
    if (pushHistory) {
      if (activeDetail && activeDetail.id !== entryId) {
        detailHistory.push(activeDetail);
      }
      activeHomonyms = [];
    } else {
      detailHistory = [];
      activeHomonyms = homonyms;
    }
    const seq = ++detailSeq;
    focusedPieceIdx = pieceIdx;
    activeDetailEntryId = entryId;
    renderWordPane();
    options.loadDetail(entryId).then(
      (detail) => {
        if (seq !== detailSeq) return;
        activeDetail = detail;
        renderDetail(detail);
      },
      () => {
        if (seq !== detailSeq) return;
        hideDetail();
        renderWordPane();
      },
    );
  }

  function renderSplitBar() {
    if (!showSplitBar || breakdowns.length <= 1) {
      splitBar.classList.add('ji-hidden');
      splitBar.replaceChildren();
      return;
    }
    splitBar.classList.remove('ji-hidden');
    splitBar.replaceChildren(el('span', 'split-label', 'Split:'));
    breakdowns.forEach((_, idx) => {
      const btn = el(
        'button',
        idx === selectedSplit ? 'ji-chip active' : 'ji-chip',
        idx === 0 ? 'Primary' : `Alt ${idx}`,
      );
      btn.type = 'button';
      btn.onclick = () => {
        selectedSplit = idx;
        const hasWords = (breakdowns[idx]?.words.length ?? 0) > 0;
        selectedWordIdx = autoSelectFirst && hasWords ? 0 : -1;
        focusedPieceIdx = -1;
        hideDetail();
        renderSplitBar();
        renderHighlightedSentence();
        renderWordPane();
      };
      splitBar.appendChild(btn);
    });
  }

  function renderFooter() {
    const hasWords = Boolean(currentSentence && (breakdowns[selectedSplit]?.words.length ?? 0) > 0);
    if (!showPapago || !hasWords) {
      papagoBar.classList.add('ji-hidden');
      translationBox.classList.add('ji-hidden');
      return;
    }

    papagoBar.href = `https://papago.naver.com/?sk=ko&tk=${lang}&st=${encodeURIComponent(currentSentence)}`;
    papagoBar.classList.remove('ji-hidden');

    if (currentTranslation) {
      translationSummary.textContent = currentTranslationLabel;
      translationText.textContent = currentTranslation;
      if (papagoBar.parentElement !== translationBody) {
        translationBody.appendChild(papagoBar);
      }
      translationBox.classList.remove('ji-hidden');
    } else {
      translationBox.classList.add('ji-hidden');
      if (papagoBar.parentElement !== footerHost) {
        footerHost.insertBefore(papagoBar, translationBox);
      }
    }
  }

  function renderHighlightedSentence() {
    const groups = breakdowns[selectedSplit]?.words ?? [];
    if (!currentSentence || groups.length === 0) {
      highlightedCard.classList.add('ji-hidden');
      highlightedCard.replaceChildren();
      return;
    }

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
      if (
        !wordWrap ||
        (wordIdx >= 0 && currentWrapWordIdx >= 0 && currentWrapWordIdx !== wordIdx)
      ) {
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
      const isHighlighted = Boolean(
        highlightTerms && seg.items.some((it) => highlightTerms!.has(it.piece.term)),
      );

      const cls = isHighlighted
        ? `hl-span role-${primary.piece.role} is-highlighted`
        : `hl-span role-${primary.piece.role}`;
      const btn = el('button', cls, text);
      btn.type = 'button';

      if (isFused) {
        btn.style.setProperty(
          '--josa-ul-bg',
          `repeating-linear-gradient(125deg, var(--josa-ul-${primary.piece.role}) 0 3.5px, var(--josa-ul-${second.piece.role}) 3.5px 7px)`,
        );
      } else {
        btn.style.setProperty('--josa-ul-bg', `var(--josa-ul-${primary.piece.role})`);
      }

      btn.title = seg.items
        .map((it) => `${it.piece.term}${it.piece.meaning ? ` — ${it.piece.meaning}` : ''}`)
        .join(' + ');
      btn.onclick = () => selectWord(seg.wordIdx);
      wrap.appendChild(btn);
      cursor = seg.end;
    }
    if (cursor < currentSentence.length) {
      appendPlain(currentSentence.slice(cursor));
    }
    flushWord();

    const children: HTMLElement[] = [sentenceLine];

    if (showLegend || hasTts) {
      const legendBar = el('div', 'hl-legend-bar');
      const legend = el('div', 'hl-legend');
      if (showLegend) {
        const presentRoles = new Set(groups.flatMap((g) => g.pieces.map((p) => p.role)));
        for (const [role, label] of ROLE_LABELS) {
          if (!presentRoles.has(role)) continue;
          legend.appendChild(el('span', `legend-pill role-${role}`, label));
        }
      }
      legendBar.appendChild(legend);
      if (hasTts) {
        const ttsControls = el('div', 'tts-controls');
        const sent = currentSentence;
        ttsControls.append(
          makeSpeakBtn('Listen', () => speak(sent, false)),
          makeSpeakBtn('Listen slowly', () => speak(sent, true), '0.7×'),
        );
        legendBar.appendChild(ttsControls);
      }
      children.push(legendBar);
    }

    if (showHint) {
      children.push(
        el(
          'div',
          'hl-hint',
          'Click any word above to inspect its breakdown (↑/↓ sentences, ←/→ words, Shift+↑/↓ entries).',
        ),
      );
    }

    highlightedCard.classList.remove('ji-hidden');
    highlightedCard.replaceChildren(...children);
  }

  function renderWordPane() {
    const words = breakdowns[selectedSplit]?.words ?? [];
    const group = words[selectedWordIdx];
    if (!group) {
      if (autoSelectFirst) {
        wordPane.classList.remove('ji-hidden');
        wordPane.replaceChildren(
          el('div', 'detail-empty', 'Click any word in the sentence to see its breakdown.'),
        );
      } else {
        wordPane.classList.add('ji-hidden');
        wordPane.replaceChildren();
      }
      return;
    }

    wordPane.classList.remove('ji-hidden');
    const card = el('div', 'ji-card word-inspector');

    const head = el('div', 'word-inspector-head');
    const headLeft = el('div', 'word-head-left');
    const strip = el('div', 'mini-strip');
    group.pieces.forEach((p, idx) => {
      const seg = el('button', `mini-seg role-${p.role}`, p.form);
      seg.type = 'button';
      if (idx === focusedPieceIdx) seg.classList.add('is-focused');
      seg.disabled = p.entryId < 0;
      seg.onclick = () => openDictDetail(p.entryId, idx, false, homonymsForPiece(p));
      strip.appendChild(seg);
    });
    headLeft.appendChild(strip);
    if (hasTts) {
      headLeft.appendChild(makeSpeakBtn('Pronounce word', () => speak(group.surface)));
    }

    const nav = el('div', 'word-nav');
    nav.appendChild(el('span', 'word-counter', `${selectedWordIdx + 1} / ${words.length}`));
    const prev = el('button', 'ji-chip', '←');
    prev.type = 'button';
    prev.disabled = selectedWordIdx <= 0;
    prev.onclick = () => selectWord(selectedWordIdx - 1);
    const next = el('button', 'ji-chip', '→');
    next.type = 'button';
    next.disabled = selectedWordIdx >= words.length - 1;
    next.onclick = () => selectWord(selectedWordIdx + 1);
    nav.append(prev, next);

    head.append(headLeft, nav);
    card.appendChild(head);

    const rows = el('div', 'piece-rows');
    group.pieces.forEach((p, idx) => {
      const pieceHomonyms = homonymsForPiece(p);
      const isOpen =
        activeDetailEntryId >= 0 &&
        idx === focusedPieceIdx &&
        (p.entryId === activeDetailEntryId ||
          pieceHomonyms.some((h) => h.entryId === activeDetailEntryId));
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
      const actionNode = options.renderPieceAction?.(p) ?? null;
      if (p.entryId >= 0) {
        row.onclick = (ev) => {
          if (actionNode && actionNode.contains(ev.target as Node)) return;
          openDictDetail(p.entryId, idx, false, pieceHomonyms);
        };
      }

      const left = el('div', 'piece-left');
      const termLine = el('div', 'term-line');
      termLine.appendChild(el('span', `term role-text-${p.role}`, p.term));
      if (p.levelStars) {
        termLine.appendChild(el('span', `stars lv-${p.level}`, p.levelStars));
      }
      if (p.alternates?.length) {
        const badge = el('span', 'homonym-count', `+${p.alternates.length}`);
        badge.title = `${p.alternates.length} other ${p.alternates.length === 1 ? 'homonym' : 'homonyms'} in KRDict`;
        termLine.appendChild(badge);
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

      const trail = el('div', 'row-trail');
      if (actionNode) trail.appendChild(actionNode);
      if (p.entryId >= 0) trail.appendChild(el('span', 'row-arrow', '›'));
      row.appendChild(trail);
      rows.appendChild(row);
    });
    card.appendChild(rows);

    const matchingPatterns = patternsForWord(group.wordPosition);
    if (matchingPatterns.length > 0) {
      const patSection = el('div', 'inline-patterns');
      patSection.appendChild(el('div', 'ji-section-label', 'Grammar pattern'));
      for (const pat of matchingPatterns) {
        const isOpen = activeDetailEntryId === pat.entryId;
        const row = el('div', isOpen ? 'pattern-row is-selected' : 'pattern-row');
        row.setAttribute('role', 'button');
        row.tabIndex = 0;
        const actionNode = options.renderPatternAction?.(pat) ?? null;
        row.onclick = (ev) => {
          if (actionNode && actionNode.contains(ev.target as Node)) return;
          openDictDetail(pat.entryId, -1);
        };
        row.onkeydown = (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            openDictDetail(pat.entryId, -1);
          }
        };
        row.appendChild(el('span', 'pattern-term', pat.term));
        row.appendChild(el('span', 'pattern-meaning', pat.meaning));
        const trail = el('div', 'row-trail');
        if (actionNode) trail.appendChild(actionNode);
        trail.appendChild(el('span', 'row-arrow', '›'));
        row.appendChild(trail);
        patSection.appendChild(row);
      }
      card.appendChild(patSection);
    }

    card.appendChild(el('div', 'inspector-tip', 'Click any row above for the full KRDict entry.'));
    wordPane.replaceChildren(card);
  }

  function renderDetail(detail: EntryDetail | null) {
    if (!detail) {
      hideDetail();
      return;
    }
    detailPane.classList.remove('ji-hidden');
    renderEntryDetail(detailPane, detail, {
      lang,
      onBack:
        detailHistory.length > 0
          ? () => {
              const prev = detailHistory.pop() ?? null;
              if (!prev) return;
              detailSeq++;
              activeDetail = prev;
              activeDetailEntryId = prev.id;
              renderDetail(prev);
            }
          : undefined,
      onClose: () => {
        hideDetail();
        renderWordPane();
      },
      onSelectEntry: (entryId) => {
        if (options.onSelectEntry) {
          options.onSelectEntry(entryId);
        } else {
          openDictDetail(entryId, -1, true);
        }
      },
      homonyms: activeHomonyms,
      onSelectHomonym: (entryId) => {
        openDictDetail(entryId, focusedPieceIdx, false, activeHomonyms);
      },
      findByHanja: options.findByHanja,
      onExampleClick: options.onExampleClick,
      onTtsError: options.onTtsError,
    });
  }

  function setSentence(
    sentence: string,
    nextBreakdowns: Breakdown[],
    opts?: SetSentenceOptions,
  ) {
    currentSentence = sentence;
    breakdowns = nextBreakdowns;
    highlightTerms = opts?.highlightTerms ?? null;
    currentTranslation = opts?.translation?.trim() ?? '';
    currentTranslationLabel = opts?.translationLabel ?? 'Translation';
    translationBox.open = false;
    selectedSplit = 0;
    const hasWords = (breakdowns[0]?.words.length ?? 0) > 0;
    selectedWordIdx = autoSelectFirst && hasWords ? 0 : -1;
    focusedPieceIdx = -1;
    hideDetail();
    renderSplitBar();
    renderHighlightedSentence();
    renderFooter();
    renderWordPane();
  }

  function setHighlightTerms(terms: ReadonlySet<string> | null) {
    highlightTerms = terms;
    renderHighlightedSentence();
  }

  function setLang(nextLang: Lang) {
    lang = nextLang;
    if (showPapago && currentSentence && (breakdowns[selectedSplit]?.words.length ?? 0) > 0) {
      papagoBar.href = `https://papago.naver.com/?sk=ko&tk=${lang}&st=${encodeURIComponent(currentSentence)}`;
    }
    if (activeDetail) renderDetail(activeDetail);
  }

  function toggleTranslation(): boolean {
    if (translationBox.classList.contains('ji-hidden')) return false;
    translationBox.open = !translationBox.open;
    return true;
  }

  function stepWord(delta: -1 | 1) {
    const words = breakdowns[selectedSplit]?.words ?? [];
    if (words.length === 0) return;
    if (selectedWordIdx < 0) {
      selectWord(delta > 0 ? 0 : words.length - 1);
    } else {
      selectWord(selectedWordIdx + delta);
    }
  }

  function stepEntry(delta: -1 | 1): boolean {
    const group = breakdowns[selectedSplit]?.words[selectedWordIdx];
    if (!group) return false;
    const entries: { entryId: number; pieceIdx: number; homonyms: PieceAlternate[] }[] = [];
    group.pieces.forEach((p, idx) => {
      if (p.entryId >= 0) {
        entries.push({ entryId: p.entryId, pieceIdx: idx, homonyms: homonymsForPiece(p) });
      }
    });
    for (const pat of patternsForWord(group.wordPosition)) {
      entries.push({ entryId: pat.entryId, pieceIdx: -1, homonyms: [] });
    }
    if (entries.length === 0) return false;

    let nextIdx: number;
    if (activeDetailEntryId < 0) {
      const focused = entries.findIndex(
        (e) => e.pieceIdx === focusedPieceIdx && focusedPieceIdx >= 0,
      );
      nextIdx = focused >= 0 ? focused : delta > 0 ? 0 : entries.length - 1;
    } else {
      const curIdx = entries.findIndex(
        (e) =>
          (e.entryId === activeDetailEntryId ||
            e.homonyms.some((h) => h.entryId === activeDetailEntryId)) &&
          e.pieceIdx === focusedPieceIdx,
      );
      const base =
        curIdx >= 0 ? curIdx : entries.findIndex((e) => e.entryId === activeDetailEntryId);
      nextIdx = Math.max(0, Math.min(entries.length - 1, base + delta));
    }
    openDictDetail(entries[nextIdx].entryId, entries[nextIdx].pieceIdx, false, entries[nextIdx].homonyms);
    return true;
  }

  function closeDetail(): boolean {
    if (activeDetailEntryId < 0) return false;
    hideDetail();
    renderWordPane();
    return true;
  }

  function clear() {
    currentSentence = '';
    breakdowns = [];
    highlightTerms = null;
    currentTranslation = '';
    translationBox.open = false;
    selectedSplit = 0;
    selectedWordIdx = -1;
    focusedPieceIdx = -1;
    hideDetail();
    renderSplitBar();
    renderHighlightedSentence();
    renderFooter();
    renderWordPane();
  }

  function destroy() {
    detailSeq++;
    splitBar.remove();
    highlightedCard.remove();
    wordPane.remove();
    detailPane.remove();
    papagoBar.remove();
    translationBox.remove();
    stackWrap?.remove();
    if (addedRootClass) container.classList.remove('josa-inspector');
  }

  return {
    setSentence,
    setHighlightTerms,
    setLang,
    toggleTranslation,
    stepWord,
    stepEntry,
    closeDetail,
    clear,
    destroy,
  };
}
