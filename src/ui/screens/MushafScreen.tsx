import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  FlatList,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import {
  BookOpen,
  ChevronDown,
  Clock,
  Eye,
  EyeOff,
  Settings,
} from 'lucide-react-native';
import type {
  CheckerEvent,
  EngineEvent,
  PositionEvent,
  TilawaModelInfo,
  WordRef,
} from '@tilawa/core';
import {
  TOTAL_MUSHAF_PAGES,
  getMushafPage,
  getPageForWord,
  getPageMeta,
  getSurahMeta,
  matchesWordRef,
  wordCoordKey,
  type MushafWordToken,
} from '@/data/mushafRepository';
import {
  clearCachedQcfFonts,
  ensurePageQcfFont,
  getCachedQcfFontStats,
  isPageQcfFontLoaded,
  qcfFontFamilyForPage,
} from '@/data/QcfFontManager';
import {
  AudioCaptureService,
  type AudioLevelSample,
} from '@/engine/AudioCaptureService';
import {
  ModelManager,
  getRecommendedModelTier,
  type LocalModelState,
  type ModelDownloadProgress,
  type ModelTierId,
} from '@/engine/ModelManager';
import {
  LIVE_CONFIRM_POLICY,
  OnnxRuntimeNativeAdapter,
  type EnginePerformanceMetrics,
  type RecitationEngineAdapter,
  type RecitationSessionHandle,
} from '@/engine/RecitationEngineAdapter';
import {
  PEEK_DURATION_MS,
  activeIntervalMs,
  clampAyahIntervalMs,
  clampWordIntervalMs,
  createInitialAutoRevealState,
  hideEntirePage,
  revealEntirePage,
  stepHidePreviousAyah,
  stepRevealNextAyah,
  stepRevealTick,
  toggleAyahOverride,
  type AutoRevealState,
  type RevealUnit,
} from '@/hifdh/autoRevealController';
import { AutoRevealBar } from '@/ui/components/AutoRevealBar';
import { FloatingMicDock } from '@/ui/components/FloatingMicDock';
import { JumpSheet } from '@/ui/components/JumpSheet';
import { MistakeToast } from '@/ui/components/MistakeToast';
import { MushafPage } from '@/ui/components/MushafPage';
import type { RecitationMode } from '@/ui/components/OverlayBarTypes';
import { SettingsSheet } from '@/ui/components/SettingsSheet';
import type { WordErrorTone } from '@/ui/components/WordToken';
import { THEMES, type MushafThemeId } from '@/ui/theme';

const ALL_PAGE_NUMBERS = Array.from({ length: TOTAL_MUSHAF_PAGES }, (_, i) => i + 1);
const KEEP_AWAKE_TAG = 'ratil-mushaf-reader';
const MISTAKE_TOAST_TTL_MS = 4500;

export interface MushafScreenProps {
  onOpenPhase1Diagnostics: () => void;
}

export function MushafScreen({ onOpenPhase1Diagnostics }: MushafScreenProps) {
  const [themeId, setThemeId] = useState<MushafThemeId>('parchment');
  const theme = THEMES[themeId];

  const [activePage, setActivePage] = useState(1);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [chromeVisible, setChromeVisible] = useState(false);
  const [blindMode, setBlindMode] = useState(false);
  const [recitationMode, setRecitationMode] = useState<RecitationMode>('memorize');

  const [qcfFontsEnabled, setQcfFontsEnabled] = useState(true);
  const [loadedQcfPages, setLoadedQcfPages] = useState<Record<number, true>>({});
  const [cachedQcfPages, setCachedQcfPages] = useState(0);

  const [jumpOpen, setJumpOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const recommendedTier = useMemo(() => getRecommendedModelTier(), []);
  const [selectedTier, setSelectedTier] = useState<ModelTierId>('lite');
  const [modelState, setModelState] = useState<LocalModelState | null>(null);
  const [downloadProgress, setDownloadProgress] =
    useState<ModelDownloadProgress | null>(null);
  const [isPreparingModel, setIsPreparingModel] = useState(false);
  const [engineInfo, setEngineInfo] = useState<TilawaModelInfo | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);

  const [isListening, setIsListening] = useState(false);
  const [audioLevel, setAudioLevel] = useState<AudioLevelSample>({
    rms: 0,
    dbfs: -60,
    normalized: 0,
  });
  const [lockedWord, setLockedWord] = useState<WordRef | null>(null);
  const [micRevealedWordCount, setMicRevealedWordCount] = useState(0);
  const [metrics, setMetrics] = useState<EnginePerformanceMetrics | null>(null);
  const [wordErrors, setWordErrors] = useState<Record<string, WordErrorTone>>({});
  const [bookmarkedWords, setBookmarkedWords] = useState<Record<string, true>>({});
  const [activeToastMistake, setActiveToastMistake] = useState<CheckerEvent | null>(null);

  const activePageData = useMemo(() => getMushafPage(activePage), [activePage]);
  const [autoReveal, setAutoReveal] = useState<AutoRevealState>(() =>
    createInitialAutoRevealState(getMushafPage(1))
  );

  const chromeOpacity = useRef(new Animated.Value(0)).current;
  const activePageRef = useRef(activePage);
  const recitationModeRef = useRef(recitationMode);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    activePageRef.current = activePage;
  }, [activePage]);

  useEffect(() => {
    recitationModeRef.current = recitationMode;
  }, [recitationMode]);

  useEffect(() => {
    Animated.timing(chromeOpacity, {
      toValue: chromeVisible ? 1 : 0,
      duration: 180,
      useNativeDriver: true,
    }).start();
  }, [chromeOpacity, chromeVisible]);

  const listRef = useRef<FlatList<number>>(null);
  const peekTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const modelManagerRef = useRef<ModelManager | null>(null);
  if (!modelManagerRef.current) modelManagerRef.current = new ModelManager();
  const audioServiceRef = useRef<AudioCaptureService | null>(null);
  if (!audioServiceRef.current) audioServiceRef.current = new AudioCaptureService();
  const engineAdapterRef = useRef<RecitationEngineAdapter | null>(null);
  if (!engineAdapterRef.current) engineAdapterRef.current = new OnnxRuntimeNativeAdapter();
  const sessionRef = useRef<RecitationSessionHandle | null>(null);
  const unmountedRef = useRef(false);

  const refreshModelAndFontStats = useCallback(async (tier: ModelTierId) => {
    try {
      const state = await modelManagerRef.current!.getModelState(tier);
      const fontStats = getCachedQcfFontStats();
      if (!unmountedRef.current) {
        setModelState(state);
        setCachedQcfPages(fontStats.cachedPages);
      }
    } catch {
      // Non-fatal metadata refresh
    }
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    void refreshModelAndFontStats(selectedTier);
    const timers = peekTimersRef.current;
    return () => {
      unmountedRef.current = true;
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      void audioServiceRef.current?.stop();
      sessionRef.current?.dispose();
      sessionRef.current = null;
      void engineAdapterRef.current?.dispose();
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [refreshModelAndFontStats, selectedTier]);

  // Keep autoReveal synchronized when user turns to a new Mushaf page.
  useEffect(() => {
    setAutoReveal((prev) => ({
      ...createInitialAutoRevealState(activePageData, {
        unit: prev.unit,
        wordIntervalMs: prev.wordIntervalMs,
        ayahIntervalMs: prev.ayahIntervalMs,
      }),
      active: prev.active,
      playing: false,
    }));
    setMicRevealedWordCount(0);
  }, [activePageData]);

  // Load QCF V2 font for active + adjacent pages when enabled.
  useEffect(() => {
    if (!qcfFontsEnabled) return;
    const candidates = [activePage, activePage - 1, activePage + 1].filter(
      (p) => p >= 1 && p <= TOTAL_MUSHAF_PAGES
    );
    for (const p of candidates) {
      if (isPageQcfFontLoaded(p)) {
        setLoadedQcfPages((prev) => (prev[p] ? prev : { ...prev, [p]: true }));
        continue;
      }
      void ensurePageQcfFont(p).then((loadedFamily) => {
        if (loadedFamily && !unmountedRef.current) {
          setLoadedQcfPages((prev) => ({ ...prev, [p]: true }));
          setCachedQcfPages(getCachedQcfFontStats().cachedPages);
        }
      });
    }
  }, [activePage, qcfFontsEnabled]);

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

  const jumpToPage = useCallback((page: number, animated = false) => {
    const clamped = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, page));
    activePageRef.current = clamped;
    setActivePage(clamped);
    listRef.current?.scrollToIndex({ index: clamped - 1, animated });
  }, []);

  const handleScrollEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (canvasSize.width <= 0) return;
      const idx = Math.round(e.nativeEvent.contentOffset.x / canvasSize.width);
      const nextPage = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, idx + 1));
      if (nextPage !== activePageRef.current) {
        activePageRef.current = nextPage;
        setActivePage(nextPage);
      }
    },
    [canvasSize.width]
  );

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
      await refreshModelAndFontStats(selectedTier);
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
  }, [isPreparingModel, refreshModelAndFontStats, selectedTier]);

  const showLiveMistakeToast = useCallback((chk: CheckerEvent) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setActiveToastMistake(chk);
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = null;
      if (!unmountedRef.current) {
        setActiveToastMistake((curr) => (curr?.id === chk.id ? null : curr));
      }
    }, MISTAKE_TOAST_TTL_MS);
  }, []);

  const handleEngineEvent = useCallback(
    (event: EngineEvent) => {
      if (unmountedRef.current) return;

      if (event.type === 'position') {
        const pos = event as PositionEvent;
        if (pos.state === 'locked' && pos.observed[0]) {
          const w = pos.observed[0].word;
          setLockedWord(w);
          const targetPage = getPageForWord(w);
          const pageChanged = targetPage !== activePageRef.current;

          if (pageChanged && recitationModeRef.current === 'free') {
            jumpToPage(targetPage, true);
          }

          if (!pageChanged || recitationModeRef.current === 'free') {
            const pageData = getMushafPage(targetPage);
            const matched = pageData.recitableTokens.find((t) => matchesWordRef(t, w));
            if (matched) {
              setMicRevealedWordCount((prev) =>
                Math.max(prev, matched.pageWordIndex + 1)
              );
            }
          }
        }
        return;
      }

      if (event.type === 'checker') {
        const chk = event as CheckerEvent;
        const key = wordCoordKey(
          chk.location.surah,
          chk.location.ayah,
          chk.location.word
        );

        if (chk.state === 'confirmed') {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
            () => {}
          );
          setWordErrors((prev) => ({ ...prev, [key]: 'confirmed' }));
          showLiveMistakeToast(chk);
        } else if (chk.state === 'resolved') {
          setWordErrors((prev) => ({ ...prev, [key]: 'resolved' }));
        }
      }
    },
    [jumpToPage, showLiveMistakeToast]
  );

  const handleStartListening = useCallback(async () => {
    if (isListening || isPreparingModel) return;
    setEngineError(null);

    const ready = await ensureEngineReady();
    if (!ready) {
      setSettingsOpen(true);
      return;
    }

    try {
      setWordErrors({});
      setActiveToastMistake(null);
      setLockedWord(null);
      setMicRevealedWordCount(0);

      const passage =
        recitationMode === 'memorize' ? activePageData.primaryPassage : null;
      const session =
        passage !== null
          ? engineAdapterRef.current!.startMemorization(passage, LIVE_CONFIRM_POLICY)
          : engineAdapterRef.current!.startFreeRecitation(LIVE_CONFIRM_POLICY);

      sessionRef.current = session;
      setMetrics(session.getMetrics());
      session.subscribe(handleEngineEvent);

      await activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});

      await audioServiceRef.current!.start(
        {
          onLevel: (lvl) => {
            if (!unmountedRef.current) setAudioLevel(lvl);
          },
          onChunk: (chunk) => {
            const active = sessionRef.current;
            if (!active || active.state !== 'active') return;
            void active
              .pushAudio(chunk.samples, chunk.sampleRate)
              .then(() => {
                if (!unmountedRef.current && sessionRef.current === active) {
                  setMetrics(active.getMetrics());
                }
              })
              .catch((err) => {
                if (!unmountedRef.current) {
                  setEngineError(err instanceof Error ? err.message : String(err));
                }
              });
          },
          onError: (err) => {
            if (!unmountedRef.current) setEngineError(err.message);
          },
        },
        { chunkDurationMs: 250 }
      );

      if (!unmountedRef.current) {
        setIsListening(true);
        setChromeVisible(false);
      }
    } catch (err) {
      sessionRef.current?.dispose();
      sessionRef.current = null;
      await audioServiceRef.current?.stop();
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
      setEngineError(err instanceof Error ? err.message : String(err));
      setSettingsOpen(true);
    }
  }, [
    activePageData.primaryPassage,
    ensureEngineReady,
    handleEngineEvent,
    isListening,
    isPreparingModel,
    recitationMode,
  ]);

  const handleStopListening = useCallback(async () => {
    if (!isListening) return;
    setIsListening(false);
    try {
      await audioServiceRef.current!.stop();
      const active = sessionRef.current;
      if (active) {
        await active.end();
        setMetrics(active.getMetrics());
        active.dispose();
        sessionRef.current = null;
      }
    } finally {
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    }
  }, [isListening]);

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
  }, []);

  const handlePressAyahMarker = useCallback(
    (surah: number, ayah: number) => {
      const aKey = `${surah}:${ayah}`;
      if (!blindMode && !autoReveal.active) {
        setBlindMode(true);
      }
      setAutoReveal((prev) => toggleAyahOverride(prev, aKey, activePageData));
    },
    [activePageData, autoReveal.active, blindMode]
  );

  const pageMeta = getPageMeta(activePage);
  const activeSurah = getSurahMeta(pageMeta.surahs[0] ?? 1);
  const topInset =
    Platform.OS === 'ios' ? 48 : Math.max(24, (StatusBar.currentHeight ?? 24) + 4);
  const bottomInset = Platform.OS === 'ios' ? 22 : 12;

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <StatusBar
        barStyle={themeId === 'midnight' ? 'light-content' : 'dark-content'}
      />

      {/* Full-bleed 604-Page RTL Swipeable Mushaf Canvas */}
      <View
        style={styles.canvas}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          if (width > 0 && height > 0) {
            setCanvasSize((prev) =>
              prev.width === width && prev.height === height ? prev : { width, height }
            );
          }
        }}
      >
        {canvasSize.width > 0 && canvasSize.height > 0 && (
          <FlatList
            ref={listRef}
            data={ALL_PAGE_NUMBERS}
            keyExtractor={(p) => String(p)}
            horizontal
            inverted
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            initialScrollIndex={activePage - 1}
            getItemLayout={(_, index) => ({
              length: canvasSize.width,
              offset: canvasSize.width * index,
              index,
            })}
            windowSize={5}
            initialNumToRender={3}
            maxToRenderPerBatch={3}
            removeClippedSubviews={Platform.OS === 'android'}
            onMomentumScrollEnd={handleScrollEnd}
            extraData={{
              themeId,
              blindMode,
              autoReveal,
              lockedWord,
              micRevealedWordCount,
              wordErrors,
              bookmarkedWords,
              loadedQcfPages,
              qcfFontsEnabled,
              topInset,
              bottomInset,
            }}
            renderItem={({ item: pageNum }) => {
              const pageData = getMushafPage(pageNum);
              const isCurrent = pageNum === activePage;
              const qcfFamily =
                qcfFontsEnabled && loadedQcfPages[pageNum]
                  ? qcfFontFamilyForPage(pageNum)
                  : null;

              return (
                <MushafPage
                  pageData={pageData}
                  width={canvasSize.width}
                  height={canvasSize.height}
                  topInset={topInset}
                  bottomInset={bottomInset}
                  theme={theme}
                  qcfFontFamily={qcfFamily}
                  blindMode={blindMode}
                  autoReveal={
                    isCurrent
                      ? autoReveal
                      : createInitialAutoRevealState(pageData)
                  }
                  activeLockedWord={
                    lockedWord && getPageForWord(lockedWord) === pageNum
                      ? lockedWord
                      : null
                  }
                  micRevealedWordCount={isCurrent ? micRevealedWordCount : 0}
                  wordErrors={wordErrors}
                  bookmarkedWords={bookmarkedWords}
                  onTapCanvas={() => setChromeVisible((v) => !v)}
                  onPeekWord={handlePeekWord}
                  onDoubleTapWord={handleDoubleTapWord}
                  onPressAyahMarker={handlePressAyahMarker}
                />
              );
            }}
          />
        )}
      </View>

      {/* Auto-Hiding Top Overlay Bar (toggled by single tap on the page) */}
      <Animated.View
        pointerEvents={chromeVisible ? 'box-none' : 'none'}
        style={[
          styles.overlayTopWrap,
          {
            paddingTop: topInset,
            backgroundColor: theme.surface,
            borderBottomColor: theme.border,
            opacity: chromeOpacity,
            transform: [
              {
                translateY: chromeOpacity.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-12, 0],
                }),
              },
            ],
          },
        ]}
      >
        <View style={styles.overlayTopRow}>
          <Pressable
            onPress={() => setJumpOpen(true)}
            hitSlop={6}
            style={styles.surahTrigger}
          >
            <BookOpen size={17} strokeWidth={1.5} color={theme.accent} />
            <Text numberOfLines={1} style={[styles.surahTriggerText, { color: theme.textPrimary }]}>
              {activeSurah ? `${activeSurah.nameSimple} · p.${activePage}` : `Page ${activePage}`}
            </Text>
            <ChevronDown size={15} strokeWidth={1.5} color={theme.accent} />
          </Pressable>

          <View style={styles.overlayActions}>
            <Pressable
              onPress={() =>
                setRecitationMode((m) => (m === 'memorize' ? 'free' : 'memorize'))
              }
              hitSlop={6}
              style={[
                styles.modeChip,
                {
                  borderColor: theme.border,
                  backgroundColor:
                    recitationMode === 'memorize' ? theme.accentSoft : 'transparent',
                },
              ]}
            >
              <Text
                style={[
                  styles.modeChipText,
                  {
                    color:
                      recitationMode === 'memorize' ? theme.accent : theme.textMuted,
                  },
                ]}
              >
                {recitationMode === 'memorize' ? 'Memorize' : 'Free'}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setBlindMode((b) => !b)}
              hitSlop={8}
              style={[
                styles.iconAction,
                blindMode && { backgroundColor: theme.accentSoft },
              ]}
              accessibilityLabel="Toggle Blind Mode"
            >
              {blindMode ? (
                <EyeOff size={19} strokeWidth={1.5} color={theme.accent} />
              ) : (
                <Eye size={19} strokeWidth={1.5} color={theme.textPrimary} />
              )}
            </Pressable>

            <Pressable
              onPress={() =>
                setAutoReveal((prev) => ({
                  ...prev,
                  active: !prev.active,
                  playing: prev.active ? false : prev.playing,
                }))
              }
              hitSlop={8}
              style={[
                styles.iconAction,
                autoReveal.active && { backgroundColor: theme.accentSoft },
              ]}
              accessibilityLabel="Toggle Auto-Reveal timer"
            >
              <Clock
                size={19}
                strokeWidth={1.5}
                color={autoReveal.active ? theme.accent : theme.textPrimary}
              />
            </Pressable>

            <Pressable
              onPress={() => setSettingsOpen(true)}
              hitSlop={8}
              style={styles.iconAction}
              accessibilityLabel="Open settings"
            >
              <Settings size={19} strokeWidth={1.5} color={theme.textPrimary} />
            </Pressable>
          </View>
        </View>
      </Animated.View>

      {/* Non-blocking Live Arabic Mistake Floating Pill */}
      <MistakeToast
        theme={theme}
        mistake={activeToastMistake}
        topOffset={chromeVisible ? topInset + 54 : topInset + 8}
        onDismiss={(id) => {
          if (toastTimerRef.current) {
            clearTimeout(toastTimerRef.current);
            toastTimerRef.current = null;
          }
          setActiveToastMistake((curr) => (curr?.id === id ? null : curr));
        }}
      />

      {isPreparingModel && downloadProgress && (
        <View
          style={[
            styles.downloadBanner,
            {
              top: chromeVisible ? topInset + 56 : topInset + 10,
              backgroundColor: theme.surface,
              borderColor: theme.border,
            },
          ]}
        >
          <Text style={[styles.downloadText, { color: theme.textPrimary }]}>
            {downloadProgress.phase === 'downloading'
              ? `Downloading Tilawa ${selectedTier} (${Math.round(downloadProgress.fraction * 100)}%)...`
              : downloadProgress.phase === 'verifying'
                ? 'Verifying SHA-256 checksum...'
                : 'Warming up Quran tracker...'}
          </Text>
        </View>
      )}

      {/* Floating Muhaffidh Auto-Reveal Bar (when enabled from overlay toolbar) */}
      {autoReveal.active && !isListening && (
        <View
          style={[styles.floatingAutoRevealWrap, { bottom: bottomInset + 64 }]}
          pointerEvents="box-none"
        >
          <AutoRevealBar
            theme={theme}
            state={autoReveal}
            onTogglePlay={() =>
              setAutoReveal((prev) => ({ ...prev, playing: !prev.playing }))
            }
            onReset={() => setAutoReveal((prev) => hideEntirePage(prev))}
            onClose={() =>
              setAutoReveal((prev) => ({ ...prev, active: false, playing: false }))
            }
            onStepNextAyah={() =>
              setAutoReveal((prev) => stepRevealNextAyah(prev, activePageData))
            }
            onStepPrevAyah={() =>
              setAutoReveal((prev) => stepHidePreviousAyah(prev, activePageData))
            }
            onRevealAllPage={() =>
              setAutoReveal((prev) => revealEntirePage(prev, activePageData))
            }
            onHideAllPage={() => setAutoReveal((prev) => hideEntirePage(prev))}
            onChangeUnit={(unit: RevealUnit) =>
              setAutoReveal((prev) => ({ ...prev, unit }))
            }
            onChangeIntervalMs={(ms) =>
              setAutoReveal((prev) =>
                prev.unit === 'word'
                  ? { ...prev, wordIntervalMs: clampWordIntervalMs(ms) }
                  : { ...prev, ayahIntervalMs: clampAyahIntervalMs(ms) }
              )
            }
          />
        </View>
      )}

      {/* Single Compact Floating Mic Button / Live Waveform Pill */}
      <FloatingMicDock
        theme={theme}
        bottomOffset={bottomInset + 6}
        isListening={isListening}
        isInitializingModel={isPreparingModel}
        modelReady={Boolean(engineInfo)}
        recitationMode={recitationMode}
        audioLevel={audioLevel}
        lockedWord={lockedWord}
        cumulativeRtf={metrics?.cumulativeRtf ?? null}
        onPressMic={handleStartListening}
        onStopListening={handleStopListening}
      />

      <JumpSheet
        visible={jumpOpen}
        theme={theme}
        currentPage={activePage}
        onClose={() => setJumpOpen(false)}
        onJumpToPage={(p) => jumpToPage(p, false)}
      />

      <SettingsSheet
        visible={settingsOpen}
        theme={theme}
        themeId={themeId}
        qcfFontsEnabled={qcfFontsEnabled}
        cachedQcfPages={cachedQcfPages}
        selectedTier={selectedTier}
        recommendedTier={recommendedTier}
        modelState={modelState}
        downloadProgress={downloadProgress}
        isPreparingModel={isPreparingModel}
        engineInfo={engineInfo}
        engineError={engineError}
        onClose={() => setSettingsOpen(false)}
        onSelectTheme={setThemeId}
        onToggleQcfFonts={setQcfFontsEnabled}
        onClearQcfFonts={() => {
          clearCachedQcfFonts();
          setLoadedQcfPages({});
          setCachedQcfPages(0);
        }}
        onSelectTier={(t) => {
          setSelectedTier(t);
          setEngineInfo(null);
        }}
        onDownloadAndInit={() => void ensureEngineReady()}
        onDeleteModel={() => {
          void (async () => {
            await engineAdapterRef.current!.dispose();
            setEngineInfo(null);
            await modelManagerRef.current!.deleteModel(selectedTier);
            await refreshModelAndFontStats(selectedTier);
          })();
        }}
        onOpenPhase1Diagnostics={() => {
          setSettingsOpen(false);
          onOpenPhase1Diagnostics();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  canvas: {
    flex: 1,
  },
  overlayTopWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingBottom: 10,
    zIndex: 35,
  },
  overlayTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  surahTrigger: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  surahTriggerText: {
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
  overlayActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  modeChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginRight: 2,
  },
  modeChipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  iconAction: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  downloadBanner: {
    position: 'absolute',
    left: 16,
    right: 16,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 7,
    zIndex: 38,
  },
  downloadText: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  floatingAutoRevealWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 28,
  },
});
