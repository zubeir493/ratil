import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { ChevronDown, ListTree, Menu, RotateCw } from 'lucide-react-native';
import type {
  CheckerEvent,
  EngineEvent,
  TilawaModelInfo,
  WordRef,
} from '@tilawa/core';
import {
  TOTAL_MUSHAF_PAGES,
  ayahCoordKey,
  getMushafPage,
  getPageAyahRanges,
  getPageForAyah,
  getPageForWord,
  getPageMeta,
  getSurahMeta,
  matchesWordRef,
  wordCoordKey,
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
  SpeechGate,
  getCheckerHighlightWords,
  OnnxRuntimeNativeAdapter,
  type RecitationEngineAdapter,
  type RecitationSessionHandle,
} from '@/engine/RecitationEngineAdapter';
import {
  PEEK_DURATION_MS,
  activeIntervalMs,
  advanceRecallFrontier,
  clampAyahIntervalMs,
  clampWordIntervalMs,
  createInitialAutoRevealState,
  getEffectiveMicRevealedCount,
  hideEntirePage,
  isWordVisibleInMask,
  revealEntirePage,
  setRecallFrontierForPage,
  stepHidePreviousAyah,
  stepRevealNextAyah,
  stepRevealTick,
  type AutoRevealState,
  type RecallFrontier,
  type RevealUnit,
} from '@/hifdh/autoRevealController';
import {
  activateErrorGate,
  clampFrontierForGate,
  clampMicProgressForGate,
  compareWordRef,
  isBlockingSkipErrorClass,
  stepErrorGateOnPosition,
  tapErrorGateWord,
  type RecitationErrorGate,
} from '@/hifdh/errorGate';
import {
  getRatilDatabase,
  type PageHeatmapOverlay,
  type RatilDatabase,
} from '@/data/db';
import {
  createSessionReducerState,
  DEFAULT_HESITATION_THRESHOLD_MS,
  reduceSessionEvent,
  type SessionReducerState,
  type TakrarTarget,
} from '@/hifdh/sessionReducer';
import type { MutashabihatSlip } from '@/hifdh/mutashabihatDetector';
import { MenuHubModal, type HubSection } from '@/ui/components/MenuHubModal';
import { MutashabihatModal } from '@/ui/components/MutashabihatModal';
import { PracticeSheet } from '@/ui/components/PracticeSheet';
import { ReaderDock } from '@/ui/components/ReaderDock';
import { JumpSheet } from '@/ui/components/JumpSheet';
import { MistakeToast } from '@/ui/components/MistakeToast';
import { MushafPage } from '@/ui/components/MushafPage';
import { MushafPager } from '@/ui/components/MushafPager';
import type { RecitationMode } from '@/ui/components/OverlayBarTypes';
import type { WordErrorTone } from '@/ui/components/WordToken';
import { DEFAULT_THEME, THEMES, type MushafThemeId } from '@/ui/theme';

const KEEP_AWAKE_TAG = 'ratil-mushaf-reader';
const MISTAKE_TOAST_TTL_MS = 4500;
const EMPTY_WORD_ERRORS: Record<string, WordErrorTone> = {};
const EMPTY_BOOKMARKS: Record<string, true> = {};

function pageFromCoordKey(key: string): number {
  const first = key.indexOf(':');
  const second = key.indexOf(':', first + 1);
  if (first <= 0 || second <= first) return 1;
  const surah = Number(key.slice(0, first));
  const ayah = Number(key.slice(first + 1, second));
  if (!Number.isInteger(surah) || !Number.isInteger(ayah)) return 1;
  return getPageForAyah(surah, ayah);
}

export interface MushafScreenProps {
  onOpenPhase1Diagnostics: () => void;
}

export function MushafScreen({ onOpenPhase1Diagnostics }: MushafScreenProps) {
  const insets = useSafeAreaInsets();
  const [themeId, setThemeId] = useState<MushafThemeId>(() => {
    try {
      const saved = new File(Paths.document, 'mushaf-palette.txt').textSync();
      if (saved === 'p3' || saved === 'sepia' || saved === 'black') return saved;
    } catch {
      // The first launch has no saved palette.
    }
    return DEFAULT_THEME.id;
  });
  const theme = THEMES[themeId];

  const [activePage, setActivePage] = useState(1);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [blindMode, setBlindMode] = useState(false);
  const [recitationMode, setRecitationMode] = useState<RecitationMode>('free');
  const [takrarGoal, setTakrarGoal] = useState(10);
  const [takrarScope, setTakrarScope] = useState<'page' | 'first-ayah'>('first-ayah');
  const [takrarCount, setTakrarCount] = useState(0);
  const [showStabilityHeatmap, setShowStabilityHeatmap] = useState(true);
  const [hesitationThresholdMs, setHesitationThresholdMs] = useState(
    DEFAULT_HESITATION_THRESHOLD_MS
  );
  const [confirmAfter, setConfirmAfter] = useState<'next-word' | 'delay'>('delay');
  const [minConfidence, setMinConfidence] = useState(0.6);
  const [heatmapOverlays, setHeatmapOverlays] = useState<
    Record<number, PageHeatmapOverlay>
  >({});
  const [heatmapRevision, setHeatmapRevision] = useState(0);
  const [reviewNotice, setReviewNotice] = useState<string | null>(null);
  const [activeToastSlip, setActiveToastSlip] = useState<MutashabihatSlip | null>(null);
  const [modalMutashabihatSlip, setModalMutashabihatSlip] =
    useState<MutashabihatSlip | null>(null);

  const [panel, setPanel] = useState<'contents' | 'menu' | 'practice' | null>(null);
  const [menuTab, setMenuTab] = useState<HubSection>('dashboard');
  const [destination, setDestination] = useState<number | null>(null);
  const [pageError, setPageError] = useState<number | null>(null);
  const [retry, setRetry] = useState<{ page: number; count: number } | null>(null);

  const recommendedTier = useMemo(() => getRecommendedModelTier(), []);
  const [selectedTier, setSelectedTier] = useState<ModelTierId>('lite');
  const [modelState, setModelState] = useState<LocalModelState | null>(null);
  const [downloadProgress, setDownloadProgress] =
    useState<ModelDownloadProgress | null>(null);
  const [isPreparingModel, setIsPreparingModel] = useState(false);
  const [engineInfo, setEngineInfo] = useState<TilawaModelInfo | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);

  const [isListening, setIsListening] = useState(false);
  const [startingMic, setStartingMic] = useState(false);
  const [lockedWord, setLockedWord] = useState<WordRef | null>(null);
  const [micProgress, setMicProgress] = useState<Record<number, number>>({});
  const [recallFrontier, setRecallFrontier] = useState<RecallFrontier | null>(null);
  const [manuallyRevealedWords, setManuallyRevealedWords] = useState<Record<string, true>>({});
  const [mistakeHighlights, setMistakeHighlights] = useState<Record<string, {
    keys: string[];
    tone: 'hesitation' | 'confirmed' | 'resolved';
  }>>({});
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
  const [bookmarkedWords, setBookmarkedWords] = useState<Record<string, true>>({});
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
  const [activeToastMistake, setActiveToastMistake] = useState<CheckerEvent | null>(null);

  const activePageData = useMemo(() => getMushafPage(activePage), [activePage]);
  const [autoReveal, setAutoReveal] = useState<AutoRevealState>(() =>
    createInitialAutoRevealState(getMushafPage(1))
  );

  const activePageRef = useRef(activePage);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const peekTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const modelManagerRef = useRef<ModelManager | null>(null);
  if (!modelManagerRef.current) modelManagerRef.current = new ModelManager();
  const audioServiceRef = useRef<AudioCaptureService | null>(null);
  if (!audioServiceRef.current) audioServiceRef.current = new AudioCaptureService();
  const engineAdapterRef = useRef<RecitationEngineAdapter | null>(null);
  if (!engineAdapterRef.current) engineAdapterRef.current = new OnnxRuntimeNativeAdapter();
  const sessionRef = useRef<RecitationSessionHandle | null>(null);
  const activeSessionTokenRef = useRef(0);
  const unsubscribeSessionRef = useRef<(() => void) | null>(null);
  const sessionLockedSurahRef = useRef<number | null>(null);
  const sessionLastLockedWordRef = useRef<WordRef | null>(null);
  const rawLockedWordRef = useRef<WordRef | null>(null);
  const rawLockedSpanStartRef = useRef<WordRef | null>(null);
  const approvedLockedWordRef = useRef<WordRef | null>(null);
  const errorGateRef = useRef<RecitationErrorGate | null>(null);
  const hesitationWordsRef = useRef<Map<string, WordRef[]>>(new Map());
  const sessionReducerRef = useRef<SessionReducerState | null>(null);
  const sessionStartedAtRef = useRef<Date | null>(null);
  const dbRef = useRef<RatilDatabase | null>(null);
  const slipByEventIdRef = useRef<Map<string, MutashabihatSlip>>(new Map());
  const reviewNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechGateRef = useRef<SpeechGate | null>(null);
  const audioPumpRef = useRef<AudioCoalescingPump | null>(null);
  const startingMicRef = useRef(false);
  const unmountedRef = useRef(false);

  const subscribeAudioLevel = useCallback(
    (listener: (level: number) => void) =>
      audioServiceRef.current!.subscribeLevel((sample) => listener(sample.normalized)),
    []
  );

  const refreshModelState = useCallback(async (tier: ModelTierId) => {
    try {
      const state = await modelManagerRef.current!.getModelState(tier);
      if (!unmountedRef.current) {
        setModelState(state);
      }
    } catch {
      // Non-fatal metadata refresh
    }
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    const timers = peekTimersRef.current;

    void getRatilDatabase()
      .then(async (db) => {
        if (unmountedRef.current) return;
        dbRef.current = db;
        const saved = await db.getReaderSettings();
        if (unmountedRef.current) return;
        setHesitationThresholdMs(saved.hesitationThresholdMs);
        setConfirmAfter(saved.confirmAfter);
        setMinConfidence(saved.minConfidence);
      })
      .catch(() => {
        // Non-fatal if SQLite isn't ready yet
      });

    return () => {
      unmountedRef.current = true;
      activeSessionTokenRef.current += 1;
      unsubscribeSessionRef.current?.();
      unsubscribeSessionRef.current = null;
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      if (reviewNoticeTimerRef.current) {
        clearTimeout(reviewNoticeTimerRef.current);
        reviewNoticeTimerRef.current = null;
      }
      audioPumpRef.current?.dispose();
      audioPumpRef.current = null;
      void audioServiceRef.current?.stop();
      sessionRef.current?.dispose();
      sessionRef.current = null;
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
    if (isListening || startingMic) return;
    void loadHeatmapForPage(activePage);
    if (activePage > 1) void loadHeatmapForPage(activePage - 1);
    if (activePage < TOTAL_MUSHAF_PAGES) void loadHeatmapForPage(activePage + 1);
  }, [activePage, heatmapRevision, isListening, loadHeatmapForPage, startingMic]);

  useEffect(() => {
    void refreshModelState(selectedTier);
  }, [refreshModelState, selectedTier]);

  // Auto-Reveal timed interval ticker (works 100% mic-free).
  useEffect(() => {
    if (!autoReveal.active || !autoReveal.playing) {
      return;
    }
    const interval = activeIntervalMs(autoReveal);
    const id = setInterval(() => {
      setAutoReveal((prev) => stepRevealTick(prev, activePageData));
    }, interval);
    return () => clearInterval(id);
  }, [
    activePageData,
    autoReveal.active,
    autoReveal.ayahIntervalMs,
    autoReveal.playing,
    autoReveal.unit,
    autoReveal.wordIntervalMs,
  ]);

  useEffect(() => {
    if (autoReveal.active && autoReveal.revealedWordCount > 0) {
      setRecallFrontier((prev) =>
        advanceRecallFrontier(prev, autoReveal.page, autoReveal.revealedWordCount)
      );
    }
  }, [autoReveal.active, autoReveal.page, autoReveal.revealedWordCount]);

  const requestPage = useCallback((page: number) => {
    if (page < 1 || page > TOTAL_MUSHAF_PAGES) return;
    if (page === activePageRef.current) {
      setPageError(null);
      setDestination(null);
      return;
    }
    setPageError(null);
    setDestination(page);
  }, []);

  const commitPage = useCallback((page: number) => {
    activePageRef.current = page;
    setActivePage(page);
    setDestination((pending) => pending === page ? null : pending);
    const targetData = getMushafPage(page);
    const frontierCount = getEffectiveMicRevealedCount({
      page,
      pageTotalWords: targetData.recitableTokens.length,
      frontier: recallFrontier,
      micProgress,
    });
    setAutoReveal((previous) => ({
      ...createInitialAutoRevealState(targetData, {
        unit: previous.unit,
        wordIntervalMs: previous.wordIntervalMs,
        ayahIntervalMs: previous.ayahIntervalMs,
      }),
      active: previous.active,
      revealedWordCount: frontierCount,
    }));
  }, [micProgress, recallFrontier]);

  const failPage = useCallback((page: number) => {
    setDestination((pending) => pending === page ? null : pending);
    setPageError(page);
  }, []);

  const ensureEngineReady = useCallback(async (): Promise<boolean> => {
    if (engineAdapterRef.current!.isReady) {
      return true;
    }
    if (isPreparingModel) {
      return false;
    }
    setIsPreparingModel(true);
    setEngineError(null);

    try {
      const ensured = await modelManagerRef.current!.ensureModel(selectedTier, {
        onProgress: (p) => {
          if (!unmountedRef.current) setDownloadProgress(p);
        },
      });
      await refreshModelState(selectedTier);
      const info = await engineAdapterRef.current!.initialize({
        modelPath: ensured.localPath,
        descriptor: ensured.descriptor,
        sha256: ensured.sha256,
      });
      if (!unmountedRef.current) {
        setEngineInfo(info);
      }
      return true;
    } catch (err) {
      if (!unmountedRef.current) {
        setEngineError(err instanceof Error ? err.message : String(err));
      }
      return false;
    } finally {
      if (!unmountedRef.current) {
        setIsPreparingModel(false);
      }
    }
  }, [isPreparingModel, refreshModelState, selectedTier]);

  const showLiveMistakeToast = useCallback((chk: CheckerEvent, slip?: MutashabihatSlip | null) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setActiveToastMistake(chk);
    setActiveToastSlip(slip ?? null);
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = null;
      if (!unmountedRef.current) {
        setActiveToastMistake((curr) => (curr?.id === chk.id ? null : curr));
        setActiveToastSlip((curr) =>
          curr && slip && curr.pairId === slip.pairId ? null : curr
        );
      }
    }, MISTAKE_TOAST_TTL_MS);
  }, []);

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

  const clampRevealToCap = useCallback((cap: { page: number; count: number }) => {
    setMicProgress((prev) => clampMicProgressForGate(prev, cap.page, cap.count));
    setRecallFrontier((prev) => clampFrontierForGate(prev, cap.page, cap.count));
  }, []);

  const applyApprovedPosition = useCallback(
    (word: WordRef) => {
      const targetPage = getPageForWord(word);
      const matched = getMushafPage(targetPage).recitableTokens.find((token) =>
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

      if (revealCount > 0) {
        setMicProgress((previous) =>
          (previous[revealPage] ?? 0) >= revealCount
            ? previous
            : { ...previous, [revealPage]: revealCount }
        );
        setRecallFrontier((previous) =>
          advanceRecallFrontier(previous, revealPage, revealCount)
        );
      }
      requestPage(cap && targetPage > cap.page ? cap.page : targetPage);
    },
    [getRevealCap, requestPage]
  );

  const feedSessionReducer = useCallback((event: EngineEvent) => {
    if (event.type !== 'position' && event.type !== 'checker') return;
    const prevReducer = sessionReducerRef.current;
    if (!prevReducer) return;
    const nextReducer = reduceSessionEvent(prevReducer, event);
    sessionReducerRef.current = nextReducer;

    if (nextReducer.hesitationCount > prevReducer.hesitationCount) {
      const newHes = nextReducer.wordEvents[nextReducer.wordEvents.length - 1];
      if (newHes && newHes.eventType === 'hesitation') {
        const hesKey = wordCoordKey(newHes.surah, newHes.ayah, newHes.word);
        setMistakeHighlights((previous) => ({
          ...previous,
          [newHes.id]: { keys: [hesKey], tone: 'hesitation' },
        }));
      }
    }

    if (nextReducer.takrarCleanCount > prevReducer.takrarCleanCount) {
      setTakrarCount(nextReducer.takrarCleanCount);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }

    if (
      event.type === 'checker' &&
      event.state === 'confirmed' &&
      nextReducer.mutashabihatCount > prevReducer.mutashabihatCount &&
      nextReducer.latestMutashabihatSlip
    ) {
      slipByEventIdRef.current.set(event.id, nextReducer.latestMutashabihatSlip);
    }
  }, []);

  const handleEngineEvent = useCallback(
    (event: EngineEvent) => {
      if (unmountedRef.current) return;

      if (event.type === 'position') {
        const word = event.observed[0]?.word;
        if (event.state !== 'locked' || !word) return;

        // Lock onto the active surah, allowing seamless continuation when finishing the surah's last ayah.
        if (sessionLockedSurahRef.current === null) {
          sessionLockedSurahRef.current = word.surah;
        } else if (word.surah !== sessionLockedSurahRef.current) {
          const prevWord = sessionLastLockedWordRef.current;
          const prevMaxAyah = prevWord ? (getSurahMeta(prevWord.surah)?.versesCount ?? Infinity) : Infinity;
          const isValidContinuation =
            prevWord !== null &&
            prevWord.surah === sessionLockedSurahRef.current &&
            prevWord.ayah >= prevMaxAyah &&
            (word.ayah <= 2 || event.observed[0]?.span?.start?.ayah === 1) &&
            (prevWord.surah === 1 || word.surah === prevWord.surah + 1);
          if (!isValidContinuation) return;
          sessionLockedSurahRef.current = word.surah;
        }

        const spanStart = event.observed[0]?.span?.start ?? null;
        const prevRawWord = rawLockedWordRef.current;
        const prevRawSpanStart = rawLockedSpanStartRef.current;
        rawLockedWordRef.current = word;
        rawLockedSpanStartRef.current = spanStart;

        const activeGate = errorGateRef.current;
        if (activeGate) {
          const res = stepErrorGateOnPosition({
            gate: activeGate,
            word,
            spanStart,
            prevRawWord,
            prevRawSpanStart,
          });
          errorGateRef.current = res.gate;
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
          }
        }

        feedSessionReducer(event);
        sessionLastLockedWordRef.current = word;
        approvedLockedWordRef.current = word;
        applyApprovedPosition(word);
        return;
      }

      if (event.type === 'checker') {
        feedSessionReducer(event);
        const affectedWords = getCheckerHighlightWords(event);
        const keys = affectedWords.map(({ surah, ayah, word }) =>
          wordCoordKey(surah, ayah, word)
        );
        const blocksProgress = isBlockingSkipErrorClass(event.errorClass);
        if (event.state === 'suspected') {
          if (blocksProgress) {
            hesitationWordsRef.current.set(event.id, [...affectedWords]);
          }
          setMistakeHighlights((previous) => {
            if (previous[event.id]?.tone === 'confirmed') return previous;
            return { ...previous, [event.id]: { keys, tone: 'hesitation' } };
          });
          return;
        }
        if (event.state === 'uncertain') {
          const hadSkipHesitation = hesitationWordsRef.current.delete(event.id);
          setMistakeHighlights((previous) => {
            if (previous[event.id]?.tone !== 'hesitation') return previous;
            const next = { ...previous };
            delete next[event.id];
            return next;
          });
          if (hadSkipHesitation && !errorGateRef.current && approvedLockedWordRef.current) {
            applyApprovedPosition(approvedLockedWordRef.current);
          }
          return;
        }
        if (event.state !== 'confirmed' && event.state !== 'resolved') return;
        const tone = event.state;
        const hadSkipHesitation = hesitationWordsRef.current.delete(event.id);
        setMistakeHighlights((previous) => ({
          ...previous,
          [event.id]: { keys: tone === 'resolved' ? previous[event.id]?.keys ?? keys : keys, tone },
        }));
        if (tone === 'confirmed') {
          if (blocksProgress) {
            const nextGate = activateErrorGate(errorGateRef.current, event.id, affectedWords);
            errorGateRef.current = nextGate;
            if (nextGate) {
              approvedLockedWordRef.current = nextGate.anchorTokenBeforeError;
              if (nextGate.anchorTokenBeforeError) {
                sessionLastLockedWordRef.current = nextGate.anchorTokenBeforeError;
              }
              setLockedWord(nextGate.anchorTokenBeforeError);
              clampRevealToCap({ page: nextGate.gatePage, count: nextGate.preErrorRevealCount });
              requestPage(nextGate.gatePage);
            }
          }
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
            () => {}
          );
          showLiveMistakeToast(event, slipByEventIdRef.current.get(event.id) ?? null);
        } else if (hadSkipHesitation && !errorGateRef.current && approvedLockedWordRef.current) {
          applyApprovedPosition(approvedLockedWordRef.current);
        }
      }
    },
    [
      applyApprovedPosition,
      clampRevealToCap,
      dismissToastForEvent,
      feedSessionReducer,
      getRevealCap,
      requestPage,
      showLiveMistakeToast,
    ]
  );

  const handleStartListening = useCallback(async () => {
    if (isListening || isPreparingModel || startingMicRef.current) return;
    startingMicRef.current = true;
    const sessionToken = ++activeSessionTokenRef.current;
    setStartingMic(true);
    setEngineError(null);

    try {
      const ready = await ensureEngineReady();
      if (unmountedRef.current || activeSessionTokenRef.current !== sessionToken) {
        return;
      }
      if (!ready) {
        setMenuTab('settings');
        setPanel('menu');
        return;
      }

      unsubscribeSessionRef.current?.();
      unsubscribeSessionRef.current = null;
      audioPumpRef.current?.dispose();
      audioPumpRef.current = null;
      sessionRef.current?.dispose();
      sessionRef.current = null;

      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      for (const timer of peekTimersRef.current.values()) clearTimeout(timer);
      peekTimersRef.current.clear();

      setMistakeHighlights({});
      setActiveToastMistake(null);
      setActiveToastSlip(null);
      setReviewNotice(null);
      setTakrarCount(0);
      setLockedWord(null);
      setMicProgress({});
      setRecallFrontier(null);
      setManuallyRevealedWords({});
      setAutoReveal((prev) => ({
        ...prev,
        peekingWordIds: {},
        revealedWordCount: prev.active ? 0 : prev.revealedWordCount,
      }));
      errorGateRef.current = null;
      hesitationWordsRef.current.clear();
      slipByEventIdRef.current.clear();
      rawLockedWordRef.current = null;
      rawLockedSpanStartRef.current = null;
      approvedLockedWordRef.current = null;
      sessionLockedSurahRef.current = null;
      sessionLastLockedWordRef.current = null;

      const primary = activePageData.primaryPassage;
      const takrarTarget: TakrarTarget | null =
        recitationMode === 'takrar' && primary
          ? {
              surah: primary.surah,
              fromAyah: primary.fromAyah,
              toAyah:
                takrarScope === 'first-ayah' ? primary.fromAyah : primary.toAyah,
              goalCount: takrarGoal,
            }
          : null;

      const passage =
        recitationMode === 'memorize'
          ? primary
          : takrarTarget
            ? {
                surah: takrarTarget.surah,
                fromAyah: takrarTarget.fromAyah,
                toAyah: takrarTarget.toAyah,
              }
            : null;

      sessionStartedAtRef.current = new Date();
      sessionReducerRef.current = createSessionReducerState({
        hesitationThresholdMs,
        activePassage: primary,
        takrarTarget,
        startedAtMs: sessionStartedAtRef.current.getTime(),
      });

      const sessionPolicy = {
        ...LIVE_CONFIRM_POLICY,
        confirm:
          confirmAfter === 'delay'
            ? ({ after: 'delay', ms: 2500 } as const)
            : ({ after: 'next-word' } as const),
        minConfidence,
        lockSessionSurah: true,
        pageRanges: getPageAyahRanges(activePageData),
      };
      const session =
        passage !== null
          ? engineAdapterRef.current!.startMemorization(passage, sessionPolicy)
          : engineAdapterRef.current!.startFreeRecitation(sessionPolicy);

      sessionRef.current = session;
      unsubscribeSessionRef.current = session.subscribe((event) => {
        if (activeSessionTokenRef.current !== sessionToken) return;
        handleEngineEvent(event);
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

      // Stream continuous raw PCM into Tilawa without destructive VAD clipping or queue drops (matching web defaults).
      speechGateRef.current?.reset();
      speechGateRef.current = null;

      const pump = new AudioCoalescingPump({
        sampleRate: 16000,
        deliver: async (samples, sampleRate) => {
          if (activeSessionTokenRef.current !== sessionToken) return;
          const active = sessionRef.current;
          if (!active || active !== session || active.state !== 'active') return;
          await active.pushAudio(samples, sampleRate);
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
            if (!active || active !== session || active.state !== 'active') return;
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
        session.dispose();
        if (sessionRef.current === session) sessionRef.current = null;
        void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
        return;
      }

      setIsListening(true);
    } catch (err) {
      audioPumpRef.current?.dispose();
      audioPumpRef.current = null;
      speechGateRef.current?.reset();
      unsubscribeSessionRef.current?.();
      unsubscribeSessionRef.current = null;
      sessionRef.current?.dispose();
      sessionRef.current = null;
      await audioServiceRef.current?.stop();
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
      errorGateRef.current = null;
      hesitationWordsRef.current.clear();
      rawLockedWordRef.current = null;
      rawLockedSpanStartRef.current = null;
      approvedLockedWordRef.current = null;
      sessionLockedSurahRef.current = null;
      sessionLastLockedWordRef.current = null;
      if (!unmountedRef.current && activeSessionTokenRef.current === sessionToken) {
        setEngineError(err instanceof Error ? err.message : String(err));
        setMenuTab('settings');
        setPanel('menu');
      }
    } finally {
      if (activeSessionTokenRef.current === sessionToken) {
        startingMicRef.current = false;
        if (!unmountedRef.current) setStartingMic(false);
      }
    }
  }, [
    activePageData,
    confirmAfter,
    ensureEngineReady,
    handleEngineEvent,
    hesitationThresholdMs,
    isListening,
    isPreparingModel,
    minConfidence,
    recitationMode,
    takrarGoal,
    takrarScope,
  ]);

  const handleStopListening = useCallback(async () => {
    if (!isListening && !startingMicRef.current && !sessionRef.current) return;
    activeSessionTokenRef.current += 1;
    startingMicRef.current = false;
    setStartingMic(false);
    setIsListening(false);
    unsubscribeSessionRef.current?.();
    unsubscribeSessionRef.current = null;
    audioPumpRef.current?.dispose();
    audioPumpRef.current = null;
    speechGateRef.current?.reset();

    const active = sessionRef.current;
    const capturedSessionId = active?.id ?? `sess_${Date.now()}`;
    const summarySnapshot = sessionReducerRef.current;
    const startedAtSnapshot = sessionStartedAtRef.current ?? new Date();
    sessionRef.current = null;
    sessionReducerRef.current = null;
    sessionStartedAtRef.current = null;
    errorGateRef.current = null;
    hesitationWordsRef.current.clear();
    rawLockedWordRef.current = null;
    rawLockedSpanStartRef.current = null;
    approvedLockedWordRef.current = null;
    sessionLockedSurahRef.current = null;
    sessionLastLockedWordRef.current = null;
    setLockedWord(null);
    setDestination(null);
    setPageError(null);

    try {
      await audioServiceRef.current!.stop();
      active?.dispose();
    } finally {
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    }

    if (summarySnapshot && summarySnapshot.distinctWordsCount >= 1) {
      const primaryPage = activePageRef.current;
      void (async () => {
        try {
          const db = dbRef.current ?? (await getRatilDatabase());
          dbRef.current = db;
          const saved = await db.saveSessionTelemetry({
            sessionId: capturedSessionId,
            mode: recitationMode,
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
              setReviewNotice(
                `Page ${primaryPage} · ${saved.outcome.label} · ${intervalLabel}`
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
  }, [isListening, loadHeatmapForPage, recitationMode]);

  const handleTapErrorWord = useCallback(
    (token: MushafWordToken) => {
      const existingPeek = peekTimersRef.current.get(token.id);
      if (existingPeek) {
        clearTimeout(existingPeek);
        peekTimersRef.current.delete(token.id);
      }
      setManuallyRevealedWords((prev) =>
        prev[token.id] ? prev : { ...prev, [token.id]: true }
      );

      const gate = errorGateRef.current;
      if (gate && gate.blockedWords.some((w) => matchesWordRef(token, w))) {
        const res = tapErrorGateWord(gate, token);
        errorGateRef.current = res.gate;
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
        }
        if (res.revealedUpTo) {
          const { page, count } = res.revealedUpTo;
          if (count > 0) {
            setMicProgress((prev) =>
              (prev[page] ?? 0) >= count ? prev : { ...prev, [page]: count }
            );
            setRecallFrontier((prev) => advanceRecallFrontier(prev, page, count));
          }
        }
      }
    },
    [dismissToastForEvent]
  );

  const handlePeekWord = useCallback((wordId: string) => {
    const existing = peekTimersRef.current.get(wordId);
    if (existing) clearTimeout(existing);

    setAutoReveal((prev) => ({
      ...prev,
      peekingWordIds: { ...prev.peekingWordIds, [wordId]: true },
    }));

    const timer = setTimeout(() => {
      peekTimersRef.current.delete(wordId);
      if (unmountedRef.current) return;
      setAutoReveal((prev) => {
        if (!prev.peekingWordIds[wordId]) return prev;
        const next = { ...prev.peekingWordIds };
        delete next[wordId];
        return { ...prev, peekingWordIds: next };
      });
    }, PEEK_DURATION_MS);

    peekTimersRef.current.set(wordId, timer);
  }, []);

  const handleDoubleTapWord = useCallback((token: MushafWordToken) => {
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
  }, [loadHeatmapForPage]);

  const handlePressAyahMarker = useCallback(
    (surah: number, ayah: number) => {
      if (!blindMode && !autoReveal.active) return;
      const ayahKey = `${surah}:${ayah}`;
      const bound = activePageData.ayahWordBounds.find((b) => b.ayahKey === ayahKey);
      if (!bound) return;

      const currentMic = getEffectiveMicRevealedCount({
        page: activePageData.page,
        pageTotalWords: activePageData.recitableTokens.length,
        frontier: recallFrontier,
        micProgress,
      });
      const ayahTokens = activePageData.recitableTokens.slice(bound.startWordIdx, bound.endWordIdx + 1);
      const fullyVisible = ayahTokens.every((word) =>
        isWordVisibleInMask({
          pageWordIndex: word.pageWordIndex,
          wordId: word.id,
          ayahKey,
          blindMode,
          autoReveal,
          micRevealedWordCount: currentMic,
        })
      );

      const targetCount = fullyVisible ? bound.startWordIdx : bound.endWordIdx + 1;
      const prevPageTotal = activePageData.page > 1
        ? getMushafPage(activePageData.page - 1).recitableTokens.length
        : 0;

      setAutoReveal((prev) => ({
        ...prev,
        playing: false,
        ayahOverrides: {},
        peekingWordIds: {},
        revealedWordCount: targetCount,
      }));
      setMicProgress((prev) => ({ ...prev, [activePageData.page]: targetCount }));
      setRecallFrontier(
        setRecallFrontierForPage(activePageData.page, targetCount, prevPageTotal)
      );
    },
    [activePageData, autoReveal, blindMode, micProgress, recallFrontier]
  );

  const closePanel = useCallback(() => setPanel(null), []);
  const warmReveal = useMemo(() => {
    const states = new Map<number, AutoRevealState>();
    for (const page of [activePage - 1, activePage + 1, destination]) {
      if (page === null || page < 1 || page > TOTAL_MUSHAF_PAGES) continue;
      states.set(page, {
        ...createInitialAutoRevealState(getMushafPage(page)),
        active: autoReveal.active,
      });
    }
    return states;
  }, [activePage, autoReveal.active, destination]);

  const lockedPage = lockedWord ? getPageForWord(lockedWord) : null;
  const pageMasked = blindMode || autoReveal.active;
  const mergedErrorsByPage = useMemo(() => {
    const out: Record<number, Record<string, WordErrorTone>> = {};
    const pages = new Set<number>([activePage, activePage - 1, activePage + 1]);
    if (destination !== null) pages.add(destination);
    for (const key of Object.keys(errorsByPage)) pages.add(Number(key));
    for (const p of pages) {
      if (p < 1 || p > TOTAL_MUSHAF_PAGES) continue;
      const persisted = showStabilityHeatmap && !pageMasked ? heatmapOverlays[p]?.wordErrors : undefined;
      const live = errorsByPage[p];
      if (!persisted && !live) continue;
      out[p] = persisted && live ? { ...persisted, ...live } : (live ?? persisted!);
    }
    return out;
  }, [activePage, destination, errorsByPage, heatmapOverlays, pageMasked, showStabilityHeatmap]);

  const mergedBookmarksByPage = useMemo(() => {
    const out: Record<number, Record<string, true>> = {};
    const pages = new Set<number>([activePage, activePage - 1, activePage + 1]);
    if (destination !== null) pages.add(destination);
    for (const key of Object.keys(bookmarksByPage)) pages.add(Number(key));
    for (const p of pages) {
      if (p < 1 || p > TOTAL_MUSHAF_PAGES) continue;
      const persisted = showStabilityHeatmap && !pageMasked ? heatmapOverlays[p]?.bookmarkedWords : undefined;
      const live = bookmarksByPage[p];
      if (!persisted && !live) continue;
      out[p] = persisted && live ? { ...persisted, ...live } : (live ?? persisted!);
    }
    return out;
  }, [activePage, bookmarksByPage, destination, heatmapOverlays, pageMasked, showStabilityHeatmap]);

  const renderPage = useCallback((page: number, onPaint: (ready: boolean) => void) => {
    const pageData = getMushafPage(page);
    const effectiveMicCount = getEffectiveMicRevealedCount({
      page,
      pageTotalWords: pageData.recitableTokens.length,
      frontier: recallFrontier,
      micProgress,
    });

    return (
      <MushafPage
        pageData={pageData}
        isCurrent={page === activePage}
        width={canvasSize.width}
        height={canvasSize.height}
        theme={theme}
        blindMode={blindMode}
        autoReveal={warmReveal.get(page) ?? autoReveal}
        activeLockedWord={lockedPage === page ? lockedWord : null}
        micRevealedWordCount={effectiveMicCount}
        manuallyRevealedWords={manuallyRevealedWords}
        wordErrors={mergedErrorsByPage[page] ?? EMPTY_WORD_ERRORS}
        bookmarkedWords={mergedBookmarksByPage[page] ?? EMPTY_BOOKMARKS}
        onPaint={onPaint}
        onPeekWord={handlePeekWord}
        onTapErrorWord={handleTapErrorWord}
        onDoubleTapWord={handleDoubleTapWord}
        onPressAyahMarker={handlePressAyahMarker}
      />
    );
  }, [
    activePage, canvasSize.width, canvasSize.height, theme, blindMode, warmReveal, autoReveal, lockedPage,
    lockedWord, micProgress, recallFrontier, manuallyRevealedWords, mergedErrorsByPage, mergedBookmarksByPage,
    handlePeekWord, handleTapErrorWord, handleDoubleTapWord, handlePressAyahMarker,
  ]);

  const pageMeta = getPageMeta(activePage);
  const activeSurah = getSurahMeta(pageMeta.surahs[0] ?? 1);
  const openingPage = destination !== null && Math.abs(destination - activePage) > 1;
  const masked = blindMode || autoReveal.active;
  const hideToastExpectedWord = useMemo(() => {
    if (!activeToastMistake || !masked) return false;
    const affected = getCheckerHighlightWords(activeToastMistake);
    return affected.some((w) => {
      const p = getPageForWord(w);
      const pageData = getMushafPage(p);
      const tok = pageData.recitableTokens.find((t) => matchesWordRef(t, w));
      if (!tok) return true;
      const effectiveMic = getEffectiveMicRevealedCount({
        page: p,
        pageTotalWords: pageData.recitableTokens.length,
        frontier: recallFrontier,
        micProgress,
      });
      const revealState = p === activePage
        ? autoReveal
        : { ...createInitialAutoRevealState(pageData), active: autoReveal.active };
      return !isWordVisibleInMask({
        pageWordIndex: tok.pageWordIndex,
        wordId: tok.id,
        ayahKey: ayahCoordKey(tok.surah, tok.ayah),
        blindMode,
        autoReveal: revealState,
        micRevealedWordCount: effectiveMic,
        manuallyRevealedIds: manuallyRevealedWords,
      });
    });
  }, [
    activePage, activeToastMistake, autoReveal, blindMode,
    manuallyRevealedWords, masked, micProgress, recallFrontier,
  ]);

  const selectPalette = (id: MushafThemeId) => {
    setThemeId(id);
    try {
      new File(Paths.document, 'mushaf-palette.txt').write(id);
    } catch {
      // The active palette can still be used if local storage is unavailable.
    }
  };

  return (
    <View style={[styles.root, {
      backgroundColor: theme.background,
      paddingLeft: insets.left, paddingRight: insets.right,
    }]}>
      <StatusBar barStyle={themeId === 'black' ? 'light-content' : 'dark-content'} />

      <View style={[styles.header, { paddingTop: insets.top, borderBottomColor: theme.border }]}>
        <View style={styles.headerRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${activeSurah?.nameSimple ?? 'Mushaf'}, page ${activePage}. Open contents`}
            accessibilityActions={[
              ...(activePage < TOTAL_MUSHAF_PAGES ? [{ name: 'next', label: 'Next page' }] : []),
              ...(activePage > 1 ? [{ name: 'previous', label: 'Previous page' }] : []),
            ]}
            onAccessibilityAction={({ nativeEvent }) => {
              if (nativeEvent.actionName === 'next') requestPage(activePage + 1);
              if (nativeEvent.actionName === 'previous') requestPage(activePage - 1);
            }}
            onPress={() => setPanel('contents')}
            style={({ pressed }) => [styles.contents, pressed && { opacity: 0.7 }]}
          >
            <View style={[styles.contentsIcon, { backgroundColor: theme.accentSoft }]}>
              <ListTree size={21} strokeWidth={1.7} color={theme.accent} />
            </View>
            <View style={styles.location}>
              <View style={styles.titleRow}>
                <Text numberOfLines={1} style={[styles.surah, { color: theme.textPrimary }]}>
                  {activeSurah?.nameSimple ?? 'Mushaf'}
                </Text>
                <ChevronDown size={15} strokeWidth={1.8} color={theme.textMuted} />
              </View>
              <Text accessibilityLiveRegion="polite" style={[styles.detail, { color: theme.textMuted }]} numberOfLines={1}>
                {openingPage ? `Opening page ${destination}…` : `Juz ${pageMeta.juz}  ·  Page ${activePage}`}
              </Text>
            </View>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open Hifdh, Heatmap & Settings menu"
            onPress={() => {
              setMenuTab('dashboard');
              setPanel('menu');
            }}
            style={({ pressed }) => [
              styles.settingsButton,
              { backgroundColor: pressed ? theme.accentSoft : theme.surface, borderColor: theme.border },
            ]}
          >
            <Menu size={21} strokeWidth={1.7} color={theme.textPrimary} />
          </Pressable>
        </View>
      </View>

      <View
        style={styles.canvas}
        onLayout={({ nativeEvent: { layout: { width, height } } }) => {
          if (width > 0 && height > 0) {
            setCanvasSize((previous) =>
              previous.width === width && previous.height === height ? previous : { width, height }
            );
          }
        }}
      >
        {canvasSize.width > 0 && canvasSize.height > 0 && (
          <MushafPager
            page={activePage}
            destination={destination}
            retry={retry}
            width={canvasSize.width}
            height={canvasSize.height}
            onRequestPage={requestPage}
            onPageChange={commitPage}
            onPageFailure={failPage}
            backgroundColor={theme.background}
            renderPage={renderPage}
          />
        )}
      </View>

      <MistakeToast
        theme={theme}
        mistake={activeToastMistake}
        mutashabihatSlip={activeToastSlip}
        hideExpectedWord={hideToastExpectedWord}
        topOffset={insets.top + 72}
        onOpenMutashabihat={(slip) => setModalMutashabihatSlip(slip)}
        onDismiss={(id) => {
          if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
          toastTimerRef.current = null;
          setActiveToastMistake((current) => current?.id === id ? null : current);
          setActiveToastSlip(null);
          if (errorGateRef.current?.eventId === id) {
            errorGateRef.current = null;
            hesitationWordsRef.current.delete(id);
            if (rawLockedWordRef.current) {
              approvedLockedWordRef.current = rawLockedWordRef.current;
              applyApprovedPosition(rawLockedWordRef.current);
            }
          }
        }}
      />

      {reviewNotice && !isListening && (
        <Pressable
          onPress={() => setReviewNotice(null)}
          style={[styles.notice, {
            top: insets.top + 72, backgroundColor: theme.surface, borderColor: theme.accent,
          }]}
        >
          <Text style={[styles.noticeText, { color: theme.accent }]}>{reviewNotice}</Text>
        </Pressable>
      )}

      {pageError !== null && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Retry opening page ${pageError}`}
          onPress={() => {
            setRetry((value) => ({ page: pageError, count: (value?.count ?? 0) + 1 }));
            requestPage(pageError);
          }}
          style={[styles.notice, {
            top: insets.top + 72, backgroundColor: theme.surface, borderColor: theme.border,
          }]}
        >
          <RotateCw size={16} color={theme.accent} />
          <Text style={[styles.noticeText, { color: theme.textPrimary }]}>Retry page {pageError}</Text>
        </Pressable>
      )}

      {isPreparingModel && downloadProgress && (
        <View style={[styles.notice, {
          top: insets.top + 72, backgroundColor: theme.surface, borderColor: theme.border,
        }]}>
          <Text accessibilityLiveRegion="polite" style={[styles.noticeText, { color: theme.textPrimary }]}>
            {downloadProgress.phase === 'downloading'
              ? `Downloading recitation model · ${Math.round(downloadProgress.fraction * 100)}%`
              : 'Preparing recitation model…'}
          </Text>
        </View>
      )}

      <View style={[styles.footer, {
        backgroundColor: theme.surface,
        borderTopColor: theme.border,
        paddingBottom: insets.bottom,
      }]}>
        <ReaderDock
          theme={theme}
          masked={masked}
          practicing={autoReveal.active}
          listening={isListening}
          preparing={isPreparingModel || startingMic}
          takrarCount={takrarCount}
          takrarGoal={recitationMode === 'takrar' ? takrarGoal : null}
          subscribeAudioLevel={subscribeAudioLevel}
          onToggleRecall={() => {
            const nextBlind = !masked;
            setBlindMode(nextBlind);
            setAutoReveal((previous) => ({ ...hideEntirePage(previous), active: false }));
            setManuallyRevealedWords({});
            if (!nextBlind || !isListening) {
              setMicProgress({});
              setRecallFrontier(null);
            }
          }}
          onPractice={() => setPanel('practice')}
          onRecite={handleStartListening}
          onStop={handleStopListening}
        />
      </View>

      <JumpSheet
        visible={panel === 'contents'}
        theme={theme}
        currentPage={activePage}
        onClose={closePanel}
        onJumpToPage={requestPage}
      />

      <PracticeSheet
        visible={panel === 'practice'}
        theme={theme}
        mode={recitationMode}
        takrarGoal={takrarGoal}
        takrarScope={takrarScope}
        listening={isListening || startingMic}
        state={autoReveal}
        onClose={closePanel}
        onChangeMode={setRecitationMode}
        onChangeTakrarGoal={setTakrarGoal}
        onChangeTakrarScope={setTakrarScope}
        onToggleAutoReveal={(enabled) => {
          setBlindMode(false);
          setAutoReveal((previous) => ({ ...hideEntirePage(previous), active: enabled }));
          setManuallyRevealedWords({});
          setMicProgress({});
          setRecallFrontier(null);
        }}
        onTogglePlay={() => setAutoReveal((previous) => ({ ...previous, playing: !previous.playing }))}
        onStepNextAyah={() => {
          const next = stepRevealNextAyah(autoReveal, activePageData);
          setAutoReveal(next);
          if (next.revealedWordCount > 0) {
            setRecallFrontier((prev) =>
              advanceRecallFrontier(prev, activePageData.page, next.revealedWordCount)
            );
          }
        }}
        onStepPrevAyah={() => {
          const next = stepHidePreviousAyah(autoReveal, activePageData);
          const prevTotal = activePageData.page > 1
            ? getMushafPage(activePageData.page - 1).recitableTokens.length
            : 0;
          setAutoReveal(next);
          setMicProgress((prev) => ({ ...prev, [activePageData.page]: next.revealedWordCount }));
          setRecallFrontier(
            setRecallFrontierForPage(activePageData.page, next.revealedWordCount, prevTotal)
          );
        }}
        onRevealAllPage={() => {
          const next = revealEntirePage(autoReveal, activePageData);
          setAutoReveal(next);
          setRecallFrontier((prev) =>
            advanceRecallFrontier(prev, activePageData.page, next.revealedWordCount)
          );
        }}
        onHideAllPage={() => {
          const prevTotal = activePage > 1
            ? getMushafPage(activePage - 1).recitableTokens.length
            : 0;
          setAutoReveal(hideEntirePage);
          setManuallyRevealedWords({});
          setMicProgress((prev) => ({ ...prev, [activePage]: 0 }));
          setRecallFrontier(setRecallFrontierForPage(activePage, 0, prevTotal));
        }}
        onChangeUnit={(unit: RevealUnit) => setAutoReveal((previous) => ({ ...previous, unit }))}
        onChangeIntervalMs={(ms) => setAutoReveal((previous) =>
          previous.unit === 'word'
            ? { ...previous, wordIntervalMs: clampWordIntervalMs(ms) }
            : { ...previous, ayahIntervalMs: clampAyahIntervalMs(ms) }
        )}
      />

      <MenuHubModal
        visible={panel === 'menu'}
        initialSection={menuTab}
        refreshSignal={heatmapRevision}
        onClose={closePanel}
        onJumpToMushaf={(opts) => {
          if (opts.mode) setRecitationMode(opts.mode);
          if (opts.blindMode !== undefined) {
            setBlindMode(opts.blindMode);
            setAutoReveal((prev) => ({ ...hideEntirePage(prev), active: false }));
          }
          requestPage(opts.page);
        }}
        onDatabaseChanged={() => setHeatmapRevision((r) => r + 1)}
        settings={{
          theme,
          themeId,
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
          onSelectTheme: selectPalette,
          onToggleStabilityHeatmap: setShowStabilityHeatmap,
          onChangeHesitationThresholdMs: (ms) => {
            setHesitationThresholdMs(ms);
            void dbRef.current?.saveReaderSettings({ hesitationThresholdMs: ms });
          },
          onChangeConfirmAfter: (mode) => {
            setConfirmAfter(mode);
            void dbRef.current?.saveReaderSettings({ confirmAfter: mode });
          },
          onChangeMinConfidence: (conf) => {
            setMinConfidence(conf);
            void dbRef.current?.saveReaderSettings({ minConfidence: conf });
          },
          onSelectTier: (tier) => {
            setSelectedTier(tier);
            setEngineInfo(null);
            void engineAdapterRef.current!.dispose();
          },
          onDownloadAndInit: () => void ensureEngineReady(),
          onDeleteModel: () => {
            void (async () => {
              await engineAdapterRef.current!.dispose();
              setEngineInfo(null);
              await modelManagerRef.current!.deleteModel(selectedTier);
              await refreshModelState(selectedTier);
            })();
          },
          onOpenPhase1Diagnostics,
        }}
      />

      <MutashabihatModal
        visible={modalMutashabihatSlip !== null}
        theme={theme}
        slip={modalMutashabihatSlip}
        onClose={() => setModalMutashabihatSlip(null)}
        onJumpToPage={(page) => requestPage(page)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  canvas: { flex: 1, minHeight: 0 },
  header: { borderBottomWidth: StyleSheet.hairlineWidth },
  headerRow: {
    flexDirection: 'row', alignSelf: 'center', alignItems: 'center', width: '100%',
    maxWidth: 660, minHeight: 64, paddingHorizontal: 16, paddingVertical: 6, gap: 12,
  },
  contents: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 11 },
  contentsIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  location: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  surah: { fontSize: 19, lineHeight: 23, fontWeight: '700', letterSpacing: -0.45, flexShrink: 1 },
  detail: { fontSize: 12, fontWeight: '500', fontVariant: ['tabular-nums'] },
  settingsButton: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  footer: { borderTopWidth: StyleSheet.hairlineWidth },
  notice: {
    position: 'absolute', alignSelf: 'center', maxWidth: '90%', zIndex: 20, flexDirection: 'row',
    alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 14,
    paddingHorizontal: 14, paddingVertical: 10,
  },
  noticeText: { fontSize: 12, fontWeight: '600', flexShrink: 1 },
});
