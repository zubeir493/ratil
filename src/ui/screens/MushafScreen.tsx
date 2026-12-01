import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { ChevronDown, ListTree, RotateCw, SlidersHorizontal } from 'lucide-react-native';
import type {
  CheckerEvent,
  EngineEvent,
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
  getCheckerHighlightWords,
  OnnxRuntimeNativeAdapter,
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
import { PracticeSheet } from '@/ui/components/PracticeSheet';
import { ReaderDock } from '@/ui/components/ReaderDock';
import { JumpSheet } from '@/ui/components/JumpSheet';
import { MistakeToast } from '@/ui/components/MistakeToast';
import { MushafPage } from '@/ui/components/MushafPage';
import { MushafPager } from '@/ui/components/MushafPager';
import type { RecitationMode } from '@/ui/components/OverlayBarTypes';
import { SettingsSheet } from '@/ui/components/SettingsSheet';
import type { WordErrorTone } from '@/ui/components/WordToken';
import { DEFAULT_THEME, THEMES, type MushafThemeId } from '@/ui/theme';

const KEEP_AWAKE_TAG = 'ratil-mushaf-reader';
const MISTAKE_TOAST_TTL_MS = 4500;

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
  const [recitationMode, setRecitationMode] = useState<RecitationMode>('memorize');

  const [panel, setPanel] = useState<'contents' | 'settings' | 'practice' | null>(null);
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
  const [audioLevel, setAudioLevel] = useState<AudioLevelSample>({
    rms: 0,
    dbfs: -60,
    normalized: 0,
  });
  const [lockedWord, setLockedWord] = useState<WordRef | null>(null);
  const [micProgress, setMicProgress] = useState<Record<number, number>>({});
  const [mistakeHighlights, setMistakeHighlights] = useState<Record<string, {
    keys: string[];
    tone: 'confirmed' | 'resolved';
  }>>({});
  const wordErrors = useMemo(() => {
    const errors: Record<string, WordErrorTone> = {};
    for (const { keys, tone } of Object.values(mistakeHighlights)) {
      for (const key of keys) {
        if (errors[key] !== 'confirmed') errors[key] = tone;
      }
    }
    return errors;
  }, [mistakeHighlights]);
  const [bookmarkedWords, setBookmarkedWords] = useState<Record<string, true>>({});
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
  const startingMicRef = useRef(false);
  const unmountedRef = useRef(false);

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
  }, []);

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

  const requestPage = useCallback((page: number) => {
    if (page === activePageRef.current || page < 1 || page > TOTAL_MUSHAF_PAGES) return;
    setPageError(null);
    setDestination(page);
  }, []);

  const commitPage = useCallback((page: number) => {
    activePageRef.current = page;
    setActivePage(page);
    setDestination((pending) => pending === page ? null : pending);
    setAutoReveal((previous) => ({
      ...createInitialAutoRevealState(getMushafPage(page), {
        unit: previous.unit,
        wordIntervalMs: previous.wordIntervalMs,
        ayahIntervalMs: previous.ayahIntervalMs,
      }),
      active: previous.active,
    }));
  }, []);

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
        const word = event.observed[0]?.word;
        if (event.state !== 'locked' || !word) return;

        const targetPage = getPageForWord(word);
        const matched = getMushafPage(targetPage).recitableTokens.find((token) => matchesWordRef(token, word));
        if (!matched) return;

        setLockedWord(word);
        const count = matched.pageWordIndex + 1;
        setMicProgress((previous) => (previous[targetPage] ?? 0) >= count
          ? previous
          : { ...previous, [targetPage]: count }
        );
        requestPage(targetPage);
        return;
      }

      if (event.type === 'checker') {
        if (event.state !== 'confirmed' && event.state !== 'resolved') return;
        const tone = event.state;
        const keys = getCheckerHighlightWords(event).map(({ surah, ayah, word }) =>
          wordCoordKey(surah, ayah, word)
        );
        setMistakeHighlights((previous) => ({
          ...previous,
          [event.id]: { keys: tone === 'resolved' ? previous[event.id]?.keys ?? keys : keys, tone },
        }));
        if (tone === 'confirmed') {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
            () => {}
          );
          showLiveMistakeToast(event);
        }
      }
    },
    [requestPage, showLiveMistakeToast]
  );

  const handleStartListening = useCallback(async () => {
    if (isListening || isPreparingModel || startingMicRef.current) return;
    startingMicRef.current = true;
    setStartingMic(true);
    setEngineError(null);

    try {
      const ready = await ensureEngineReady();
      if (!ready) {
        setPanel('settings');
        return;
      }
      setMistakeHighlights({});
      setActiveToastMistake(null);
      setLockedWord(null);
      setMicProgress({});

      const passage =
        recitationMode === 'memorize' ? activePageData.primaryPassage : null;
      const session =
        passage !== null
          ? engineAdapterRef.current!.startMemorization(passage, LIVE_CONFIRM_POLICY)
          : engineAdapterRef.current!.startFreeRecitation(LIVE_CONFIRM_POLICY);

      sessionRef.current = session;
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
      }
    } catch (err) {
      sessionRef.current?.dispose();
      sessionRef.current = null;
      await audioServiceRef.current?.stop();
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
      setEngineError(err instanceof Error ? err.message : String(err));
      setPanel('settings');
    } finally {
      startingMicRef.current = false;
      if (!unmountedRef.current) setStartingMic(false);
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
      setAutoReveal((prev) => toggleAyahOverride(prev, `${surah}:${ayah}`, activePageData, {
        blindMode,
        micRevealedWordCount: micProgress[activePageData.page] ?? 0,
      }));
    },
    [activePageData, blindMode, micProgress]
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
  const renderPage = useCallback((page: number, onPaint: (ready: boolean) => void) => (
    <MushafPage
      pageData={getMushafPage(page)}
      isCurrent={page === activePage}
      width={canvasSize.width}
      height={canvasSize.height}
      theme={theme}
      blindMode={blindMode}
      autoReveal={warmReveal.get(page) ?? autoReveal}
      activeLockedWord={lockedPage === page ? lockedWord : null}
      micRevealedWordCount={micProgress[page] ?? 0}
      wordErrors={wordErrors}
      bookmarkedWords={bookmarkedWords}
      onPaint={onPaint}
      onPeekWord={handlePeekWord}
      onDoubleTapWord={handleDoubleTapWord}
      onPressAyahMarker={handlePressAyahMarker}
    />
  ), [
    activePage, canvasSize.width, canvasSize.height, theme, blindMode, warmReveal, autoReveal, lockedPage,
    lockedWord, micProgress, wordErrors, bookmarkedWords, handlePeekWord, handleDoubleTapWord, handlePressAyahMarker,
  ]);

  const pageMeta = getPageMeta(activePage);
  const activeSurah = getSurahMeta(pageMeta.surahs[0] ?? 1);
  const openingPage = destination !== null && Math.abs(destination - activePage) > 1;
  const masked = blindMode || autoReveal.active;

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
            accessibilityLabel="Reader settings"
            onPress={() => setPanel('settings')}
            style={({ pressed }) => [
              styles.settingsButton,
              { backgroundColor: pressed ? theme.accentSoft : theme.surface, borderColor: theme.border },
            ]}
          >
            <SlidersHorizontal size={20} strokeWidth={1.7} color={theme.textPrimary} />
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
        topOffset={insets.top + 72}
        onDismiss={(id) => {
          if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
          toastTimerRef.current = null;
          setActiveToastMistake((current) => current?.id === id ? null : current);
        }}
      />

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
        backgroundColor: theme.surface, borderTopColor: theme.border, paddingBottom: insets.bottom,
      }]}>
        <ReaderDock
          theme={theme}
          masked={masked}
          practicing={autoReveal.active}
          listening={isListening}
          preparing={isPreparingModel || startingMic}
          audioLevel={audioLevel.normalized}
          onToggleRecall={() => {
            setBlindMode(!masked);
            setAutoReveal((previous) => ({ ...hideEntirePage(previous), active: false }));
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
        listening={isListening || startingMic}
        state={autoReveal}
        onClose={closePanel}
        onChangeMode={setRecitationMode}
        onToggleAutoReveal={(enabled) => {
          setBlindMode(false);
          setAutoReveal((previous) => ({ ...hideEntirePage(previous), active: enabled }));
        }}
        onTogglePlay={() => setAutoReveal((previous) => ({ ...previous, playing: !previous.playing }))}
        onStepNextAyah={() => setAutoReveal((previous) => stepRevealNextAyah(previous, activePageData))}
        onStepPrevAyah={() => setAutoReveal((previous) => stepHidePreviousAyah(previous, activePageData))}
        onRevealAllPage={() => setAutoReveal((previous) => revealEntirePage(previous, activePageData))}
        onHideAllPage={() => setAutoReveal(hideEntirePage)}
        onChangeUnit={(unit: RevealUnit) => setAutoReveal((previous) => ({ ...previous, unit }))}
        onChangeIntervalMs={(ms) => setAutoReveal((previous) =>
          previous.unit === 'word'
            ? { ...previous, wordIntervalMs: clampWordIntervalMs(ms) }
            : { ...previous, ayahIntervalMs: clampAyahIntervalMs(ms) }
        )}
      />

      <SettingsSheet
        visible={panel === 'settings'}
        theme={theme}
        themeId={themeId}
        selectedTier={selectedTier}
        recommendedTier={recommendedTier}
        modelState={modelState}
        downloadProgress={downloadProgress}
        isPreparingModel={isPreparingModel}
        listening={isListening || startingMic}
        engineInfo={engineInfo}
        engineError={engineError}
        onClose={closePanel}
        onSelectTheme={selectPalette}
        onSelectTier={(tier) => {
          setSelectedTier(tier);
          setEngineInfo(null);
          void engineAdapterRef.current!.dispose();
        }}
        onDownloadAndInit={() => void ensureEngineReady()}
        onDeleteModel={() => {
          void (async () => {
            await engineAdapterRef.current!.dispose();
            setEngineInfo(null);
            await modelManagerRef.current!.deleteModel(selectedTier);
            await refreshModelState(selectedTier);
          })();
        }}
        onOpenPhase1Diagnostics={onOpenPhase1Diagnostics}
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
