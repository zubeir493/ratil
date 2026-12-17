import type { CheckerEvent, EngineEvent, WordRef } from '@tilawa/core';
import {
  TOTAL_MUSHAF_PAGES,
  getMushafPage,
  getPageForAyah,
  getPageForWord,
  matchesWordRef,
  type PageAyahRange,
} from '@/data/mushafRepository';
import {
  compareWordRef,
  isBlockingErrorClass,
  type RecitationErrorGate,
} from '@/hifdh/errorGate';
import { isWordInTargetSegments } from '@/hifdh/reciteTarget';
import {
  categorizeCheckerErrorClass,
  type CheckerErrorCategory,
} from '@/engine/pronunciation';

export const MAX_SKIP_HIGHLIGHT_WORDS = 6;
export const MAX_SKIP_HIGHLIGHT_AYAHS = 2;
export const SUSPECTED_SILENCE_FALLBACK_MS = 1800;
export const OFF_TRACK_WATCHDOG_MS = 1800;
export const INITIAL_ACQUIRE_WATCHDOG_MS = 4500;
export const ERROR_GATE_REPEAT_HAPTIC_MS = 2000;

export interface PositionJumpDecision {
  accept: boolean;
  reason?: string;
}

/**
 * Enforces Tarteel-style strict cursor & passage integrity:
 * - Blocks out-of-target locks and mid-surah cross-surah teleports (unless valid surah-end continuation)
 * - Blocks any >1-ayah forward skip inside the surah so the error gate freezes on skipped verses
 *   instead of jumping ahead or exposing Blind Mode text past the gap
 * - Blocks any >1-ayah backward jump inside the surah (unless explicitly allowed for Takrar loops)
 *   so same-surah Mutashabih slips don't turn the page backward
 */
export function shouldAcceptPositionLock(options: {
  approvedWord: WordRef | null;
  nextWord: WordRef;
  spanStart: WordRef | null;
  activePage: number;
  targetSegments?: readonly PageAyahRange[];
  allowSurahContinuation?: boolean;
  allowBackwardJump?: boolean;
}): PositionJumpDecision {
  const {
    approvedWord,
    nextWord,
    targetSegments,
    allowSurahContinuation,
    allowBackwardJump = false,
  } = options;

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

  if (
    nextWord.surah === approvedWord.surah &&
    nextWord.ayah - approvedWord.ayah > 1
  ) {
    return { accept: false, reason: 'forward_ayah_skip' };
  }

  if (
    !allowBackwardJump &&
    nextWord.surah === approvedWord.surah &&
    approvedWord.ayah - nextWord.ayah > 1
  ) {
    return { accept: false, reason: 'backward_ayah_jump' };
  }

  return { accept: true };
}

export type UiCheckerDecision =
  | { action: 'ignore'; category: CheckerErrorCategory }
  | { action: 'uncertain'; category: CheckerErrorCategory }
  | { action: 'resolve'; category: CheckerErrorCategory }
  | {
      action: 'confirm';
      category: CheckerErrorCategory;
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
  sessionStartWord?: WordRef | null;
  allowMidPassageStart?: boolean;
}): UiCheckerDecision {
  const {
    event,
    rawWords,
    activeGate,
    approvedWord,
    targetSegments,
    pauseOnMistake = false,
    sessionStartWord,
    allowMidPassageStart = false,
  } = options;

  const category = categorizeCheckerErrorClass(event.errorClass);

  if (event.state === 'suspected') {
    return { action: 'ignore', category };
  }
  if (event.state === 'uncertain') {
    return { action: 'uncertain', category };
  }
  if (event.state === 'resolved') {
    return { action: 'resolve', category };
  }
  if (event.state !== 'confirmed') {
    return { action: 'ignore', category };
  }

  if (category === 'pronunciation') {
    if (
      targetSegments &&
      targetSegments.length > 0 &&
      !isWordInTargetSegments(event.location, targetSegments)
    ) {
      return { action: 'ignore', category };
    }
    if (
      approvedWord &&
      (!targetSegments || targetSegments.length === 0) &&
      event.location.surah !== approvedWord.surah
    ) {
      return { action: 'ignore', category };
    }
    return {
      action: 'confirm',
      category,
      words: [{ ...event.location }],
      blocksProgress: false,
    };
  }

  if (
    allowMidPassageStart &&
    (event.errorClass === 'skipped_passage' || event.errorClass === 'omitted_word')
  ) {
    const lastEventWord = rawWords[rawWords.length - 1] ?? event.location;
    if (!sessionStartWord || compareWordRef(lastEventWord, sessionStartWord) < 0) {
      return { action: 'ignore', category };
    }
  }

  if (
    targetSegments &&
    targetSegments.length > 0 &&
    !isWordInTargetSegments(event.location, targetSegments)
  ) {
    return { action: 'ignore', category };
  }

  // Only suppress future mistakes behind an unresolved gate when Pause on Mistake is ON.
  if (
    pauseOnMistake &&
    activeGate &&
    compareWordRef(event.location, activeGate.lastBlockedWord) > 0
  ) {
    return { action: 'ignore', category };
  }

  if (
    approvedWord &&
    (!targetSegments || targetSegments.length === 0) &&
    event.location.surah !== approvedWord.surah
  ) {
    return { action: 'ignore', category };
  }

  const isLocalWordError =
    event.errorClass === 'wrong_word' || event.errorClass === 'added_word';

  if (isLocalWordError || rawWords.length === 0) {
    return {
      action: 'confirm',
      category,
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
    category,
    words: bounded,
    blocksProgress: pauseOnMistake && isBlockingErrorClass(event.errorClass),
  };
}

export interface OffTrackWatchdogState {
  /** Accumulated continuous speaking duration (ms) since last word advance or watchdog trigger. */
  continuousSpeechMs: number;
  /** Wall timestamp (ms) of the last error haptic vibration while a gate is active. */
  lastErrorHapticAtMs: number | null;
}

/**
 * Evaluates continuous voice activity for the Off-Track Speech Watchdog (>1.8s without word advance)
 * and repeats gate error vibration at most once every 2000 ms while speaking off-track.
 */
export function stepOffTrackWatchdog(options: {
  state: OffTrackWatchdogState;
  deltaMs: number;
  isListening: boolean;
  isSpeaking: boolean;
  hasActiveGate: boolean;
  nowMs: number;
  watchdogThresholdMs?: number;
  repeatHapticIntervalMs?: number;
}): {
  nextState: OffTrackWatchdogState;
  triggerWatchdogGate: boolean;
  repeatErrorHaptic: boolean;
} {
  const {
    state,
    deltaMs,
    isListening,
    isSpeaking,
    hasActiveGate,
    nowMs,
    watchdogThresholdMs = OFF_TRACK_WATCHDOG_MS,
    repeatHapticIntervalMs = ERROR_GATE_REPEAT_HAPTIC_MS,
  } = options;

  if (!isListening) {
    return {
      nextState: { continuousSpeechMs: 0, lastErrorHapticAtMs: null },
      triggerWatchdogGate: false,
      repeatErrorHaptic: false,
    };
  }

  if (!isSpeaking) {
    return {
      nextState: {
        continuousSpeechMs: 0,
        lastErrorHapticAtMs: hasActiveGate ? state.lastErrorHapticAtMs : null,
      },
      triggerWatchdogGate: false,
      repeatErrorHaptic: false,
    };
  }

  if (hasActiveGate) {
    const canRepeat =
      state.lastErrorHapticAtMs === null ||
      nowMs - state.lastErrorHapticAtMs >= repeatHapticIntervalMs;
    return {
      nextState: {
        continuousSpeechMs: 0,
        lastErrorHapticAtMs: canRepeat ? nowMs : state.lastErrorHapticAtMs,
      },
      triggerWatchdogGate: false,
      repeatErrorHaptic: canRepeat,
    };
  }

  const accumulated = state.continuousSpeechMs + Math.max(0, deltaMs);
  if (accumulated > watchdogThresholdMs) {
    return {
      nextState: { continuousSpeechMs: 0, lastErrorHapticAtMs: nowMs },
      triggerWatchdogGate: true,
      repeatErrorHaptic: false,
    };
  }

  return {
    nextState: {
      continuousSpeechMs: accumulated,
      lastErrorHapticAtMs: state.lastErrorHapticAtMs,
    },
    triggerWatchdogGate: false,
    repeatErrorHaptic: false,
  };
}

/**
 * Resolves the next expected word after `approvedWord` (or the passage/page start before locking)
 * so the Off-Track Speech Watchdog or a >1-ayah forward skip pins the Error Gate precisely.
 */
export function findNextExpectedWordForWatchdog(options: {
  approvedWord: WordRef | null;
  fallbackPage: number;
  targetSegments?: readonly PageAyahRange[];
}): WordRef | null {
  const { approvedWord, fallbackPage, targetSegments } = options;

  if (approvedWord) {
    const page = getPageForWord(approvedWord);
    const tokens = getMushafPage(page).recitableTokens;
    const idx = tokens.findIndex((tok) => matchesWordRef(tok, approvedWord));
    if (idx >= 0 && idx + 1 < tokens.length) {
      const nextTok = tokens[idx + 1]!;
      const nextRef: WordRef = {
        surah: nextTok.surah,
        ayah: nextTok.ayah,
        word: nextTok.word,
      };
      if (!targetSegments || targetSegments.length === 0 || isWordInTargetSegments(nextRef, targetSegments)) {
        return nextRef;
      }
      return { ...approvedWord };
    }
    if (page < TOTAL_MUSHAF_PAGES) {
      const nextPageTok = getMushafPage(page + 1).recitableTokens[0];
      if (nextPageTok) {
        const nextRef: WordRef = {
          surah: nextPageTok.surah,
          ayah: nextPageTok.ayah,
          word: nextPageTok.word,
        };
        if (
          targetSegments && targetSegments.length > 0
            ? isWordInTargetSegments(nextRef, targetSegments)
            : nextRef.surah === approvedWord.surah
        ) {
          return nextRef;
        }
      }
    }
    return { ...approvedWord };
  }

  const firstSeg = targetSegments?.[0];
  if (firstSeg) {
    const startPage = getPageForAyah(firstSeg.surah, firstSeg.fromAyah);
    const tok = getMushafPage(startPage).recitableTokens.find(
      (t) => t.surah === firstSeg.surah && t.ayah === firstSeg.fromAyah
    );
    if (tok) {
      return { surah: tok.surah, ayah: tok.ayah, word: tok.word };
    }
    return { surah: firstSeg.surah, ayah: firstSeg.fromAyah, word: 1 };
  }

  const fallbackTok = getMushafPage(fallbackPage).recitableTokens[0];
  return fallbackTok
    ? { surah: fallbackTok.surah, ayah: fallbackTok.ayah, word: fallbackTok.word }
    : null;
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
    sessionStartWord?: WordRef | null;
    allowMidPassageStart?: boolean;
    lastEventWord?: WordRef | null;
  }
): CheckerEvent | null {
  if (event.state !== 'suspected') {
    return null;
  }
  if (
    options.allowMidPassageStart &&
    (event.errorClass === 'skipped_passage' || event.errorClass === 'omitted_word')
  ) {
    const tail = options.lastEventWord ?? event.location;
    if (!options.sessionStartWord || compareWordRef(tail, options.sessionStartWord) < 0) {
      return null;
    }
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
  /** Single non-contiguous jump awaiting a nearby forward lock to confirm. */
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
    segment: clampAnchor(prev.segment),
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

const MAX_CONTIGUOUS_STEP = 3;
const MAX_INITIAL_ACQUIRE_OFFSET = 5;

/**
 * Computes how far Blind Mode should reveal words sequentially and whether the live cursor
 * should move to the incoming lock without ever dumping skipped gaps or leaving the
 * active highlighted word masked.
 */
export function computeContiguousBlindRevealUpdate(options: {
  prevProgress: BlindRevealProgressState | null;
  lockedPage: number;
  lockedPageWordIndex: number;
  lockedSpanStartIndex?: number;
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
    lockedSpanStartIndex,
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
  const continuesFrom = (idx: number) =>
    lockedPageWordIndex - idx <= MAX_CONTIGUOUS_STEP ||
    (lockedSpanStartIndex !== undefined && lockedSpanStartIndex <= idx + 1);

  // The first lock can land farther into the opening words during acquisition.
  if (!state.prefix && !state.segment) {
    const isAtTargetStart =
      targetStartPage === undefined ||
      targetStartWordIndex === undefined ||
      (lockedPage === targetStartPage &&
        lockedPageWordIndex >= targetStartWordIndex &&
        (lockedPageWordIndex - targetStartWordIndex <= MAX_INITIAL_ACQUIRE_OFFSET ||
          (lockedSpanStartIndex !== undefined && lockedSpanStartIndex <= targetStartWordIndex + 1)));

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
      if (!state.segment && continuesFrom(state.prefix.maxLockedIndex)) {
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
      if (continuesFrom(state.segment.maxLockedIndex)) {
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

  // 3. Confirm a pending jump with a nearby forward lock, keeping the skipped gap masked.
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
      lockedPageWordIndex - state.pendingJump.maxLockedIndex <= MAX_CONTIGUOUS_STEP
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

/**
 * Returns true when an already-locked Follow-mode (`free`) listener manually swipes to a
 * different page while ungated so the session unlocks from the old surah/passage and listens
 * unbiased for whichever ayah the user recites next. Before first lock (`lockedWordPage === null`),
 * Follow mode is already globally unbiased across all 604 pages so no session reset is needed.
 */
export function shouldResetSessionForManualPageSwipe(options: {
  isListening: boolean;
  isFreeFollowMode: boolean;
  isScopedTurn: boolean;
  hasActiveGate: boolean;
  activePage: number;
  engineRequestedPage: number | null;
  lockedWordPage: number | null;
  lastManagedPage: number | null;
}): boolean {
  const {
    isListening,
    isFreeFollowMode,
    isScopedTurn,
    hasActiveGate,
    activePage,
    engineRequestedPage,
    lockedWordPage,
    lastManagedPage,
  } = options;
  if (!isListening || !isFreeFollowMode || isScopedTurn || hasActiveGate) {
    return false;
  }
  if (lockedWordPage === null) {
    return false;
  }
  if (engineRequestedPage !== null && activePage === engineRequestedPage) {
    return false;
  }
  if (activePage === lockedWordPage) {
    return false;
  }
  return activePage !== lastManagedPage;
}
