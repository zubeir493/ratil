import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { setAudioModeAsync } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import type {
  CheckerEvent,
  EngineEvent,
  PositionEvent,
  TilawaModelInfo,
  WordRef,
} from '@tilawa/core';
import {
  getRatilDatabase,
  type PageHeatmapOverlay,
  type RatilDatabase,
  type SaveSessionResult,
} from '@/data/db';
import {
  TOTAL_MUSHAF_PAGES,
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
  ModelManager,
  getRecommendedModelTier,
  type LocalModelState,
  type ModelDownloadProgress,
  type ModelTierId,
} from '@/engine/ModelManager';
import {
  AudioCoalescingPump,
  LIVE_CONFIRM_POLICY,
  OnnxRuntimeNativeAdapter,
  getCheckerHighlightWords,
  type RecitationSessionHandle,
} from '@/engine/RecitationEngineAdapter';
import {
  activateErrorGate,
  compareWordRef,
  stepErrorGateOnPosition,
  tapErrorGateWord,
  type RecitationErrorGate,
} from '@/hifdh/errorGate';
import {
  evaluateCheckerEventForUi,
  shouldAcceptPositionLock,
} from '@/state/recitationErrorPolicy';
import type { MutashabihatSlip } from '@/hifdh/mutashabihatDetector';
import {
  DEFAULT_HESITATION_THRESHOLD_MS,
  createSessionReducerState,
  finalizeCurrentTakrarPass,
  reduceSessionEvent,
  type PassageRange,
  type SessionReducerState,
  type TakrarTarget,
} from '@/hifdh/sessionReducer';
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
import type { ReciteSubMode } from '@/state/appMode';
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

function mergeOverlayBucket<T>(
  activePage: number,
  destination: number | null,
  liveByPage: Record<number, Record<string, T>>,
  heatmapOverlays: Record<number, PageHeatmapOverlay>,
  includeHeatmap: boolean,
  pickPersisted: (overlay: PageHeatmapOverlay) => Record<string, T>
): Record<number, Record<string, T>> {
  const out: Record<number, Record<string, T>> = {};
  const pages = new Set<number>([activePage, activePage - 1, activePage + 1]);
  if (destination !== null) pages.add(destination);
  for (const key of Object.keys(liveByPage)) pages.add(Number(key));
  for (const p of pages) {
    if (p < 1 || p > TOTAL_MUSHAF_PAGES) continue;
    const overlay = includeHeatmap ? heatmapOverlays[p] : undefined;
    const persisted = overlay ? pickPersisted(overlay) : undefined;
    const live = liveByPage[p];
    if (!persisted && !live) continue;
    out[p] = persisted && live ? { ...persisted, ...live } : live ?? persisted!;
  }
  return out;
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

const MODEL_TIER_FILE = 'ratil-model-tier.txt';

function readPersistedModelTier(): ModelTierId {
  try {
    const raw = new File(Paths.document, MODEL_TIER_FILE).textSync().trim();
    if (raw === 'lite' || raw === 'full') return raw;
  } catch {
    // Ignore when document storage is unavailable or mocked in tests
  }
  return getRecommendedModelTier();
}

function writePersistedModelTier(tier: ModelTierId): void {
  try {
    const file = new File(Paths.document, MODEL_TIER_FILE);
    if (!file.exists) {
      file.create({ intermediates: true, overwrite: true });
    }
    void file.write(tier);
  } catch {
    // Ignore persistence error
  }
}

export interface UseRecitationSessionOptions {
  activePage: number;
  activePageRef: React.MutableRefObject<number>;
  activePageData: MushafPageData;
  requestPage: (page: number) => void;
  clearNavigationLocks: () => void;
  onOpenSettings: () => void;
  onResetRevealForSessionStart: () => void;
  onAdvanceRevealProgress: (page: number, count: number) => void;
  onClampRevealProgress: (page: number, count: number) => void;
  onManualRevealWord: (wordId: string) => void;
}

export function useRecitationSession({
  activePage,
  activePageRef,
  activePageData,
  requestPage,
  clearNavigationLocks,
  onOpenSettings,
  onResetRevealForSessionStart,
  onAdvanceRevealProgress,
  onClampRevealProgress,
  onManualRevealWord,
}: UseRecitationSessionOptions) {
  const [reciteSubMode, setReciteSubMode] = useState<ReciteSubMode>('free');
  const [takrarGoal, setTakrarGoal] = useState(10);
  const [targetScope, setTargetScope] = useState<ReciteTargetScope>('page');
  const [ayahRange, setAyahRangeState] = useState<AyahRangeSelection>(() =>
    defaultAyahRangeForPage(activePageData)
  );
  const [targetSurahId, setTargetSurahId] = useState<number>(
    () => activePageData.primaryPassage?.surah ?? activePageData.surahs[0] ?? 1
  );
  const [takrarCount, setTakrarCount] = useState(0);
  const [takrarStumbleCount, setTakrarStumbleCount] = useState(0);

  const [showStabilityHeatmap, setShowStabilityHeatmap] = useState(false);
  const [hesitationThresholdMs, setHesitationThresholdMs] = useState(
    DEFAULT_HESITATION_THRESHOLD_MS
  );
  const [confirmAfter, setConfirmAfter] = useState<'next-word' | 'delay'>('next-word');
  const [minConfidence, setMinConfidence] = useState(0.6);

  const [heatmapOverlays, setHeatmapOverlays] = useState<
    Record<number, PageHeatmapOverlay>
  >({});
  const [heatmapRevision, setHeatmapRevision] = useState(0);
  const [reviewNotice, setReviewNotice] = useState<string | null>(null);
  const [activeToastSlip, setActiveToastSlip] = useState<MutashabihatSlip | null>(null);
  const [modalMutashabihatSlip, setModalMutashabihatSlip] =
    useState<MutashabihatSlip | null>(null);
  const [activeToastMistake, setActiveToastMistake] = useState<CheckerEvent | null>(null);

  const recommendedTier = useMemo(() => getRecommendedModelTier(), []);
  const [selectedTier, setSelectedTier] = useState<ModelTierId>(() => readPersistedModelTier());
  const [modelState, setModelState] = useState<LocalModelState | null>(null);
  const [downloadProgress, setDownloadProgress] =
    useState<ModelDownloadProgress | null>(null);
  const [isPreparingModel, setIsPreparingModel] = useState(false);
  const [engineInfo, setEngineInfo] = useState<TilawaModelInfo | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);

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
  const [bookmarkedWords, setBookmarkedWords] = useState<Record<string, true>>({});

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
    return byPage;
  }, [mistakeHighlights]);

  const bookmarksByPage = useMemo(() => {
    const byPage: Record<number, Record<string, true>> = {};
    for (const key of Object.keys(bookmarkedWords)) {
      const page = pageFromCoordKey(key);
      let bucket = byPage[page];
      if (!bucket) {
        bucket = {};
        byPage[page] = bucket;
      }
      bucket[key] = true;
    }
    return byPage;
  }, [bookmarkedWords]);

  const liveConfirmedErrorCount = useMemo(() => {
    let count = 0;
    for (const entry of Object.values(mistakeHighlights)) {
      if (entry.tone === 'confirmed') count += 1;
    }
    return count;
  }, [mistakeHighlights]);

  const modelManagerRef = useRef<ModelManager | null>(null);
  if (!modelManagerRef.current) modelManagerRef.current = new ModelManager();
  const audioServiceRef = useRef<AudioCaptureService | null>(null);
  if (!audioServiceRef.current) audioServiceRef.current = new AudioCaptureService();
  const engineAdapterRef = useRef<OnnxRuntimeNativeAdapter | null>(null);
  if (!engineAdapterRef.current) engineAdapterRef.current = new OnnxRuntimeNativeAdapter();

  const dbRef = useRef<RatilDatabase | null>(null);
  const sessionRef = useRef<RecitationSessionHandle | null>(null);
  const voiceSessionRef = useRef<RecitationSessionHandle | null>(null);
  const activeSessionTokenRef = useRef(0);
  const unsubscribeSessionRef = useRef<(() => void) | null>(null);
  const unsubscribeVoiceRef = useRef<(() => void) | null>(null);
  const audioPumpRef = useRef<AudioCoalescingPump | null>(null);
  const voicePumpRef = useRef<AudioCoalescingPump | null>(null);

  const preparingPromiseRef = useRef<Promise<boolean> | null>(null);
  const preparingEpochRef = useRef(0);
  const foregroundWaitersRef = useRef(0);
  const isListeningRef = useRef(false);
  isListeningRef.current = isListening;
  const startingMicRef = useRef(false);
  const voiceSearchingRef = useRef(false);
  voiceSearchingRef.current = isVoiceSearching;
  const unmountedRef = useRef(false);

  const sessionLockedSurahRef = useRef<number | null>(null);
  const sessionLastLockedWordRef = useRef<WordRef | null>(null);
  const rawLockedWordRef = useRef<WordRef | null>(null);
  const rawLockedSpanStartRef = useRef<WordRef | null>(null);
  const approvedLockedWordRef = useRef<WordRef | null>(null);
  const errorGateRef = useRef<RecitationErrorGate | null>(null);
  const hesitationWordsRef = useRef<Map<string, WordRef[]>>(new Map());
  const sessionReducerRef = useRef<SessionReducerState | null>(null);
  const sessionStartedAtRef = useRef<Date | null>(null);
  const slipByEventIdRef = useRef<Map<string, MutashabihatSlip>>(new Map());
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reviewNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const takrarEndTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const memorizeNotifiedRef = useRef(false);
  const stopListeningRef = useRef<(() => Promise<void>) | null>(null);
  const scopedTurnRef = useRef<ScopedTurnRecitationOptions | null>(null);
  const externalTelemetryModeRef = useRef<'alternate' | 'test'>('alternate');
  const externalTelemetryRef = useRef<SessionReducerState | null>(null);
  const externalStartedAtRef = useRef<Date | null>(null);
  const externalTurnEpochRef = useRef(0);
  const activePolicyRef = useRef<{
    confirm: { after: 'next-word' } | { after: 'delay'; ms: number };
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

  const setAyahRange = useCallback((next: AyahRangeSelection) => {
    setAyahRangeState(normalizeAyahRange(next));
  }, []);

  useEffect(() => {
    if (isListening || startingMic) return;
    if (!activePageData.surahs.includes(targetSurahId)) {
      setTargetSurahId(activePageData.primaryPassage?.surah ?? activePageData.surahs[0] ?? 1);
    }
    if (!isPageWithinTarget(activePage, [ayahRange])) {
      setAyahRangeState(defaultAyahRangeForPage(activePageData));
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

  const refreshModelState = useCallback(async (tier: ModelTierId): Promise<LocalModelState | null> => {
    try {
      const state = await modelManagerRef.current!.getModelState(tier);
      if (!unmountedRef.current) {
        setModelState(state);
      }
      return state;
    } catch {
      // Non-fatal metadata refresh
      return null;
    }
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    void getRatilDatabase()
      .then(async (db) => {
        if (unmountedRef.current) return;
        dbRef.current = db;
        const saved = await db.getReaderSettings();
        if (unmountedRef.current) return;
        setHesitationThresholdMs(saved.hesitationThresholdMs);
        setConfirmAfter(saved.confirmAfter);
        setMinConfidence(saved.minConfidence);
        setShowStabilityHeatmap(saved.showStabilityHeatmap);
      })
      .catch(() => {
        // Non-fatal if SQLite isn't ready yet
      });

    return () => {
      unmountedRef.current = true;
      preparingEpochRef.current += 1;
      preparingPromiseRef.current = null;
      activeSessionTokenRef.current += 1;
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
      if (takrarEndTimerRef.current) {
        clearTimeout(takrarEndTimerRef.current);
        takrarEndTimerRef.current = null;
      }
      if (liveStatusTimerRef.current) {
        clearTimeout(liveStatusTimerRef.current);
        liveStatusTimerRef.current = null;
      }
      audioPumpRef.current?.dispose();
      audioPumpRef.current = null;
      voicePumpRef.current?.dispose();
      voicePumpRef.current = null;
      void audioServiceRef.current?.stop();
      sessionRef.current?.dispose();
      sessionRef.current = null;
      voiceSessionRef.current?.dispose();
      voiceSessionRef.current = null;
      void engineAdapterRef.current?.dispose();
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, []);

  const loadHeatmapForPage = useCallback(async (page: number) => {
    try {
      const db = dbRef.current ?? (await getRatilDatabase());
      dbRef.current = db;
      const overlay = await db.getPageHeatmapOverlay(page);
      if (!unmountedRef.current) {
        setHeatmapOverlays((prev) => ({ ...prev, [page]: overlay }));
      }
    } catch {
      // Ignore heatmap load failure
    }
  }, []);

  useEffect(() => {
    if (!showStabilityHeatmap || isListening || startingMic || isVoiceSearching) return;
    void loadHeatmapForPage(activePage);
    if (activePage > 1) void loadHeatmapForPage(activePage - 1);
    if (activePage < TOTAL_MUSHAF_PAGES) void loadHeatmapForPage(activePage + 1);
  }, [activePage, heatmapRevision, isListening, isVoiceSearching, loadHeatmapForPage, showStabilityHeatmap, startingMic]);

  const ensureEngineReady = useCallback(
    async (options?: { silent?: boolean }): Promise<boolean> => {
      const silent = options?.silent === true;
      if (!silent) {
        foregroundWaitersRef.current += 1;
        if (!unmountedRef.current) {
          setIsPreparingModel(true);
        }
      }

      try {
        if (engineAdapterRef.current!.isReady && !preparingPromiseRef.current) {
          return true;
        }
        if (preparingPromiseRef.current) {
          return await preparingPromiseRef.current;
        }

        const targetTier = selectedTier;
        const jobEpoch = preparingEpochRef.current;
        const job = (async () => {
          if (!silent) {
            setEngineError(null);
          }
          try {
            const ensured = await modelManagerRef.current!.ensureModel(targetTier, {
              onProgress: (p) => {
                if (!unmountedRef.current && preparingEpochRef.current === jobEpoch) {
                  setDownloadProgress(p);
                }
              },
            });
            if (unmountedRef.current || preparingEpochRef.current !== jobEpoch) {
              return false;
            }
            if (!ensured.fromCache) {
              await refreshModelState(targetTier);
              if (unmountedRef.current || preparingEpochRef.current !== jobEpoch) {
                return false;
              }
            }
            const info = await engineAdapterRef.current!.initialize({
              modelPath: ensured.localPath,
              descriptor: ensured.descriptor,
              sha256: ensured.sha256,
            });
            if (unmountedRef.current || preparingEpochRef.current !== jobEpoch) {
              return false;
            }
            setEngineInfo(info);
            return true;
          } catch (err) {
            if (
              !unmountedRef.current &&
              preparingEpochRef.current === jobEpoch &&
              (!silent || foregroundWaitersRef.current > 0)
            ) {
              setEngineError(err instanceof Error ? err.message : String(err));
            }
            return false;
          } finally {
            if (preparingEpochRef.current === jobEpoch) {
              preparingPromiseRef.current = null;
            }
          }
        })();

        preparingPromiseRef.current = job;
        return await job;
      } finally {
        if (!silent) {
          foregroundWaitersRef.current = Math.max(0, foregroundWaitersRef.current - 1);
          if (!unmountedRef.current) {
            setIsPreparingModel(foregroundWaitersRef.current > 0);
          }
        }
      }
    },
    [refreshModelState, selectedTier]
  );

  /**
   * Silently warms an already-downloaded model in the background so tapping Recite or starting a
   * quiz has zero cold-start ONNX/reference-index wait. Never initiates a network download.
   */
  const preloadEngine = useCallback(async (): Promise<boolean> => {
    if (engineAdapterRef.current?.isReady) return true;
    if (preparingPromiseRef.current) {
      return await preparingPromiseRef.current;
    }
    try {
      const state = await modelManagerRef.current!.getModelState(selectedTier);
      if (state.status !== 'verified' && state.status !== 'unverified') {
        return false;
      }
      return await ensureEngineReady({ silent: true });
    } catch {
      return false;
    }
  }, [ensureEngineReady, selectedTier]);

  // Automatically check and preload any already-downloaded model immediately on launch / tier change.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    void (async () => {
      let state = await refreshModelState(selectedTier);
      if (cancelled) return;
      if (state && state.status === 'missing') {
        const altTier: ModelTierId = selectedTier === 'lite' ? 'full' : 'lite';
        const altState = await modelManagerRef.current!.getModelState(altTier).catch(() => null);
        if (cancelled) return;
        if (altState && (altState.status === 'verified' || altState.status === 'unverified')) {
          writePersistedModelTier(altTier);
          setSelectedTier(altTier);
          return;
        }
      }
      if (
        state &&
        (state.status === 'verified' || state.status === 'unverified') &&
        !engineAdapterRef.current?.isReady &&
        !preparingPromiseRef.current
      ) {
        timer = setTimeout(() => {
          timer = null;
          if (!cancelled && !unmountedRef.current) {
            void ensureEngineReady({ silent: true });
          }
        }, 60);
      }
    })();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [ensureEngineReady, refreshModelState, selectedTier]);

  const setErrorGate = useCallback((nextGate: RecitationErrorGate | null) => {
    errorGateRef.current = nextGate;
    setBlockedWordIds(buildBlockedWordIdMap(nextGate));
  }, []);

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
    (word: WordRef) => {
      const targetPage = getPageForWord(word);
      const targetPageData = getMushafPage(targetPage);
      const matched = targetPageData.recitableTokens.find((token) =>
        matchesWordRef(token, word)
      );
      if (!matched) return;

      setLockedWord((previous) =>
        previous &&
        previous.surah === word.surah &&
        previous.ayah === word.ayah &&
        previous.word === word.word
          ? previous
          : word
      );

      let revealPage = targetPage;
      let revealCount = matched.pageWordIndex + 1;
      const cap = getRevealCap();
      if (cap) {
        if (revealPage > cap.page) {
          revealPage = cap.page;
          revealCount = cap.count;
        } else if (revealPage === cap.page && revealCount > cap.count) {
          revealCount = cap.count;
        }
      }

      onAdvanceRevealProgress(revealPage, revealCount);
      if (!scopedTurnRef.current?.suppressPageNavigation) {
        requestPage(cap && targetPage > cap.page ? cap.page : targetPage);
      }
    },
    [getRevealCap, onAdvanceRevealProgress, requestPage]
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

  const handleEngineEventRef = useRef<(event: EngineEvent) => void>(() => {});

  const rotateTakrarTilawaSession = useCallback(
    (sessionToken: number) => {
      const adapter = engineAdapterRef.current;
      const policy = activePolicyRef.current;
      if (!adapter?.isReady || !policy) return;
      if (unmountedRef.current || activeSessionTokenRef.current !== sessionToken) return;

      const prevSession = sessionRef.current;
      unsubscribeSessionRef.current?.();
      unsubscribeSessionRef.current = null;

      const passage = activeMemorizePassageRef.current;
      const nextSession =
        passage !== null
          ? adapter.startMemorization(passage, policy)
          : adapter.startFreeRecitation(policy);

      sessionRef.current = nextSession;
      unsubscribeSessionRef.current = nextSession.subscribe((ev) => {
        if (activeSessionTokenRef.current !== sessionToken) return;
        handleEngineEventRef.current(ev);
      });
      prevSession?.dispose();
    },
    []
  );

  const resetLoopPassUi = useCallback(
    (jumpToStartPage: boolean) => {
      const target = activeTargetRef.current;
      setErrorGate(null);
      hesitationWordsRef.current.clear();
      slipByEventIdRef.current.clear();
      rawLockedWordRef.current = null;
      rawLockedSpanStartRef.current = null;
      approvedLockedWordRef.current = null;
      sessionLockedSurahRef.current = null;
      sessionLastLockedWordRef.current = null;
      setLockedWord(null);
      setMistakeHighlights({});
      clearToast();
      onResetRevealForSessionStart();
      if (jumpToStartPage && activePageRef.current !== target.startPage) {
        requestPage(target.startPage);
      }
    },
    [activePageRef, clearToast, onResetRevealForSessionStart, requestPage, setErrorGate]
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
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
            () => {}
          );
          showLiveStatus(`Takrar complete · ${cleanCount}/${goal}`, 3600);
          void stopListeningRef.current?.();
          return;
        }
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        showLiveStatus(
          `Rep ${cleanCount}/${goal} · Repeat ${activeTargetRef.current.shortLabel}`,
          2600
        );
      } else {
        setTakrarStumbleCount(stumbleCount);
        showLiveStatus(
          fromPauseTimer
            ? `Mistake in pass · Repeat cleanly to count (${cleanCount}/${goal})`
            : `Mistake flagged · Restart pass cleanly (${cleanCount}/${goal})`,
          3000
        );
      }

      if (fromPauseTimer) {
        resetLoopPassUi(true);
        rotateTakrarTilawaSession(sessionToken);
      } else {
        // Continuous rapid loop already started emitting Pass N+1: re-mask blind reveal & clear old underlines
        setMistakeHighlights({});
        onResetRevealForSessionStart();
      }
    },
    [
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

      if (!scopedTurnRef.current) {
        if (reciteSubModeRef.current === 'takrar') {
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
        } else if (
          reciteSubModeRef.current === 'memorize' &&
          nextReducer.passCompletedCleanly &&
          !memorizeNotifiedRef.current
        ) {
          memorizeNotifiedRef.current = true;
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          showLiveStatus(`Completed ${activeTargetRef.current.shortLabel} cleanly!`, 3600);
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
    [applyTakrarPassOutcome, showLiveStatus]
  );

  const handleEngineEvent = useCallback(
    (event: EngineEvent) => {
      if (unmountedRef.current) return;
      const activeTurn = scopedTurnRef.current;
      const targetSegs = activeTurn
        ? [activeTurn.passage]
        : reciteSubModeRef.current === 'free'
          ? undefined
          : activeTargetRef.current.segments;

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

        if (targetSegs) {
          if (!isWordInTargetSegments(word, targetSegs)) return;
        } else if (
          sessionLockedSurahRef.current !== null &&
          word.surah !== sessionLockedSurahRef.current
        ) {
          // Lock onto the active surah in Follow mode, allowing seamless continuation across surah endings.
          const prevWord = sessionLastLockedWordRef.current;
          const prevMaxAyah = prevWord
            ? getSurahMeta(prevWord.surah)?.versesCount ?? Infinity
            : Infinity;
          const isValidContinuation =
            prevWord !== null &&
            prevWord.surah === sessionLockedSurahRef.current &&
            prevWord.ayah >= prevMaxAyah &&
            (word.ayah === 1 || event.observed[0]?.span?.start?.ayah === 1) &&
            (prevWord.surah === 1 || word.surah === prevWord.surah + 1);
          if (!isValidContinuation) return;
        }

        const spanStart = event.observed[0]?.span?.start ?? null;
        const activeGate = errorGateRef.current;
        const prevRawWord = rawLockedWordRef.current;
        const prevRawSpanStart = rawLockedSpanStartRef.current;

        if (activeGate) {
          rawLockedWordRef.current = word;
          rawLockedSpanStartRef.current = spanStart;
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
          if (res.cleared) {
            setMistakeHighlights((previous) => {
              const entry = previous[activeGate.eventId];
              if (!entry || entry.tone !== 'confirmed') return previous;
              return { ...previous, [activeGate.eventId]: { ...entry, tone: 'resolved' } };
            });
            dismissToastForEvent(activeGate.eventId);
            activeTurn?.onTurnCheckerResolved?.(activeGate.blockedWords, activeGate.eventId);
          }
        } else {
          // Reject implausible tracker teleports (or outside targetSegments when scoped).
          const jumpCheck = shouldAcceptPositionLock({
            approvedWord: approvedLockedWordRef.current ?? sessionLastLockedWordRef.current,
            nextWord: word,
            spanStart,
            activePage: activePageRef.current,
            targetSegments: targetSegs,
          });
          if (!jumpCheck.accept) {
            return;
          }
          rawLockedWordRef.current = word;
          rawLockedSpanStartRef.current = spanStart;
        }

        feedSessionReducer(event);
        if (!sessionReducerRef.current) return;
        sessionLockedSurahRef.current = word.surah;
        sessionLastLockedWordRef.current = word;
        approvedLockedWordRef.current = word;
        applyApprovedPosition(word);

        if (activeTurn) {
          activeTurn.onTurnWordLocked?.(word, Boolean(errorGateRef.current), false);
          return;
        }

        if (reciteSubModeRef.current === 'takrar') {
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
        const decision = evaluateCheckerEventForUi({
          event,
          rawWords: rawAffectedWords,
          activeGate: errorGateRef.current,
          approvedWord: approvedLockedWordRef.current ?? sessionLastLockedWordRef.current,
          activePage: activePageRef.current,
          targetSegments: targetSegs,
        });

        if (decision.action === 'ignore') {
          if (event.state === 'suspected') {
            if (targetSegs && !isWordInTargetSegments(event.location, targetSegs)) {
              return;
            }
            const approved = approvedLockedWordRef.current ?? sessionLastLockedWordRef.current;
            const localToCurrent =
              !approved ||
              (event.location.surah === approved.surah &&
                event.location.ayah - approved.ayah <= 2);
            if (localToCurrent) {
              feedSessionReducer(event);
            }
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
          setMistakeHighlights((previous) => {
            const existing = previous[event.id];
            if (!existing) return previous;
            return {
              ...previous,
              [event.id]: { keys: existing.keys, tone: 'resolved' },
            };
          });
          activeTurn?.onTurnCheckerResolved?.(rawAffectedWords, event.id);
          return;
        }

        // decision.action === 'confirm'
        clearTakrarEndTimer();
        feedSessionReducer(event);
        const keys = decision.words.map(({ surah, ayah, word }) =>
          wordCoordKey(surah, ayah, word)
        );
        hesitationWordsRef.current.delete(event.id);
        setMistakeHighlights((previous) => ({
          ...previous,
          [event.id]: { keys, tone: 'confirmed' },
        }));
        activeTurn?.onTurnCheckerConfirmed?.(
          decision.words,
          event,
          decision.blocksProgress
        );

        if (decision.blocksProgress) {
          const nextGate = activateErrorGate(errorGateRef.current, event.id, decision.words);
          setErrorGate(nextGate);
          activeTurn?.onTurnCheckerBlocked?.();
          if (nextGate) {
            approvedLockedWordRef.current = nextGate.anchorTokenBeforeError;
            if (nextGate.anchorTokenBeforeError) {
              sessionLastLockedWordRef.current = nextGate.anchorTokenBeforeError;
            }
            setLockedWord(nextGate.anchorTokenBeforeError);
            onClampRevealProgress(nextGate.gatePage, nextGate.preErrorRevealCount);
            if (!activeTurn?.suppressPageNavigation) {
              requestPage(nextGate.gatePage);
            }
          }
        }
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
          () => {}
        );
        showLiveMistakeToast(
          event,
          slipByEventIdRef.current.get(event.id) ?? null,
          decision.blocksProgress
        );
      }
    },
    [
      activePageRef,
      applyApprovedPosition,
      clearTakrarEndTimer,
      dismissToastForEvent,
      feedSessionReducer,
      onClampRevealProgress,
      requestPage,
      scheduleTakrarPassEndSettle,
      setErrorGate,
      showLiveMistakeToast,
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
    clearTakrarEndTimer();
    clearLiveStatus();
    const hasActive =
      isListeningRef.current ||
      startingMicRef.current ||
      sessionRef.current !== null ||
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

    unsubscribeSessionRef.current?.();
    unsubscribeSessionRef.current = null;
    unsubscribeVoiceRef.current?.();
    unsubscribeVoiceRef.current = null;

    audioPumpRef.current?.dispose();
    audioPumpRef.current = null;
    voicePumpRef.current?.dispose();
    voicePumpRef.current = null;

    const active = sessionRef.current;
    const activeVoice = voiceSessionRef.current;
    const capturedSessionId = active?.id ?? `sess_${Date.now()}`;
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

    sessionRef.current = null;
    voiceSessionRef.current = null;
    scopedTurnRef.current = null;
    sessionReducerRef.current = null;
    sessionStartedAtRef.current = null;
    activePolicyRef.current = null;
    activeMemorizePassageRef.current = null;
    memorizeNotifiedRef.current = false;
    setErrorGate(null);
    hesitationWordsRef.current.clear();
    rawLockedWordRef.current = null;
    rawLockedSpanStartRef.current = null;
    approvedLockedWordRef.current = null;
    sessionLockedSurahRef.current = null;
    sessionLastLockedWordRef.current = null;

    setLockedWord(null);
    clearToast();
    clearNavigationLocks();

    try {
      await audioServiceRef.current!.stop();
      active?.dispose();
      activeVoice?.dispose();
    } finally {
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    }

    if (summarySnapshot && summarySnapshot.distinctWordsCount >= 1) {
      const primaryPage = activePageRef.current;
      const modeSnapshot = reciteSubModeRef.current;
      const goalSnapshot = takrarGoalRef.current;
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
                  ? `Next in ${firstCard.scheduledDays}d`
                  : 'Review logged';
              const takrarPrefix =
                modeSnapshot === 'takrar' && summarySnapshot.takrarCleanCount > 0
                  ? `Takrar ${summarySnapshot.takrarCleanCount}/${goalSnapshot} · `
                  : '';
              setReviewNotice(
                `${takrarPrefix}Page ${primaryPage} · ${saved.outcome.label} · ${intervalLabel}`
              );
              if (reviewNoticeTimerRef.current) {
                clearTimeout(reviewNoticeTimerRef.current);
              }
              reviewNoticeTimerRef.current = setTimeout(() => {
                reviewNoticeTimerRef.current = null;
                if (!unmountedRef.current) setReviewNotice(null);
              }, 4200);
            }
            setHeatmapRevision((r) => r + 1);
          }
        } catch {
          // Non-fatal persistence background write
        }
      })();
    }
  }, [
    activePageRef,
    clearLiveStatus,
    clearNavigationLocks,
    clearTakrarEndTimer,
    clearToast,
    loadHeatmapForPage,
  ]);
  stopListeningRef.current = stopListening;

  const startListening = useCallback(async () => {
    if (isListeningRef.current || isPreparingModel || startingMicRef.current) return;
    startingMicRef.current = true;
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
        onOpenSettings();
        return;
      }

      unsubscribeSessionRef.current?.();
      unsubscribeSessionRef.current = null;
      audioPumpRef.current?.dispose();
      audioPumpRef.current = null;
      sessionRef.current?.dispose();
      sessionRef.current = null;

      clearTakrarEndTimer();
      clearLiveStatus();
      clearToast();
      setMistakeHighlights({});
      setReviewNotice(null);
      setTakrarCount(0);
      setTakrarStumbleCount(0);
      setLockedWord(null);
      memorizeNotifiedRef.current = false;
      onResetRevealForSessionStart();

      setErrorGate(null);
      hesitationWordsRef.current.clear();
      slipByEventIdRef.current.clear();
      rawLockedWordRef.current = null;
      rawLockedSpanStartRef.current = null;
      approvedLockedWordRef.current = null;
      sessionLockedSurahRef.current = null;
      sessionLastLockedWordRef.current = null;

      const mode = reciteSubModeRef.current;
      const target = activeTargetRef.current;
      const primary = target.primaryPassage;
      const lastSeg = target.segments[target.segments.length - 1] ?? primary;

      if (mode !== 'free' && activePageRef.current !== target.startPage) {
        requestPage(target.startPage);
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

      const memorizePassage: PassageRange | null =
        mode !== 'free' && target.segments.length === 1 ? target.segments[0]! : null;
      activeMemorizePassageRef.current = memorizePassage;

      sessionStartedAtRef.current = new Date();
      sessionReducerRef.current = createSessionReducerState({
        hesitationThresholdMs,
        activePassage: mode === 'free' ? activePageData.primaryPassage : primary,
        takrarTarget,
        startedAtMs: sessionStartedAtRef.current.getTime(),
      });

      const followPriorRange =
        mode === 'free'
          ? {
              ranges: getPageAyahRanges(activePageData).map((r) => ({
                from: { surah: r.surah, ayah: r.fromAyah },
                to: { surah: r.surah, ayah: r.toAyah },
              })),
              weight: 1,
            }
          : undefined;

      const sessionPolicy = {
        ...LIVE_CONFIRM_POLICY,
        confirm:
          confirmAfter === 'delay'
            ? ({ after: 'delay', ms: 2500 } as const)
            : ({ after: 'next-word' } as const),
        minConfidence,
        lockSessionSurah: true as const,
        maxAyahJump: 6,
        allowLoopRanges: mode === 'takrar',
        strictPageRanges: mode !== 'free',
        priorRange: followPriorRange,
        pageRanges: mode === 'free' ? undefined : target.segments,
      };
      activePolicyRef.current = sessionPolicy;

      const session =
        memorizePassage !== null
          ? engineAdapterRef.current!.startMemorization(memorizePassage, sessionPolicy)
          : engineAdapterRef.current!.startFreeRecitation(sessionPolicy);

      sessionRef.current = session;
      unsubscribeSessionRef.current = session.subscribe((event) => {
        if (activeSessionTokenRef.current !== sessionToken) return;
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

      const pump = new AudioCoalescingPump({
        sampleRate: 16000,
        deliver: async (samples, sampleRate) => {
          if (activeSessionTokenRef.current !== sessionToken) return;
          const active = sessionRef.current;
          if (!active || active.state !== 'active') return;
          try {
            await active.pushAudio(samples, sampleRate);
          } catch (err) {
            if (sessionRef.current !== active || active.state !== 'active') return;
            throw err;
          }
        },
        onError: (err) => {
          if (!unmountedRef.current && activeSessionTokenRef.current === sessionToken) {
            setEngineError(err instanceof Error ? err.message : String(err));
          }
        },
      });
      audioPumpRef.current = pump;

      await audioServiceRef.current!.start(
        {
          onChunk: (chunk) => {
            if (activeSessionTokenRef.current !== sessionToken) return;
            const active = sessionRef.current;
            if (!active || active.state !== 'active') return;
            pump.enqueue(chunk.samples);
          },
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

      setIsListening(true);
    } catch (err) {
      clearTakrarEndTimer();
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
        setEngineError(err instanceof Error ? err.message : String(err));
        onOpenSettings();
      }
    } finally {
      if (activeSessionTokenRef.current === sessionToken) {
        startingMicRef.current = false;
        if (!unmountedRef.current) setStartingMic(false);
      }
    }
  }, [
    activePageData,
    activePageRef,
    clearLiveStatus,
    clearTakrarEndTimer,
    clearToast,
    confirmAfter,
    ensureEngineReady,
    hesitationThresholdMs,
    isPreparingModel,
    minConfidence,
    onOpenSettings,
    onResetRevealForSessionStart,
    requestPage,
    setErrorGate,
    stopVoiceSearch,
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
        onError?.('Download the recitation model in Settings to use voice search.');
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
    [ensureEngineReady, stopListening]
  );

  const beginExternalTelemetry = useCallback(
    (mode: 'alternate' | 'test', primaryPassage: PassageRange) => {
      const started = new Date();
      externalTelemetryModeRef.current = mode;
      externalStartedAtRef.current = started;
      externalTelemetryRef.current = createSessionReducerState({
        hesitationThresholdMs,
        activePassage: primaryPassage,
        startedAtMs: started.getTime(),
      });
    },
    [hesitationThresholdMs]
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
          setHeatmapRevision((r) => r + 1);
        }
        return res;
      } catch {
        return null;
      }
    },
    [loadHeatmapForPage]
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
      scopedTurnRef.current = null;
      clearTakrarEndTimer();
      activeSessionTokenRef.current += 1;
      startingMicRef.current = false;
      isListeningRef.current = false;
      setStartingMic(false);
      setIsListening(false);
      unsubscribeSessionRef.current?.();
      unsubscribeSessionRef.current = null;
      audioPumpRef.current?.dispose();
      audioPumpRef.current = null;
      const active = sessionRef.current;
      sessionRef.current = null;
      sessionReducerRef.current = null;
      sessionStartedAtRef.current = null;
      activePolicyRef.current = null;
      activeMemorizePassageRef.current = null;
      setErrorGate(null);
      hesitationWordsRef.current.clear();
      rawLockedWordRef.current = null;
      rawLockedSpanStartRef.current = null;
      approvedLockedWordRef.current = null;
      sessionLockedSurahRef.current = null;
      sessionLastLockedWordRef.current = null;
      setLockedWord(null);
      clearToast();
      clearNavigationLocks();
      if (!options?.keepHighlights) {
        setMistakeHighlights({});
      }
      try {
        await audioServiceRef.current?.stop();
        active?.dispose();
      } finally {
        void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
      }
    },
    [clearNavigationLocks, clearTakrarEndTimer, clearToast, setErrorGate]
  );

  const startScopedTurnRecitation = useCallback(
    async (options: ScopedTurnRecitationOptions): Promise<boolean> => {
      if (isPreparingModel) return false;
      externalTurnEpochRef.current += 1;
      startingMicRef.current = true;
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
          options.onTurnEngineError?.(
            'Download a recitation model in Settings to recite your turn.'
          );
          onOpenSettings();
          return false;
        }

        unsubscribeSessionRef.current?.();
        unsubscribeSessionRef.current = null;
        audioPumpRef.current?.dispose();
        audioPumpRef.current = null;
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
        }
        setLockedWord(null);
        setErrorGate(null);
        hesitationWordsRef.current.clear();
        slipByEventIdRef.current.clear();
        rawLockedWordRef.current = null;
        rawLockedSpanStartRef.current = null;
        approvedLockedWordRef.current = null;
        sessionLockedSurahRef.current = null;
        sessionLastLockedWordRef.current = null;

        if (!options.suppressPageNavigation && activePageRef.current !== options.startPage) {
          requestPage(options.startPage);
        }

        scopedTurnRef.current = options;
        activeMemorizePassageRef.current = options.passage;
        sessionStartedAtRef.current = new Date();
        sessionReducerRef.current = createSessionReducerState({
          hesitationThresholdMs,
          activePassage: options.passage,
          startedAtMs: sessionStartedAtRef.current.getTime(),
        });

        const sessionPolicy = {
          ...LIVE_CONFIRM_POLICY,
          confirm:
            confirmAfter === 'delay'
              ? ({ after: 'delay', ms: 2500 } as const)
              : ({ after: 'next-word' } as const),
          minConfidence,
          lockSessionSurah: true as const,
          maxAyahJump: 4,
          allowLoopRanges: false,
          strictPageRanges: true,
          pageRanges: [options.passage],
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
          if (activeSessionTokenRef.current !== sessionToken) return;
          handleEngineEventRef.current(event);
        });

        await activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
        if (unmountedRef.current || activeSessionTokenRef.current !== sessionToken) {
          unsubscribeSessionRef.current?.();
          unsubscribeSessionRef.current = null;
          session.dispose();
          if (sessionRef.current === session) sessionRef.current = null;
          void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
          return false;
        }

        const pump = new AudioCoalescingPump({
          sampleRate: 16000,
          deliver: async (samples, sampleRate) => {
            if (activeSessionTokenRef.current !== sessionToken) return;
            const active = sessionRef.current;
            if (!active || active.state !== 'active') return;
            try {
              await active.pushAudio(samples, sampleRate);
            } catch (err) {
              if (sessionRef.current !== active || active.state !== 'active') return;
              throw err;
            }
          },
          onError: (err) => {
            if (!unmountedRef.current && activeSessionTokenRef.current === sessionToken) {
              const msg = err instanceof Error ? err.message : String(err);
              setEngineError(msg);
              options.onTurnEngineError?.(msg);
            }
          },
        });
        audioPumpRef.current = pump;

        await audioServiceRef.current!.start(
          {
            onChunk: (chunk) => {
              if (activeSessionTokenRef.current !== sessionToken) return;
              const active = sessionRef.current;
              if (!active || active.state !== 'active') return;
              pump.enqueue(chunk.samples);
            },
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

        setIsListening(true);
        return true;
      } catch (err) {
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
        if (activeSessionTokenRef.current === sessionToken) {
          startingMicRef.current = false;
          if (!unmountedRef.current) setStartingMic(false);
        }
      }
    },
    [
      activePageRef,
      clearLiveStatus,
      clearTakrarEndTimer,
      clearToast,
      confirmAfter,
      ensureEngineReady,
      hesitationThresholdMs,
      isPreparingModel,
      minConfidence,
      onOpenSettings,
      requestPage,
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
        if (res.cleared) {
          setMistakeHighlights((previous) => {
            const entry = previous[gate.eventId];
            if (!entry || entry.tone !== 'confirmed') return previous;
            return { ...previous, [gate.eventId]: { ...entry, tone: 'resolved' } };
          });
          dismissToastForEvent(gate.eventId);
          const tokRef: WordRef = { surah: token.surah, ayah: token.ayah, word: token.word };
          sessionLastLockedWordRef.current = tokRef;
          approvedLockedWordRef.current = tokRef;
          setLockedWord(tokRef);
          scopedTurnRef.current?.onTurnGateCleared?.(tokRef);
        }
        if (res.revealedUpTo) {
          onAdvanceRevealProgress(res.revealedUpTo.page, res.revealedUpTo.count);
        }
      }
    },
    [dismissToastForEvent, onAdvanceRevealProgress, onManualRevealWord, setErrorGate]
  );

  const handleDoubleTapWord = useCallback(
    (token: MushafWordToken) => {
      if (token.isMarkerOnly) return;
      setBookmarkedWords((prev) => {
        const next = { ...prev };
        if (next[token.id]) {
          delete next[token.id];
        } else {
          next[token.id] = true;
        }
        return next;
      });
      void (async () => {
        try {
          const db = dbRef.current ?? (await getRatilDatabase());
          dbRef.current = db;
          await db.toggleManualWeakMark({
            surah: token.surah,
            ayah: token.ayah,
            word: token.word,
          });
          await loadHeatmapForPage(activePageRef.current);
          setHeatmapRevision((r) => r + 1);
        } catch {
          // Non-fatal if DB unavailable
        }
      })();
    },
    [activePageRef, loadHeatmapForPage]
  );

  const dismissToastAndClearGate = useCallback(
    (id: string) => {
      clearToast();
      const gate = errorGateRef.current;
      if (gate?.eventId === id) {
        setErrorGate(null);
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
        approvedLockedWordRef.current = resumeWord;
        sessionLastLockedWordRef.current = resumeWord;
        applyApprovedPosition(resumeWord);
        scopedTurnRef.current?.onTurnGateCleared?.(resumeWord);
      }
    },
    [activePageRef, applyApprovedPosition, clearToast, setErrorGate]
  );

  const changeHesitationThresholdMs = useCallback((ms: number) => {
    setHesitationThresholdMs(ms);
    void dbRef.current?.saveReaderSettings({ hesitationThresholdMs: ms });
  }, []);

  const changeConfirmAfter = useCallback((mode: 'next-word' | 'delay') => {
    setConfirmAfter(mode);
    void dbRef.current?.saveReaderSettings({ confirmAfter: mode });
  }, []);

  const changeMinConfidence = useCallback((conf: number) => {
    setMinConfidence(conf);
    void dbRef.current?.saveReaderSettings({ minConfidence: conf });
  }, []);

  const selectTier = useCallback((tier: ModelTierId) => {
    preparingEpochRef.current += 1;
    preparingPromiseRef.current = null;
    writePersistedModelTier(tier);
    setSelectedTier(tier);
    setEngineInfo(null);
    setEngineError(null);
    void engineAdapterRef.current!.dispose();
  }, []);

  const deleteModel = useCallback(() => {
    void (async () => {
      preparingEpochRef.current += 1;
      preparingPromiseRef.current = null;
      await engineAdapterRef.current!.dispose();
      setEngineInfo(null);
      await modelManagerRef.current!.deleteModel(selectedTier);
      await refreshModelState(selectedTier);
    })();
  }, [refreshModelState, selectedTier]);

  const bumpHeatmapRevision = useCallback(() => {
    setHeatmapRevision((r) => r + 1);
  }, []);

  const toggleStabilityHeatmap = useCallback((enabled: boolean) => {
    setShowStabilityHeatmap(enabled);
    void dbRef.current?.saveReaderSettings({ showStabilityHeatmap: enabled });
  }, []);

  const resetStabilityHeatmap = useCallback(async () => {
    const db = dbRef.current ?? (await getRatilDatabase());
    dbRef.current = db;
    await db.resetStabilityHeatmap();
    if (!unmountedRef.current) {
      setHeatmapOverlays({});
      setMistakeHighlights({});
      setBookmarkedWords({});
      setErrorGate(null);
      setHeatmapRevision((r) => r + 1);
    }
  }, [setErrorGate]);

  const clearReviewNotice = useCallback(() => {
    setReviewNotice(null);
  }, []);

  const clearLiveMistakes = useCallback(() => {
    setErrorGate(null);
    setMistakeHighlights({});
  }, [setErrorGate]);

  const getMergedOverlays = useCallback(
    (destination: number | null, masked: boolean) => {
      const includeHeatmap = showStabilityHeatmap && !masked;
      return {
        errorsByPage: mergeOverlayBucket(
          activePage,
          destination,
          errorsByPage,
          heatmapOverlays,
          includeHeatmap,
          (o) => o.wordErrors
        ),
        bookmarksByPage: mergeOverlayBucket(
          activePage,
          destination,
          bookmarksByPage,
          heatmapOverlays,
          includeHeatmap,
          (o) => o.bookmarkedWords
        ),
      };
    },
    [activePage, bookmarksByPage, errorsByPage, heatmapOverlays, showStabilityHeatmap]
  );

  const buildSettingsProps = useCallback(
    (ui: {
      theme: ThemePalette;
      themeId: MushafThemeId;
      burgundyAyahMarks: boolean;
      onToggleBurgundyAyahMarks: (enabled: boolean) => void;
      onSelectTheme: (id: MushafThemeId) => void;
      onOpenPhase1Diagnostics: () => void;
    }): SettingsContentProps => ({
      ...ui,
      showStabilityHeatmap,
      hesitationThresholdMs,
      confirmAfter,
      minConfidence,
      selectedTier,
      recommendedTier,
      modelState,
      downloadProgress,
      isPreparingModel,
      listening: isListening || startingMic,
      engineInfo,
      engineError,
      onToggleStabilityHeatmap: toggleStabilityHeatmap,
      onResetStabilityHeatmap: resetStabilityHeatmap,
      onChangeHesitationThresholdMs: changeHesitationThresholdMs,
      onChangeConfirmAfter: changeConfirmAfter,
      onChangeMinConfidence: changeMinConfidence,
      onSelectTier: selectTier,
      onDownloadAndInit: () => void ensureEngineReady(),
      onDeleteModel: deleteModel,
    }),
    [
      changeConfirmAfter,
      changeHesitationThresholdMs,
      changeMinConfidence,
      confirmAfter,
      deleteModel,
      downloadProgress,
      engineError,
      engineInfo,
      ensureEngineReady,
      hesitationThresholdMs,
      isListening,
      isPreparingModel,
      minConfidence,
      modelState,
      recommendedTier,
      resetStabilityHeatmap,
      selectTier,
      selectedTier,
      showStabilityHeatmap,
      startingMic,
      toggleStabilityHeatmap,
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
    targetProgress,
    takrarCount,
    takrarStumbleCount,
    liveStatus,
    showStabilityHeatmap,
    setShowStabilityHeatmap,
    hesitationThresholdMs,
    changeHesitationThresholdMs,
    confirmAfter,
    changeConfirmAfter,
    minConfidence,
    changeMinConfidence,
    selectedTier,
    recommendedTier,
    modelState,
    downloadProgress,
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
    bookmarksByPage,
    heatmapOverlays,
    heatmapRevision,
    bumpHeatmapRevision,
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
    selectTier,
    deleteModel,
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
    handleDoubleTapWord,
    dismissToastAndClearGate,
    getMergedOverlays,
    buildSettingsProps,
  };
}
