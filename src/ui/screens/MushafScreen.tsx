import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';
import { Animated, AppState, Easing, Pressable, ScrollView, StatusBar, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RotateCw } from 'lucide-react-native';
import type { PositionEvent } from '@tilawa/core';
import {
  TOTAL_MUSHAF_PAGES,
  getMushafPage,
  getPageForAyah,
  getPageForWord,
  getPageMeta,
  getSurahMeta,
} from '@/data/mushafRepository';
import { preloadMushafFontsAround } from '@/data/QcfFontManager';
import { getCheckerHighlightWords } from '@/engine/RecitationEngineAdapter';
import { getRatilDatabase, type AyahBookmarkRecord } from '@/data/db';
import {
  AyahActionSheet,
  type AyahSelectionTarget,
} from '@/ui/components/AyahActionSheet';
import type { UserProfileRecord } from '@/hifdh/dailyPlan';
import {
  computePageStartFrontier,
  createInitialAutoRevealState,
  resolvePassageStartWordIndex,
} from '@/hifdh/autoRevealController';
import { useI18n } from '@/i18n/useI18n';
import {
  resolveReciteTarget,
  type AyahRangeSelection,
  type ReciteTargetScope,
} from '@/hifdh/reciteTarget';
import { reflowContinuousQuestionPageForWidth } from '@/hifdh/testEngine';
import { TEST_MUSHAF_FONT_SCALE } from '@/ui/components/mushafGeometry';
import {
  APP_MODE_META,
  runModeTransition,
  type AppMode,
  type ReciteSubMode,
} from '@/state/appMode';
import { useAlternateSession } from '@/state/useAlternateSession';
import { useAutoReveal } from '@/state/useAutoReveal';
import { useQariPlayer } from '@/state/useQariPlayer';
import { useRecitationSession } from '@/state/useRecitationSession';
import { useTestSession } from '@/state/useTestSession';
import { useReducedMotion } from '@/ui/useReducedMotion';
import {
  flushUxStateSync,
  loadUxStateSync,
  patchUxState,
  recordRecentSearch,
  resolveRestoredPassageSelection,
} from '@/state/uxPersistence';
import {
  DEFAULT_THEME,
  FONT_FAMILIES,
  RADII,
  THEMES,
  normalizeThemePreference,
  resolveThemeMode,
  type MushafThemeId,
} from '@/theme/tokens';
import { JumpSheet } from '@/ui/components/JumpSheet';
import { MenuHubModal, type HubSection } from '@/ui/components/MenuHubModal';
import { MistakeToast } from '@/ui/components/MistakeToast';
import { ModeActionBar, getCollapsedModeBarHeight } from '@/ui/components/ModeActionBar';
import { ModePickerPopover } from '@/ui/components/ModePickerPopover';
import type { PronunciationNoteSummary } from '@/engine/pronunciation';
import { MushafPage } from '@/ui/components/MushafPage';
import { MushafPager } from '@/ui/components/MushafPager';
import { MutashabihatModal } from '@/ui/components/MutashabihatModal';
import { SearchSheet } from '@/ui/components/SearchSheet';
import { TopBar } from '@/ui/components/TopBar';
import type { WordErrorTone } from '@/ui/components/WordToken';
import { OnboardingScreen } from '@/ui/screens/OnboardingScreen';
import { TestActiveOverlay, TestQuizTopBar, TestScreen } from '@/ui/screens/TestScreen';

const EMPTY_WORD_ERRORS: Record<string, WordErrorTone> = {};
const EMPTY_BOOKMARKS: Record<string, true> = {};
const NOOP_PAINT = (_ready: boolean) => {};
const NOOP_AYAH_PRESS = () => {};

export function MushafScreen() {
  const insets = useSafeAreaInsets();
  const { dirStyle, textAlign, t, formatSurahName } = useI18n();
  const [initialUx] = useState(() => loadUxStateSync());
  const [onboardingState, setOnboardingState] = useState<'closed' | 'first-launch' | 'edit'>(() =>
    initialUx.hasCompletedOnboarding ? 'closed' : 'first-launch'
  );
  const [userProfile, setUserProfile] = useState<UserProfileRecord | null>(null);
  const [selectedAyah, setSelectedAyah] = useState<AyahSelectionTarget | null>(null);
  const [selectedTajweedNote, setSelectedTajweedNote] =
    useState<PronunciationNoteSummary | null>(null);
  const [ayahBookmarks, setAyahBookmarks] = useState<AyahBookmarkRecord[]>([]);
  const [bookmarksRevision, setBookmarksRevision] = useState(0);
  const [initialBlindSetup] = useState(() => {
    if (initialUx.activeMode === 'reveal') {
      return { revealActive: true, blindFloor: null };
    }
    if (!initialUx.blindMode) {
      return { revealActive: false, blindFloor: null };
    }
    const pageData = getMushafPage(initialUx.activePage);
    if (initialUx.activeMode === 'alternate') {
      const sel = resolveRestoredPassageSelection(
        initialUx.activePage,
        initialUx.altAyahRange,
        initialUx.altSurahId
      );
      const target = resolveReciteTarget({
        scope: initialUx.altScope,
        pageData,
        ayahRange: sel.ayahRange,
        surahId: sel.surahId,
      });
      return {
        revealActive: false,
        blindFloor: computePageStartFrontier(
          target.startPage,
          resolvePassageStartWordIndex(target.startPage, target.primaryPassage)
        ),
      };
    }
    if (initialUx.reciteSubMode === 'free') {
      return {
        revealActive: false,
        blindFloor: computePageStartFrontier(initialUx.activePage, 0),
      };
    }
    const sel = resolveRestoredPassageSelection(
      initialUx.activePage,
      initialUx.reciteAyahRange,
      initialUx.reciteSurahId
    );
    const target = resolveReciteTarget({
      scope: initialUx.targetScope,
      pageData,
      ayahRange: sel.ayahRange,
      surahId: sel.surahId,
    });
    return {
      revealActive: false,
      blindFloor: computePageStartFrontier(
        target.startPage,
        resolvePassageStartWordIndex(target.startPage, target.primaryPassage)
      ),
    };
  });

  const systemColorScheme = useColorScheme();
  const [themeId, setThemeId] = useState<MushafThemeId>(() =>
    normalizeThemePreference(initialUx.themeId)
  );
  const resolvedThemeMode = resolveThemeMode(themeId, systemColorScheme);
  const theme = THEMES[resolvedThemeMode] ?? DEFAULT_THEME;

  const [burgundyAyahMarks, setBurgundyAyahMarks] = useState<boolean>(
    initialUx.burgundyAyahMarks
  );
  const [showModeHint, setShowModeHint] = useState<boolean>(!initialUx.hasSeenModeHint);
  const [recentSearches, setRecentSearches] = useState<string[]>(initialUx.recentSearches);
  const [searchHighlightAyah, setSearchHighlightAyah] = useState<{
    surah: number;
    ayah: number;
    page: number;
    token: number;
  } | null>(null);
  const searchHighlightTokenRef = useRef(0);

  const [activeMode, setActiveMode] = useState<AppMode>(initialUx.activeMode);
  const [chromeHidden, setChromeHidden] = useState(false);
  const [modePickerOpen, setModePickerOpen] = useState(false);
  const [placeholderNotice, setPlaceholderNotice] = useState<string | null>(null);
  const [activePage, setActivePage] = useState(initialUx.activePage);
  const activePageRef = useRef(activePage);
  const activePageData = useMemo(() => getMushafPage(activePage), [activePage]);

  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [panel, setPanel] = useState<'contents' | 'search' | 'menu' | null>(null);
  const [menuTab, setMenuTab] = useState<HubSection>('dashboard');
  const [destination, setDestination] = useState<number | null>(null);
  const [pageError, setPageError] = useState<number | null>(null);
  const [retry, setRetry] = useState<{ page: number; count: number } | null>(null);
  const placeholderTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const freezeCanvasRef = useRef(false);
  freezeCanvasRef.current = panel !== null || modePickerOpen;
  const collapsedBarHeight = getCollapsedModeBarHeight(insets.bottom);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        flushUxStateSync();
      }
    });
    return () => {
      sub.remove();
      flushUxStateSync();
      if (placeholderTimerRef.current) clearTimeout(placeholderTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void preloadMushafFontsAround(activePage, 2);
    }, 180);
    return () => clearTimeout(timer);
  }, [activePage]);

  const clearNavigationLocks = useCallback(() => {
    setDestination(null);
    setPageError(null);
  }, []);

  const requestPage = useCallback((page: number) => {
    if (page < 1 || page > TOTAL_MUSHAF_PAGES) return;
    setPageError(null);
    setDestination(page === activePageRef.current ? null : page);
  }, []);

  const openSettingsPanel = useCallback(() => {
    setMenuTab('settings');
    setPanel('menu');
  }, []);

  const reveal = useAutoReveal({
    activePage,
    activePageData,
    requestPage,
    initialBlindFloor: initialBlindSetup.blindFloor,
    initialRevealActive: initialBlindSetup.revealActive,
  });
  const recitation = useRecitationSession({
    activePage,
    activePageRef,
    activePageData,
    requestPage,
    clearNavigationLocks,
    onOpenSettings: openSettingsPanel,
    onResetRevealForSessionStart: reveal.resetProgressForSessionStart,
    onAdvanceRevealProgress: reveal.advanceMicReveal,
    onClampRevealProgress: reveal.clampMicReveal,
    onManualRevealWord: reveal.revealManualWord,
    onInspectTajweedNote: (note, page) => {
      setSelectedTajweedNote(note);
      setSelectedAyah({ surah: note.surah, ayah: note.ayah, page });
    },
  });

  const { stopListening, stopVoiceSearch, clearToast, clearReviewNotice, clearLiveMistakes } = recitation;

  const bumpAyahBookmarks = useCallback(() => {
    setBookmarksRevision((rev) => rev + 1);
  }, []);

  useEffect(() => {
    let active = true;
    void getRatilDatabase()
      .then((db) => db.getAyahBookmarks())
      .then((list) => {
        if (active) setAyahBookmarks(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [bookmarksRevision]);

  useEffect(() => {
    let active = true;
    void getRatilDatabase()
      .then((db) => db.getUserProfile())
      .then((profile) => {
        if (active) setUserProfile(profile);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [recitation.heatmapRevision]);
  const qari = useQariPlayer({
    activePage,
    activePageRef,
    activePageData,
    requestPage,
    onWillStartPlayback: () => void stopListening(),
  });
  const { stopPlayback } = qari;
  const alternate = useAlternateSession({
    activePage,
    activePageRef,
    activePageData,
    requestPage,
    qari,
    recitation,
    reveal,
  });
  const { stopAlternateSync } = alternate;
  const testSession = useTestSession({
    active: activeMode === 'test',
    activePage,
    activePageRef,
    activePageData,
    requestPage,
    qari,
    recitation,
  });
  const { stopTestSync } = testSession;
  const isTestLiveCanvas =
    activeMode === 'test' &&
    (testSession.viewPhase === 'countdown' || testSession.viewPhase === 'active');
  freezeCanvasRef.current =
    panel !== null ||
    modePickerOpen ||
    testSession.setupModalOpen ||
    onboardingState !== 'closed' ||
    selectedAyah !== null;
  const {
    stopAndClearReveal, enterRevealMode, pauseRevealTimer, onPageCommitted,
    getEffectiveRevealedCount, getWarmRevealMap, isAnyWordHiddenInMask, toggleAyahMask,
  } = reveal;

  const initialRevealAppliedRef = useRef(false);
  useEffect(() => {
    if (initialRevealAppliedRef.current) return;
    initialRevealAppliedRef.current = true;
    if (activeMode === 'reveal' && !reveal.autoReveal.active) {
      enterRevealMode(activePageData);
    }
  }, [activeMode, activePageData, enterRevealMode, reveal.autoReveal.active]);

  const commitPage = useCallback((page: number) => {
    activePageRef.current = page;
    setActivePage(page);
    setSearchHighlightAyah((prev) => (prev && prev.page !== page ? null : prev));
    patchUxState({ activePage: page });
    setDestination((pending) => (pending === page ? null : pending));
    onPageCommitted(getMushafPage(page));
  }, [onPageCommitted]);

  const failPage = useCallback((page: number) => {
    setDestination((pending) => (pending === page ? null : pending));
    setPageError(page);
  }, []);

  const clearPlaceholderNotice = useCallback(() => {
    if (placeholderTimerRef.current) {
      clearTimeout(placeholderTimerRef.current);
      placeholderTimerRef.current = null;
    }
    setPlaceholderNotice(null);
  }, []);

  const showNotice = useCallback((message: string, durationMs = 3200) => {
    if (placeholderTimerRef.current) clearTimeout(placeholderTimerRef.current);
    setPlaceholderNotice(message);
    placeholderTimerRef.current = setTimeout(() => {
      placeholderTimerRef.current = null;
      setPlaceholderNotice(null);
    }, durationMs);
  }, []);

  const stopAllActiveSessions = useCallback(() => {
    setSearchHighlightAyah(null);
    stopAlternateSync();
    stopTestSync();
    void stopListening();
    void stopVoiceSearch();
    stopPlayback();
    clearToast();
    clearReviewNotice();
    clearLiveMistakes();
    stopAndClearReveal();
    clearPlaceholderNotice();
  }, [
    clearLiveMistakes,
    clearPlaceholderNotice,
    clearReviewNotice,
    clearToast,
    stopAlternateSync,
    stopAndClearReveal,
    stopListening,
    stopPlayback,
    stopTestSync,
    stopVoiceSearch,
  ]);

  const handleSelectMode = useCallback((nextMode: AppMode) => {
    const transition = runModeTransition(activeMode, nextMode, stopAllActiveSessions);
    if (!transition.changed) return;
    setActiveMode(nextMode);
    if (nextMode === 'test' || nextMode === 'reveal') {
      setChromeHidden(false);
    }
    patchUxState({ activeMode: nextMode });
    if (nextMode === 'reveal') enterRevealMode(activePageData);
  }, [activeMode, activePageData, enterRevealMode, stopAllActiveSessions]);

  const jumpFromSheet = useCallback((page: number) => {
    stopAlternateSync();
    void stopListening();
    if (activeMode === 'test') handleSelectMode('recite');
    requestPage(page);
  }, [activeMode, handleSelectMode, requestPage, stopAlternateSync, stopListening]);

  const prevListeningForSearchRef = useRef(recitation.isListening);
  useEffect(() => {
    const startedListening = !prevListeningForSearchRef.current && recitation.isListening;
    prevListeningForSearchRef.current = recitation.isListening;
    if (startedListening) {
      setSearchHighlightAyah(null);
    }
  }, [recitation.isListening]);

  useEffect(() => {
    if (!searchHighlightAyah || panel === 'search' || activePage !== searchHighlightAyah.page) {
      return;
    }
    const activeToken = searchHighlightAyah.token;
    const timer = setTimeout(() => {
      setSearchHighlightAyah((prev) => (prev && prev.token === activeToken ? null : prev));
    }, 3000);
    return () => clearTimeout(timer);
  }, [activePage, panel, searchHighlightAyah]);

  const jumpFromSearch = (page: number, ayah?: { surah: number; ayah: number }) => {
    jumpFromSheet(page);
    if (activeMode === 'recite' || activeMode === 'test') {
      recitation.setReciteSubMode('free');
    }
    if (ayah) {
      searchHighlightTokenRef.current += 1;
      setSearchHighlightAyah({
        surah: ayah.surah,
        ayah: ayah.ayah,
        page,
        token: searchHighlightTokenRef.current,
      });
    } else {
      setSearchHighlightAyah(null);
    }
  };

  const handlePlaceholderAction = useCallback((mode: AppMode) => {
    showNotice(t(`modes.${mode}` as const));
  }, [showNotice, t]);

  const dismissModeHint = useCallback(() => {
    if (!showModeHint) return;
    setShowModeHint(false);
    patchUxState({ hasSeenModeHint: true });
  }, [showModeHint]);

  const handleStartVoiceSearch = useCallback(
    async (onPosition: (event: PositionEvent) => void, onError?: (msg: string) => void) => {
      pauseRevealTimer();
      stopAlternateSync();
      stopPlayback();
      return await recitation.startVoiceSearch(onPosition, onError);
    },
    [pauseRevealTimer, recitation, stopAlternateSync, stopPlayback]
  );

  const handlePressAyahMarker = useCallback(
    (surah: number, ayah: number) => toggleAyahMask(surah, ayah, activePageData),
    [activePageData, toggleAyahMask]
  );

  const handleToggleBlindMode = useCallback(() => {
    const micActive = recitation.isListening || alternate.isSessionActive;
    if (reveal.blindMode) {
      reveal.toggleBlindMode(micActive);
      return;
    }
    const lockedOnActivePage =
      recitation.lockedWord !== null &&
      getPageForWord(recitation.lockedWord) === activePage;
    const anchorFrontier = lockedOnActivePage
      ? recitation.syncBlindRevealAnchor(recitation.lockedWord)
      : (() => {
          recitation.syncBlindRevealAnchor(null);
          return activeMode === 'alternate'
            ? computePageStartFrontier(
                alternate.altTarget.startPage,
                resolvePassageStartWordIndex(
                  alternate.altTarget.startPage,
                  alternate.altTarget.primaryPassage
                )
              )
            : recitation.getTargetStartFrontier();
        })();
    reveal.toggleBlindMode(micActive, anchorFrontier);
  }, [activeMode, activePage, alternate.altTarget, alternate.isSessionActive, recitation, reveal]);

  const syncIdleTargetFloor = useCallback(
    (next: {
      subMode?: ReciteSubMode;
      scope?: ReciteTargetScope;
      ayahRange?: AyahRangeSelection;
      surahId?: number;
    }) => {
      if (!reveal.blindMode || recitation.isListening || recitation.lockedWord) return;
      const mode = next.subMode ?? recitation.reciteSubMode;
      if (mode === 'free') {
        reveal.updateBlindFloor(computePageStartFrontier(activePage, 0));
        return;
      }
      const resolved = resolveReciteTarget({
        scope: next.scope ?? recitation.targetScope,
        pageData: activePageData,
        ayahRange: next.ayahRange ?? recitation.ayahRange,
        surahId: next.surahId ?? recitation.targetSurahId,
      });
      reveal.updateBlindFloor(recitation.getTargetStartFrontier(resolved));
    },
    [activePage, activePageData, recitation, reveal]
  );

  const closePanel = useCallback(() => setPanel(null), []);

  const selectPalette = useCallback((id: MushafThemeId) => {
    const normalized = normalizeThemePreference(id);
    setThemeId(normalized);
    patchUxState({ themeId: normalized });
  }, []);

  const toggleBurgundyAyahMarks = useCallback((enabled: boolean) => {
    setBurgundyAyahMarks(enabled);
    patchUxState({ burgundyAyahMarks: enabled });
  }, []);

  const handleRecordSearchQuery = useCallback((rawQuery: string) => {
    setRecentSearches(recordRecentSearch(rawQuery));
  }, []);

  const warmReveal = useMemo(() => getWarmRevealMap(destination), [destination, getWarmRevealMap]);
  const overlays = useMemo(
    () => recitation.getMergedOverlays(destination, reveal.masked || isTestLiveCanvas),
    [destination, isTestLiveCanvas, recitation, reveal.masked]
  );
  const lockedPage = recitation.lockedWord ? getPageForWord(recitation.lockedWord) : null;
  const activeListenWordPage = qari.activeWord ? getPageForWord(qari.activeWord) : null;
  const activeListenPage = qari.activeAyah?.page ?? null;
  const activeQariTurnWordPage =
    activeMode === 'alternate' && alternate.activeQariTurnWord
      ? getPageForWord(alternate.activeQariTurnWord)
      : null;

  const mergedTestErrors = useMemo(() => {
    if (!isTestLiveCanvas || !testSession.questionPages) return EMPTY_WORD_ERRORS;
    let combined: Record<string, WordErrorTone> | null = null;
    for (const p of testSession.questionPages) {
      const errs = overlays.errorsByPage[p];
      if (!errs) continue;
      if (!combined) combined = {};
      Object.assign(combined, errs);
    }
    return combined ?? EMPTY_WORD_ERRORS;
  }, [isTestLiveCanvas, overlays.errorsByPage, testSession.questionPages]);

  const mergedTestBookmarks = useMemo(() => {
    if (!isTestLiveCanvas || !testSession.questionPages) return EMPTY_BOOKMARKS;
    let combined: Record<string, true> | null = null;
    for (const p of testSession.questionPages) {
      const bms = overlays.bookmarksByPage[p];
      if (!bms) continue;
      if (!combined) combined = {};
      Object.assign(combined, bms);
    }
    return combined ?? EMPTY_BOOKMARKS;
  }, [isTestLiveCanvas, overlays.bookmarksByPage, testSession.questionPages]);

  const reflowedTestPageData = useMemo(() => {
    if (!isTestLiveCanvas || !testSession.continuousQuestionPageData || canvasSize.width <= 0) {
      return null;
    }
    return reflowContinuousQuestionPageForWidth(
      testSession.continuousQuestionPageData,
      canvasSize.width
    );
  }, [canvasSize.width, isTestLiveCanvas, testSession.continuousQuestionPageData]);

  const canHideChrome = activeMode !== 'test' && activeMode !== 'reveal';
  const effectiveChromeHidden =
    chromeHidden &&
    canHideChrome &&
    panel === null &&
    !modePickerOpen &&
    selectedAyah === null &&
    onboardingState === 'closed';
  const reducedMotion = useReducedMotion();
  const topBarAnim = useRef(new Animated.Value(effectiveChromeHidden ? 0 : 1)).current;

  useEffect(() => {
    const anim = Animated.timing(topBarAnim, {
      toValue: effectiveChromeHidden ? 0 : 1,
      duration: reducedMotion ? 0 : 180,
      easing: effectiveChromeHidden ? Easing.in(Easing.quad) : Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [effectiveChromeHidden, reducedMotion, topBarAnim]);

  const handleToggleChrome = useCallback(() => {
    if (activeMode !== 'test' && activeMode !== 'reveal') {
      setChromeHidden((prev) => !prev);
    }
  }, [activeMode]);

  const handleLongPressAyah = useCallback((surah: number, ayah: number) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const page = getPageForAyah(surah, ayah) || activePageRef.current;
    setSelectedTajweedNote(null);
    setSelectedAyah({ surah, ayah, page });
  }, []);

  const renderPage = useCallback((page: number, onPaint: (ready: boolean) => void) => {
    const pageData = getMushafPage(page);
    const pageQariTurnAyahs =
      activeMode === 'alternate' &&
      alternate.activeQariTurnAyahs &&
      alternate.activeQariTurnAyahs.some((a) => getPageForAyah(a.surah, a.ayah) === page)
        ? alternate.activeQariTurnAyahs
        : null;
    return (
      <MushafPage
        pageData={pageData}
        isCurrent={page === activePage}
        width={canvasSize.width}
        height={canvasSize.height}
        vertical={false}
        theme={theme}
        burgundyAyahMarks={burgundyAyahMarks}
        blindMode={reveal.blindMode}
        autoReveal={warmReveal.get(page) ?? reveal.autoReveal}
        activeLockedWord={lockedPage === page ? recitation.lockedWord : null}
        activeListenWord={
          activeMode === 'listen' && activeListenWordPage === page ? qari.activeWord : null
        }
        activeListenAyah={
          activeMode === 'listen' && activeListenPage === page && qari.supportsAyahTracking
            ? qari.activeAyah
            : null
        }
        activeQariTurnAyahs={pageQariTurnAyahs}
        activeQariTurnWord={
          activeQariTurnWordPage === page ? alternate.activeQariTurnWord : null
        }
        selectedAyah={
          selectedAyah && pageData.ayahKeys.includes(`${selectedAyah.surah}:${selectedAyah.ayah}`)
            ? { surah: selectedAyah.surah, ayah: selectedAyah.ayah }
            : null
        }
        searchHighlightAyah={
          searchHighlightAyah &&
          searchHighlightAyah.page === page &&
          pageData.ayahKeys.includes(`${searchHighlightAyah.surah}:${searchHighlightAyah.ayah}`)
            ? { surah: searchHighlightAyah.surah, ayah: searchHighlightAyah.ayah }
            : null
        }
        alwaysVisibleAyahKeys={
          activeMode === 'alternate' ? alternate.visibleAyahKeys : undefined
        }
        micRevealedWordCount={getEffectiveRevealedCount(page, pageData.recitableTokens.length)}
        manuallyRevealedWords={reveal.manuallyRevealedWords}
        blockedWordIds={recitation.blockedWordIds}
        wordErrors={overlays.errorsByPage[page] ?? EMPTY_WORD_ERRORS}
        bookmarkedWords={overlays.bookmarksByPage[page] ?? EMPTY_BOOKMARKS}
        onPaint={onPaint}
        onPeekWord={reveal.peekWord}
        onTapErrorWord={recitation.handleTapErrorWord}
        onDoubleTapWord={recitation.handleDoubleTapWord}
        onPressAyahMarker={handlePressAyahMarker}
        onLongPressAyah={handleLongPressAyah}
        onTapPage={canHideChrome ? handleToggleChrome : undefined}
      />
    );
  }, [
    activeListenPage, activeListenWordPage, activeMode, activePage, activeQariTurnWordPage,
    alternate.activeQariTurnAyahs, alternate.activeQariTurnWord, alternate.visibleAyahKeys,
    burgundyAyahMarks, canHideChrome, canvasSize.height, canvasSize.width,
    getEffectiveRevealedCount, handleLongPressAyah, handlePressAyahMarker, handleToggleChrome, lockedPage,
    overlays.bookmarksByPage, overlays.errorsByPage, qari.activeAyah, qari.activeWord,
    qari.supportsAyahTracking, recitation.blockedWordIds, recitation.handleDoubleTapWord,
    recitation.handleTapErrorWord, recitation.lockedWord, reveal.autoReveal,
    reveal.blindMode, reveal.manuallyRevealedWords, reveal.peekWord,
    selectedAyah, searchHighlightAyah, theme, warmReveal,
  ]);

  const hideToastExpectedWord = useMemo(() => {
    if (!recitation.activeToastMistake || !reveal.masked) return false;
    return isAnyWordHiddenInMask(getCheckerHighlightWords(recitation.activeToastMistake));
  }, [isAnyWordHiddenInMask, recitation.activeToastMistake, reveal.masked]);

  const openOnboardingEditor = useCallback(() => {
    setPanel(null);
    setOnboardingState('edit');
    void getRatilDatabase()
      .then((db) => db.getUserProfile())
      .then((profile) => setUserProfile(profile))
      .catch(() => {});
  }, []);

  const settingsProps = useMemo(
    () =>
      recitation.buildSettingsProps({
        theme,
        themeId,
        burgundyAyahMarks,
        defaultQariId: qari.qariProfile.id,
        planJuzCount: userProfile?.memorizedJuz.length,
        planRevisionPages: userProfile?.dailyRevisionGoalPages,
        onToggleBurgundyAyahMarks: toggleBurgundyAyahMarks,
        onSelectTheme: selectPalette,
        onSelectDefaultQari: qari.selectQari,
        onOpenOnboarding: openOnboardingEditor,
      }),
    [
      burgundyAyahMarks,
      openOnboardingEditor,
      qari.qariProfile.id,
      qari.selectQari,
      recitation,
      selectPalette,
      theme,
      themeId,
      toggleBurgundyAyahMarks,
      userProfile?.dailyRevisionGoalPages,
      userProfile?.memorizedJuz.length,
    ]
  );

  const pageMeta = getPageMeta(activePage);
  const noticeTop = effectiveChromeHidden ? insets.top + 12 : insets.top + 62;
  const pageBookmarksCount =
    Object.keys(overlays.bookmarksByPage[activePage] ?? EMPTY_BOOKMARKS).length +
    ayahBookmarks.filter((b) => b.pageNumber === activePage).length;

  const activeNotice = placeholderNotice
    ? { text: placeholderNotice, accent: false, onPress: clearPlaceholderNotice, icon: false }
    : alternate.statusMessage
      ? {
          text: alternate.statusMessage,
          accent: alternate.phase !== 'error',
          onPress: alternate.clearStatusMessage,
          icon: false,
        }
      : qari.playbackError
      ? { text: qari.playbackError, accent: false, onPress: qari.clearPlaybackError, icon: false }
      : recitation.tajweedReviewNotice
      ? {
          text: recitation.tajweedReviewNotice,
          accent: true,
          onPress: recitation.clearTajweedReviewNotice,
          icon: false,
        }
      : recitation.reviewNotice && !recitation.isListening
      ? { text: recitation.reviewNotice, accent: true, onPress: recitation.clearReviewNotice, icon: false }
      : pageError !== null
        ? {
            text: t('common.retryPage', { page: pageError }),
            accent: false,
            icon: true,
            onPress: () => {
              setRetry((v) => ({ page: pageError, count: (v?.count ?? 0) + 1 }));
              requestPage(pageError);
            },
          }
        : recitation.isPreparingModel
          ? {
              text: t('modeBar.preparingSpeech'),
              accent: false,
              icon: false,
            }
          : null;

  return (
    <View style={[styles.root, { backgroundColor: theme.background, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <StatusBar barStyle={theme.tokens.isDark ? 'light-content' : 'dark-content'} />

      {activeMode === 'test' ? (
        testSession.viewPhase !== 'setup' ? (
          isTestLiveCanvas ? (
            <TestQuizTopBar theme={theme} session={testSession} />
          ) : null
        ) : (
          <TopBar
            theme={theme}
            topInset={insets.top}
            activeMode={activeMode}
            activePage={activePage}
            destination={destination}
            surahName={formatSurahName(pageMeta.surahs[0] ?? 1)}
            juz={pageMeta.juz}
            hizb={pageMeta.hizb}
            hasBookmarks={pageBookmarksCount > 0}
            onRequestPage={requestPage}
            onOpenContents={() => setPanel('contents')}
            onOpenSearch={() => setPanel('search')}
            onOpenSettings={openSettingsPanel}
            onOpenMenu={() => {
              setMenuTab('dashboard');
              setPanel('menu');
            }}
          />
        )
      ) : (
        <Animated.View
          pointerEvents={effectiveChromeHidden ? 'none' : 'box-none'}
          accessibilityElementsHidden={effectiveChromeHidden}
          importantForAccessibility={effectiveChromeHidden ? 'no-hide-descendants' : 'auto'}
          style={[
            styles.topBarOverlay,
            {
              opacity: topBarAnim,
              transform: [
                {
                  translateY: reducedMotion
                    ? effectiveChromeHidden
                      ? -140
                      : 0
                    : topBarAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [-(insets.top + 80), 0],
                      }),
                },
              ],
            },
          ]}
        >
          <TopBar
            theme={theme}
            topInset={insets.top}
            activeMode={activeMode}
            activePage={activePage}
            destination={destination}
            surahName={formatSurahName(pageMeta.surahs[0] ?? 1)}
            juz={pageMeta.juz}
            hizb={pageMeta.hizb}
            hasBookmarks={pageBookmarksCount > 0}
            onRequestPage={requestPage}
            onOpenContents={() => setPanel('contents')}
            onOpenSearch={() => setPanel('search')}
            onOpenSettings={openSettingsPanel}
            onOpenMenu={() => {
              setMenuTab('dashboard');
              setPanel('menu');
            }}
          />
        </Animated.View>
      )}

      <View
        style={[
          styles.canvas,
          activeMode === 'test'
            ? { marginBottom: collapsedBarHeight }
            : { marginTop: insets.top, marginBottom: insets.bottom },
        ]}
        onLayout={({ nativeEvent: { layout: { width, height } } }) => {
          if (width > 0 && height > 0) {
            setCanvasSize((prev) => {
              if (freezeCanvasRef.current && prev.width > 0 && prev.height > 0) {
                return prev;
              }
              return prev.width === width && prev.height === height ? prev : { width, height };
            });
          }
        }}
      >
        {activeMode === 'test' && !isTestLiveCanvas ? (
          <TestScreen
            theme={theme}
            currentPage={activePage}
            session={testSession}
            onOpenHistory={() => {
              setMenuTab('heatmap');
              setPanel('menu');
            }}
            onOpenOnMushaf={(page) => {
              handleSelectMode('recite');
              recitation.setReciteSubMode('free');
              requestPage(page);
            }}
          />
        ) : (
          canvasSize.width > 0 && canvasSize.height > 0 && (
            <>
              {isTestLiveCanvas && reflowedTestPageData ? (
                <ScrollView
                  key={testSession.questionRenderKey}
                  style={{ flex: 1, backgroundColor: theme.background }}
                  contentContainerStyle={{ paddingBottom: 96 }}
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                >
                  <MushafPage
                    key={`${testSession.questionRenderKey}:${canvasSize.width}`}
                    pageData={reflowedTestPageData}
                    isCurrent
                    width={canvasSize.width}
                    height={canvasSize.height}
                    vertical
                    showPageFooter={false}
                    fontScale={TEST_MUSHAF_FONT_SCALE}
                    theme={theme}
                    burgundyAyahMarks={burgundyAyahMarks}
                    blindMode
                    autoReveal={createInitialAutoRevealState(reflowedTestPageData)}
                    activeLockedWord={recitation.lockedWord}
                    activeListenWord={
                      testSession.isPlayingAudioPrompt ? qari.activeWord : null
                    }
                    activeQariTurnAyahs={testSession.promptHighlightAyahs}
                    alwaysVisibleAyahKeys={testSession.alwaysVisibleAyahKeys}
                    alwaysVisibleUpToRef={testSession.alwaysVisibleUpToRef}
                    micRevealedWordCount={0}
                    manuallyRevealedWords={testSession.revealedWordIdsForPrompt}
                    blockedWordIds={recitation.blockedWordIds}
                    wordErrors={mergedTestErrors}
                    bookmarkedWords={mergedTestBookmarks}
                    onPaint={NOOP_PAINT}
                    onPeekWord={testSession.peekWordById}
                    onTapErrorWord={recitation.handleTapErrorWord}
                    onDoubleTapWord={recitation.handleDoubleTapWord}
                    onPressAyahMarker={NOOP_AYAH_PRESS}
                  />
                </ScrollView>
              ) : (
                <MushafPager
                  page={activePage} destination={destination} retry={retry}
                  width={canvasSize.width} height={canvasSize.height}
                  onRequestPage={requestPage} onPageChange={commitPage} onPageFailure={failPage}
                  backgroundColor={theme.background} renderPage={renderPage}
                />
              )}
              {isTestLiveCanvas && (
                <TestActiveOverlay
                  theme={theme}
                  activePage={activePage}
                  session={testSession}
                />
              )}
            </>
          )
        )}
      </View>

      <MistakeToast
        theme={theme} mistake={recitation.activeToastMistake} mutashabihatSlip={recitation.activeToastSlip}
        hideExpectedWord={hideToastExpectedWord} topOffset={noticeTop}
        onOpenMutashabihat={(slip) => recitation.setModalMutashabihatSlip(slip)}
        onDismiss={recitation.dismissToastAndClearGate}
      />

      {activeNotice && (
        <Pressable
          accessibilityRole={activeNotice.onPress ? 'button' : undefined}
          onPress={activeNotice.onPress}
          disabled={!activeNotice.onPress}
          style={[
            styles.notice,
            dirStyle,
            {
              top: noticeTop,
              backgroundColor: theme.surface,
              borderColor: activeNotice.accent ? theme.accent : theme.border,
            },
          ]}
        >
          {activeNotice.icon && <RotateCw size={16} strokeWidth={1.75} color={theme.accent} />}
          <Text
            style={[
              styles.noticeText,
              { color: activeNotice.accent ? theme.accentText : theme.textPrimary, textAlign },
            ]}
          >
            {activeNotice.text}
          </Text>
        </Pressable>
      )}

      <ModeActionBar
        theme={theme} bottomInset={insets.bottom} topInset={insets.top} hidden={effectiveChromeHidden} activeMode={activeMode}
        reciteSubMode={recitation.reciteSubMode} targetScope={recitation.targetScope}
        ayahRange={recitation.ayahRange} targetSurahId={recitation.targetSurahId}
        pageSurahs={activePageData.surahs} activeTarget={recitation.activeTarget}
        targetProgress={recitation.targetProgress} masked={reveal.masked}
        listening={recitation.isListening} preparing={recitation.isPreparingModel || recitation.startingMic}
        takrarCount={recitation.takrarCount} takrarGoal={recitation.takrarGoal}
        liveStatus={recitation.liveStatus} mistakeCount={recitation.liveConfirmedErrorCount}
        autoReveal={reveal.autoReveal}
        revealAutoNextPage={reveal.autoNextPage}
        showModeHint={showModeHint}
        subscribeAudioLevel={recitation.subscribeAudioLevel}
        listenStatus={qari.status}
        listenQari={qari.qariProfile}
        listenPlaybackSpeed={qari.playbackSpeed}
        listenRepeatPerAyah={qari.repeatPerAyah}
        listenLoopRange={qari.loopRange}
        listenEchoPauseEnabled={qari.echoPauseEnabled}
        listenScope={qari.listenScope}
        listenAyahRange={qari.listenAyahRange}
        listenTargetSurahId={qari.listenSurahId}
        listenTarget={qari.listenTarget}
        listenProgressFraction={qari.progressFraction}
        listenActiveSurahForDownload={qari.activeSurahForStats}
        listenSurahDownloadStats={qari.surahDownloadStats}
        listenWholeQuranDownloadStats={qari.wholeQuranDownloadStats}
        listenDownloadProgress={qari.downloadProgress}
        onListenTogglePlayPause={() => void qari.togglePlayPause()}
        onListenStop={qari.stopPlayback}
        onListenSkipPrev={() => void qari.skipPrev()}
        onListenSkipNext={() => void qari.skipNext()}
        onListenSelectQari={qari.selectQari}
        onListenChangeSpeed={qari.changePlaybackSpeed}
        onListenChangeRepeatPerAyah={qari.changeRepeatPerAyah}
        onListenToggleLoopRange={qari.toggleLoopRange}
        onListenToggleEchoPause={qari.toggleEchoPause}
        onListenChangeScope={qari.setListenScope}
        onListenChangeAyahRange={qari.setListenAyahRange}
        onListenChangeTargetSurah={qari.setListenSurahId}
        onListenDownloadSurah={() => void qari.downloadSurah()}
        onListenDownloadWholeQuran={() => void qari.downloadWholeQuran()}
        onListenCancelDownload={qari.cancelDownload}
        onListenDeleteDownloads={() => qari.deleteDownloads()}
        onListenRefreshStats={qari.refreshDownloadStats}
        altScope={alternate.altScope}
        altAyahRange={alternate.altAyahRange}
        altTargetSurahId={alternate.altSurahId}
        altTarget={alternate.altTarget}
        altAllowPageUnit={alternate.canSelectPageTurnUnit}
        altTurnUnit={alternate.turnUnit}
        altStarter={alternate.starter}
        altLoopPassage={alternate.loopPassage}
        altPreviewTurns={alternate.previewTurns}
        altEffectiveQari={alternate.effectiveQariProfile}
        altFellBackQari={alternate.fellBackFromUnsupportedQari}
        altPhase={alternate.phase}
        altCurrentTurn={alternate.currentTurn}
        altIsSessionActive={alternate.isSessionActive}
        altIsQariSpeaking={alternate.isQariSpeaking}
        altIsUserMicActive={alternate.isUserMicActive}
        altProgressFraction={alternate.progressFraction}
        onAltTogglePlayPause={() => void alternate.togglePlayPause()}
        onAltStop={() => void alternate.stopAlternate()}
        onAltSkipTurn={() => void alternate.skipTurn()}
        onAltCycleTurnUnit={alternate.cycleTurnUnit}
        onAltToggleStarter={alternate.toggleStarter}
        onAltChangeScope={alternate.setAltScope}
        onAltChangeAyahRange={alternate.setAltAyahRange}
        onAltChangeTargetSurah={alternate.setAltSurahId}
        onAltChangeTurnUnit={alternate.setTurnUnit}
        onAltChangeStarter={alternate.setStarter}
        onAltToggleLoopPassage={alternate.toggleLoopPassage}
        testViewPhase={testSession.viewPhase}
        testScopeLabel={testSession.scopeLabel}
        testQuestionCount={testSession.config.questionCount}
        testPromptType={testSession.config.promptType}
        testPromptCompletedWaitingNext={testSession.promptCompletedWaitingNext}
        testIsLastPrompt={
          testSession.currentPromptIndex + 1 >= testSession.prompts.length
        }
        onTestStartQuiz={() => void testSession.startQuiz()}
        onTestSkipCountdown={testSession.skipIntroCountdown}
        onTestOpenSetup={() => testSession.setSetupModalOpen(true)}
        onTestToggleMic={() => void testSession.startRecitingCurrentPrompt()}
        onTestHint={testSession.triggerHint}
        onTestNextPrompt={() => void testSession.nextPrompt()}
        onTestExitQuiz={() => void testSession.exitQuiz()}
        onTestBackToSetup={testSession.backToSetup}
        onTestOpenHistory={() => {
          setMenuTab('heatmap');
          setPanel('menu');
        }}
        onDismissModeHint={dismissModeHint} onOpenModePicker={() => setModePickerOpen(true)}
        onSelectMode={handleSelectMode} onStartRecite={() => void recitation.startListening()}
        onStopRecite={() => void recitation.stopListening()}
        onToggleBlindMode={handleToggleBlindMode}
        onChangeReciteSubMode={(subMode) => {
          recitation.setReciteSubMode(subMode);
          syncIdleTargetFloor({ subMode });
        }}
        onChangeTargetScope={(scope) => {
          recitation.setTargetScope(scope);
          syncIdleTargetFloor({ scope });
        }}
        onChangeAyahRange={(range) => {
          recitation.setAyahRange(range);
          syncIdleTargetFloor({ ayahRange: range });
        }}
        onChangeTargetSurah={(surahId) => {
          recitation.setTargetSurahId(surahId);
          syncIdleTargetFloor({ surahId });
        }}
        onChangeTakrarGoal={recitation.setTakrarGoal}
        onToggleRevealPlay={reveal.toggleRevealPlay} onStepPrevAyah={reveal.stepPrevAyah}
        onStepNextAyah={reveal.stepNextAyah} onHideAllPage={reveal.hideAllPage}
        onRevealAllPage={reveal.revealAllPage}
        onToggleRevealAutoNextPage={reveal.setAutoNextPage}
        onChangeRevealIntervalMs={reveal.setRevealIntervalMs} onPlaceholderAction={handlePlaceholderAction}
      />

      <ModePickerPopover
        visible={modePickerOpen}
        activeMode={activeMode}
        theme={theme}
        listening={recitation.isListening || recitation.startingMic}
        pronunciationFeedback={recitation.pronunciationFeedback}
        onClose={() => setModePickerOpen(false)}
        onSelectMode={handleSelectMode}
        onToggleTajweedCheck={() => {
          recitation.setPronunciationFeedback(
            recitation.pronunciationFeedback === 'off' ? 'review' : 'off'
          );
        }}
        onOpenTajweedSettings={openSettingsPanel}
      />

      <JumpSheet
        visible={panel === 'contents'}
        theme={theme}
        currentPage={activePage}
        bookmarksRevision={bookmarksRevision}
        onClose={closePanel}
        onJumpToPage={jumpFromSheet}
        onBookmarksChanged={bumpAyahBookmarks}
      />

      <AyahActionSheet
        visible={selectedAyah !== null}
        theme={theme}
        target={selectedAyah}
        tajweedNote={selectedTajweedNote}
        onPlayAyahAudio={(playTarget) => {
          setSelectedAyah(null);
          setSelectedTajweedNote(null);
          void (async () => {
            if (recitation.isListening || recitation.startingMic) {
              await stopListening();
            }
            await qari.startOneShotQueue({
              queue: [{ surah: playTarget.surah, ayah: playTarget.ayah, page: playTarget.page }],
              onComplete: () => {},
              onError: (msg) => {
                qari.setPlaybackError(msg);
              },
            });
          })();
        }}
        onClose={() => {
          setSelectedAyah(null);
          setSelectedTajweedNote(null);
        }}
        onBookmarksChanged={bumpAyahBookmarks}
        onOpenMutashabihat={(slip) => {
          setSelectedAyah(null);
          setSelectedTajweedNote(null);
          recitation.setModalMutashabihatSlip(slip);
        }}
      />

      <SearchSheet
        visible={panel === 'search'} theme={theme}
        isVoiceSearching={recitation.isVoiceSearching} isPreparingModel={recitation.isPreparingModel}
        recentSearches={recentSearches} onRecordSearch={handleRecordSearchQuery}
        onClose={closePanel} onJumpToPage={jumpFromSearch}
        onStartVoiceSearch={handleStartVoiceSearch} onStopVoiceSearch={stopVoiceSearch}
      />

      <MenuHubModal
        visible={panel === 'menu'} initialSection={menuTab} refreshSignal={recitation.heatmapRevision}
        onClose={closePanel} onDatabaseChanged={recitation.bumpHeatmapRevision} settings={settingsProps}
        onJumpToMushaf={(opts) => {
          void stopListening();
          handleSelectMode('recite');
          recitation.setReciteSubMode('free');
          if (opts.blindMode !== undefined) {
            reveal.applyBlindModeOverride(
              opts.blindMode,
              opts.blindMode ? computePageStartFrontier(opts.page, 0) : null
            );
          }
          requestPage(opts.page);
        }}
      />

      <MutashabihatModal
        visible={recitation.modalMutashabihatSlip !== null} theme={theme}
        slip={recitation.modalMutashabihatSlip} onClose={() => recitation.setModalMutashabihatSlip(null)}
        onJumpToPage={requestPage}
      />

      <OnboardingScreen
        visible={onboardingState !== 'closed'}
        theme={theme}
        isEditing={onboardingState === 'edit'}
        initialProfile={userProfile}
        onComplete={(profile) => {
          setUserProfile(profile);
          setOnboardingState('closed');
          recitation.bumpHeatmapRevision();
        }}
        onSkip={(profile) => {
          if (profile) setUserProfile(profile);
          setOnboardingState('closed');
          recitation.bumpHeatmapRevision();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  canvas: { flex: 1, minHeight: 0 },
  topBarOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 18,
  },
  notice: {
    position: 'absolute',
    alignSelf: 'center',
    maxWidth: '90%',
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  noticeText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
    flexShrink: 1,
  },
});
