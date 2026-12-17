import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { setAudioModeAsync } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import type {
  CheckerEvent,
  EngineEvent,
  PositionEvent,
  WordRef,
} from '@tilawa/core';
import {
  getRatilDatabase,
  type RatilDatabase,
  type SaveSessionResult,
} from '@/data/db';
import {
  getMushafPage,
  getPageAyahRanges,
  getPageForAyah,
  getPageForWord,
  getSurahMeta,
  matchesWordRef,
  wordCoordKey,
  type MushafPageData,
  type MushafWordToken,
} from '@/data/mushafRepository';
import { AudioCaptureService } from '@/engine/AudioCaptureService';
import {
  AudioCoalescingPump,
  LIVE_CONFIRM_POLICY,
  SpeechGate,
  getCheckerHighlightWords,
  type RecitationSessionHandle,
} from '@/engine/RecitationEngineAdapter';
import {
  DEFAULT_PRONUNCIATION_CLASSES,
  buildSessionPronunciationPolicy,
  normalizePronunciationClasses,
  toPronunciationNoteSummary,
  togglePronunciationRuleSelection,
  type PronunciationFeedbackMode,
  type PronunciationNoteSummary,
  type PronunciationRuleGroup,
} from '@/engine/pronunciation';
import {
  addBufferedPronunciationNote,
  applyScopedStopPronunciationCleanup,
  partitionPronunciationBuffer,
  resolvePronunciationBufferEntry,
  type BufferedPronunciationNote,
} from '@/state/pronunciationReviewBuffer';
import {
  computePageStartFrontier,
  resolvePassageStartWordIndex,
  type RecallFrontier,
} from '@/hifdh/autoRevealController';
import {
  activateErrorGate,
  compareWordRef,
  stepErrorGateOnPosition,
  tapErrorGateWord,
  type RecitationErrorGate,
} from '@/hifdh/errorGate';
import {
  formatGradeLabel,
  formatSurahName,
  tCurrent,
} from '@/i18n/useI18n';
import type { MutashabihatSlip } from '@/hifdh/mutashabihatDetector';
import {
  computeTargetProgress,
  defaultAyahRangeForPage,
  isPageWithinTarget,
  isWordAtTargetTail,
  isWordInTargetSegments,
  normalizeAyahRange,
  resolveReciteTarget,
  type AyahRangeSelection,
  type ReciteTargetScope,
  type ResolvedReciteTarget,
} from '@/hifdh/reciteTarget';
import {
  DEFAULT_HESITATION_THRESHOLD_MS,
  createSessionReducerState,
  finalizeCurrentTakrarPass,
  reduceSessionEvent,
  type PassageRange,
  type SessionReducerState,
  type TakrarTarget,
} from '@/hifdh/sessionReducer';
import type { ReciteSubMode } from '@/state/appMode';
import {
  INITIAL_ACQUIRE_WATCHDOG_MS,
  OFF_TRACK_WATCHDOG_MS,
  SUSPECTED_SILENCE_FALLBACK_MS,
  clampBlindRevealProgress,
  computeContiguousBlindRevealUpdate,
  createBlindRevealAnchorState,
  evaluateCheckerEventForUi,
  findNextExpectedWordForWatchdog,
  flushRecitationSessionOnStop,
  shouldAcceptPositionLock,
  shouldPromoteSuspectedEventOnSilence,
  shouldResetSessionForManualPageSwipe,
  stepOffTrackWatchdog,
  type BlindRevealProgressState,
  type OffTrackWatchdogState,
} from '@/state/recitationErrorPolicy';
import { useHeatmapOverlay } from '@/state/useHeatmapOverlay';
import { useModelBootstrap } from '@/state/useModelBootstrap';
import {
  hasPersistedUxStateFile,
  loadUxStateSync,
  patchUxState,
  resolveRestoredPassageSelection,
} from '@/state/uxPersistence';
import { triggerRatilHaptic } from '@/theme/motion';
import type { SettingsContentProps } from '@/ui/components/SettingsSheet';
import type { WordErrorTone } from '@/ui/components/WordToken';
import type { MushafThemeId, ThemePalette } from '@/ui/theme';

const KEEP_AWAKE_TAG = 'ratil-mushaf-reader';
const MISTAKE_TOAST_TTL_MS = 4500;
const EMPTY_BLOCKED_IDS: Readonly<Record<string, true>> = {};

function buildBlockedWordIdMap(
  gate: RecitationErrorGate | null
): Readonly<Record<string, true>> {
  if (!gate || gate.blockedWords.length === 0) {
    return EMPTY_BLOCKED_IDS;
  }
  const map: Record<string, true> = {};
  for (const w of gate.blockedWords) {
    const p = getPageForWord(w);
    const tok = getMushafPage(p).recitableTokens.find((t) => matchesWordRef(t, w));
    if (tok) {
      map[tok.id] = true;
    } else {
      map[wordCoordKey(w.surah, w.ayah, w.word)] = true;
    }
  }
  return map;
}

function expandWordsForMatchedToken(word: WordRef): WordRef[] {
  const page = getPageForWord(word);
  const tok = getMushafPage(page).recitableTokens.find((t) => matchesWordRef(t, word));
  if (!tok || tok.wordEnd === undefined || tok.wordEnd <= tok.word) {
    return [{ surah: word.surah, ayah: word.ayah, word: word.word }];
  }
  const expanded: WordRef[] = [];
  for (let w = tok.word; w <= tok.wordEnd; w++) {
    expanded.push({ surah: tok.surah, ayah: tok.ayah, word: w });
  }
  return expanded;
}

function buildSyntheticCheckerEvent(
  id: string,
  errorClass: CheckerEvent['errorClass'],
  location: WordRef
): CheckerEvent {
  return {
    type: 'checker',
    v: 1,
    id,
    timeMs: Date.now(),
    state: 'confirmed',
    errorClass,
    location,
    confidence: 1,
  };
}

function getRepeatPassage(
  target: ResolvedReciteTarget,
  targetSurah = target.primaryPassage.surah
): PassageRange {
  const matching = target.segments.filter((seg) => seg.surah === targetSurah);
  if (matching.length > 0) {
    return {
      surah: targetSurah,
      fromAyah: matching[0]!.fromAyah,
      toAyah: matching[matching.length - 1]!.toAyah,
    };
  }

  return {
    surah: targetSurah,
    fromAyah: 1,
    toAyah: getSurahMeta(targetSurah)?.versesCount ?? 1,
  };
}

function isLastWordOfPassage(word: WordRef, passage: PassageRange): boolean {
  if (word.surah !== passage.surah || word.ayah !== passage.toAyah) return false;
  const endPage = getPageForAyah(passage.surah, passage.toAyah);
  const tokens = getMushafPage(endPage).recitableTokens;
  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    const tok = tokens[i]!;
    if (tok.surah === passage.surah && tok.ayah === passage.toAyah) {
      return word.word >= tok.word;
    }
  }
  return false;
}

function pageFromCoordKey(key: string): number {
  const first = key.indexOf(':');
  const second = key.indexOf(':', first + 1);
  if (first <= 0 || second <= first) return 1;
  const surah = Number(key.slice(0, first));
  const ayah = Number(key.slice(first + 1, second));
  if (!Number.isInteger(surah) || !Number.isInteger(ayah)) return 1;
  return getPageForAyah(surah, ayah);
}

export interface ScopedTurnRecitationOptions {
  passage: PassageRange;
  startPage: number;
  preserveHighlights?: boolean;
  suppressPageNavigation?: boolean;
  onTurnWordLocked?: (
    word: WordRef,
    errorGateActive: boolean,
    isOvershoot: boolean
  ) => void;
  onTurnGateCleared?: (lastWord: WordRef | null) => void;
  onTurnCheckerBlocked?: () => void;
  onTurnCheckerConfirmed?: (
    words: readonly WordRef[],
    event: CheckerEvent,
    blocksProgress: boolean
  ) => void;
  onTurnCheckerResolved?: (words: readonly WordRef[], eventId: string) => void;
  onTurnHesitation?: (word: WordRef, eventId: string) => void;
  onTurnEngineError?: (message: string) => void;
}

export interface UseRecitationSessionOptions {
  activePage: number;
  activePageRef: React.MutableRefObject<number>;
  activePageData: MushafPageData;
  requestPage: (page: number) => void;
  clearNavigationLocks: () => void;
  onOpenSettings?: () => void;
  onResetRevealForSessionStart: (initialFloor?: RecallFrontier | null) => void;
  onAdvanceRevealProgress: (page: number, count: number) => void;
  onClampRevealProgress: (page: number, count: number) => void;
  onManualRevealWord: (wordId: string) => void;
  onInspectTajweedNote?: (note: PronunciationNoteSummary, page: number) => void;
}

interface HandleEventOptions {
  fromStopFlush?: boolean;
  fromSilenceFallback?: boolean;
}

export function useRecitationSession({
  activePage,
  activePageRef,
  activePageData,
  requestPage,
  clearNavigationLocks,
  onResetRevealForSessionStart,
  onAdvanceRevealProgress,
  onClampRevealProgress,
  onManualRevealWord,
  onInspectTajweedNote,
}: UseRecitationSessionOptions) {
  const [initialUx] = useState(() => loadUxStateSync());
  const [initialSelection] = useState(() =>
    resolveRestoredPassageSelection(
      activePage,
      initialUx.reciteAyahRange,
      initialUx.reciteSurahId
    )
  );
  const [reciteSubMode, setReciteSubModeState] = useState<ReciteSubMode>(
    initialUx.reciteSubMode
  );
  const [takrarGoal, setTakrarGoalState] = useState(initialUx.takrarGoal);
  const [targetScope, setTargetScopeState] = useState<ReciteTargetScope>(
    initialUx.targetScope
  );
  const [ayahRange, setAyahRangeState] = useState<AyahRangeSelection>(
    initialSelection.ayahRange
  );
  const [targetSurahId, setTargetSurahIdState] = useState<number>(initialSelection.surahId);
  const [takrarCount, setTakrarCount] = useState(0);
  const [takrarStumbleCount, setTakrarStumbleCount] = useState(0);

  const [vibrateOnMistake, setVibrateOnMistake] = useState(initialUx.vibrateOnMistake);
  const [pauseOnMistake, setPauseOnMistake] = useState(initialUx.pauseOnMistake);
  const [pronunciationFeedback, setPronunciationFeedbackState] =
    useState<PronunciationFeedbackMode>(initialUx.pronunciationFeedback);
  const [pronunciationClasses, setPronunciationClassesState] =
    useState<PronunciationRuleGroup[]>(() =>
      initialUx.pronunciationClasses.length > 0
        ? initialUx.pronunciationClasses
        : [...DEFAULT_PRONUNCIATION_CLASSES]
    );

  const [reviewNotice, setReviewNotice] = useState<string | null>(null);
  const [tajweedReviewNotice, setTajweedReviewNotice] = useState<string | null>(null);
  const [activeToastSlip, setActiveToastSlip] = useState<MutashabihatSlip | null>(null);
  const [modalMutashabihatSlip, setModalMutashabihatSlip] =
    useState<MutashabihatSlip | null>(null);
  const [activeToastMistake, setActiveToastMistake] = useState<CheckerEvent | null>(null);

  const [isListening, setIsListening] = useState(false);
  const [startingMic, setStartingMic] = useState(false);
  const [isVoiceSearching, setIsVoiceSearching] = useState(false);
  const [lockedWord, setLockedWord] = useState<WordRef | null>(null);
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
  const [blockedWordIds, setBlockedWordIds] =
    useState<Readonly<Record<string, true>>>(EMPTY_BLOCKED_IDS);

  const [mistakeHighlights, setMistakeHighlights] = useState<
    Record<string, { keys: string[]; tone: 'hesitation' | 'confirmed' | 'resolved' }>
  >({});
  const [pronunciationNotesByWord, setPronunciationNotesByWord] = useState<
    Record<string, PronunciationNoteSummary>
  >({});
  const pronunciationNotesByWordRef = useRef(pronunciationNotesByWord);
  pronunciationNotesByWordRef.current = pronunciationNotesByWord;
  const bufferedReviewPronunciationRef = useRef<BufferedPronunciationNote[]>([]);
  const pronunciationFeedbackRef = useRef(pronunciationFeedback);
  pronunciationFeedbackRef.current = pronunciationFeedback;
  const pronunciationClassesRef = useRef(pronunciationClasses);
  pronunciationClassesRef.current = pronunciationClasses;
  const lastPronunciationPageRef = useRef<number | null>(null);
  const onInspectTajweedNoteRef = useRef(onInspectTajweedNote);
  onInspectTajweedNoteRef.current = onInspectTajweedNote;
  const tajweedNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const errorsByPage = useMemo(() => {
    const byPage: Record<number, Record<string, WordErrorTone>> = {};
    for (const { keys, tone } of Object.values(mistakeHighlights)) {
      for (const key of keys) {
        const page = pageFromCoordKey(key);
        let bucket = byPage[page];
        if (!bucket) {
          bucket = {};
          byPage[page] = bucket;
        }
        const current = bucket[key];
        if (current === 'confirmed') continue;
        if (tone === 'confirmed' || tone === 'hesitation' || !current) {
          bucket[key] = tone;
        }
      }
    }
    for (const key of Object.keys(pronunciationNotesByWord)) {
      const page = pageFromCoordKey(key);
      let bucket = byPage[page];
      if (!bucket) {
        bucket = {};
        byPage[page] = bucket;
      }
      if (bucket[key] !== 'confirmed') {
        bucket[key] = 'pronunciation';
      }
    }
    return byPage;
  }, [mistakeHighlights, pronunciationNotesByWord]);

  const liveConfirmedErrorCount = useMemo(() => {
    let count = 0;
    for (const entry of Object.values(mistakeHighlights)) {
      if (entry.tone === 'confirmed') count += 1;
    }
    return count;
  }, [mistakeHighlights]);

  const {
    engineAdapterRef,
    isPreparingModel,
    engineInfo,
    engineError,
    setEngineError,
    ensureEngineReady,
    preloadEngine,
  } = useModelBootstrap();

  const audioServiceRef = useRef<AudioCaptureService | null>(null);
  if (!audioServiceRef.current) audioServiceRef.current = new AudioCaptureService();

  const dbRef = useRef<RatilDatabase | null>(null);
  const unmountedRef = useRef(false);

  const heatmap = useHeatmapOverlay({
    activePage,
    activePageRef,
    isSuspendedForMic: isListening || startingMic || isVoiceSearching,
    initialShowStabilityHeatmap: initialUx.showStabilityHeatmap,
    dbRef,
    unmountedRef,
  });
  const { loadHeatmapForPage, bumpHeatmapRevision } = heatmap;

  const sessionRef = useRef<RecitationSessionHandle | null>(null);
  const flushingSessionRef = useRef<RecitationSessionHandle | null>(null);
  const voiceSessionRef = useRef<RecitationSessionHandle | null>(null);
  const activeSessionTokenRef = useRef(0);
  const unsubscribeSessionRef = useRef<(() => void) | null>(null);
  const unsubscribeVoiceRef = useRef<(() => void) | null>(null);
  const audioPumpRef = useRef<AudioCoalescingPump | null>(null);
  const voicePumpRef = useRef<AudioCoalescingPump | null>(null);

  const isListeningRef = useRef(false);
  isListeningRef.current = isListening;
  const startingMicRef = useRef(false);
  const startAttemptSeqRef = useRef(0);
  const voiceSearchingRef = useRef(false);
  voiceSearchingRef.current = isVoiceSearching;

  const vibrateOnMistakeRef = useRef(vibrateOnMistake);
  vibrateOnMistakeRef.current = vibrateOnMistake;
  const pauseOnMistakeRef = useRef(pauseOnMistake);
  pauseOnMistakeRef.current = pauseOnMistake;

  const sessionLockedSurahRef = useRef<number | null>(null);
  const sessionFirstLockRef = useRef<WordRef | null>(null);
  const sessionLastLockedWordRef = useRef<WordRef | null>(null);
  const mistakeHighlightsRef = useRef(mistakeHighlights);
  mistakeHighlightsRef.current = mistakeHighlights;
  const rawLockedWordRef = useRef<WordRef | null>(null);
  const rawLockedSpanStartRef = useRef<WordRef | null>(null);
  const approvedLockedWordRef = useRef<WordRef | null>(null);
  const blindRevealProgressRef = useRef<BlindRevealProgressState | null>(null);
  const errorGateRef = useRef<RecitationErrorGate | null>(null);
  const hesitationWordsRef = useRef<Map<string, WordRef[]>>(new Map());
  const sessionReducerRef = useRef<SessionReducerState | null>(null);
  const sessionStartedAtRef = useRef<Date | null>(null);
  const slipByEventIdRef = useRef<Map<string, MutashabihatSlip>>(new Map());
  const suspectedTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reviewNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const takrarEndTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopListeningRef = useRef<(() => Promise<void>) | null>(null);
  const scopedTurnRef = useRef<ScopedTurnRecitationOptions | null>(null);
  const externalTelemetryModeRef = useRef<'alternate' | 'test'>('alternate');
  const externalTelemetryRef = useRef<SessionReducerState | null>(null);
  const externalStartedAtRef = useRef<Date | null>(null);
  const externalTurnEpochRef = useRef(0);
  const activePolicyRef = useRef<{
    confirm: { after: 'next-word' };
    minConfidence: number;
    lockSessionSurah: true;
    maxAyahJump: number;
    allowLoopRanges: boolean;
    strictPageRanges: boolean;
    priorRange?: {
      ranges: ReadonlyArray<{
        from: { surah: number; ayah: number };
        to: { surah: number; ayah: number };
      }>;
      weight: number;
    };
    pageRanges?: ReturnType<typeof getPageAyahRanges>;
  } | null>(null);
  const activeMemorizePassageRef = useRef<PassageRange | null>(null);
  const engineRequestedPageRef = useRef<number | null>(null);
  const lastManagedPageRef = useRef<number | null>(null);
  const requestPageFromEngine = useCallback(
    (page: number) => {
      if (page !== activePageRef.current) {
        engineRequestedPageRef.current = page;
      }
      requestPage(page);
    },
    [activePageRef, requestPage]
  );
  const voiceActivityRef = useRef<SpeechGate>(
    new SpeechGate({ hangMs: 160, marginDb: 12, minSpeechDb: -28, onsetMs: 80 })
  );
  const watchdogStateRef = useRef<OffTrackWatchdogState>({
    continuousSpeechMs: 0,
    lastErrorHapticAtMs: null,
  });
  const watchdogSeqRef = useRef(0);
  const surahRotateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearSurahRotateTimer = useCallback(() => {
    if (surahRotateTimerRef.current) {
      clearTimeout(surahRotateTimerRef.current);
      surahRotateTimerRef.current = null;
    }
  }, []);

  const resetWatchdogAndVad = useCallback((resetVad = false) => {
    watchdogStateRef.current = { continuousSpeechMs: 0, lastErrorHapticAtMs: null };
    if (resetVad) {
      voiceActivityRef.current.reset();
    }
  }, []);

  const clearSuspectedTimer = useCallback((eventId: string) => {
    const timer = suspectedTimersRef.current.get(eventId);
    if (timer) {
      clearTimeout(timer);
      suspectedTimersRef.current.delete(eventId);
    }
  }, []);

  const clearAllSuspectedTimers = useCallback(() => {
    for (const timer of suspectedTimersRef.current.values()) {
      clearTimeout(timer);
    }
    suspectedTimersRef.current.clear();
  }, []);

  const setReciteSubMode = useCallback((next: ReciteSubMode) => {
    setReciteSubModeState(next);
    patchUxState({ reciteSubMode: next });
  }, []);

  const setTakrarGoal = useCallback((next: number) => {
    const clamped = Math.max(1, Math.min(99, Math.trunc(next)));
    setTakrarGoalState(clamped);
    patchUxState({ takrarGoal: clamped });
  }, []);

  const setTargetScope = useCallback((next: ReciteTargetScope) => {
    setTargetScopeState(next);
    patchUxState({ targetScope: next });
  }, []);

  const setTargetSurahId = useCallback((next: number) => {
    setTargetSurahIdState(next);
    patchUxState({ reciteSurahId: next });
  }, []);

  const setAyahRange = useCallback((next: AyahRangeSelection) => {
    const normalized = normalizeAyahRange(next);
    setAyahRangeState(normalized);
    patchUxState({ reciteAyahRange: normalized });
  }, []);

  const prevSyncedPageRef = useRef(activePage);
  useEffect(() => {
    if (isListening || startingMic) return;
    if (prevSyncedPageRef.current === activePage) return;
    prevSyncedPageRef.current = activePage;
    if (!activePageData.surahs.includes(targetSurahId)) {
      const nextSurah = activePageData.primaryPassage?.surah ?? activePageData.surahs[0] ?? 1;
      setTargetSurahIdState(nextSurah);
      patchUxState({ reciteSurahId: nextSurah });
    }
    if (!isPageWithinTarget(activePage, [ayahRange])) {
      const nextRange = defaultAyahRangeForPage(activePageData);
      setAyahRangeState(nextRange);
      patchUxState({ reciteAyahRange: nextRange });
    }
  }, [activePage, activePageData, ayahRange, isListening, startingMic, targetSurahId]);

  const activeTarget: ResolvedReciteTarget = useMemo(
    () =>
      resolveReciteTarget({
        scope: targetScope,
        pageData: activePageData,
        ayahRange,
        surahId: targetSurahId,
      }),
    [activePageData, ayahRange, targetScope, targetSurahId]
  );

  const activeTargetRef = useRef(activeTarget);
  activeTargetRef.current = activeTarget;
  const reciteSubModeRef = useRef(reciteSubMode);
  reciteSubModeRef.current = reciteSubMode;
  const takrarGoalRef = useRef(takrarGoal);
  takrarGoalRef.current = takrarGoal;

  const targetProgress = useMemo(
    () =>
      computeTargetProgress({
        word: lockedWord,
        segments: activeTarget.segments,
      }),
    [activeTarget.segments, lockedWord]
  );

  const subscribeAudioLevel = useCallback(
    (listener: (level: number) => void) =>
      audioServiceRef.current!.subscribeLevel((sample) => listener(sample.normalized)),
    []
  );

  const setShowStabilityHeatmapRef = useRef(heatmap.setShowStabilityHeatmap);
  setShowStabilityHeatmapRef.current = heatmap.setShowStabilityHeatmap;

  useEffect(() => {
    unmountedRef.current = false;
    void getRatilDatabase()
      .then(async (db) => {
        if (unmountedRef.current) return;
        dbRef.current = db;
        if (!hasPersistedUxStateFile()) {
          const saved = await db.getReaderSettings();
          if (unmountedRef.current) return;
          setVibrateOnMistake(saved.vibrateOnMistake);
          setPauseOnMistake(saved.pauseOnMistake);
          setShowStabilityHeatmapRef.current(saved.showStabilityHeatmap);
          patchUxState({
            vibrateOnMistake: saved.vibrateOnMistake,
            pauseOnMistake: saved.pauseOnMistake,
            showStabilityHeatmap: saved.showStabilityHeatmap,
          });
        }
      })
      .catch(() => {
        // Non-fatal if SQLite isn't ready yet
      });

    return () => {
      unmountedRef.current = true;
      activeSessionTokenRef.current += 1;
      for (const timer of suspectedTimersRef.current.values()) {
        clearTimeout(timer);
      }
      suspectedTimersRef.current.clear();
      unsubscribeSessionRef.current?.();
      unsubscribeSessionRef.current = null;
      unsubscribeVoiceRef.current?.();
      unsubscribeVoiceRef.current = null;
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      if (reviewNoticeTimerRef.current) {
        clearTimeout(reviewNoticeTimerRef.current);
        reviewNoticeTimerRef.current = null;
      }
      if (tajweedNoticeTimerRef.current) {
        clearTimeout(tajweedNoticeTimerRef.current);
        tajweedNoticeTimerRef.current = null;
      }
      if (takrarEndTimerRef.current) {
        clearTimeout(takrarEndTimerRef.current);
        takrarEndTimerRef.current = null;
      }
      if (surahRotateTimerRef.current) {
        clearTimeout(surahRotateTimerRef.current);
        surahRotateTimerRef.current = null;
      }
      if (liveStatusTimerRef.current) {
        clearTimeout(liveStatusTimerRef.current);
        liveStatusTimerRef.current = null;
      }
      isListeningRef.current = false;
      audioPumpRef.current?.dispose();
      audioPumpRef.current = null;
      voicePumpRef.current?.dispose();
      voicePumpRef.current = null;
      void audioServiceRef.current?.stop();
      flushingSessionRef.current?.dispose();
      flushingSessionRef.current = null;
      sessionRef.current?.dispose();
      sessionRef.current = null;
      voiceSessionRef.current?.dispose();
      voiceSessionRef.current = null;
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, []);

  const setErrorGate = useCallback((nextGate: RecitationErrorGate | null) => {
    errorGateRef.current = nextGate;
    setBlockedWordIds(buildBlockedWordIdMap(nextGate));
  }, []);

  const markHighlightResolved = useCallback((eventId: string) => {
    setMistakeHighlights((previous) => {
      const existing = previous[eventId];
      if (!existing || existing.tone === 'resolved') return previous;
      return {
        ...previous,
        [eventId]: { keys: existing.keys, tone: 'resolved' },
      };
    });
  }, []);

  const resolveHighlightsForWords = useCallback(
    (words: readonly WordRef[], onlyEventId?: string): string[] => {
      const resolvedKeySet = new Set<string>();
      for (const base of words) {
        for (const expanded of expandWordsForMatchedToken(base)) {
          resolvedKeySet.add(wordCoordKey(expanded.surah, expanded.ayah, expanded.word));
        }
      }
      if (resolvedKeySet.size === 0) return [];

      const fullyResolvedIds: string[] = [];
      for (const [id, entry] of Object.entries(mistakeHighlightsRef.current)) {
        if (entry.tone !== 'confirmed') continue;
        if (onlyEventId && id !== onlyEventId) continue;
        if (entry.keys.some((k) => resolvedKeySet.has(k)) && entry.keys.every((k) => resolvedKeySet.has(k))) {
          fullyResolvedIds.push(id);
        }
      }

      setMistakeHighlights((previous) => {
        let next: Record<string, { keys: string[]; tone: 'hesitation' | 'confirmed' | 'resolved' }> | null =
          null;
        for (const [id, entry] of Object.entries(previous)) {
          if (entry.tone !== 'confirmed') continue;
          if (onlyEventId && id !== onlyEventId) continue;
          const newlyResolvedKeys = entry.keys.filter((k) => resolvedKeySet.has(k));
          if (newlyResolvedKeys.length === 0) continue;
          next ??= { ...previous };
          const remainingKeys = entry.keys.filter((k) => !resolvedKeySet.has(k));
          if (remainingKeys.length === 0) {
            next[id] = { keys: entry.keys, tone: 'resolved' };
          } else {
            next[id] = { keys: remainingKeys, tone: 'confirmed' };
            const partId = `${id}__resolved`;
            const prevResolved = next[partId]?.keys ?? [];
            next[partId] = {
              keys: [...prevResolved, ...newlyResolvedKeys],
              tone: 'resolved',
            };
          }
        }
        return next ?? previous;
      });

      return fullyResolvedIds;
    },
    []
  );

  const playErrorHapticNow = useCallback((nowMs = Date.now()) => {
    watchdogStateRef.current = {
      ...watchdogStateRef.current,
      lastErrorHapticAtMs: nowMs,
    };
    if (vibrateOnMistakeRef.current) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    }
  }, []);

  const playResolvedHapticNow = useCallback(() => {
    if (vibrateOnMistakeRef.current) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
  }, []);

  const clearTajweedReviewNotice = useCallback(() => {
    if (tajweedNoticeTimerRef.current) {
      clearTimeout(tajweedNoticeTimerRef.current);
      tajweedNoticeTimerRef.current = null;
    }
    setTajweedReviewNotice(null);
  }, []);

  const showTajweedReviewNotice = useCallback((count: number, page: number) => {
    if (count <= 0) return;
    if (tajweedNoticeTimerRef.current) {
      clearTimeout(tajweedNoticeTimerRef.current);
      tajweedNoticeTimerRef.current = null;
    }
    const key = count === 1 ? 'tajweed.reviewNoticeOne' : 'tajweed.reviewNoticeMany';
    setTajweedReviewNotice(tCurrent(key, { count, page }));
    tajweedNoticeTimerRef.current = setTimeout(() => {
      tajweedNoticeTimerRef.current = null;
      if (!unmountedRef.current) setTajweedReviewNotice(null);
    }, 5200);
  }, []);

  const flushBufferedPronunciationNotes = useCallback(
    (predicate: (entry: BufferedPronunciationNote) => boolean) => {
      const current = bufferedReviewPronunciationRef.current;
      if (current.length === 0) return 0;
      const { flushed, remaining } = partitionPronunciationBuffer(current, predicate);
      if (flushed.length === 0) return 0;
      bufferedReviewPronunciationRef.current = remaining;
      setPronunciationNotesByWord((previous) => {
        const next = { ...previous };
        for (const item of flushed) {
          next[item.coordKey] = item.note;
        }
        return next;
      });
      const focusPage = flushed[flushed.length - 1]!.page;
      showTajweedReviewNotice(flushed.length, focusPage);
      return flushed.length;
    },
    [showTajweedReviewNotice]
  );

  const persistConfirmedPronunciationNote = useCallback(
    (note: PronunciationNoteSummary, sessionId: string | null) => {
      const page = getPageForWord({
        surah: note.surah,
        ayah: note.ayah,
        word: note.word,
      });
      void (async () => {
        try {
          const db = dbRef.current ?? (await getRatilDatabase());
          dbRef.current = db;
          await db.recordPronunciationSlips([
            {
              id: note.eventId,
              sessionId,
              surah: note.surah,
              ayah: note.ayah,
              word: note.word,
              pageNumber: page,
              ruleGroup: note.ruleGroup,
              errorClass: note.errorClass,
            },
          ]);
          if (!unmountedRef.current) {
            heatmap.bumpHeatmapRevision();
          }
        } catch {
          // Non-fatal SQLite write
        }
      })();
    },
    [heatmap]
  );

  const clearToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setActiveToastMistake(null);
    setActiveToastSlip(null);
  }, []);

  const showLiveMistakeToast = useCallback(
    (chk: CheckerEvent, slip?: MutashabihatSlip | null, sticky = false) => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      setActiveToastMistake(chk);
      setActiveToastSlip(slip ?? null);
      if (sticky) {
        return;
      }
      toastTimerRef.current = setTimeout(() => {
        toastTimerRef.current = null;
        if (!unmountedRef.current) {
          setActiveToastMistake((curr) => (curr?.id === chk.id ? null : curr));
          setActiveToastSlip((curr) =>
            curr && slip && curr.pairId === slip.pairId ? null : curr
          );
        }
      }, MISTAKE_TOAST_TTL_MS);
    },
    []
  );

  const dismissToastForEvent = useCallback((eventId: string) => {
    setActiveToastMistake((curr) => {
      if (curr?.id !== eventId) return curr;
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      setActiveToastSlip(null);
      return null;
    });
  }, []);

  const activateStrictErrorGate = useCallback(
    (event: CheckerEvent, words: readonly WordRef[], slip?: MutashabihatSlip | null) => {
      if (words.length === 0) return;
      clearSurahRotateTimer();
      const activeTurn = scopedTurnRef.current;
      const keys = words.map(({ surah, ayah, word }) => wordCoordKey(surah, ayah, word));
      setMistakeHighlights((previous) => ({
        ...previous,
        [event.id]: { keys, tone: 'confirmed' },
      }));

      const shouldGate = pauseOnMistakeRef.current;
      if (shouldGate) {
        const nextGate = activateErrorGate(errorGateRef.current, event.id, words);
        setErrorGate(nextGate);
        activeTurn?.onTurnCheckerBlocked?.();
        if (nextGate) {
          approvedLockedWordRef.current = nextGate.anchorTokenBeforeError;
          if (nextGate.anchorTokenBeforeError) {
            sessionLastLockedWordRef.current = nextGate.anchorTokenBeforeError;
          }
          rawLockedWordRef.current = nextGate.anchorTokenBeforeError;
          rawLockedSpanStartRef.current = null;
          setLockedWord(nextGate.anchorTokenBeforeError);
          blindRevealProgressRef.current = clampBlindRevealProgress(
            blindRevealProgressRef.current,
            nextGate.gatePage,
            nextGate.preErrorRevealCount
          );
          onClampRevealProgress(nextGate.gatePage, nextGate.preErrorRevealCount);
          if (!activeTurn?.suppressPageNavigation) {
            requestPageFromEngine(nextGate.gatePage);
          }
        }
      }

      watchdogStateRef.current = {
        continuousSpeechMs: 0,
        lastErrorHapticAtMs: Date.now(),
      };
      if (vibrateOnMistakeRef.current) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      }
      showLiveMistakeToast(event, slip ?? null, shouldGate);
    },
    [
      clearSurahRotateTimer,
      onClampRevealProgress,
      requestPageFromEngine,
      setErrorGate,
      showLiveMistakeToast,
    ]
  );

  const observeSpeechWatchdogChunk = useCallback(
    (samples: Float32Array, sampleRate: number, sessionToken: number) => {
      const deltaMs = (samples.length / Math.max(1, sampleRate)) * 1000;
      const isSpeaking = voiceActivityRef.current.observe(samples, sampleRate);
      const nowMs = Date.now();
      const gateActive = Boolean(errorGateRef.current && pauseOnMistakeRef.current);
      const hasLockedWord =
        (approvedLockedWordRef.current ?? sessionLastLockedWordRef.current) !== null;
      const canRunWatchdog =
        hasLockedWord ||
        reciteSubModeRef.current !== 'free' ||
        Boolean(scopedTurnRef.current);
      const step = stepOffTrackWatchdog({
        state: watchdogStateRef.current,
        deltaMs,
        isListening: isListeningRef.current && canRunWatchdog,
        isSpeaking,
        hasActiveGate: gateActive,
        nowMs,
        watchdogThresholdMs: hasLockedWord
          ? OFF_TRACK_WATCHDOG_MS
          : INITIAL_ACQUIRE_WATCHDOG_MS,
      });
      watchdogStateRef.current = step.nextState;

      if (step.triggerWatchdogGate && pauseOnMistakeRef.current) {
        const activeTurn = scopedTurnRef.current;
        const targetSegs = activeTurn
          ? [activeTurn.passage]
          : reciteSubModeRef.current === 'free'
            ? undefined
            : activeTargetRef.current.segments;
        const nextWord = findNextExpectedWordForWatchdog({
          approvedWord: approvedLockedWordRef.current ?? sessionLastLockedWordRef.current,
          fallbackPage: activePageRef.current,
          targetSegments: targetSegs,
        });
        if (nextWord) {
          const watchdogEvent = buildSyntheticCheckerEvent(
            `watchdog_${sessionToken}_${++watchdogSeqRef.current}`,
            'wrong_word',
            nextWord
          );
          activateStrictErrorGate(watchdogEvent, [nextWord]);
        }
      } else if (step.repeatErrorHaptic) {
        playErrorHapticNow(nowMs);
      }
    },
    [activateStrictErrorGate, activePageRef, playErrorHapticNow]
  );

  const getRevealCap = useCallback((): { page: number; count: number } | null => {
    let earliest: WordRef | null = errorGateRef.current?.blockedWords[0] ?? null;
    for (const words of hesitationWordsRef.current.values()) {
      for (const w of words) {
        if (!earliest || compareWordRef(w, earliest) < 0) {
          earliest = w;
        }
      }
    }
    if (!earliest) return null;
    const capPage = getPageForWord(earliest);
    const idx = getMushafPage(capPage).recitableTokens.findIndex((tok) =>
      matchesWordRef(tok, earliest!)
    );
    return { page: capPage, count: idx >= 0 ? idx : 0 };
  }, []);

  const applyApprovedPosition = useCallback(
    (
      word: WordRef,
      options?: { revealInclusive?: boolean; suppressNavigation?: boolean; spanStart?: WordRef | null }
    ) => {
      const targetPage = getPageForWord(word);
      const targetPageData = getMushafPage(targetPage);
      const matched = targetPageData.recitableTokens.find((token) =>
        matchesWordRef(token, word)
      );
      if (!matched) return;

      let lockedSpanStartIndex: number | undefined;
      if (options?.spanStart) {
        const spanStart = options.spanStart;
        const spanPage = getPageForWord(spanStart);
        if (spanPage === targetPage) {
          lockedSpanStartIndex = targetPageData.recitableTokens.find((token) =>
            matchesWordRef(token, spanStart)
          )?.pageWordIndex;
        } else if (spanPage < targetPage) {
          lockedSpanStartIndex = 0;
        }
      }

      const targetStartPage = scopedTurnRef.current
        ? scopedTurnRef.current.startPage
        : reciteSubModeRef.current === 'free'
          ? undefined
          : activeTargetRef.current.startPage;
      const targetStartWordIndex =
        targetStartPage !== undefined
          ? resolvePassageStartWordIndex(
              targetStartPage,
              scopedTurnRef.current
                ? scopedTurnRef.current.passage
                : activeTargetRef.current.primaryPassage
            )
          : undefined;

      const anchorPageForTotal =
        blindRevealProgressRef.current?.segment?.page ??
        blindRevealProgressRef.current?.prefix?.page ??
        null;
      const prevProgress = blindRevealProgressRef.current;
      const prevPageTotalWords =
        anchorPageForTotal !== null && anchorPageForTotal !== targetPage
          ? getMushafPage(anchorPageForTotal).recitableTokens.length
          : undefined;

      const cap = getRevealCap();
      const applyCappedReveal = (page: number, count: number) => {
        let revealPage = page;
        let revealCount = count;
        if (cap) {
          if (revealPage > cap.page) {
            revealPage = cap.page;
            revealCount = cap.count;
          } else if (revealPage === cap.page && revealCount > cap.count) {
            revealCount = cap.count;
          }
        }
        if (revealCount > 0) {
          onAdvanceRevealProgress(revealPage, revealCount);
        }
      };

      const revealUpdate = computeContiguousBlindRevealUpdate({
        prevProgress,
        lockedPage: targetPage,
        lockedPageWordIndex: matched.pageWordIndex,
        lockedSpanStartIndex,
        targetStartPage,
        targetStartWordIndex,
        prevPageTotalWords,
        revealInclusive: options?.revealInclusive,
      });
      blindRevealProgressRef.current = revealUpdate.nextProgress;

      const cappedByError = Boolean(
        cap &&
          (targetPage > cap.page ||
            (targetPage === cap.page && matched.pageWordIndex >= cap.count))
      );

      if (revealUpdate.cursorAccepted && !cappedByError) {
        setLockedWord((previous) =>
          previous &&
          previous.surah === word.surah &&
          previous.ayah === word.ayah &&
          previous.word === word.word
            ? previous
            : word
        );
      }

      if (revealUpdate.completedPreviousPage) {
        applyCappedReveal(
          revealUpdate.completedPreviousPage.page,
          revealUpdate.completedPreviousPage.count
        );
      }
      if (revealUpdate.revealUpToPage !== null && revealUpdate.revealCount !== null) {
        applyCappedReveal(revealUpdate.revealUpToPage, revealUpdate.revealCount);
      }
      for (const manual of revealUpdate.manualRevealTokens) {
        if (
          cap &&
          (manual.page > cap.page ||
            (manual.page === cap.page && manual.index >= cap.count))
        ) {
          continue;
        }
        const tok = getMushafPage(manual.page).recitableTokens[manual.index];
        if (tok) {
          onManualRevealWord(tok.id);
        }
      }

      if (
        !options?.suppressNavigation &&
        !scopedTurnRef.current?.suppressPageNavigation &&
        (revealUpdate.cursorAccepted || cappedByError)
      ) {
        requestPageFromEngine(cap && targetPage > cap.page ? cap.page : targetPage);
      }
    },
    [getRevealCap, onAdvanceRevealProgress, onManualRevealWord, requestPageFromEngine]
  );

  const getTargetStartFrontier = useCallback(
    (overrideTarget?: ResolvedReciteTarget): RecallFrontier | null => {
      if (!overrideTarget && reciteSubModeRef.current === 'free') {
        return computePageStartFrontier(activePageRef.current, 0);
      }
      const target = overrideTarget ?? activeTargetRef.current;
      const startIdx = resolvePassageStartWordIndex(target.startPage, target.primaryPassage);
      return computePageStartFrontier(target.startPage, startIdx);
    },
    [activePageRef]
  );

  const syncBlindRevealAnchor = useCallback(
    (word: WordRef | null): RecallFrontier | null => {
      if (!word) {
        blindRevealProgressRef.current = null;
        return null;
      }
      const page = getPageForWord(word);
      const matched = getMushafPage(page).recitableTokens.find((tok) =>
        matchesWordRef(tok, word)
      );
      if (!matched) return null;
      blindRevealProgressRef.current = createBlindRevealAnchorState(
        page,
        matched.pageWordIndex
      );
      return computePageStartFrontier(page, matched.pageWordIndex + 1);
    },
    []
  );

  const liveStatusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearLiveStatus = useCallback(() => {
    if (liveStatusTimerRef.current) {
      clearTimeout(liveStatusTimerRef.current);
      liveStatusTimerRef.current = null;
    }
    setLiveStatus(null);
  }, []);

  const showLiveStatus = useCallback((message: string, ttlMs = 2800) => {
    if (liveStatusTimerRef.current) {
      clearTimeout(liveStatusTimerRef.current);
      liveStatusTimerRef.current = null;
    }
    setLiveStatus(message);
    liveStatusTimerRef.current = setTimeout(() => {
      liveStatusTimerRef.current = null;
      if (!unmountedRef.current) setLiveStatus(null);
    }, ttlMs);
  }, []);

  const clearTakrarEndTimer = useCallback(() => {
    if (takrarEndTimerRef.current) {
      clearTimeout(takrarEndTimerRef.current);
      takrarEndTimerRef.current = null;
    }
  }, []);

  const handleEngineEventRef = useRef<
    (event: EngineEvent, options?: HandleEventOptions) => void
  >(() => {});

  const swapRecitationTilawaSession = useCallback(
    (sessionToken: number, nextPassage: PassageRange | null) => {
      const adapter = engineAdapterRef.current;
      const policy = activePolicyRef.current;
      if (!adapter?.isReady || !policy) return;
      if (unmountedRef.current || activeSessionTokenRef.current !== sessionToken) return;

      clearAllSuspectedTimers();
      clearSurahRotateTimer();
      const prevSession = sessionRef.current;
      unsubscribeSessionRef.current?.();
      unsubscribeSessionRef.current = null;

      activeMemorizePassageRef.current = nextPassage;
      const nextSession = nextPassage
        ? adapter.startMemorization(nextPassage, policy)
        : adapter.startFreeRecitation(policy);

      sessionRef.current = nextSession;
      unsubscribeSessionRef.current = nextSession.subscribe((ev) => {
        if (
          activeSessionTokenRef.current !== sessionToken ||
          (sessionRef.current !== nextSession && flushingSessionRef.current !== nextSession)
        ) {
          return;
        }
        handleEngineEventRef.current(ev);
      });
      prevSession?.dispose();
    },
    [clearAllSuspectedTimers, clearSurahRotateTimer, engineAdapterRef]
  );

  const rotateTakrarTilawaSession = useCallback(
    (sessionToken: number) => {
      const passage =
        activeMemorizePassageRef.current ??
        getRepeatPassage(activeTargetRef.current);
      swapRecitationTilawaSession(sessionToken, passage);
    },
    [swapRecitationTilawaSession]
  );

  const resetLoopPassUi = useCallback(
    (jumpToStartPage: boolean) => {
      const target = activeTargetRef.current;
      clearAllSuspectedTimers();
      clearSurahRotateTimer();
      resetWatchdogAndVad(false);
      setErrorGate(null);
      hesitationWordsRef.current.clear();
      slipByEventIdRef.current.clear();
      rawLockedWordRef.current = null;
      rawLockedSpanStartRef.current = null;
      approvedLockedWordRef.current = null;
      blindRevealProgressRef.current = null;
      sessionLockedSurahRef.current = null;
      sessionFirstLockRef.current = null;
      sessionLastLockedWordRef.current = null;
      engineRequestedPageRef.current = null;
      setLockedWord(null);
      setMistakeHighlights({});
      clearToast();
      onResetRevealForSessionStart();
      if (jumpToStartPage && activePageRef.current !== target.startPage) {
        requestPageFromEngine(target.startPage);
      }
    },
    [
      activePageRef,
      clearAllSuspectedTimers,
      clearSurahRotateTimer,
      clearToast,
      onResetRevealForSessionStart,
      requestPageFromEngine,
      resetWatchdogAndVad,
      setErrorGate,
    ]
  );

  const applyTakrarPassOutcome = useCallback(
    (
      kind: 'clean' | 'stumble_restart',
      cleanCount: number,
      stumbleCount: number,
      fromPauseTimer: boolean,
      sessionToken: number
    ) => {
      clearTakrarEndTimer();
      const goal = takrarGoalRef.current;
      if (kind === 'clean') {
        setTakrarCount(cleanCount);
        if (cleanCount >= goal) {
          if (
            approvedLockedWordRef.current &&
            isWordAtTargetTail(approvedLockedWordRef.current, activeTargetRef.current.segments)
          ) {
            applyApprovedPosition(approvedLockedWordRef.current, {
              revealInclusive: true,
              suppressNavigation: true,
            });
          }
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
            () => {}
          );
          showLiveStatus(
            tCurrent('modeBar.repeatComplete', { clean: cleanCount, goal }),
            3600
          );
          void stopListeningRef.current?.();
          return;
        }
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        const targetLabel =
          activeTargetRef.current.scope === 'surah'
            ? formatSurahName(activeTargetRef.current.primaryPassage.surah)
            : activeTargetRef.current.scope === 'page'
              ? tCurrent('common.pageNum', { page: activeTargetRef.current.startPage })
              : activeTargetRef.current.shortLabel;
        showLiveStatus(
          tCurrent('modeBar.repeatRepStatus', {
            clean: cleanCount,
            goal,
            target: targetLabel,
          }),
          2600
        );
      } else {
        setTakrarStumbleCount(stumbleCount);
        showLiveStatus(
          fromPauseTimer
            ? tCurrent('modeBar.repeatMistakePause', { clean: cleanCount, goal })
            : tCurrent('modeBar.repeatMistakeRestart', { clean: cleanCount, goal }),
          3000
        );
      }

      if (fromPauseTimer) {
        resetLoopPassUi(true);
        rotateTakrarTilawaSession(sessionToken);
      } else {
        setMistakeHighlights({});
        blindRevealProgressRef.current = null;
        onResetRevealForSessionStart();
      }
    },
    [
      applyApprovedPosition,
      clearTakrarEndTimer,
      onResetRevealForSessionStart,
      resetLoopPassUi,
      rotateTakrarTilawaSession,
      showLiveStatus,
    ]
  );

  const scheduleTakrarPassEndSettle = useCallback(
    (sessionToken: number) => {
      clearTakrarEndTimer();
      takrarEndTimerRef.current = setTimeout(() => {
        takrarEndTimerRef.current = null;
        if (unmountedRef.current || activeSessionTokenRef.current !== sessionToken) return;
        if (reciteSubModeRef.current !== 'takrar' || errorGateRef.current) return;
        const current = sessionReducerRef.current;
        if (!current) return;
        const { state: nextState, kind } = finalizeCurrentTakrarPass(current);
        if (!kind) return;
        sessionReducerRef.current = nextState;
        applyTakrarPassOutcome(
          kind,
          nextState.takrarCleanCount,
          nextState.takrarStumbleCount,
          true,
          sessionToken
        );
      }, 1150);
    },
    [applyTakrarPassOutcome, clearTakrarEndTimer]
  );

  const feedSessionReducer = useCallback(
    (event: EngineEvent) => {
      if (event.type !== 'position' && event.type !== 'checker') return;
      if (externalTelemetryRef.current) {
        const scopedEvent =
          event.type === 'checker'
            ? { ...event, id: `t${externalTurnEpochRef.current}_${event.id}` }
            : event;
        externalTelemetryRef.current = reduceSessionEvent(
          externalTelemetryRef.current,
          scopedEvent
        );
      }
      const prevReducer = sessionReducerRef.current;
      if (!prevReducer) return;
      const nextReducer = reduceSessionEvent(prevReducer, event);
      sessionReducerRef.current = nextReducer;

      if (nextReducer.hesitationCount > prevReducer.hesitationCount) {
        const newHes = nextReducer.wordEvents[nextReducer.wordEvents.length - 1];
        if (newHes && newHes.eventType === 'hesitation') {
          triggerRatilHaptic('hesitation');
          const hesKey = wordCoordKey(newHes.surah, newHes.ayah, newHes.word);
          setMistakeHighlights((previous) => ({
            ...previous,
            [newHes.id]: { keys: [hesKey], tone: 'hesitation' },
          }));
          scopedTurnRef.current?.onTurnHesitation?.(
            { surah: newHes.surah, ayah: newHes.ayah, word: newHes.word },
            newHes.id
          );
        }
      }

      if (!scopedTurnRef.current && reciteSubModeRef.current === 'takrar') {
        if (nextReducer.takrarCleanCount > prevReducer.takrarCleanCount) {
          applyTakrarPassOutcome(
            'clean',
            nextReducer.takrarCleanCount,
            nextReducer.takrarStumbleCount,
            false,
            activeSessionTokenRef.current
          );
        } else if (nextReducer.takrarStumbleCount > prevReducer.takrarStumbleCount) {
          applyTakrarPassOutcome(
            'stumble_restart',
            nextReducer.takrarCleanCount,
            nextReducer.takrarStumbleCount,
            false,
            activeSessionTokenRef.current
          );
        }
      }

      if (
        event.type === 'checker' &&
        event.state === 'confirmed' &&
        nextReducer.mutashabihatCount > prevReducer.mutashabihatCount &&
        nextReducer.latestMutashabihatSlip
      ) {
        slipByEventIdRef.current.set(event.id, nextReducer.latestMutashabihatSlip);
      }
    },
    [applyTakrarPassOutcome]
  );

  const handleEngineEvent = useCallback(
    (event: EngineEvent, options?: HandleEventOptions) => {
      if (unmountedRef.current) return;
      const isStopping = options?.fromStopFlush === true;
      const activeTurn = scopedTurnRef.current;
      const targetSegs = activeTurn
        ? [activeTurn.passage]
        : sessionReducerRef.current?.takrarTarget?.segments;

      if (event.type === 'position') {
        const word = event.observed[0]?.word;
        if (event.state !== 'locked' || !word) return;

        if (activeTurn) {
          if (word.surah !== activeTurn.passage.surah) return;
          const isTurnOvershoot =
            word.ayah === activeTurn.passage.toAyah + 1 && word.word <= 3;
          if (isTurnOvershoot) {
            if (!errorGateRef.current) {
              feedSessionReducer(event);
              activeTurn.onTurnWordLocked?.(word, false, true);
            }
            return;
          }
        }

        const prevWord = sessionLastLockedWordRef.current;
        const prevMaxAyah = prevWord
          ? getSurahMeta(prevWord.surah)?.versesCount ?? Infinity
          : Infinity;
        const isValidContinuation =
          prevWord !== null &&
          sessionLockedSurahRef.current !== null &&
          prevWord.surah === sessionLockedSurahRef.current &&
          prevWord.ayah >= prevMaxAyah &&
          (word.ayah === 1 || event.observed[0]?.span?.start?.ayah === 1) &&
          (prevWord.surah === 1 || word.surah === prevWord.surah + 1);

        if (targetSegs) {
          if (!isWordInTargetSegments(word, targetSegs)) return;
        } else if (
          sessionLockedSurahRef.current !== null &&
          word.surah !== sessionLockedSurahRef.current &&
          !isValidContinuation
        ) {
          if (!isStopping && !errorGateRef.current && pauseOnMistakeRef.current) {
            const expectedWord = findNextExpectedWordForWatchdog({
              approvedWord: approvedLockedWordRef.current ?? sessionLastLockedWordRef.current,
              fallbackPage: activePageRef.current,
            });
            const gateWord = expectedWord ?? prevWord;
            if (gateWord) {
              activateStrictErrorGate(
                buildSyntheticCheckerEvent(
                  `drift_${activeSessionTokenRef.current}_${++watchdogSeqRef.current}`,
                  'wrong_word',
                  gateWord
                ),
                [gateWord]
              );
            }
          }
          return;
        }

        const spanStart = event.observed[0]?.span?.start ?? null;
        const activeGate = errorGateRef.current;
        const prevRawWord = rawLockedWordRef.current;
        const prevRawSpanStart = rawLockedSpanStartRef.current;

        if (activeGate && pauseOnMistakeRef.current) {
          if (word.surah === activeGate.lastBlockedWord.surah) {
            rawLockedWordRef.current = word;
            rawLockedSpanStartRef.current = spanStart;
          }
          const res = stepErrorGateOnPosition({
            gate: activeGate,
            word,
            spanStart,
            prevRawWord,
            prevRawSpanStart,
          });
          setErrorGate(res.gate);
          if (!res.allowTrackingUpdate) {
            return;
          }
          const expandedWord = expandWordsForMatchedToken(word);
          const unlockedFromGate = activeGate.blockedWords.filter((b) =>
            !res.gate?.blockedWords.some(
              (rem) =>
                rem.surah === b.surah && rem.ayah === b.ayah && rem.word === b.word
            )
          );
          const resolvedCandidates =
            unlockedFromGate.length > 0 ? [...unlockedFromGate, ...expandedWord] : expandedWord;
          const completedEventIds = resolveHighlightsForWords(resolvedCandidates);
          for (const doneId of completedEventIds) {
            dismissToastForEvent(doneId);
          }

          if (res.cleared) {
            markHighlightResolved(activeGate.eventId);
            dismissToastForEvent(activeGate.eventId);
            resetWatchdogAndVad(false);
            playResolvedHapticNow();
            activeTurn?.onTurnCheckerResolved?.(activeGate.blockedWords, activeGate.eventId);
          } else {
            if (unlockedFromGate.length > 0 || completedEventIds.length > 0) {
              playResolvedHapticNow();
            }
            watchdogStateRef.current = {
              continuousSpeechMs: 0,
              lastErrorHapticAtMs: Date.now(),
            };
          }
        } else {
          if (activeGate) {
            setErrorGate(null);
          }
          const prevApproved = approvedLockedWordRef.current ?? sessionLastLockedWordRef.current;
          const jumpCheck = shouldAcceptPositionLock({
            approvedWord: prevApproved,
            nextWord: word,
            spanStart,
            activePage: activePageRef.current,
            targetSegments: targetSegs,
            allowSurahContinuation: Boolean(targetSegs?.length) || isValidContinuation,
            allowBackwardJump: !activeTurn && Boolean(targetSegs?.length),
          });
          if (!jumpCheck.accept) {
            if (
              !isStopping &&
              pauseOnMistakeRef.current &&
              (jumpCheck.reason === 'forward_ayah_skip' ||
                jumpCheck.reason === 'backward_ayah_jump' ||
                jumpCheck.reason === 'cross_surah_teleport')
            ) {
              const expectedWord = findNextExpectedWordForWatchdog({
                approvedWord: prevApproved,
                fallbackPage: activePageRef.current,
                targetSegments: targetSegs,
              });
              const gateWord = expectedWord ?? prevApproved;
              if (gateWord) {
                activateStrictErrorGate(
                  buildSyntheticCheckerEvent(
                    `jump_${activeSessionTokenRef.current}_${++watchdogSeqRef.current}`,
                    jumpCheck.reason === 'forward_ayah_skip'
                      ? 'skipped_passage'
                      : 'wrong_word',
                    gateWord
                  ),
                  [gateWord]
                );
              }
            }
            return;
          }

          const resolvedFromEarlierMistakes = resolveHighlightsForWords([word]);
          for (const doneId of resolvedFromEarlierMistakes) {
            dismissToastForEvent(doneId);
          }
          if (resolvedFromEarlierMistakes.length > 0) {
            playResolvedHapticNow();
          }

          rawLockedWordRef.current = word;
          rawLockedSpanStartRef.current = spanStart;
          if (!prevApproved || compareWordRef(word, prevApproved) !== 0) {
            resetWatchdogAndVad(false);
          }
        }

        feedSessionReducer(event);
        if (!sessionReducerRef.current) return;
        sessionFirstLockRef.current ??= word;
        sessionLockedSurahRef.current = word.surah;
        sessionLastLockedWordRef.current = word;
        approvedLockedWordRef.current = word;
        if (!isStopping) {
          applyApprovedPosition(word, { spanStart });
        } else if (!activeTurn && !errorGateRef.current) {
          applyApprovedPosition(word, {
            revealInclusive: true,
            suppressNavigation: true,
            spanStart,
          });
        }

        if (activeTurn) {
          activeTurn.onTurnWordLocked?.(word, Boolean(errorGateRef.current), false);
          return;
        }

        if (!isStopping) {
          const lockedPageNow = getPageForWord(word);
          if (
            lastPronunciationPageRef.current !== null &&
            lockedPageNow > lastPronunciationPageRef.current
          ) {
            if (pronunciationFeedbackRef.current === 'review') {
              flushBufferedPronunciationNotes((entry) => entry.page < lockedPageNow);
            }
            lastPronunciationPageRef.current = lockedPageNow;
          } else if (lastPronunciationPageRef.current === null) {
            lastPronunciationPageRef.current = lockedPageNow;
          }
        }

        if (!isStopping) {
          if (reciteSubModeRef.current === 'free' && !activeMemorizePassageRef.current) {
            activeMemorizePassageRef.current = {
              surah: word.surah,
              fromAyah: word.ayah,
              toAyah: getSurahMeta(word.surah)?.versesCount ?? word.ayah,
            };
          }
          const currentPassage = activeMemorizePassageRef.current;
          if (currentPassage) {
            if (isValidContinuation && word.surah !== currentPassage.surah) {
              if (reciteSubModeRef.current === 'free') {
                activeMemorizePassageRef.current = {
                  surah: word.surah,
                  fromAyah: word.ayah,
                  toAyah: getSurahMeta(word.surah)?.versesCount ?? word.ayah,
                };
              } else {
                const nextPassage = getRepeatPassage(activeTargetRef.current, word.surah);
                swapRecitationTilawaSession(activeSessionTokenRef.current, nextPassage);
              }
            } else if (
              reciteSubModeRef.current === 'free' &&
              currentPassage.surah === 114 &&
              !errorGateRef.current &&
              isLastWordOfPassage(word, currentPassage)
            ) {
              clearSurahRotateTimer();
              const rotateToken = activeSessionTokenRef.current;
              surahRotateTimerRef.current = setTimeout(() => {
                surahRotateTimerRef.current = null;
                if (
                  unmountedRef.current ||
                  activeSessionTokenRef.current !== rotateToken ||
                  errorGateRef.current ||
                  suspectedTimersRef.current.size > 0
                ) {
                  return;
                }
                swapRecitationTilawaSession(rotateToken, null);
              }, 400);
            }
          }
        }

        if (!isStopping && reciteSubModeRef.current === 'takrar') {
          if (
            isWordAtTargetTail(word, activeTargetRef.current.segments) &&
            !errorGateRef.current
          ) {
            scheduleTakrarPassEndSettle(activeSessionTokenRef.current);
          } else {
            clearTakrarEndTimer();
          }
        }
        return;
      }

      if (event.type === 'checker') {
        const rawAffectedWords = getCheckerHighlightWords(event);
        const approved = approvedLockedWordRef.current ?? sessionLastLockedWordRef.current;
        const gateActive = pauseOnMistakeRef.current ? errorGateRef.current : null;
        const allowMidStart = !activeTurn && reciteSubModeRef.current !== 'takrar';
        const decision = evaluateCheckerEventForUi({
          event,
          rawWords: rawAffectedWords,
          activeGate: gateActive,
          approvedWord: approved,
          activePage: activePageRef.current,
          targetSegments: targetSegs,
          pauseOnMistake: !isStopping && pauseOnMistakeRef.current,
          sessionStartWord: sessionFirstLockRef.current,
          allowMidPassageStart: allowMidStart,
        });

        if (decision.action === 'ignore') {
          if (event.state === 'suspected') {
            if (
              allowMidStart &&
              (event.errorClass === 'skipped_passage' || event.errorClass === 'omitted_word')
            ) {
              const lastWord = rawAffectedWords[rawAffectedWords.length - 1] ?? event.location;
              if (
                !sessionFirstLockRef.current ||
                compareWordRef(lastWord, sessionFirstLockRef.current) < 0
              ) {
                return;
              }
            }
            if (targetSegs && !isWordInTargetSegments(event.location, targetSegs)) {
              return;
            }
            const localToCurrent =
              !approved || event.location.surah === approved.surah;
            if (localToCurrent) {
              feedSessionReducer(event);
              if (
                !isStopping &&
                pauseOnMistakeRef.current &&
                (event.errorClass === 'omitted_word' || event.errorClass === 'skipped_passage')
              ) {
                hesitationWordsRef.current.set(
                  event.id,
                  rawAffectedWords.length > 0 ? [...rawAffectedWords] : [event.location]
                );
              }
            }
            // Start 1.8s silence fallback so pauses right after an error confirm without waiting for next word.
            if (!isStopping) {
              clearSuspectedTimer(event.id);
              const timerToken = activeSessionTokenRef.current;
              const suspectedEvent = event;
              const lastSuspectedWord =
                rawAffectedWords[rawAffectedWords.length - 1] ?? event.location;
              const timer = setTimeout(() => {
                suspectedTimersRef.current.delete(suspectedEvent.id);
                if (
                  unmountedRef.current ||
                  activeSessionTokenRef.current !== timerToken ||
                  !sessionRef.current
                ) {
                  return;
                }
                const currentSegs = scopedTurnRef.current
                  ? [scopedTurnRef.current.passage]
                  : reciteSubModeRef.current === 'free'
                    ? undefined
                    : activeTargetRef.current.segments;
                const currentApproved =
                  approvedLockedWordRef.current ?? sessionLastLockedWordRef.current;
                const promoted = shouldPromoteSuspectedEventOnSilence(suspectedEvent, {
                  targetSegments: currentSegs,
                  approvedWord: currentApproved,
                  minConfidence: LIVE_CONFIRM_POLICY.minConfidence,
                  sessionStartWord: sessionFirstLockRef.current,
                  allowMidPassageStart:
                    !scopedTurnRef.current && reciteSubModeRef.current !== 'takrar',
                  lastEventWord: lastSuspectedWord,
                });
                if (promoted) {
                  handleEngineEventRef.current(promoted, { fromSilenceFallback: true });
                }
              }, SUSPECTED_SILENCE_FALLBACK_MS);
              suspectedTimersRef.current.set(event.id, timer);
            }
          }
          return;
        }

        clearSuspectedTimer(event.id);

        if (decision.category === 'pronunciation') {
          if (decision.action === 'uncertain') {
            return;
          }
          if (decision.action === 'resolve') {
            const { nextBuffer } = resolvePronunciationBufferEntry(
              bufferedReviewPronunciationRef.current,
              event.id
            );
            bufferedReviewPronunciationRef.current = nextBuffer;
            setPronunciationNotesByWord((previous) => {
              let changed = false;
              const next: Record<string, PronunciationNoteSummary> = {};
              for (const [k, v] of Object.entries(previous)) {
                if (v.eventId === event.id) {
                  changed = true;
                } else {
                  next[k] = v;
                }
              }
              return changed ? next : previous;
            });
            void dbRef.current?.deletePronunciationSlip(event.id);
            return;
          }

          // decision.action === 'confirm' (never blocks progress or halts flow)
          const note = toPronunciationNoteSummary(event);
          if (!note) return;
          const notePage = getPageForWord(event.location);
          const noteCoordKey = wordCoordKey(note.surah, note.ayah, note.word);
          persistConfirmedPronunciationNote(note, sessionRef.current?.id ?? null);
          if (pronunciationFeedbackRef.current === 'review') {
            bufferedReviewPronunciationRef.current = addBufferedPronunciationNote(
              bufferedReviewPronunciationRef.current,
              note,
              notePage
            );
          } else if (pronunciationFeedbackRef.current === 'live') {
            setPronunciationNotesByWord((previous) => ({
              ...previous,
              [noteCoordKey]: note,
            }));
          }
          return;
        }

        if (decision.action === 'uncertain') {
          feedSessionReducer(event);
          const hadSkipHesitation = hesitationWordsRef.current.delete(event.id);
          if (hadSkipHesitation && !errorGateRef.current && approvedLockedWordRef.current) {
            applyApprovedPosition(approvedLockedWordRef.current);
          }
          return;
        }

        if (decision.action === 'resolve') {
          feedSessionReducer(event);
          hesitationWordsRef.current.delete(event.id);
          if (errorGateRef.current?.eventId === event.id) {
            setErrorGate(null);
            dismissToastForEvent(event.id);
            resetWatchdogAndVad(false);
            playResolvedHapticNow();
          }
          markHighlightResolved(event.id);
          activeTurn?.onTurnCheckerResolved?.(rawAffectedWords, event.id);
          return;
        }

        // decision.action === 'confirm'
        clearTakrarEndTimer();
        feedSessionReducer(event);
        hesitationWordsRef.current.delete(event.id);
        const slip = slipByEventIdRef.current.get(event.id) ?? null;

        if (!isStopping && decision.blocksProgress) {
          activeTurn?.onTurnCheckerConfirmed?.(decision.words, event, true);
          activateStrictErrorGate(event, decision.words, slip);
        } else {
          const keys = decision.words.map(({ surah, ayah, word }) =>
            wordCoordKey(surah, ayah, word)
          );
          setMistakeHighlights((previous) => ({
            ...previous,
            [event.id]: { keys, tone: 'confirmed' },
          }));
          activeTurn?.onTurnCheckerConfirmed?.(
            decision.words,
            event,
            decision.blocksProgress
          );
          playErrorHapticNow();
          if (!isStopping) {
            showLiveMistakeToast(event, slip, false);
          }
        }
      }
    },
    [
      activateStrictErrorGate,
      activePageRef,
      applyApprovedPosition,
      clearSurahRotateTimer,
      clearSuspectedTimer,
      clearTakrarEndTimer,
      dismissToastForEvent,
      feedSessionReducer,
      flushBufferedPronunciationNotes,
      markHighlightResolved,
      persistConfirmedPronunciationNote,
      playErrorHapticNow,
      playResolvedHapticNow,
      resetWatchdogAndVad,
      resolveHighlightsForWords,
      scheduleTakrarPassEndSettle,
      setErrorGate,
      showLiveMistakeToast,
      swapRecitationTilawaSession,
    ]
  );
  handleEngineEventRef.current = handleEngineEvent;

  const stopVoiceSearch = useCallback(async () => {
    const hasVoice =
      voiceSearchingRef.current ||
      voiceSessionRef.current !== null ||
      voicePumpRef.current !== null;
    if (!hasVoice && !audioServiceRef.current?.isCapturing) return;
    activeSessionTokenRef.current += 1;
    setIsVoiceSearching(false);
    unsubscribeVoiceRef.current?.();
    unsubscribeVoiceRef.current = null;
    voicePumpRef.current?.dispose();
    voicePumpRef.current = null;
    const activeVoice = voiceSessionRef.current;
    voiceSessionRef.current = null;
    try {
      await audioServiceRef.current?.stop();
    } finally {
      activeVoice?.dispose();
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    }
  }, []);

  const stopListening = useCallback(async () => {
    clearAllSuspectedTimers();
    clearSurahRotateTimer();
    clearTakrarEndTimer();
    clearLiveStatus();
    resetWatchdogAndVad(true);
    const hasActive =
      isListeningRef.current ||
      startingMicRef.current ||
      sessionRef.current !== null ||
      flushingSessionRef.current !== null ||
      audioPumpRef.current !== null ||
      voiceSearchingRef.current ||
      voiceSessionRef.current !== null;
    if (!hasActive && !audioServiceRef.current?.isCapturing) return;

    activeSessionTokenRef.current += 1;
    startingMicRef.current = false;
    isListeningRef.current = false;
    setStartingMic(false);
    setIsListening(false);
    setIsVoiceSearching(false);

    unsubscribeVoiceRef.current?.();
    unsubscribeVoiceRef.current = null;

    const activePump = audioPumpRef.current;
    audioPumpRef.current = null;
    voicePumpRef.current?.dispose();
    voicePumpRef.current = null;

    const active = sessionRef.current;
    const activeVoice = voiceSessionRef.current;
    sessionRef.current = null;
    voiceSessionRef.current = null;
    flushingSessionRef.current = active;
    const capturedSessionId = active?.id ?? `sess_${Date.now()}`;

    try {
      await audioServiceRef.current!.stop();
      if (activePump) {
        await activePump.flushAndDispose();
      }
      unsubscribeSessionRef.current?.();
      unsubscribeSessionRef.current = null;

      await flushRecitationSessionOnStop(active, (trailingEvent) => {
        handleEngineEventRef.current(trailingEvent, { fromStopFlush: true });
      });
    } catch {
      unsubscribeSessionRef.current?.();
      unsubscribeSessionRef.current = null;
      activePump?.dispose();
      active?.dispose();
    } finally {
      flushingSessionRef.current = null;
      activeVoice?.dispose();
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    }

    let summarySnapshot = sessionReducerRef.current;
    if (summarySnapshot && summarySnapshot.takrarTarget) {
      const fin = finalizeCurrentTakrarPass(summarySnapshot);
      if (fin.kind) {
        summarySnapshot = fin.state;
        if (fin.kind === 'clean') {
          setTakrarCount(fin.state.takrarCleanCount);
        } else {
          setTakrarStumbleCount(fin.state.takrarStumbleCount);
        }
      }
    }
    const startedAtSnapshot = sessionStartedAtRef.current ?? new Date();

    scopedTurnRef.current = null;
    sessionReducerRef.current = null;
    sessionStartedAtRef.current = null;
    activePolicyRef.current = null;
    activeMemorizePassageRef.current = null;
    setErrorGate(null);
    hesitationWordsRef.current.clear();
    rawLockedWordRef.current = null;
    rawLockedSpanStartRef.current = null;
    approvedLockedWordRef.current = null;
    blindRevealProgressRef.current = null;
    sessionLockedSurahRef.current = null;
    sessionFirstLockRef.current = null;
    sessionLastLockedWordRef.current = null;
    engineRequestedPageRef.current = null;
    lastManagedPageRef.current = null;

    setLockedWord(null);
    clearToast();
    clearNavigationLocks();
    flushBufferedPronunciationNotes(() => true);
    lastPronunciationPageRef.current = null;

    if (summarySnapshot && summarySnapshot.distinctWordsCount >= 1) {
      const primaryPage = activePageRef.current;
      const repeatGoal = summarySnapshot.takrarTarget?.goalCount;
      const modeSnapshot = repeatGoal === undefined ? 'free' : 'takrar';
      void (async () => {
        try {
          const db = dbRef.current ?? (await getRatilDatabase());
          dbRef.current = db;
          const saved = await db.saveSessionTelemetry({
            sessionId: capturedSessionId,
            mode: modeSnapshot,
            primaryPage,
            summary: summarySnapshot,
            startedAt: startedAtSnapshot,
            endedAt: new Date(),
          });
          if (!unmountedRef.current) {
            await loadHeatmapForPage(primaryPage);
            for (const p of summarySnapshot.pagesVisited) {
              if (p !== primaryPage) await loadHeatmapForPage(p);
            }
            if (saved.outcome) {
              const firstCard = saved.updatedCards[0];
              const intervalLabel =
                firstCard && firstCard.scheduledDays > 0
                  ? tCurrent('modeBar.nextInDays', { days: firstCard.scheduledDays })
                  : tCurrent('modeBar.reviewLogged');
              const gradeText = formatGradeLabel(saved.outcome.label);
              setReviewNotice(
                repeatGoal !== undefined && summarySnapshot.takrarCleanCount > 0
                  ? tCurrent('modeBar.reviewNoticeWithRepeat', {
                      clean: summarySnapshot.takrarCleanCount,
                      goal: repeatGoal,
                      page: primaryPage,
                      grade: gradeText,
                      interval: intervalLabel,
                    })
                  : tCurrent('modeBar.reviewNotice', {
                      page: primaryPage,
                      grade: gradeText,
                      interval: intervalLabel,
                    })
              );
              if (reviewNoticeTimerRef.current) {
                clearTimeout(reviewNoticeTimerRef.current);
              }
              reviewNoticeTimerRef.current = setTimeout(() => {
                reviewNoticeTimerRef.current = null;
                if (!unmountedRef.current) setReviewNotice(null);
              }, 4200);
            }
            bumpHeatmapRevision();
          }
        } catch {
          // Non-fatal persistence background write
        }
      })();
    }
  }, [
    activePageRef,
    bumpHeatmapRevision,
    clearAllSuspectedTimers,
    clearLiveStatus,
    clearNavigationLocks,
    clearSurahRotateTimer,
    clearTakrarEndTimer,
    clearToast,
    flushBufferedPronunciationNotes,
    loadHeatmapForPage,
    resetWatchdogAndVad,
    setErrorGate,
  ]);
  stopListeningRef.current = stopListening;

  const createInterruptionHandler = useCallback(
    (sessionToken: number) =>
      (event: { reason: string; isPaused: boolean }) => {
        if (
          !unmountedRef.current &&
          activeSessionTokenRef.current === sessionToken &&
          (event.isPaused ||
            event.reason === 'audioFocusLoss' ||
            event.reason === 'phoneCall' ||
            event.reason === 'recordingStopped')
        ) {
          void stopListeningRef.current?.();
        }
      },
    []
  );

  const createSessionAudioPump = useCallback(
    (sessionToken: number, onPumpError: (message: string) => void) =>
      new AudioCoalescingPump({
        sampleRate: 16000,
        deliver: async (samples, sampleRate) => {
          const activeSession = sessionRef.current;
          if (!activeSession || activeSession.state !== 'active') return;
          try {
            await activeSession.pushAudio(samples, sampleRate);
            if (
              !unmountedRef.current &&
              activeSessionTokenRef.current === sessionToken &&
              sessionRef.current === activeSession &&
              activeSession.state === 'active'
            ) {
              observeSpeechWatchdogChunk(samples, sampleRate, sessionToken);
            }
          } catch (err) {
            if (
              (sessionRef.current !== activeSession &&
                flushingSessionRef.current !== activeSession) ||
              activeSession.state !== 'active'
            ) {
              return;
            }
            throw err;
          }
        },
        onError: (err) => {
          if (!unmountedRef.current && activeSessionTokenRef.current === sessionToken) {
            onPumpError(err instanceof Error ? err.message : String(err));
          }
        },
      }),
    [observeSpeechWatchdogChunk]
  );

  const startListening = useCallback(async () => {
    if (isListeningRef.current || startingMicRef.current) return;
    startingMicRef.current = true;
    const startAttempt = ++startAttemptSeqRef.current;
    const sessionToken = ++activeSessionTokenRef.current;
    setStartingMic(true);
    setEngineError(null);

    try {
      if (voiceSearchingRef.current || voiceSessionRef.current) {
        await stopVoiceSearch();
        activeSessionTokenRef.current = sessionToken;
      }

      const ready = await ensureEngineReady();
      if (unmountedRef.current || activeSessionTokenRef.current !== sessionToken) {
        return;
      }
      if (!ready) {
        showLiveStatus(tCurrent('modeBar.speechUnavailable'), 3200);
        return;
      }

      clearAllSuspectedTimers();
      clearSurahRotateTimer();
      resetWatchdogAndVad(true);
      unsubscribeSessionRef.current?.();
      unsubscribeSessionRef.current = null;
      audioPumpRef.current?.dispose();
      audioPumpRef.current = null;
      flushingSessionRef.current?.dispose();
      flushingSessionRef.current = null;
      sessionRef.current?.dispose();
      sessionRef.current = null;

      clearTakrarEndTimer();
      clearLiveStatus();
      clearToast();
      setMistakeHighlights({});
      setPronunciationNotesByWord({});
      bufferedReviewPronunciationRef.current = [];
      lastPronunciationPageRef.current = activePageRef.current;
      setTajweedReviewNotice(null);
      setReviewNotice(null);
      setTakrarCount(0);
      setTakrarStumbleCount(0);
      setLockedWord(null);
      onResetRevealForSessionStart(getTargetStartFrontier());
      setErrorGate(null);
      hesitationWordsRef.current.clear();
      slipByEventIdRef.current.clear();
      rawLockedWordRef.current = null;
      rawLockedSpanStartRef.current = null;
      approvedLockedWordRef.current = null;
      blindRevealProgressRef.current = null;
      sessionLockedSurahRef.current = null;
      sessionFirstLockRef.current = null;
      sessionLastLockedWordRef.current = null;
      engineRequestedPageRef.current = null;
      lastManagedPageRef.current = activePageRef.current;

      const mode = reciteSubModeRef.current;
      const target = activeTargetRef.current;
      const primary = target.primaryPassage;
      const lastSeg = target.segments[target.segments.length - 1] ?? primary;

      if (mode !== 'free' && activePageRef.current !== target.startPage) {
        requestPageFromEngine(target.startPage);
      }

      const takrarTarget: TakrarTarget | null =
        mode === 'takrar'
          ? {
              surah: primary.surah,
              fromAyah: primary.fromAyah,
              toAyah: lastSeg.toAyah,
              goalCount: takrarGoalRef.current,
              segments: target.segments,
            }
          : null;

      const repeatPassage = mode === 'takrar' ? getRepeatPassage(target) : null;
      activeMemorizePassageRef.current = repeatPassage;

      sessionStartedAtRef.current = new Date();
      sessionReducerRef.current = createSessionReducerState({
        hesitationThresholdMs: DEFAULT_HESITATION_THRESHOLD_MS,
        activePassage: mode === 'free' ? null : primary,
        takrarTarget,
        startedAtMs: sessionStartedAtRef.current.getTime(),
      });

      const sessionPolicy = {
        ...LIVE_CONFIRM_POLICY,
        confirm: { after: 'next-word' as const },
        minConfidence: LIVE_CONFIRM_POLICY.minConfidence,
        lockSessionSurah: true as const,
        maxAyahJump: 4,
        allowLoopRanges: mode === 'takrar',
        strictPageRanges: mode !== 'free',
        priorRange: undefined,
        pageRanges: mode === 'free' ? undefined : target.segments,
        pronunciation: buildSessionPronunciationPolicy(
          pronunciationFeedbackRef.current,
          pronunciationClassesRef.current
        ),
      };
      activePolicyRef.current = sessionPolicy;
      lastManagedPageRef.current = activePageRef.current;

      const session =
        repeatPassage !== null
          ? engineAdapterRef.current!.startMemorization(repeatPassage, sessionPolicy)
          : engineAdapterRef.current!.startFreeRecitation(sessionPolicy);

      sessionRef.current = session;
      unsubscribeSessionRef.current = session.subscribe((event) => {
        if (sessionRef.current !== session && flushingSessionRef.current !== session) return;
        handleEngineEventRef.current(event);
      });

      await activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
      if (unmountedRef.current || activeSessionTokenRef.current !== sessionToken) {
        unsubscribeSessionRef.current?.();
        unsubscribeSessionRef.current = null;
        session.dispose();
        if (sessionRef.current === session) sessionRef.current = null;
        void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
        return;
      }

      const pump = createSessionAudioPump(sessionToken, (msg) => setEngineError(msg));
      audioPumpRef.current = pump;

      await audioServiceRef.current!.start(
        {
          onChunk: (chunk) => {
            if (activeSessionTokenRef.current !== sessionToken) return;
            const activeSession = sessionRef.current;
            if (!activeSession || activeSession.state !== 'active') return;
            pump.enqueue(chunk.samples);
          },
          onInterruption: createInterruptionHandler(sessionToken),
          onError: (err) => {
            if (!unmountedRef.current && activeSessionTokenRef.current === sessionToken) {
              setEngineError(err.message);
            }
          },
        },
        { chunkDurationMs: 240 }
      );

      if (unmountedRef.current || activeSessionTokenRef.current !== sessionToken) {
        pump.dispose();
        if (audioPumpRef.current === pump) audioPumpRef.current = null;
        await audioServiceRef.current!.stop();
        unsubscribeSessionRef.current?.();
        unsubscribeSessionRef.current = null;
        sessionRef.current?.dispose();
        sessionRef.current = null;
        void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
        return;
      }

      isListeningRef.current = true;
      setIsListening(true);
    } catch (err) {
      isListeningRef.current = false;
      clearAllSuspectedTimers();
      clearSurahRotateTimer();
      clearTakrarEndTimer();
      resetWatchdogAndVad(true);
      activePolicyRef.current = null;
      activeMemorizePassageRef.current = null;
      audioPumpRef.current?.dispose();
      audioPumpRef.current = null;
      unsubscribeSessionRef.current?.();
      unsubscribeSessionRef.current = null;
      sessionRef.current?.dispose();
      sessionRef.current = null;
      await audioServiceRef.current?.stop();
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
      setErrorGate(null);
      hesitationWordsRef.current.clear();
      rawLockedWordRef.current = null;
      rawLockedSpanStartRef.current = null;
      approvedLockedWordRef.current = null;
      sessionLockedSurahRef.current = null;
      sessionLastLockedWordRef.current = null;
      if (!unmountedRef.current && activeSessionTokenRef.current === sessionToken) {
        const message = err instanceof Error ? err.message : String(err);
        setEngineError(message);
        showLiveStatus(message, 3200);
      }
    } finally {
      if (startAttemptSeqRef.current === startAttempt) {
        startingMicRef.current = false;
        if (!unmountedRef.current) setStartingMic(false);
      }
    }
  }, [
    activePageRef,
    clearAllSuspectedTimers,
    clearLiveStatus,
    clearSurahRotateTimer,
    clearTakrarEndTimer,
    clearToast,
    createInterruptionHandler,
    createSessionAudioPump,
    engineAdapterRef,
    ensureEngineReady,
    getTargetStartFrontier,
    onResetRevealForSessionStart,
    requestPageFromEngine,
    resetWatchdogAndVad,
    setEngineError,
    setErrorGate,
    showLiveStatus,
    stopVoiceSearch,
  ]);

  useEffect(() => {
    if (engineRequestedPageRef.current === activePage) {
      engineRequestedPageRef.current = null;
      lastManagedPageRef.current = activePage;
      return;
    }

    const currentLock = approvedLockedWordRef.current ?? sessionLastLockedWordRef.current;
    const lockedWordPage = currentLock ? getPageForWord(currentLock) : null;
    if (
      !shouldResetSessionForManualPageSwipe({
        isListening,
        isFreeFollowMode: reciteSubMode === 'free',
        isScopedTurn: Boolean(scopedTurnRef.current),
        hasActiveGate: Boolean(errorGateRef.current && pauseOnMistakeRef.current),
        activePage,
        engineRequestedPage: engineRequestedPageRef.current,
        lockedWordPage,
        lastManagedPage: lastManagedPageRef.current,
      })
    ) {
      if (isListening && lockedWordPage === activePage) {
        lastManagedPageRef.current = activePage;
      }
      return;
    }

    const policy = activePolicyRef.current;
    if (!policy) return;
    const sessionToken = activeSessionTokenRef.current;
    lastManagedPageRef.current = activePage;
    engineRequestedPageRef.current = null;
    activePolicyRef.current = {
      ...policy,
      priorRange: undefined,
    };

    clearAllSuspectedTimers();
    clearSurahRotateTimer();
    resetWatchdogAndVad(false);
    setErrorGate(null);
    hesitationWordsRef.current.clear();
    slipByEventIdRef.current.clear();
    rawLockedWordRef.current = null;
    rawLockedSpanStartRef.current = null;
    approvedLockedWordRef.current = null;
    blindRevealProgressRef.current = null;
    sessionLockedSurahRef.current = null;
    sessionFirstLockRef.current = null;
    sessionLastLockedWordRef.current = null;
    setLockedWord(null);
    clearToast();
    onResetRevealForSessionStart(computePageStartFrontier(activePage, 0));
    swapRecitationTilawaSession(sessionToken, null);
  }, [
    activePage,
    clearAllSuspectedTimers,
    clearSurahRotateTimer,
    clearToast,
    isListening,
    onResetRevealForSessionStart,
    reciteSubMode,
    resetWatchdogAndVad,
    setErrorGate,
    swapRecitationTilawaSession,
  ]);

  const startVoiceSearch = useCallback(
    async (
      onPosition: (event: PositionEvent) => void,
      onError?: (message: string) => void
    ): Promise<boolean> => {
      await stopListening();
      const sessionToken = ++activeSessionTokenRef.current;

      const ready = await ensureEngineReady();
      if (unmountedRef.current || activeSessionTokenRef.current !== sessionToken) {
        return false;
      }
      if (!ready) {
        onError?.('Speech engine is still initializing.');
        return false;
      }

      try {
        const voiceSession = engineAdapterRef.current!.startFreeRecitation({
          ...LIVE_CONFIRM_POLICY,
          lockSessionSurah: false,
        });
        voiceSessionRef.current = voiceSession;
        unsubscribeVoiceRef.current = voiceSession.subscribe((event) => {
          if (activeSessionTokenRef.current !== sessionToken) return;
          if (event.type === 'position') {
            onPosition(event);
          }
        });

        const pump = new AudioCoalescingPump({
          sampleRate: 16000,
          deliver: async (samples, sampleRate) => {
            if (activeSessionTokenRef.current !== sessionToken) return;
            const active = voiceSessionRef.current;
            if (!active || active !== voiceSession || active.state !== 'active') return;
            await active.pushAudio(samples, sampleRate);
          },
          onError: (err) => {
            if (activeSessionTokenRef.current === sessionToken) {
              onError?.(err instanceof Error ? err.message : String(err));
            }
          },
        });
        voicePumpRef.current = pump;

        await activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
        await audioServiceRef.current!.start(
          {
            onChunk: (chunk) => {
              if (activeSessionTokenRef.current !== sessionToken) return;
              const active = voiceSessionRef.current;
              if (!active || active !== voiceSession || active.state !== 'active') return;
              pump.enqueue(chunk.samples);
            },
            onInterruption: createInterruptionHandler(sessionToken),
            onError: (err) => {
              if (activeSessionTokenRef.current === sessionToken) {
                onError?.(err.message);
              }
            },
          },
          { chunkDurationMs: 240 }
        );

        if (unmountedRef.current || activeSessionTokenRef.current !== sessionToken) {
          pump.dispose();
          if (voicePumpRef.current === pump) voicePumpRef.current = null;
          await audioServiceRef.current!.stop();
          unsubscribeVoiceRef.current?.();
          unsubscribeVoiceRef.current = null;
          voiceSession.dispose();
          if (voiceSessionRef.current === voiceSession) voiceSessionRef.current = null;
          void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
          return false;
        }

        setIsVoiceSearching(true);
        return true;
      } catch (err) {
        voicePumpRef.current?.dispose();
        voicePumpRef.current = null;
        unsubscribeVoiceRef.current?.();
        unsubscribeVoiceRef.current = null;
        voiceSessionRef.current?.dispose();
        voiceSessionRef.current = null;
        await audioServiceRef.current?.stop();
        void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
        onError?.(err instanceof Error ? err.message : String(err));
        return false;
      }
    },
    [createInterruptionHandler, engineAdapterRef, ensureEngineReady, stopListening]
  );

  const beginExternalTelemetry = useCallback(
    (mode: 'alternate' | 'test', primaryPassage: PassageRange) => {
      const started = new Date();
      externalTelemetryModeRef.current = mode;
      externalStartedAtRef.current = started;
      externalTelemetryRef.current = createSessionReducerState({
        hesitationThresholdMs: DEFAULT_HESITATION_THRESHOLD_MS,
        activePassage: primaryPassage,
        startedAtMs: started.getTime(),
      });
    },
    []
  );

  const finishExternalTelemetry = useCallback(
    async (primaryPage: number): Promise<SaveSessionResult | null> => {
      const summary = externalTelemetryRef.current;
      const mode = externalTelemetryModeRef.current;
      const startedAt = externalStartedAtRef.current ?? new Date();
      externalTelemetryRef.current = null;
      externalStartedAtRef.current = null;
      if (!summary || (summary.distinctWordsCount < 1 && summary.wordEvents.length < 1)) {
        return null;
      }
      try {
        const db = dbRef.current ?? (await getRatilDatabase());
        dbRef.current = db;
        const prefix = mode === 'test' ? 'test' : 'alt';
        const res = await db.saveSessionTelemetry({
          sessionId: `${prefix}_${startedAt.getTime()}`,
          mode,
          primaryPage,
          summary,
          startedAt,
          endedAt: new Date(),
        });
        if (!unmountedRef.current) {
          await loadHeatmapForPage(primaryPage);
          bumpHeatmapRevision();
        }
        return res;
      } catch {
        return null;
      }
    },
    [bumpHeatmapRevision, loadHeatmapForPage]
  );

  const beginAlternateTelemetry = useCallback(
    (primaryPassage: PassageRange) => {
      beginExternalTelemetry('alternate', primaryPassage);
    },
    [beginExternalTelemetry]
  );

  const finishAlternateTelemetry = useCallback(
    async (primaryPage: number) => {
      await finishExternalTelemetry(primaryPage);
    },
    [finishExternalTelemetry]
  );

  const beginTestTelemetry = useCallback(
    (primaryPassage: PassageRange) => {
      beginExternalTelemetry('test', primaryPassage);
    },
    [beginExternalTelemetry]
  );

  const finishTestTelemetry = useCallback(
    async (primaryPage: number): Promise<SaveSessionResult | null> =>
      finishExternalTelemetry(primaryPage),
    [finishExternalTelemetry]
  );

  const resolveBlockedGateForHint = useCallback(
    (word: WordRef) => {
      const gate = errorGateRef.current;
      if (
        gate &&
        (compareWordRef(word, gate.lastBlockedWord) >= 0 ||
          gate.blockedWords.some(
            (bw) =>
              bw.surah === word.surah &&
              bw.ayah === word.ayah &&
              bw.word === word.word
          ))
      ) {
        setErrorGate(null);
        clearToast();
      }
      const prev = approvedLockedWordRef.current;
      if (!prev || compareWordRef(word, prev) > 0) {
        approvedLockedWordRef.current = word;
        sessionLastLockedWordRef.current = word;
        setLockedWord(word);
      }
    },
    [clearToast, setErrorGate]
  );

  const stopScopedTurnRecitation = useCallback(
    async (options?: { keepHighlights?: boolean }) => {
      clearAllSuspectedTimers();
      clearSurahRotateTimer();
      clearTakrarEndTimer();
      resetWatchdogAndVad(true);
      activeSessionTokenRef.current += 1;
      startingMicRef.current = false;
      isListeningRef.current = false;
      setStartingMic(false);
      setIsListening(false);
      const activePump = audioPumpRef.current;
      audioPumpRef.current = null;
      const active = sessionRef.current;
      sessionRef.current = null;
      flushingSessionRef.current = active;

      try {
        await audioServiceRef.current?.stop();
        if (activePump) {
          await activePump.flushAndDispose();
        }
        unsubscribeSessionRef.current?.();
        unsubscribeSessionRef.current = null;
        await flushRecitationSessionOnStop(active, (ev) => {
          handleEngineEventRef.current(ev, { fromStopFlush: true });
        });
      } catch {
        unsubscribeSessionRef.current?.();
        unsubscribeSessionRef.current = null;
        activePump?.dispose();
        active?.dispose();
      } finally {
        flushingSessionRef.current = null;
        void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
      }

      scopedTurnRef.current = null;
      sessionReducerRef.current = null;
      sessionStartedAtRef.current = null;
      activePolicyRef.current = null;
      activeMemorizePassageRef.current = null;
      setErrorGate(null);
      hesitationWordsRef.current.clear();
      rawLockedWordRef.current = null;
      rawLockedSpanStartRef.current = null;
      approvedLockedWordRef.current = null;
      blindRevealProgressRef.current = null;
      sessionLockedSurahRef.current = null;
      sessionFirstLockRef.current = null;
      sessionLastLockedWordRef.current = null;
      engineRequestedPageRef.current = null;
      lastManagedPageRef.current = null;
      setLockedWord(null);
      clearToast();
      clearNavigationLocks();
      lastPronunciationPageRef.current = null;
      applyScopedStopPronunciationCleanup({
        keepHighlights: Boolean(options?.keepHighlights),
        flushAllBufferedNotes: () => {
          flushBufferedPronunciationNotes(() => true);
        },
        clearTransientHighlightsAndNotice: () => {
          setMistakeHighlights({});
          setPronunciationNotesByWord({});
          bufferedReviewPronunciationRef.current = [];
          clearTajweedReviewNotice();
        },
      });
    },
    [
      clearAllSuspectedTimers,
      clearNavigationLocks,
      clearSurahRotateTimer,
      clearTajweedReviewNotice,
      clearTakrarEndTimer,
      clearToast,
      flushBufferedPronunciationNotes,
      resetWatchdogAndVad,
      setErrorGate,
    ]
  );

  const startScopedTurnRecitation = useCallback(
    async (options: ScopedTurnRecitationOptions): Promise<boolean> => {
      if (startingMicRef.current) return false;
      externalTurnEpochRef.current += 1;
      startingMicRef.current = true;
      const startAttempt = ++startAttemptSeqRef.current;
      const sessionToken = ++activeSessionTokenRef.current;
      setStartingMic(true);
      setEngineError(null);

      try {
        if (voiceSearchingRef.current || voiceSessionRef.current) {
          await stopVoiceSearch();
          activeSessionTokenRef.current = sessionToken;
        }

        const ready = await ensureEngineReady();
        if (unmountedRef.current || activeSessionTokenRef.current !== sessionToken) {
          return false;
        }
        if (!ready) {
          options.onTurnEngineError?.('Speech engine could not be initialized.');
          return false;
        }

        clearAllSuspectedTimers();
        clearSurahRotateTimer();
        resetWatchdogAndVad(true);
        unsubscribeSessionRef.current?.();
        unsubscribeSessionRef.current = null;
        audioPumpRef.current?.dispose();
        audioPumpRef.current = null;
        flushingSessionRef.current?.dispose();
        flushingSessionRef.current = null;
        sessionRef.current?.dispose();
        sessionRef.current = null;
        await audioServiceRef.current?.stop();

        if (unmountedRef.current || activeSessionTokenRef.current !== sessionToken) {
          return false;
        }

        clearTakrarEndTimer();
        clearLiveStatus();
        clearToast();
        if (!options.preserveHighlights) {
          setMistakeHighlights({});
          setPronunciationNotesByWord({});
          bufferedReviewPronunciationRef.current = [];
          setTajweedReviewNotice(null);
        }
        lastPronunciationPageRef.current = options.startPage;
        setLockedWord(null);
        setErrorGate(null);
        hesitationWordsRef.current.clear();
        slipByEventIdRef.current.clear();
        rawLockedWordRef.current = null;
        rawLockedSpanStartRef.current = null;
        approvedLockedWordRef.current = null;
        blindRevealProgressRef.current = null;
        sessionLockedSurahRef.current = null;
        sessionFirstLockRef.current = null;
        sessionLastLockedWordRef.current = null;
        engineRequestedPageRef.current = null;
        lastManagedPageRef.current = null;

        if (!options.suppressPageNavigation && activePageRef.current !== options.startPage) {
          requestPageFromEngine(options.startPage);
        }

        scopedTurnRef.current = options;
        activeMemorizePassageRef.current = options.passage;
        sessionStartedAtRef.current = new Date();
        sessionReducerRef.current = createSessionReducerState({
          hesitationThresholdMs: DEFAULT_HESITATION_THRESHOLD_MS,
          activePassage: options.passage,
          startedAtMs: sessionStartedAtRef.current.getTime(),
        });

        const sessionPolicy = {
          ...LIVE_CONFIRM_POLICY,
          confirm: { after: 'next-word' as const },
          minConfidence: LIVE_CONFIRM_POLICY.minConfidence,
          lockSessionSurah: true as const,
          maxAyahJump: 4,
          allowLoopRanges: false,
          strictPageRanges: true,
          pageRanges: [options.passage],
          pronunciation: buildSessionPronunciationPolicy(
            pronunciationFeedbackRef.current,
            pronunciationClassesRef.current
          ),
        };
        activePolicyRef.current = sessionPolicy;

        try {
          await setAudioModeAsync({
            playsInSilentMode: true,
            allowsRecording: true,
            interruptionMode: 'doNotMix',
            shouldPlayInBackground: false,
          });
        } catch {
          // Non-fatal audio mode switch
        }

        if (unmountedRef.current || activeSessionTokenRef.current !== sessionToken) {
          return false;
        }

        const session = engineAdapterRef.current!.startMemorization(
          options.passage,
          sessionPolicy
        );
        sessionRef.current = session;
        unsubscribeSessionRef.current = session.subscribe((event) => {
          if (sessionRef.current !== session && flushingSessionRef.current !== session) return;
          handleEngineEventRef.current(event);
        });

        await activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
        if (unmountedRef.current || activeSessionTokenRef.current !== sessionToken) {
          unsubscribeSessionRef.current?.();
          unsubscribeSessionRef.current = null;
          session.dispose();
          if (sessionRef.current === session) sessionRef.current = null;
          scopedTurnRef.current = null;
          void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
          return false;
        }

        const pump = createSessionAudioPump(sessionToken, (msg) => {
          setEngineError(msg);
          options.onTurnEngineError?.(msg);
        });
        audioPumpRef.current = pump;

        await audioServiceRef.current!.start(
          {
            onChunk: (chunk) => {
              if (activeSessionTokenRef.current !== sessionToken) return;
              const activeSession = sessionRef.current;
              if (!activeSession || activeSession.state !== 'active') return;
              pump.enqueue(chunk.samples);
            },
            onInterruption: createInterruptionHandler(sessionToken),
            onError: (err) => {
              if (!unmountedRef.current && activeSessionTokenRef.current === sessionToken) {
                setEngineError(err.message);
                options.onTurnEngineError?.(err.message);
              }
            },
          },
          { chunkDurationMs: 240 }
        );

        if (unmountedRef.current || activeSessionTokenRef.current !== sessionToken) {
          pump.dispose();
          if (audioPumpRef.current === pump) audioPumpRef.current = null;
          await audioServiceRef.current!.stop();
          unsubscribeSessionRef.current?.();
          unsubscribeSessionRef.current = null;
          sessionRef.current?.dispose();
          sessionRef.current = null;
          scopedTurnRef.current = null;
          void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
          return false;
        }

        isListeningRef.current = true;
        setIsListening(true);
        return true;
      } catch (err) {
        isListeningRef.current = false;
        clearAllSuspectedTimers();
        clearSurahRotateTimer();
        resetWatchdogAndVad(true);
        scopedTurnRef.current = null;
        audioPumpRef.current?.dispose();
        audioPumpRef.current = null;
        unsubscribeSessionRef.current?.();
        unsubscribeSessionRef.current = null;
        sessionRef.current?.dispose();
        sessionRef.current = null;
        await audioServiceRef.current?.stop();
        void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
        const msg = err instanceof Error ? err.message : String(err);
        if (!unmountedRef.current && activeSessionTokenRef.current === sessionToken) {
          setEngineError(msg);
          options.onTurnEngineError?.(msg);
        }
        return false;
      } finally {
        if (startAttemptSeqRef.current === startAttempt) {
          startingMicRef.current = false;
          if (!unmountedRef.current) setStartingMic(false);
        }
      }
    },
    [
      activePageRef,
      clearAllSuspectedTimers,
      clearLiveStatus,
      clearSurahRotateTimer,
      clearTakrarEndTimer,
      clearToast,
      createInterruptionHandler,
      createSessionAudioPump,
      engineAdapterRef,
      ensureEngineReady,
      requestPageFromEngine,
      resetWatchdogAndVad,
      setEngineError,
      setErrorGate,
      stopVoiceSearch,
    ]
  );

  const handleTapErrorWord = useCallback(
    (token: MushafWordToken) => {
      onManualRevealWord(token.id);
      const gate = errorGateRef.current;
      if (gate && gate.blockedWords.some((w) => matchesWordRef(token, w))) {
        const res = tapErrorGateWord(gate, token);
        setErrorGate(res.gate);
        const tappedRef: WordRef = { surah: token.surah, ayah: token.ayah, word: token.word };
        resolveHighlightsForWords([tappedRef], gate.eventId);
        playResolvedHapticNow();
        if (res.cleared) {
          markHighlightResolved(gate.eventId);
          dismissToastForEvent(gate.eventId);
          resetWatchdogAndVad(false);
          sessionLastLockedWordRef.current = tappedRef;
          approvedLockedWordRef.current = tappedRef;
          setLockedWord(tappedRef);
          scopedTurnRef.current?.onTurnGateCleared?.(tappedRef);
        }
        if (res.revealedUpTo) {
          blindRevealProgressRef.current =
            res.revealedUpTo.count > 0
              ? createBlindRevealAnchorState(
                  res.revealedUpTo.page,
                  res.revealedUpTo.count - 1
                )
              : null;
          onAdvanceRevealProgress(res.revealedUpTo.page, res.revealedUpTo.count);
        }
        return;
      }

      const directNote = pronunciationNotesByWordRef.current[token.id];
      let matchedNote = directNote;
      if (!matchedNote && token.wordEnd !== undefined) {
        for (let word = token.word + 1; word <= token.wordEnd; word++) {
          const sub = pronunciationNotesByWordRef.current[`${token.surah}:${token.ayah}:${word}`];
          if (sub) {
            matchedNote = sub;
            break;
          }
        }
      }
      if (matchedNote) {
        onInspectTajweedNoteRef.current?.(matchedNote, getPageForWord(token));
      }
    },
    [
      dismissToastForEvent,
      markHighlightResolved,
      onAdvanceRevealProgress,
      onManualRevealWord,
      playResolvedHapticNow,
      resetWatchdogAndVad,
      resolveHighlightsForWords,
      setErrorGate,
    ]
  );

  const dismissToastAndClearGate = useCallback(
    (id: string) => {
      clearToast();
      const gate = errorGateRef.current;
      if (gate?.eventId === id) {
        setErrorGate(null);
        markHighlightResolved(id);
        resetWatchdogAndVad(false);
        playResolvedHapticNow();
        hesitationWordsRef.current.delete(id);
        const targetSegs = scopedTurnRef.current
          ? [scopedTurnRef.current.passage]
          : reciteSubModeRef.current === 'free'
            ? undefined
            : activeTargetRef.current.segments;
        const candidate = rawLockedWordRef.current;
        const canUseCandidate =
          candidate !== null &&
          candidate.surah === gate.lastBlockedWord.surah &&
          shouldAcceptPositionLock({
            approvedWord: gate.lastBlockedWord,
            nextWord: candidate,
            spanStart: rawLockedSpanStartRef.current,
            activePage: activePageRef.current,
            targetSegments: targetSegs,
          }).accept;
        const resumeWord = canUseCandidate ? candidate! : gate.lastBlockedWord;
        const resumePage = getPageForWord(resumeWord);
        const resumeMatched = getMushafPage(resumePage).recitableTokens.find((tok) =>
          matchesWordRef(tok, resumeWord)
        );
        if (resumeMatched) {
          blindRevealProgressRef.current = createBlindRevealAnchorState(
            resumePage,
            resumeMatched.pageWordIndex
          );
          onAdvanceRevealProgress(resumePage, resumeMatched.pageWordIndex + 1);
        }
        approvedLockedWordRef.current = resumeWord;
        sessionLastLockedWordRef.current = resumeWord;
        applyApprovedPosition(resumeWord, { revealInclusive: true });
        scopedTurnRef.current?.onTurnGateCleared?.(resumeWord);
      }
    },
    [
      activePageRef,
      applyApprovedPosition,
      clearToast,
      markHighlightResolved,
      onAdvanceRevealProgress,
      playResolvedHapticNow,
      resetWatchdogAndVad,
      setErrorGate,
    ]
  );

  const toggleVibrateOnMistake = useCallback((enabled: boolean) => {
    setVibrateOnMistake(enabled);
    vibrateOnMistakeRef.current = enabled;
    patchUxState({ vibrateOnMistake: enabled });
    void dbRef.current?.saveReaderSettings({ vibrateOnMistake: enabled });
  }, []);

  const togglePauseOnMistake = useCallback(
    (enabled: boolean) => {
      setPauseOnMistake(enabled);
      pauseOnMistakeRef.current = enabled;
      if (!enabled && errorGateRef.current) {
        setErrorGate(null);
      }
      patchUxState({ pauseOnMistake: enabled });
      void dbRef.current?.saveReaderSettings({ pauseOnMistake: enabled });
    },
    [setErrorGate]
  );

  const setPronunciationFeedback = useCallback((next: PronunciationFeedbackMode) => {
    setPronunciationFeedbackState(next);
    pronunciationFeedbackRef.current = next;
    if (next === 'off') {
      bufferedReviewPronunciationRef.current = [];
      setTajweedReviewNotice(null);
    }
    patchUxState({ pronunciationFeedback: next });
  }, []);

  const togglePronunciationClass = useCallback((ruleGroup: PronunciationRuleGroup) => {
    setPronunciationClassesState((prev) => {
      const next = togglePronunciationRuleSelection(prev, ruleGroup);
      pronunciationClassesRef.current = next;
      patchUxState({ pronunciationClasses: next });
      return next;
    });
  }, []);

  const resetStabilityHeatmap = useCallback(async () => {
    await heatmap.resetStabilityHeatmap(() => {
      setMistakeHighlights({});
      setPronunciationNotesByWord({});
      bufferedReviewPronunciationRef.current = [];
      clearTajweedReviewNotice();
      setErrorGate(null);
    });
  }, [clearTajweedReviewNotice, heatmap, setErrorGate]);

  const clearReviewNotice = useCallback(() => {
    setReviewNotice(null);
  }, []);

  const clearLiveMistakes = useCallback(() => {
    setErrorGate(null);
    setMistakeHighlights({});
    setPronunciationNotesByWord({});
    bufferedReviewPronunciationRef.current = [];
    setTajweedReviewNotice(null);
  }, [setErrorGate]);

  const getMergedOverlays = useCallback(
    (destination: number | null, masked: boolean) =>
      heatmap.getMergedOverlays(destination, masked, errorsByPage),
    [errorsByPage, heatmap]
  );

  const buildSettingsProps = useCallback(
    (ui: {
      theme: ThemePalette;
      themeId: MushafThemeId;
      burgundyAyahMarks: boolean;
      defaultQariId?: string;
      planJuzCount?: number;
      planRevisionPages?: number;
      onToggleBurgundyAyahMarks: (enabled: boolean) => void;
      onSelectTheme: (id: MushafThemeId) => void;
      onSelectDefaultQari?: (id: string) => void;
      onOpenOnboarding?: () => void;
    }): SettingsContentProps => ({
      ...ui,
      vibrateOnMistake,
      pauseOnMistake,
      showStabilityHeatmap: heatmap.showStabilityHeatmap,
      pronunciationFeedback,
      pronunciationClasses,
      isPreparingModel,
      listening: isListening || startingMic,
      engineInfo,
      engineError,
      onToggleVibrateOnMistake: toggleVibrateOnMistake,
      onTogglePauseOnMistake: togglePauseOnMistake,
      onToggleStabilityHeatmap: heatmap.toggleStabilityHeatmap,
      onResetStabilityHeatmap: resetStabilityHeatmap,
      onChangePronunciationFeedback: setPronunciationFeedback,
      onTogglePronunciationClass: togglePronunciationClass,
    }),
    [
      engineError,
      engineInfo,
      heatmap.showStabilityHeatmap,
      heatmap.toggleStabilityHeatmap,
      isListening,
      isPreparingModel,
      pauseOnMistake,
      pronunciationClasses,
      pronunciationFeedback,
      resetStabilityHeatmap,
      setPronunciationFeedback,
      startingMic,
      togglePauseOnMistake,
      togglePronunciationClass,
      toggleVibrateOnMistake,
      vibrateOnMistake,
    ]
  );

  return {
    reciteSubMode,
    setReciteSubMode,
    takrarGoal,
    setTakrarGoal,
    targetScope,
    setTargetScope,
    ayahRange,
    setAyahRange,
    targetSurahId,
    setTargetSurahId,
    activeTarget,
    getTargetStartFrontier,
    syncBlindRevealAnchor,
    targetProgress,
    takrarCount,
    takrarStumbleCount,
    liveStatus,
    vibrateOnMistake,
    toggleVibrateOnMistake,
    pauseOnMistake,
    togglePauseOnMistake,
    pronunciationFeedback,
    setPronunciationFeedback,
    pronunciationClasses,
    togglePronunciationClass,
    tajweedReviewNotice,
    clearTajweedReviewNotice,
    pronunciationNotesByWord,
    showStabilityHeatmap: heatmap.showStabilityHeatmap,
    setShowStabilityHeatmap: heatmap.setShowStabilityHeatmap,
    isPreparingModel,
    engineInfo,
    engineError,
    isListening,
    startingMic,
    isVoiceSearching,
    lockedWord,
    blockedWordIds,
    liveConfirmedErrorCount,
    errorsByPage,
    bookmarksByPage: heatmap.bookmarksByPage,
    heatmapOverlays: heatmap.heatmapOverlays,
    heatmapRevision: heatmap.heatmapRevision,
    bumpHeatmapRevision: heatmap.bumpHeatmapRevision,
    activeToastMistake,
    activeToastSlip,
    modalMutashabihatSlip,
    setModalMutashabihatSlip,
    reviewNotice,
    clearReviewNotice,
    clearLiveMistakes,
    subscribeAudioLevel,
    ensureEngineReady,
    preloadEngine,
    startListening,
    stopListening,
    startScopedTurnRecitation,
    stopScopedTurnRecitation,
    resolveBlockedGateForHint,
    beginAlternateTelemetry,
    finishAlternateTelemetry,
    beginTestTelemetry,
    finishTestTelemetry,
    startVoiceSearch,
    stopVoiceSearch,
    clearToast,
    handleTapErrorWord,
    handleDoubleTapWord: heatmap.handleDoubleTapWord,
    dismissToastAndClearGate,
    getMergedOverlays,
    buildSettingsProps,
  };
}
