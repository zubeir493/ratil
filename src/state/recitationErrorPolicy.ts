import type { CheckerEvent, EngineEvent, WordRef } from '@tilawa/core';
import { getPageForWord, type PageAyahRange } from '@/data/mushafRepository';
import {
  compareWordRef,
  isBlockingSkipErrorClass,
  type RecitationErrorGate,
} from '@/hifdh/errorGate';
import { isWordInTargetSegments } from '@/hifdh/reciteTarget';

export const MAX_SKIP_HIGHLIGHT_WORDS = 6;
export const MAX_SKIP_HIGHLIGHT_AYAHS = 2;
export const SUSPECTED_SILENCE_FALLBACK_MS = 1800;

export interface PositionJumpDecision {
  accept: boolean;
  reason?: string;
}

/**
 * Protects against cross-surah mutashabih teleports and out-of-scope target jumps
 * while allowing fast within-surah/passage flow, 2-4 ayah skips, and natural page turns.
 */
export function shouldAcceptPositionLock(options: {
  approvedWord: WordRef | null;
  nextWord: WordRef;
  spanStart: WordRef | null;
  activePage: number;
  targetSegments?: readonly PageAyahRange[];
  allowSurahContinuation?: boolean;
}): PositionJumpDecision {
  const { approvedWord, nextWord, targetSegments, allowSurahContinuation } = options;

  if (
    targetSegments &&
    targetSegments.length > 0 &&
    !isWordInTargetSegments(nextWord, targetSegments)
  ) {
    return { accept: false, reason: 'outside_target_scope' };
  }

  if (!approvedWord) {
    return { accept: true };
  }

  if (
    (!targetSegments || targetSegments.length === 0) &&
    nextWord.surah !== approvedWord.surah &&
    !allowSurahContinuation
  ) {
    return { accept: false, reason: 'cross_surah_teleport' };
  }

  return { accept: true };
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
 * UI highlights without silently discarding confirmed mistakes when `approvedWord` lags:
 * - Drops raw `suspected` flicker (handled with silence fallback in useRecitationSession)
 * - Only blocks progress or suppresses post-gate cascades when `pauseOnMistake` is enabled
 * - Respects active targetSegments / active surah boundaries
 * - Caps wide `skipped_passage` spans strictly to the local breakpoint ayah/words
 */
export function evaluateCheckerEventForUi(options: {
  event: CheckerEvent;
  rawWords: readonly WordRef[];
  activeGate: RecitationErrorGate | null;
  approvedWord: WordRef | null;
  activePage: number;
  targetSegments?: readonly PageAyahRange[];
  pauseOnMistake?: boolean;
}): UiCheckerDecision {
  const {
    event,
    rawWords,
    activeGate,
    approvedWord,
    targetSegments,
    pauseOnMistake = false,
  } = options;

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

  if (
    targetSegments &&
    targetSegments.length > 0 &&
    !isWordInTargetSegments(event.location, targetSegments)
  ) {
    return { action: 'ignore' };
  }

  // Only suppress future mistakes behind an unresolved gate when Pause on Mistake is ON.
  if (
    pauseOnMistake &&
    activeGate &&
    compareWordRef(event.location, activeGate.lastBlockedWord) > 0
  ) {
    return { action: 'ignore' };
  }

  if (
    approvedWord &&
    (!targetSegments || targetSegments.length === 0) &&
    event.location.surah !== approvedWord.surah
  ) {
    return { action: 'ignore' };
  }

  const isLocalWordError =
    event.errorClass === 'wrong_word' || event.errorClass === 'added_word';

  if (isLocalWordError || rawWords.length === 0) {
    return {
      action: 'confirm',
      words: [{ ...event.location }],
      blocksProgress: pauseOnMistake && event.errorClass !== 'added_word',
    };
  }

  const locPage = getPageForWord(event.location);
  const baseWords =
    targetSegments && targetSegments.length > 0
      ? rawWords.filter((w) => isWordInTargetSegments(w, targetSegments))
      : rawWords;
  const scopedWords = baseWords.length > 0 ? baseWords : [event.location];
  const distinctAyahs = countDistinctAyahs(scopedWords);

  let bounded: WordRef[];
  if (
    scopedWords.length <= MAX_SKIP_HIGHLIGHT_WORDS &&
    distinctAyahs <= MAX_SKIP_HIGHLIGHT_AYAHS
  ) {
    bounded = scopedWords.map((w) => ({
      surah: w.surah,
      ayah: w.ayah,
      word: w.word,
    }));
  } else {
    const sameAyahWords = scopedWords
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
    blocksProgress: pauseOnMistake && isBlockingSkipErrorClass(event.errorClass),
  };
}

/**
 * Promotes an unresolved `suspected` checker event to `confirmed` after the post-error
 * silence fallback (~1.8s) when the event meets scope and confidence thresholds.
 */
export function shouldPromoteSuspectedEventOnSilence(
  event: CheckerEvent,
  options: {
    targetSegments?: readonly PageAyahRange[];
    approvedWord: WordRef | null;
    minConfidence: number;
  }
): CheckerEvent | null {
  if (event.state !== 'suspected') {
    return null;
  }
  const confidence = event.confidence ?? 0;
  if (confidence < options.minConfidence) {
    return null;
  }
  if (
    options.targetSegments &&
    options.targetSegments.length > 0 &&
    !isWordInTargetSegments(event.location, options.targetSegments)
  ) {
    return null;
  }
  if (
    options.approvedWord &&
    (!options.targetSegments || options.targetSegments.length === 0) &&
    event.location.surah !== options.approvedWord.surah
  ) {
    return null;
  }
  return {
    ...event,
    state: 'confirmed',
  };
}

/**
 * Flushes any trailing checker/position events via `session.end()` BEFORE disposing the
 * session handle so last-word mistakes right before tapping Stop are never discarded.
 */
export async function flushRecitationSessionOnStop(
  session: {
    state: string;
    end: () => Promise<readonly EngineEvent[]>;
    dispose: () => void;
  } | null,
  onEvent: (event: EngineEvent) => void
): Promise<void> {
  if (!session) return;
  try {
    if (session.state === 'active') {
      const trailingEvents = await session.end();
      for (const event of trailingEvents) {
        onEvent(event);
      }
    }
  } finally {
    session.dispose();
  }
}

export interface BlindRevealAnchor {
  page: number;
  maxLockedIndex: number;
}

export interface BlindRevealProgressState {
  /** Contiguous sequential frontier anchored from session start / cursor. */
  prefix: BlindRevealAnchor | null;
  /** Sequential recitation cursor active after starting mid-page or resuming past a skip. */
  segment: BlindRevealAnchor | null;
  /** Single non-contiguous jump awaiting 1 sequential step (<= 2 tokens) to confirm. */
  pendingJump: BlindRevealAnchor | null;
}

export function createBlindRevealAnchorState(
  page: number,
  maxLockedIndex: number
): BlindRevealProgressState {
  return {
    prefix: { page, maxLockedIndex },
    segment: null,
    pendingJump: null,
  };
}

export function clampBlindRevealProgress(
  prev: BlindRevealProgressState | null,
  gatePage: number,
  preErrorRevealCount: number
): BlindRevealProgressState | null {
  if (!prev) return null;
  const clampAnchor = (anchor: BlindRevealAnchor | null): BlindRevealAnchor | null => {
    if (!anchor) return null;
    if (anchor.page < gatePage) return anchor;
    if (anchor.page > gatePage || anchor.maxLockedIndex >= preErrorRevealCount) {
      return preErrorRevealCount > 0
        ? { page: gatePage, maxLockedIndex: preErrorRevealCount - 1 }
        : null;
    }
    return anchor;
  };
  const dropIfPastGate = (anchor: BlindRevealAnchor | null): BlindRevealAnchor | null => {
    if (!anchor) return null;
    if (anchor.page > gatePage) return null;
    if (anchor.page === gatePage && anchor.maxLockedIndex >= preErrorRevealCount) return null;
    return anchor;
  };
  return {
    prefix: clampAnchor(prev.prefix),
    segment: dropIfPastGate(prev.segment),
    pendingJump: dropIfPastGate(prev.pendingJump),
  };
}

function pushTokenRange(
  out: Array<{ page: number; index: number }>,
  page: number,
  fromIdx: number,
  toInclusiveIdx: number
) {
  const start = Math.max(0, fromIdx);
  for (let idx = start; idx <= toInclusiveIdx; idx++) {
    out.push({ page, index: idx });
  }
}

/**
 * Computes how far Blind Mode should reveal words sequentially and whether the live cursor
 * should move to the incoming lock without ever dumping skipped gaps or leaving the
 * active highlighted word masked.
 */
export function computeContiguousBlindRevealUpdate(options: {
  prevProgress: BlindRevealProgressState | null;
  lockedPage: number;
  lockedPageWordIndex: number;
  targetStartPage?: number;
  targetStartWordIndex?: number;
  prevPageTotalWords?: number;
  revealInclusive?: boolean;
}): {
  nextProgress: BlindRevealProgressState;
  revealUpToPage: number | null;
  revealCount: number | null;
  completedPreviousPage: { page: number; count: number } | null;
  manualRevealTokens: Array<{ page: number; index: number }>;
  cursorAccepted: boolean;
} {
  const {
    prevProgress,
    lockedPage,
    lockedPageWordIndex,
    targetStartPage,
    targetStartWordIndex,
    prevPageTotalWords,
  } = options;

  const state: BlindRevealProgressState = prevProgress ?? {
    prefix: null,
    segment: null,
    pendingJump: null,
  };

  if (lockedPageWordIndex < 0) {
    return {
      nextProgress: state,
      revealUpToPage: null,
      revealCount: null,
      completedPreviousPage: null,
      manualRevealTokens: [],
      cursorAccepted: false,
    };
  }

  // Always keep the accepted highlighted word visible (no empty-placeholder highlights).
  const revealCountFor = (idx: number) => idx + 1;

  // 1a. Initial contiguous lock near target start (tolerates <= 3 tokens for initial ~10-phoneme acquire)
  if (!state.prefix && !state.segment) {
    const isAtTargetStart =
      targetStartPage === undefined ||
      targetStartWordIndex === undefined ||
      (lockedPage === targetStartPage &&
        lockedPageWordIndex >= targetStartWordIndex &&
        lockedPageWordIndex - targetStartWordIndex <= 3);

    if (isAtTargetStart) {
      return {
        nextProgress: {
          prefix: { page: lockedPage, maxLockedIndex: lockedPageWordIndex },
          segment: null,
          pendingJump: null,
        },
        revealUpToPage: lockedPage,
        revealCount: revealCountFor(lockedPageWordIndex),
        completedPreviousPage: null,
        manualRevealTokens: [],
        cursorAccepted: true,
      };
    }
  }

  // 1b. Contiguous continuation along main prefix (same page or clean page turn)
  if (state.prefix) {
    if (lockedPage === state.prefix.page) {
      if (lockedPageWordIndex <= state.prefix.maxLockedIndex) {
        const shouldReturnToPrefix =
          !state.segment ||
          state.prefix.maxLockedIndex - lockedPageWordIndex <= 2;
        if (shouldReturnToPrefix) {
          return {
            nextProgress: {
              prefix: state.prefix,
              segment: null,
              pendingJump: null,
            },
            revealUpToPage: lockedPage,
            revealCount: revealCountFor(lockedPageWordIndex),
            completedPreviousPage: null,
            manualRevealTokens: [],
            cursorAccepted: true,
          };
        }
      }
      if (!state.segment && lockedPageWordIndex - state.prefix.maxLockedIndex <= 1) {
        return {
          nextProgress: {
            prefix: { page: lockedPage, maxLockedIndex: lockedPageWordIndex },
            segment: null,
            pendingJump: null,
          },
          revealUpToPage: lockedPage,
          revealCount: revealCountFor(lockedPageWordIndex),
          completedPreviousPage: null,
          manualRevealTokens: [],
          cursorAccepted: true,
        };
      }
    } else if (
      !state.segment &&
      lockedPage === state.prefix.page + 1 &&
      prevPageTotalWords !== undefined &&
      prevPageTotalWords - state.prefix.maxLockedIndex <= 4 &&
      lockedPageWordIndex <= 3
    ) {
      return {
        nextProgress: {
          prefix: { page: lockedPage, maxLockedIndex: lockedPageWordIndex },
          segment: null,
          pendingJump: null,
        },
        revealUpToPage: lockedPage,
        revealCount: revealCountFor(lockedPageWordIndex),
        completedPreviousPage:
          prevPageTotalWords > 0
            ? { page: state.prefix.page, count: prevPageTotalWords }
            : null,
        manualRevealTokens: [],
        cursorAccepted: true,
      };
    }
  }

  // 2. Contiguous progression inside an active post-skip / mid-page segment
  const manualRevealTokens: Array<{ page: number; index: number }> = [];
  if (state.segment) {
    if (lockedPage === state.segment.page) {
      if (lockedPageWordIndex <= state.segment.maxLockedIndex) {
        pushTokenRange(manualRevealTokens, lockedPage, lockedPageWordIndex, lockedPageWordIndex);
        return {
          nextProgress: {
            prefix: state.prefix,
            segment: state.segment,
            pendingJump: null,
          },
          revealUpToPage: null,
          revealCount: null,
          completedPreviousPage: null,
          manualRevealTokens,
          cursorAccepted: true,
        };
      }
      if (lockedPageWordIndex - state.segment.maxLockedIndex <= 1) {
        pushTokenRange(
          manualRevealTokens,
          lockedPage,
          state.segment.maxLockedIndex,
          lockedPageWordIndex
        );
        return {
          nextProgress: {
            prefix: state.prefix,
            segment: { page: lockedPage, maxLockedIndex: lockedPageWordIndex },
            pendingJump: null,
          },
          revealUpToPage: null,
          revealCount: null,
          completedPreviousPage: null,
          manualRevealTokens,
          cursorAccepted: true,
        };
      }
    } else if (
      lockedPage === state.segment.page + 1 &&
      prevPageTotalWords !== undefined &&
      prevPageTotalWords - state.segment.maxLockedIndex <= 4 &&
      lockedPageWordIndex <= 3
    ) {
      pushTokenRange(
        manualRevealTokens,
        state.segment.page,
        state.segment.maxLockedIndex,
        prevPageTotalWords - 1
      );
      pushTokenRange(manualRevealTokens, lockedPage, 0, lockedPageWordIndex);
      return {
        nextProgress: {
          prefix: state.prefix,
          segment: { page: lockedPage, maxLockedIndex: lockedPageWordIndex },
          pendingJump: null,
        },
        revealUpToPage: null,
        revealCount: null,
        completedPreviousPage: null,
        manualRevealTokens,
        cursorAccepted: true,
      };
    }
  }

  // 3. Pending jump confirmation: wait for 1 sequential step (+1) before moving cursor or revealing
  if (state.pendingJump && lockedPage === state.pendingJump.page) {
    if (lockedPageWordIndex === state.pendingJump.maxLockedIndex) {
      if (options.revealInclusive) {
        pushTokenRange(manualRevealTokens, lockedPage, lockedPageWordIndex, lockedPageWordIndex);
        return {
          nextProgress: {
            prefix: state.prefix,
            segment: { page: lockedPage, maxLockedIndex: lockedPageWordIndex },
            pendingJump: null,
          },
          revealUpToPage: null,
          revealCount: null,
          completedPreviousPage: null,
          manualRevealTokens,
          cursorAccepted: true,
        };
      }
      return {
        nextProgress: state,
        revealUpToPage: null,
        revealCount: null,
        completedPreviousPage: null,
        manualRevealTokens: [],
        cursorAccepted: false,
      };
    }
    if (
      lockedPageWordIndex > state.pendingJump.maxLockedIndex &&
      lockedPageWordIndex - state.pendingJump.maxLockedIndex <= 1
    ) {
      pushTokenRange(
        manualRevealTokens,
        lockedPage,
        state.pendingJump.maxLockedIndex,
        lockedPageWordIndex
      );
      return {
        nextProgress: {
          prefix: state.prefix,
          segment: { page: lockedPage, maxLockedIndex: lockedPageWordIndex },
          pendingJump: null,
        },
        revealUpToPage: null,
        revealCount: null,
        completedPreviousPage: null,
        manualRevealTokens,
        cursorAccepted: true,
      };
    }
  }

  if (options.revealInclusive) {
    pushTokenRange(manualRevealTokens, lockedPage, lockedPageWordIndex, lockedPageWordIndex);
    return {
      nextProgress: {
        prefix: state.prefix,
        segment: { page: lockedPage, maxLockedIndex: lockedPageWordIndex },
        pendingJump: null,
      },
      revealUpToPage: null,
      revealCount: null,
      completedPreviousPage: null,
      manualRevealTokens,
      cursorAccepted: true,
    };
  }

  return {
    nextProgress: {
      prefix: state.prefix,
      segment: state.segment,
      pendingJump: { page: lockedPage, maxLockedIndex: lockedPageWordIndex },
    },
    revealUpToPage: null,
    revealCount: null,
    completedPreviousPage: null,
    manualRevealTokens: [],
    cursorAccepted: false,
  };
}
