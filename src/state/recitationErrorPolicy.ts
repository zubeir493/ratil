import type { CheckerEvent, WordRef } from '@tilawa/core';
import {
  getMushafPage,
  getPageForWord,
  matchesWordRef,
  type PageAyahRange,
} from '@/data/mushafRepository';
import {
  compareWordRef,
  isBlockingSkipErrorClass,
  type RecitationErrorGate,
} from '@/hifdh/errorGate';
import { isWordInTargetSegments } from '@/hifdh/reciteTarget';

export const MAX_JUMP_AYAHS_SAME_PAGE = 2;
export const MAX_JUMP_WORDS_SAME_PAGE = 20;
export const BOTTOM_PAGE_WINDOW_AYAHS = 2;
export const BOTTOM_PAGE_WINDOW_WORDS = 12;
export const MAX_SKIP_HIGHLIGHT_WORDS = 6;
export const MAX_SKIP_HIGHLIGHT_AYAHS = 2;
export const MAX_CHECKER_AHEAD_AYAHS = 2;

export interface PositionJumpDecision {
  accept: boolean;
  reason?: string;
}

/**
 * Prevents tracker teleports (e.g., jumping 6+ ayahs ahead or onto the next page
 * mid-page after a single mistake or hesitation) while allowing natural within-page
 * flow, self-correction repeats, and clean bottom-to-top page transitions.
 */
export function shouldAcceptPositionLock(options: {
  approvedWord: WordRef | null;
  nextWord: WordRef;
  spanStart: WordRef | null;
  activePage: number;
  targetSegments?: readonly PageAyahRange[];
}): PositionJumpDecision {
  const { approvedWord, nextWord, spanStart, activePage, targetSegments } = options;
  if (targetSegments && targetSegments.length > 0 && !isWordInTargetSegments(nextWord, targetSegments)) {
    return { accept: false, reason: 'outside_target_scope' };
  }
  const nextPage = getPageForWord(nextWord);
  if (!approvedWord) {
    // Allow Follow mode (`!targetSegments`) to acquire its initial lock anywhere in the Quran;
    // subsequent position locks remain anchored locally to that discovered surah/page.
    return { accept: true };
  }

  const cmp = compareWordRef(nextWord, approvedWord);
  if (cmp <= 0) {
    return { accept: true };
  }

  // Surah transitions are already validated by handleEngineEvent's continuation check.
  if (nextWord.surah !== approvedWord.surah) {
    return { accept: true };
  }

  const prevPage = getPageForWord(approvedWord);
  const ayahDelta = nextWord.ayah - approvedWord.ayah;

  if (nextPage === prevPage || nextPage === activePage) {
    if (ayahDelta <= MAX_JUMP_AYAHS_SAME_PAGE) {
      return { accept: true };
    }

    if (
      spanStart &&
      spanStart.surah === approvedWord.surah &&
      spanStart.ayah - approvedWord.ayah <= MAX_JUMP_AYAHS_SAME_PAGE
    ) {
      return { accept: true };
    }

    if (nextPage === prevPage) {
      const tokens = getMushafPage(nextPage).recitableTokens;
      const prevIdx = tokens.findIndex((t) => matchesWordRef(t, approvedWord));
      const nextIdx = tokens.findIndex((t) => matchesWordRef(t, nextWord));
      if (prevIdx >= 0 && nextIdx >= prevIdx && nextIdx - prevIdx <= MAX_JUMP_WORDS_SAME_PAGE) {
        return { accept: true };
      }
    }

    return { accept: false, reason: 'jump_too_far_on_page' };
  }

  if (nextPage > prevPage) {
    if (nextPage !== prevPage + 1) {
      return { accept: false, reason: 'multi_page_jump' };
    }

    const prevPageData = getMushafPage(prevPage);
    const prevIdx = prevPageData.recitableTokens.findIndex((t) =>
      matchesWordRef(t, approvedWord)
    );
    const prevAyahIdx = prevPageData.ayahKeys.indexOf(
      `${approvedWord.surah}:${approvedWord.ayah}`
    );
    const nearBottomByWords =
      prevIdx >= 0 &&
      prevPageData.recitableTokens.length - 1 - prevIdx <= BOTTOM_PAGE_WINDOW_WORDS;
    const nearBottomByAyah =
      prevAyahIdx >= 0 &&
      prevAyahIdx >= prevPageData.ayahKeys.length - BOTTOM_PAGE_WINDOW_AYAHS;

    if (!nearBottomByWords && !nearBottomByAyah) {
      return { accept: false, reason: 'premature_cross_page_jump' };
    }

    const nextPageData = getMushafPage(nextPage);
    const nextIdx = nextPageData.recitableTokens.findIndex((t) =>
      matchesWordRef(t, nextWord)
    );
    const nextAyahIdx = nextPageData.ayahKeys.indexOf(`${nextWord.surah}:${nextWord.ayah}`);
    const nearTopByWords = nextIdx >= 0 && nextIdx <= BOTTOM_PAGE_WINDOW_WORDS;
    const nearTopByAyah = nextAyahIdx >= 0 && nextAyahIdx < BOTTOM_PAGE_WINDOW_AYAHS;

    if (!nearTopByWords && !nearTopByAyah) {
      return { accept: false, reason: 'cross_page_target_too_deep' };
    }

    return { accept: true };
  }

  // Backward page jump: only allow if user actually jumped/viewed that earlier page.
  return { accept: false, reason: 'unexpected_backward_page' };
}

export type UiCheckerDecision =
  | { action: 'ignore' }
  | { action: 'uncertain' }
  | { action: 'resolve' }
  | {
      action: 'confirm';
      words: WordRef[];
      blocksProgress: boolean;
    };

function countDistinctAyahs(words: readonly WordRef[]): number {
  const seen = new Set<string>();
  for (const w of words) {
    seen.add(`${w.surah}:${w.ayah}`);
  }
  return seen.size;
}

/**
 * Translates Tilawa checker events into calm, Tarteel-style word-level / local-skip
 * UI highlights:
 * - Drops unconfirmed `suspected` flicker
 * - Suppresses cascading future events while halted on an unresolved skip gate
 * - Ignores events on unreached future pages or far ahead of the approved position
 * - Caps wide `skipped_passage` spans strictly to the local breakpoint ayah/words
 */
export function evaluateCheckerEventForUi(options: {
  event: CheckerEvent;
  rawWords: readonly WordRef[];
  activeGate: RecitationErrorGate | null;
  approvedWord: WordRef | null;
  activePage: number;
  targetSegments?: readonly PageAyahRange[];
}): UiCheckerDecision {
  const { event, rawWords, activeGate, approvedWord, activePage, targetSegments } = options;

  if (event.state === 'suspected') {
    return { action: 'ignore' };
  }
  if (event.state === 'uncertain') {
    return { action: 'uncertain' };
  }
  if (event.state === 'resolved') {
    return { action: 'resolve' };
  }
  if (event.state !== 'confirmed') {
    return { action: 'ignore' };
  }

  if (targetSegments && targetSegments.length > 0 && !isWordInTargetSegments(event.location, targetSegments)) {
    return { action: 'ignore' };
  }

  if (activeGate && compareWordRef(event.location, activeGate.lastBlockedWord) > 0) {
    return { action: 'ignore' };
  }

  const locPage = getPageForWord(event.location);
  const maxReachedPage = approvedWord
    ? Math.max(activePage, getPageForWord(approvedWord))
    : activePage;

  if (locPage > maxReachedPage) {
    return { action: 'ignore' };
  }

  if (approvedWord) {
    if (
      (!targetSegments || targetSegments.length === 0) &&
      event.location.surah !== approvedWord.surah
    ) {
      return { action: 'ignore' };
    }
    if (
      event.location.surah === approvedWord.surah &&
      event.location.ayah - approvedWord.ayah > MAX_CHECKER_AHEAD_AYAHS
    ) {
      return { action: 'ignore' };
    }
  } else if (locPage !== activePage) {
    return { action: 'ignore' };
  }

  const isLocalWordError =
    event.errorClass === 'wrong_word' || event.errorClass === 'added_word';

  if (isLocalWordError || rawWords.length === 0) {
    return {
      action: 'confirm',
      words: [{ ...event.location }],
      blocksProgress: false,
    };
  }

  // Keep only words up to maxReachedPage so unreached next pages never flash red.
  const onReachedPages = rawWords.filter((w) => getPageForWord(w) <= maxReachedPage);
  const baseWords = onReachedPages.length > 0 ? onReachedPages : [event.location];
  const distinctAyahs = countDistinctAyahs(baseWords);

  let bounded: WordRef[];
  if (baseWords.length <= MAX_SKIP_HIGHLIGHT_WORDS && distinctAyahs <= MAX_SKIP_HIGHLIGHT_AYAHS) {
    bounded = baseWords.map((w) => ({ surah: w.surah, ayah: w.ayah, word: w.word }));
  } else {
    const sameAyahWords = baseWords
      .filter(
        (w) =>
          w.surah === event.location.surah &&
          w.ayah === event.location.ayah &&
          getPageForWord(w) === locPage
      )
      .slice(0, MAX_SKIP_HIGHLIGHT_WORDS)
      .map((w) => ({ surah: w.surah, ayah: w.ayah, word: w.word }));

    bounded =
      sameAyahWords.length > 0 ? sameAyahWords : [{ ...event.location }];
  }

  return {
    action: 'confirm',
    words: bounded,
    blocksProgress: isBlockingSkipErrorClass(event.errorClass),
  };
}
