import { getMushafPage, type MushafPageData } from '@/data/mushafRepository';

export type RevealUnit = 'word' | 'ayah';

export interface AutoRevealConfig {
  unit: RevealUnit;
  /** Milliseconds per word when `unit === 'word'` (clamped 400..3000ms). */
  wordIntervalMs: number;
  /** Milliseconds per ayah when `unit === 'ayah'` (clamped 2000..15000ms). */
  ayahIntervalMs: number;
}

export interface AutoRevealState extends AutoRevealConfig {
  active: boolean;
  playing: boolean;
  page: number;
  /** Number of sequential words revealed from the start of the page (0..totalWords). */
  revealedWordCount: number;
  totalWords: number;
  /** Manually toggled ayahs via ayah-marker tap (overrides mask visibility). */
  ayahOverrides: Record<string, boolean>;
  /** Words currently peeking (1.5s tap-to-peek). */
  peekingWordIds: Record<string, true>;
}

export const WORD_INTERVAL_MIN_MS = 400;
export const WORD_INTERVAL_MAX_MS = 3000;
export const AYAH_INTERVAL_MIN_MS = 2000;
export const AYAH_INTERVAL_MAX_MS = 15000;
export const PEEK_DURATION_MS = 1500;

export function clampWordIntervalMs(ms: number): number {
  return Math.max(WORD_INTERVAL_MIN_MS, Math.min(WORD_INTERVAL_MAX_MS, Math.round(ms)));
}

export function clampAyahIntervalMs(ms: number): number {
  return Math.max(AYAH_INTERVAL_MIN_MS, Math.min(AYAH_INTERVAL_MAX_MS, Math.round(ms)));
}

export function createInitialAutoRevealState(
  pageData: MushafPageData,
  overrides?: Partial<AutoRevealConfig>
): AutoRevealState {
  return {
    active: false,
    playing: false,
    page: pageData.page,
    unit: overrides?.unit ?? 'ayah',
    wordIntervalMs: clampWordIntervalMs(overrides?.wordIntervalMs ?? 1000),
    ayahIntervalMs: clampAyahIntervalMs(overrides?.ayahIntervalMs ?? 4500),
    revealedWordCount: 0,
    totalWords: pageData.recitableTokens.length,
    ayahOverrides: {},
    peekingWordIds: {},
  };
}

export function activeIntervalMs(state: AutoRevealState): number {
  return state.unit === 'word' ? state.wordIntervalMs : state.ayahIntervalMs;
}

export function stepRevealTick(
  state: AutoRevealState,
  pageData: MushafPageData
): AutoRevealState {
  if (!state.active || !state.playing) {
    return state;
  }
  if (state.revealedWordCount >= pageData.recitableTokens.length) {
    return { ...state, playing: false };
  }
  if (state.unit === 'word') {
    const nextCount = Math.min(
      pageData.recitableTokens.length,
      state.revealedWordCount + 1
    );
    return {
      ...state,
      revealedWordCount: nextCount,
      playing: nextCount < pageData.recitableTokens.length,
    };
  }
  return stepRevealNextAyah(state, pageData);
}

/**
 * Reveals the next unrevealed ayah in sequence (manual `+` button or ayah-mode tick).
 */
export function stepRevealNextAyah(
  state: AutoRevealState,
  pageData: MushafPageData
): AutoRevealState {
  const total = pageData.recitableTokens.length;
  if (state.revealedWordCount >= total) {
    return { ...state, playing: false };
  }
  const nextBoundary = pageData.ayahWordBounds.find(
    (b) => b.endWordIdx + 1 > state.revealedWordCount
  );
  const nextCount = nextBoundary ? nextBoundary.endWordIdx + 1 : total;
  return {
    ...state,
    revealedWordCount: nextCount,
    playing: state.playing && nextCount < total,
  };
}

/**
 * Hides the last revealed ayah in sequence (manual `−` button).
 */
export function stepHidePreviousAyah(
  state: AutoRevealState,
  pageData: MushafPageData
): AutoRevealState {
  if (state.revealedWordCount <= 0) {
    return state;
  }
  let targetCount = 0;
  for (const bound of pageData.ayahWordBounds) {
    if (bound.startWordIdx < state.revealedWordCount) {
      if (bound.endWordIdx + 1 >= state.revealedWordCount) {
        targetCount = bound.startWordIdx;
        break;
      }
      targetCount = bound.endWordIdx + 1;
    }
  }
  return {
    ...state,
    playing: false,
    revealedWordCount: Math.max(0, targetCount),
  };
}

export function revealEntirePage(
  state: AutoRevealState,
  pageData: MushafPageData
): AutoRevealState {
  return {
    ...state,
    playing: false,
    revealedWordCount: pageData.recitableTokens.length,
  };
}

export function hideEntirePage(state: AutoRevealState): AutoRevealState {
  return {
    ...state,
    playing: false,
    revealedWordCount: 0,
    ayahOverrides: {},
    peekingWordIds: {},
  };
}

export function toggleAyahOverride(
  state: AutoRevealState,
  ayahKey: string,
  pageData: MushafPageData,
  reveal: { blindMode: boolean; micRevealedWordCount: number }
): AutoRevealState {
  if ((!reveal.blindMode && !state.active) || state.page !== pageData.page) return state;

  const bound = pageData.ayahWordBounds.find((b) => b.ayahKey === ayahKey);
  if (!bound) return state;
  const words = pageData.recitableTokens.slice(bound.startWordIdx, bound.endWordIdx + 1);
  const fullyVisible = words.every((word) => isWordVisibleInMask({
    pageWordIndex: word.pageWordIndex, wordId: word.id, ayahKey, autoReveal: state, ...reveal,
  }));
  const peekingWordIds = { ...state.peekingWordIds };
  for (const word of words) delete peekingWordIds[word.id];

  return {
    ...state,
    peekingWordIds,
    ayahOverrides: { ...state.ayahOverrides, [ayahKey]: !fullyVisible },
  };
}

export function isWordVisibleInMask(options: {
  pageWordIndex: number;
  wordId: string;
  ayahKey: string;
  blindMode: boolean;
  autoReveal: AutoRevealState;
  micRevealedWordCount: number;
  manuallyRevealedIds?: Readonly<Record<string, true>>;
}): boolean {
  const maskActive = options.blindMode || options.autoReveal.active;
  if (!maskActive) {
    return true;
  }
  if (options.pageWordIndex < 0) {
    // Ayah markers remain visible so spatial page memory stays intact.
    return true;
  }
  if (options.autoReveal.peekingWordIds[options.wordId] || options.manuallyRevealedIds?.[options.wordId]) {
    return true;
  }
  const ayahOverride = options.autoReveal.ayahOverrides[options.ayahKey];
  if (ayahOverride !== undefined) {
    return ayahOverride;
  }
  if (options.pageWordIndex < options.micRevealedWordCount) {
    return true;
  }
  if (
    options.autoReveal.active &&
    options.pageWordIndex < options.autoReveal.revealedWordCount
  ) {
    return true;
  }
  return false;
}

export interface RecallFrontier {
  page: number;
  wordCount: number;
}

export function advanceRecallFrontier(
  current: RecallFrontier | null,
  page: number,
  wordCount: number
): RecallFrontier | null {
  if (wordCount <= 0) return current;
  if (!current || page > current.page) return { page, wordCount };
  if (page === current.page && wordCount > current.wordCount) return { page, wordCount };
  return current;
}

export function setRecallFrontierForPage(
  page: number,
  wordCount: number,
  previousPageWordCount?: number
): RecallFrontier | null {
  if (wordCount > 0) return { page, wordCount };
  if (page > 1 && previousPageWordCount && previousPageWordCount > 0) {
    return { page: page - 1, wordCount: previousPageWordCount };
  }
  return null;
}

export function resolvePassageStartWordIndex(
  page: number,
  passage: { surah: number; fromAyah: number }
): number {
  const idx = getMushafPage(page).recitableTokens.findIndex(
    (tok) => tok.surah === passage.surah && tok.ayah === passage.fromAyah
  );
  return idx >= 0 ? idx : 0;
}

export function computePageStartFrontier(
  page: number,
  wordCount: number
): RecallFrontier | null {
  const prevTotal = page > 1 ? getMushafPage(page - 1).recitableTokens.length : 0;
  return setRecallFrontierForPage(page, wordCount, prevTotal);
}

export function getEffectiveMicRevealedCount(options: {
  page: number;
  pageTotalWords: number;
  frontier: RecallFrontier | null;
  micProgress: Record<number, number>;
}): number {
  const localMic = options.micProgress[options.page] ?? 0;
  const { frontier } = options;
  if (!frontier) return localMic;
  if (options.page < frontier.page) return options.pageTotalWords;
  if (options.page === frontier.page) return Math.max(localMic, frontier.wordCount);
  return localMic;
}
