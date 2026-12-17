import type {
  CheckerEvent,
  ErrorClass,
  PositionCandidate,
  PositionEvent,
  WordRef,
} from '@tilawa/core';
import { getMushafPage, getPageForAyah, getSurahMeta } from '@/data/mushafRepository';
import { isPronunciationErrorClass } from '@/engine/pronunciation';
import { compareWordRef } from '@/hifdh/errorGate';
import {
  detectMutashabihatSlip,
  type MutashabihatSlip,
} from '@/hifdh/mutashabihatDetector';

export type PersistedWordEventType =
  | 'confirmed'
  | 'resolved'
  | 'hesitation'
  | 'manual_mark'
  | 'mutashabihat';

export type TakrarRestartKind = 'clean' | 'stumble_restart';

export interface RecordedWordEvent {
  id: string;
  surah: number;
  ayah: number;
  word: number;
  page: number;
  eventType: PersistedWordEventType;
  errorClass: ErrorClass | null;
  latencyMs: number | null;
  mutashabihatPairId: string | null;
  observedText: string | null;
  createdAtMs: number;
}

export interface RecordedTakrarLog {
  id: string;
  surah: number;
  ayahStart: number;
  ayahEnd: number;
  kind: TakrarRestartKind;
  reachedWord: WordRef;
  restartedAtWord: WordRef;
  timeMs: number;
}

export interface PassageRange {
  surah: number;
  fromAyah: number;
  toAyah: number;
}

export interface TakrarTarget extends PassageRange {
  goalCount: number;
  segments?: PassageRange[];
}

export interface SessionReducerConfig {
  hesitationThresholdMs?: number;
  activePassage?: PassageRange | null;
  takrarTarget?: TakrarTarget | null;
  getAyahWordCount?: (surah: number, ayah: number) => number;
  getPageForLocation?: (surah: number, ayah: number) => number;
  startedAtMs?: number;
}

export interface LastLockedPosition {
  ref: WordRef;
  timeMs: number;
  page: number;
}

export interface RecentCheckerFlag {
  id: string;
  state: 'suspected' | 'confirmed';
  ref: WordRef;
  timeMs: number;
}

export interface SessionReducerState {
  startedAtMs: number;
  lastEventTimeMs: number;
  hesitationThresholdMs: number;
  activePassage: PassageRange | null;
  takrarTarget: TakrarTarget | null;
  lastLocked: LastLockedPosition | null;
  passStartRef: WordRef | null;
  farthestInPass: WordRef | null;
  passHadCheckerFlag: boolean;
  passHadConfirmedMistake: boolean;
  passCompletedCleanly: boolean;
  recentCheckerFlag: RecentCheckerFlag | null;
  latestPositionObserved: PositionCandidate[];
  takrarCleanCount: number;
  takrarStumbleCount: number;
  takrarLogs: RecordedTakrarLog[];
  wordEvents: RecordedWordEvent[];
  pendingSuspected: Record<string, CheckerEvent>;
  recordedCheckerIds: Record<string, PersistedWordEventType>;
  recordedHesitationCoords: Record<string, true>;
  confirmedCount: number;
  resolvedCount: number;
  hesitationCount: number;
  uncertainCount: number;
  skippedPassageCount: number;
  mutashabihatCount: number;
  pagesVisited: number[];
  distinctWordsCount: number;
  visitedWordCoords: Record<string, true>;
  latestMutashabihatSlip: MutashabihatSlip | null;
}

export interface SessionReducerOptions {
  getAyahWordCount?: (surah: number, ayah: number) => number;
  getPageForLocation?: (surah: number, ayah: number) => number;
}

export const DEFAULT_HESITATION_THRESHOLD_MS = 2500;
const STUMBLE_FLAG_WINDOW_MS = 12000;
const STUMBLE_FLAG_WORDS = 4;

const ayahLengthCache = new Map<string, number>();

export function defaultGetAyahWordCount(surah: number, ayah: number): number {
  const key = `${surah}:${ayah}`;
  const cached = ayahLengthCache.get(key);
  if (cached !== undefined) return cached;

  const meta = getSurahMeta(surah);
  const page = getPageForAyah(surah, ayah);
  const endPage = meta?.endPage ?? page;
  let maxWord = 0;

  for (let p = page; p <= Math.min(endPage, page + 2); p++) {
    const pageData = getMushafPage(p);
    for (const tok of pageData.recitableTokens) {
      if (tok.surah === surah && tok.ayah === ayah) {
        const tokEnd = tok.wordEnd ?? tok.word;
        if (tokEnd > maxWord) maxWord = tokEnd;
      }
    }
    const lastTok = pageData.recitableTokens[pageData.recitableTokens.length - 1];
    if (maxWord > 0 && lastTok && (lastTok.surah !== surah || lastTok.ayah !== ayah)) {
      break;
    }
  }

  const count = Math.max(1, maxWord);
  ayahLengthCache.set(key, count);
  return count;
}

function coordKey(ref: WordRef): string {
  return `${ref.surah}:${ref.ayah}:${ref.word}`;
}

function getTargetSegments(
  takrarTarget: TakrarTarget | null,
  activePassage: PassageRange | null
): PassageRange[] | null {
  if (takrarTarget) {
    return takrarTarget.segments && takrarTarget.segments.length > 0
      ? takrarTarget.segments
      : [takrarTarget];
  }
  return activePassage ? [activePassage] : null;
}

function isWithinSegments(ref: WordRef, segments: readonly PassageRange[] | null): boolean {
  if (!segments || segments.length === 0) return true;
  return segments.some(
    (range) => ref.surah === range.surah && ref.ayah >= range.fromAyah && ref.ayah <= range.toAyah
  );
}

function isWithinLoopScope(ref: WordRef, segments: readonly PassageRange[]): boolean {
  if (isWithinSegments(ref, segments)) return true;
  const lastSeg = segments[segments.length - 1];
  if (!lastSeg) return false;
  // Tolerate 1-ayah overshoot immediately past the target tail right before tracker snaps back.
  return ref.surah === lastSeg.surah && ref.ayah === lastSeg.toAyah + 1 && ref.word <= 4;
}

function approxWordDelta(
  prev: WordRef,
  next: WordRef,
  getAyahWordCount: (surah: number, ayah: number) => number
): number {
  if (prev.surah !== next.surah) return 999;
  if (prev.ayah === next.ayah) return prev.word - next.word;
  let delta = prev.word;
  for (let a = next.ayah; a < prev.ayah; a++) {
    delta += getAyahWordCount(prev.surah, a);
  }
  return delta - next.word;
}

export function createSessionReducerState(
  config: SessionReducerConfig = {}
): SessionReducerState {
  return {
    startedAtMs: config.startedAtMs ?? Date.now(),
    lastEventTimeMs: 0,
    hesitationThresholdMs:
      config.hesitationThresholdMs ?? DEFAULT_HESITATION_THRESHOLD_MS,
    activePassage: config.activePassage ?? null,
    takrarTarget: config.takrarTarget ?? null,
    lastLocked: null,
    passStartRef: null,
    farthestInPass: null,
    passHadCheckerFlag: false,
    passHadConfirmedMistake: false,
    passCompletedCleanly: false,
    recentCheckerFlag: null,
    latestPositionObserved: [],
    takrarCleanCount: 0,
    takrarStumbleCount: 0,
    takrarLogs: [],
    wordEvents: [],
    pendingSuspected: {},
    recordedCheckerIds: {},
    recordedHesitationCoords: {},
    confirmedCount: 0,
    resolvedCount: 0,
    hesitationCount: 0,
    uncertainCount: 0,
    skippedPassageCount: 0,
    mutashabihatCount: 0,
    pagesVisited: [],
    distinctWordsCount: 0,
    visitedWordCoords: {},
    latestMutashabihatSlip: null,
  };
}

function hasReachedTargetTail(params: {
  farthest: WordRef;
  takrarTarget: TakrarTarget | null;
  getAyahWordCount: (surah: number, ayah: number) => number;
}): boolean {
  const { farthest, takrarTarget, getAyahWordCount } = params;
  if (!takrarTarget) {
    const endWordCount = getAyahWordCount(farthest.surah, farthest.ayah);
    const threshold = endWordCount >= 4 ? endWordCount - 1 : endWordCount;
    return farthest.word >= threshold;
  }
  const segs =
    takrarTarget.segments && takrarTarget.segments.length > 0
      ? takrarTarget.segments
      : [takrarTarget];
  const lastSeg = segs[segs.length - 1]!;
  if (farthest.surah === lastSeg.surah && farthest.ayah === lastSeg.toAyah) {
    const endWordCount = getAyahWordCount(lastSeg.surah, lastSeg.toAyah);
    const threshold = endWordCount >= 4 ? endWordCount - 1 : endWordCount;
    return farthest.word >= threshold;
  }
  return (
    farthest.surah === lastSeg.surah &&
    farthest.ayah === lastSeg.toAyah + 1
  );
}

function hasReachedTargetCompletion(params: {
  farthest: WordRef;
  restartedAt: WordRef;
  takrarTarget: TakrarTarget | null;
  getAyahWordCount: (surah: number, ayah: number) => number;
}): boolean {
  const { farthest, restartedAt, takrarTarget, getAyahWordCount } = params;
  if (takrarTarget) {
    const segs =
      takrarTarget.segments && takrarTarget.segments.length > 0
        ? takrarTarget.segments
        : [takrarTarget];
    const firstSeg = segs[0]!;
    if (!hasReachedTargetTail({ farthest, takrarTarget, getAyahWordCount })) {
      return false;
    }
    if (restartedAt.surah !== firstSeg.surah) return false;
    const firstWordCount = getAyahWordCount(firstSeg.surah, firstSeg.fromAyah);
    const startWindow = Math.max(4, Math.ceil(firstWordCount * 0.7));
    if (restartedAt.ayah === firstSeg.fromAyah && restartedAt.word <= startWindow) {
      return true;
    }
    const totalAyahs = segs.reduce((sum, s) => sum + (s.toAyah - s.fromAyah + 1), 0);
    return (
      totalAyahs >= 2 &&
      firstWordCount <= 5 &&
      restartedAt.ayah === firstSeg.fromAyah + 1 &&
      restartedAt.word <= 3
    );
  }

  // Without an explicit block target: same surah restart near opening after reaching ayah tail.
  if (farthest.surah !== restartedAt.surah) return false;
  const endWordCount = getAyahWordCount(farthest.surah, farthest.ayah);
  return farthest.word >= Math.max(1, endWordCount - 1) && restartedAt.word <= 3;
}

export function finalizeCurrentTakrarPass(
  state: SessionReducerState,
  timeMs = state.lastEventTimeMs,
  options: SessionReducerOptions = {}
): { state: SessionReducerState; kind: TakrarRestartKind | null } {
  const getAyahWordCount = options.getAyahWordCount ?? defaultGetAyahWordCount;
  const target = state.takrarTarget;
  const farthest = state.farthestInPass;
  if (!target || !farthest) {
    return { state, kind: null };
  }

  const reachedTail = hasReachedTargetTail({
    farthest,
    takrarTarget: target,
    getAyahWordCount,
  });
  if (!reachedTail) {
    return { state, kind: null };
  }

  const segs =
    target.segments && target.segments.length > 0 ? target.segments : [target];
  const firstSeg = segs[0]!;
  const isClean = !state.passHadConfirmedMistake;
  const kind: TakrarRestartKind = isClean ? 'clean' : 'stumble_restart';

  const log: RecordedTakrarLog = {
    id: `tak_${state.takrarLogs.length + 1}_${Math.round(timeMs)}`,
    surah: firstSeg.surah,
    ayahStart: firstSeg.fromAyah,
    ayahEnd: farthest.ayah,
    kind,
    reachedWord: farthest,
    restartedAtWord: { surah: firstSeg.surah, ayah: firstSeg.fromAyah, word: 1 },
    timeMs,
  };

  return {
    kind,
    state: {
      ...state,
      lastEventTimeMs: Math.max(state.lastEventTimeMs, timeMs),
      lastLocked: null,
      passStartRef: null,
      farthestInPass: null,
      passHadCheckerFlag: false,
      passHadConfirmedMistake: false,
      passCompletedCleanly: false,
      recentCheckerFlag: null,
      pendingSuspected: {},
      recordedHesitationCoords: {},
      takrarCleanCount: state.takrarCleanCount + (isClean ? 1 : 0),
      takrarStumbleCount: state.takrarStumbleCount + (isClean ? 0 : 1),
      takrarLogs: [...state.takrarLogs, log],
    },
  };
}

export function reduceSessionEvent(
  state: SessionReducerState,
  event: PositionEvent | CheckerEvent,
  options: SessionReducerOptions = {}
): SessionReducerState {
  const getAyahWordCount = options.getAyahWordCount ?? defaultGetAyahWordCount;
  const getPage = options.getPageForLocation ?? getPageForAyah;

  if (event.type === 'position') {
    const primary = event.observed[0];
    if (event.state !== 'locked' || !primary) {
      if (event.observed.length > 0 && event.observed !== state.latestPositionObserved) {
        return {
          ...state,
          latestPositionObserved: event.observed,
          lastEventTimeMs: Math.max(state.lastEventTimeMs, event.timeMs),
        };
      }
      return state;
    }

    const nextRef = primary.word;
    const nextPage = getPage(nextRef.surah, nextRef.ayah);
    const key = coordKey(nextRef);
    const nowTimeMs = Math.max(state.lastEventTimeMs, event.timeMs);

    let pagesVisited = state.pagesVisited;
    if (!pagesVisited.includes(nextPage)) {
      pagesVisited = [...pagesVisited, nextPage];
    }

    let visitedWordCoords = state.visitedWordCoords;
    let distinctWordsCount = state.distinctWordsCount;
    if (!visitedWordCoords[key]) {
      visitedWordCoords = { ...visitedWordCoords, [key]: true };
      distinctWordsCount += 1;
    }

    const prev = state.lastLocked;
    if (!prev) {
      return {
        ...state,
        lastEventTimeMs: nowTimeMs,
        latestPositionObserved: event.observed,
        lastLocked: { ref: nextRef, timeMs: event.timeMs, page: nextPage },
        passStartRef: nextRef,
        farthestInPass: nextRef,
        passCompletedCleanly:
          hasReachedTargetTail({
            farthest: nextRef,
            takrarTarget:
              state.takrarTarget ??
              (state.activePassage ? { ...state.activePassage, goalCount: 1 } : null),
            getAyahWordCount,
          }) && !state.passHadConfirmedMistake,
        pagesVisited,
        visitedWordCoords,
        distinctWordsCount,
      };
    }

    const cmp = compareWordRef(nextRef, prev.ref);

    // 1. Forward progress -> check mid-ayah hesitation latency & track pass completion
    if (cmp > 0) {
      const sameAyah =
        prev.ref.surah === nextRef.surah && prev.ref.ayah === nextRef.ayah;
      const deltaMs = event.timeMs - prev.timeMs;

      let wordEvents = state.wordEvents;
      let hesitationCount = state.hesitationCount;
      let recordedHesitationCoords = state.recordedHesitationCoords;

      // Ignore ayah-boundary breath pauses: only flag mid-ayah latency above threshold.
      if (
        sameAyah &&
        deltaMs > state.hesitationThresholdMs &&
        !recordedHesitationCoords[key]
      ) {
        recordedHesitationCoords = { ...recordedHesitationCoords, [key]: true };
        hesitationCount += 1;
        wordEvents = [
          ...wordEvents,
          {
            id: `hes_${wordEvents.length + 1}_${key}_${Math.round(event.timeMs)}`,
            surah: nextRef.surah,
            ayah: nextRef.ayah,
            word: nextRef.word,
            page: nextPage,
            eventType: 'hesitation',
            errorClass: null,
            latencyMs: Math.round(deltaMs),
            mutashabihatPairId: null,
            observedText: null,
            createdAtMs: state.startedAtMs + event.timeMs,
          },
        ];
      }

      const farthest =
        !state.farthestInPass || compareWordRef(nextRef, state.farthestInPass) > 0
          ? nextRef
          : state.farthestInPass;

      // If reciter continued cleanly several words past an earlier suspected glitch, keep tracking pass state.
      let recentFlag = state.recentCheckerFlag;
      if (
        recentFlag &&
        recentFlag.state === 'suspected' &&
        (nextRef.surah !== recentFlag.ref.surah ||
          nextRef.ayah !== recentFlag.ref.ayah ||
          nextRef.word - recentFlag.ref.word >= STUMBLE_FLAG_WORDS)
      ) {
        recentFlag = null;
      }

      const tailScope =
        state.takrarTarget ??
        (state.activePassage ? { ...state.activePassage, goalCount: 1 } : null);
      const reachedEndWord = hasReachedTargetTail({
        farthest,
        takrarTarget: tailScope,
        getAyahWordCount,
      });

      return {
        ...state,
        lastEventTimeMs: nowTimeMs,
        latestPositionObserved: event.observed,
        lastLocked: { ref: nextRef, timeMs: event.timeMs, page: nextPage },
        farthestInPass: farthest,
        passCompletedCleanly: reachedEndWord && !state.passHadConfirmedMistake,
        recentCheckerFlag: recentFlag,
        wordEvents,
        hesitationCount,
        recordedHesitationCoords,
        pagesVisited,
        visitedWordCoords,
        distinctWordsCount,
      };
    }

    // 2. Same coordinate repeated: refresh timestamp baseline & observed
    if (cmp === 0) {
      return {
        ...state,
        lastEventTimeMs: nowTimeMs,
        latestPositionObserved: event.observed,
        lastLocked: { ref: nextRef, timeMs: event.timeMs, page: nextPage },
      };
    }

    // 3. Backward jump (cmp < 0) -> Evaluate clean Takrar completion vs stumble restart
    const targetSegs = getTargetSegments(state.takrarTarget, state.activePassage);
    const sameSurah = prev.ref.surah === nextRef.surah;
    const backDelta = approxWordDelta(prev.ref, nextRef, getAyahWordCount);
    const inScope = state.takrarTarget
      ? isWithinLoopScope(nextRef, targetSegs!) && isWithinLoopScope(prev.ref, targetSegs!)
      : sameSurah &&
        (targetSegs
          ? isWithinSegments(nextRef, targetSegs)
          : prev.ref.ayah - nextRef.ayah <= 12);

    if (!inScope) {
      // Moved to a different surah / passage outside loop scope; start a fresh pass cleanly.
      return {
        ...state,
        lastEventTimeMs: nowTimeMs,
        latestPositionObserved: event.observed,
        lastLocked: { ref: nextRef, timeMs: event.timeMs, page: nextPage },
        passStartRef: nextRef,
        farthestInPass: nextRef,
        passHadCheckerFlag: false,
        passHadConfirmedMistake: false,
        passCompletedCleanly: false,
        recentCheckerFlag: null,
        pendingSuspected: {},
        pagesVisited,
        visitedWordCoords,
        distinctWordsCount,
      };
    }

    const farthest = state.farthestInPass ?? prev.ref;
    const recentFlag = state.recentCheckerFlag;
    const flagImmediatelyPrecededJump =
      recentFlag !== null &&
      event.timeMs - recentFlag.timeMs <= STUMBLE_FLAG_WINDOW_MS &&
      (recentFlag.state === 'confirmed' ||
        approxWordDelta(prev.ref, recentFlag.ref, getAyahWordCount) <= STUMBLE_FLAG_WORDS);

    const reachedTargetEnd = hasReachedTargetCompletion({
      farthest,
      restartedAt: nextRef,
      takrarTarget: state.takrarTarget,
      getAyahWordCount,
    });

    const isMeaningfulRestart =
      backDelta >= 2 ||
      nextRef.surah !== prev.ref.surah ||
      nextRef.ayah < prev.ref.ayah ||
      flagImmediatelyPrecededJump ||
      state.passHadCheckerFlag ||
      reachedTargetEnd;

    if (!isMeaningfulRestart) {
      return {
        ...state,
        lastEventTimeMs: nowTimeMs,
        latestPositionObserved: event.observed,
        lastLocked: { ref: nextRef, timeMs: event.timeMs, page: nextPage },
      };
    }

    const isCleanTakrar =
      reachedTargetEnd &&
      !state.passHadConfirmedMistake &&
      !(flagImmediatelyPrecededJump && recentFlag?.state === 'confirmed');
    const kind: TakrarRestartKind = isCleanTakrar ? 'clean' : 'stumble_restart';

    const log: RecordedTakrarLog = {
      id: `tak_${state.takrarLogs.length + 1}_${Math.round(event.timeMs)}`,
      surah: nextRef.surah,
      ayahStart: nextRef.ayah,
      ayahEnd: Math.max(nextRef.ayah, farthest.ayah),
      kind,
      reachedWord: farthest,
      restartedAtWord: nextRef,
      timeMs: event.timeMs,
    };

    return {
      ...state,
      lastEventTimeMs: nowTimeMs,
      latestPositionObserved: event.observed,
      lastLocked: { ref: nextRef, timeMs: event.timeMs, page: nextPage },
      passStartRef: nextRef,
      farthestInPass: nextRef,
      passHadCheckerFlag: false,
      passHadConfirmedMistake: false,
      passCompletedCleanly: false,
      recentCheckerFlag: null,
      pendingSuspected: {},
      // Reset per-pass hesitation dedup so future repetitions can track new hesitations cleanly.
      recordedHesitationCoords: {},
      takrarCleanCount: state.takrarCleanCount + (isCleanTakrar ? 1 : 0),
      takrarStumbleCount: state.takrarStumbleCount + (isCleanTakrar ? 0 : 1),
      takrarLogs: [...state.takrarLogs, log],
      pagesVisited,
      visitedWordCoords,
      distinctWordsCount,
    };
  }

  if (event.type === 'checker') {
    const nowTimeMs = Math.max(state.lastEventTimeMs, event.timeMs);
    if (isPronunciationErrorClass(event.errorClass)) {
      // Tajweed / pronunciation notes are tracked separately so memorization accuracy & FSRS stay pure.
      return { ...state, lastEventTimeMs: nowTimeMs };
    }
    const targetSegs = getTargetSegments(state.takrarTarget, null);
    const insideTakrarTarget =
      !targetSegs || isWithinSegments(event.location, targetSegs);

    if (event.state === 'suspected') {
      if (!insideTakrarTarget) {
        return { ...state, lastEventTimeMs: nowTimeMs };
      }
      return {
        ...state,
        lastEventTimeMs: nowTimeMs,
        passHadCheckerFlag: true,
        recentCheckerFlag: {
          id: event.id,
          state: 'suspected',
          ref: event.location,
          timeMs: event.timeMs,
        },
        pendingSuspected: {
          ...state.pendingSuspected,
          [event.id]: event,
        },
      };
    }

    if (event.state === 'uncertain') {
      const nextPending = { ...state.pendingSuspected };
      delete nextPending[event.id];
      const clearedRecent =
        state.recentCheckerFlag?.id === event.id ? null : state.recentCheckerFlag;
      const hasRemainingSuspected = Object.keys(nextPending).length > 0;
      const hadConfirmedThisPass =
        state.passHadConfirmedMistake ||
        (state.recentCheckerFlag !== null &&
          state.recentCheckerFlag.id !== event.id &&
          state.recentCheckerFlag.state === 'confirmed');
      return {
        ...state,
        lastEventTimeMs: nowTimeMs,
        pendingSuspected: nextPending,
        recentCheckerFlag: clearedRecent,
        passHadCheckerFlag: hasRemainingSuspected || hadConfirmedThisPass,
        uncertainCount: insideTakrarTarget ? state.uncertainCount + 1 : state.uncertainCount,
      };
    }

    if (event.state === 'resolved') {
      const nextPending = { ...state.pendingSuspected };
      delete nextPending[event.id];

      // Only log self-corrections once per checker event id.
      if (state.recordedCheckerIds[event.id]) {
        return {
          ...state,
          lastEventTimeMs: nowTimeMs,
          pendingSuspected: nextPending,
        };
      }

      const page = getPage(event.location.surah, event.location.ayah);
      const clearedRecent =
        state.recentCheckerFlag?.id === event.id ? null : state.recentCheckerFlag;
      const hasRemainingSuspected = Object.keys(nextPending).length > 0;

      if (!insideTakrarTarget) {
        return {
          ...state,
          lastEventTimeMs: nowTimeMs,
          pendingSuspected: nextPending,
          recentCheckerFlag: clearedRecent,
          passHadCheckerFlag: hasRemainingSuspected || state.passHadConfirmedMistake,
        };
      }

      const recorded: RecordedWordEvent = {
        id: event.id,
        surah: event.location.surah,
        ayah: event.location.ayah,
        word: event.location.word,
        page,
        eventType: 'resolved',
        errorClass: event.errorClass,
        latencyMs: null,
        mutashabihatPairId: null,
        observedText: event.observed ?? null,
        createdAtMs: state.startedAtMs + event.timeMs,
      };

      return {
        ...state,
        lastEventTimeMs: nowTimeMs,
        pendingSuspected: nextPending,
        recentCheckerFlag: clearedRecent,
        passHadCheckerFlag: hasRemainingSuspected || state.passHadConfirmedMistake,
        recordedCheckerIds: {
          ...state.recordedCheckerIds,
          [event.id]: 'resolved',
        },
        resolvedCount: state.resolvedCount + 1,
        wordEvents: [...state.wordEvents, recorded],
      };
    }

    if (event.state === 'confirmed') {
      const nextPending = { ...state.pendingSuspected };
      delete nextPending[event.id];

      if (!insideTakrarTarget) {
        return {
          ...state,
          lastEventTimeMs: nowTimeMs,
          pendingSuspected: nextPending,
        };
      }

      if (state.recordedCheckerIds[event.id] === 'confirmed') {
        return {
          ...state,
          lastEventTimeMs: nowTimeMs,
          pendingSuspected: nextPending,
        };
      }

      const page = getPage(event.location.surah, event.location.ayah);
      const slip = detectMutashabihatSlip({
        checker: event,
        positionObserved: state.latestPositionObserved,
      });

      const recorded: RecordedWordEvent = {
        id: event.id,
        surah: event.location.surah,
        ayah: event.location.ayah,
        word: event.location.word,
        page,
        eventType: slip ? 'mutashabihat' : 'confirmed',
        errorClass: event.errorClass,
        latencyMs: null,
        mutashabihatPairId: slip?.pairId ?? null,
        observedText: event.observed ?? null,
        createdAtMs: state.startedAtMs + event.timeMs,
      };

      return {
        ...state,
        lastEventTimeMs: nowTimeMs,
        passHadCheckerFlag: true,
        passHadConfirmedMistake: true,
        passCompletedCleanly: false,
        recentCheckerFlag: {
          id: event.id,
          state: 'confirmed',
          ref: event.location,
          timeMs: event.timeMs,
        },
        pendingSuspected: nextPending,
        recordedCheckerIds: {
          ...state.recordedCheckerIds,
          [event.id]: 'confirmed',
        },
        confirmedCount: state.confirmedCount + 1,
        skippedPassageCount:
          state.skippedPassageCount +
          (event.errorClass === 'skipped_passage' ? 1 : 0),
        mutashabihatCount: state.mutashabihatCount + (slip ? 1 : 0),
        latestMutashabihatSlip: slip ?? state.latestMutashabihatSlip,
        wordEvents: [...state.wordEvents, recorded],
      };
    }
  }

  return state;
}

export function reduceEventStream(
  events: readonly (PositionEvent | CheckerEvent)[],
  config: SessionReducerConfig = {}
): SessionReducerState {
  let state = createSessionReducerState(config);
  const options: SessionReducerOptions = {
    getAyahWordCount: config.getAyahWordCount,
    getPageForLocation: config.getPageForLocation,
  };
  for (const event of events) {
    state = reduceSessionEvent(state, event, options);
  }
  return state;
}
