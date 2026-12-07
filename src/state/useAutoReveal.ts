import { useCallback, useEffect, useRef, useState } from 'react';
import type { WordRef } from '@tilawa/core';
import {
  TOTAL_MUSHAF_PAGES,
  ayahCoordKey,
  getMushafPage,
  getPageForWord,
  matchesWordRef,
  type MushafPageData,
} from '@/data/mushafRepository';
import {
  PEEK_DURATION_MS,
  advanceRecallFrontier,
  clampWordIntervalMs,
  computePageStartFrontier,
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
} from '@/hifdh/autoRevealController';
import { clampFrontierForGate, clampMicProgressForGate } from '@/hifdh/errorGate';
import { loadUxStateSync, patchUxState } from '@/state/uxPersistence';

const EMPTY_MIC_PROGRESS: Record<number, number> = {};

export interface UseAutoRevealOptions {
  activePage: number;
  activePageData: MushafPageData;
  requestPage?: (page: number) => void;
  initialBlindFloor?: RecallFrontier | null;
  initialRevealActive?: boolean;
}

export function useAutoReveal({
  activePage,
  activePageData,
  requestPage,
  initialBlindFloor,
  initialRevealActive = false,
}: UseAutoRevealOptions) {
  const [initialSetup] = useState(() => {
    const ux = loadUxStateSync();
    const revealActive = Boolean(initialRevealActive);
    const blind = !revealActive && ux.blindMode;
    const floor = blind
      ? (initialBlindFloor !== undefined
          ? initialBlindFloor
          : computePageStartFrontier(activePage, 0))
      : null;
    return { ux, revealActive, blind, floor };
  });

  const [blindMode, setBlindMode] = useState(initialSetup.blind);
  const [micProgress, setMicProgress] = useState<Record<number, number>>(() =>
    initialSetup.floor ? { [initialSetup.floor.page]: initialSetup.floor.wordCount } : {}
  );
  const [recallFrontier, setRecallFrontier] = useState<RecallFrontier | null>(
    initialSetup.floor
  );
  const [floorFrontier, setFloorFrontier] = useState<RecallFrontier | null>(initialSetup.floor);
  const [manuallyRevealedWords, setManuallyRevealedWords] = useState<Record<string, true>>({});
  const [autoNextPage, setAutoNextPageState] = useState<boolean>(
    initialSetup.ux.revealAutoNextPage
  );
  const [autoReveal, setAutoReveal] = useState<AutoRevealState>(() => ({
    ...createInitialAutoRevealState(activePageData, {
      unit: 'word',
      wordIntervalMs: initialSetup.ux.wordIntervalMs,
      ayahIntervalMs: initialSetup.ux.ayahIntervalMs,
    }),
    active: initialSetup.revealActive,
    playing: false,
  }));

  const autoRevealRef = useRef(autoReveal);
  autoRevealRef.current = autoReveal;
  const autoNextPageRef = useRef(autoNextPage);
  autoNextPageRef.current = autoNextPage;
  const activePageRef = useRef(activePage);
  activePageRef.current = activePage;
  const activePageDataRef = useRef(activePageData);
  activePageDataRef.current = activePageData;
  const requestPageRef = useRef(requestPage);
  requestPageRef.current = requestPage;
  const autoTurnTargetRef = useRef<number | null>(null);
  const micProgressRef = useRef(micProgress);
  micProgressRef.current = micProgress;
  const recallFrontierRef = useRef(recallFrontier);
  recallFrontierRef.current = recallFrontier;
  const floorFrontierRef = useRef(floorFrontier);
  floorFrontierRef.current = floorFrontier;
  const peekTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const unmountedRef = useRef(false);

  const clearPeekTimers = useCallback(() => {
    for (const timer of peekTimersRef.current.values()) {
      clearTimeout(timer);
    }
    peekTimersRef.current.clear();
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      clearPeekTimers();
    };
  }, [clearPeekTimers]);

  // Timed Auto-Reveal ticker (100% mic-free, word-by-word).
  useEffect(() => {
    if (!autoReveal.active || !autoReveal.playing) {
      return;
    }
    const interval = autoReveal.wordIntervalMs;
    const id = setInterval(() => {
      if (autoTurnTargetRef.current !== null) {
        return;
      }
      const curr = autoRevealRef.current;
      if (!curr.active || !curr.playing) {
        return;
      }
      const pageData = activePageDataRef.current;
      const currentPage = activePageRef.current;
      const canAdvancePage = autoNextPageRef.current && currentPage < TOTAL_MUSHAF_PAGES;

      if (curr.revealedWordCount >= pageData.recitableTokens.length) {
        if (canAdvancePage) {
          const nextPage = currentPage + 1;
          autoTurnTargetRef.current = nextPage;
          setRecallFrontier((prev) =>
            advanceRecallFrontier(prev, pageData.page, pageData.recitableTokens.length)
          );
          if (requestPageRef.current) {
            requestPageRef.current(nextPage);
          } else {
            autoTurnTargetRef.current = null;
            setAutoReveal((prev) => (prev.playing ? { ...prev, playing: false } : prev));
          }
        } else {
          setAutoReveal((prev) => (prev.playing ? { ...prev, playing: false } : prev));
        }
        return;
      }

      setAutoReveal((prev) =>
        stepRevealTick(prev, pageData, { keepPlayingAtEnd: canAdvancePage })
      );
    }, interval);
    return () => clearInterval(id);
  }, [activePage, activePageData, autoReveal.active, autoReveal.playing, autoReveal.wordIntervalMs]);

  useEffect(() => {
    if (autoReveal.active && autoReveal.revealedWordCount > 0) {
      setRecallFrontier((prev) =>
        advanceRecallFrontier(prev, autoReveal.page, autoReveal.revealedWordCount)
      );
    }
  }, [autoReveal.active, autoReveal.page, autoReveal.revealedWordCount]);

  const enterRevealMode = useCallback(
    (pageData: MushafPageData) => {
      clearPeekTimers();
      autoTurnTargetRef.current = null;
      setBlindMode(false);
      patchUxState({ blindMode: false });
      setManuallyRevealedWords({});
      setMicProgress({});
      setRecallFrontier(null);
      setFloorFrontier(null);
      setAutoReveal((prev) => ({
        ...createInitialAutoRevealState(pageData, {
          unit: 'word',
          wordIntervalMs: prev.wordIntervalMs,
          ayahIntervalMs: prev.ayahIntervalMs,
        }),
        active: true,
        playing: false,
        revealedWordCount: 0,
      }));
    },
    [clearPeekTimers]
  );

  const stopAndClearReveal = useCallback(() => {
    clearPeekTimers();
    autoTurnTargetRef.current = null;
    setBlindMode(false);
    patchUxState({ blindMode: false });
    setManuallyRevealedWords({});
    setMicProgress({});
    setRecallFrontier(null);
    setFloorFrontier(null);
    setAutoReveal((prev) => ({
      ...hideEntirePage(prev),
      active: false,
      playing: false,
    }));
  }, [clearPeekTimers]);

  const pauseRevealTimer = useCallback(() => {
    autoTurnTargetRef.current = null;
    setAutoReveal((prev) => (prev.playing ? { ...prev, playing: false } : prev));
  }, []);

  const toggleRevealPlay = useCallback(() => {
    clearPeekTimers();
    autoTurnTargetRef.current = null;
    const snapshot = autoRevealRef.current;
    if (snapshot.playing) {
      setAutoReveal((prev) => (prev.playing ? { ...prev, active: true, playing: false } : prev));
      return;
    }
    if (snapshot.revealedWordCount >= activePageData.recitableTokens.length) {
      const prevTotal =
        activePageData.page > 1
          ? getMushafPage(activePageData.page - 1).recitableTokens.length
          : 0;
      setMicProgress((m) => ({ ...m, [activePageData.page]: 0 }));
      setRecallFrontier(setRecallFrontierForPage(activePageData.page, 0, prevTotal));
      setAutoReveal((prev) => ({
        ...hideEntirePage(prev),
        active: true,
        playing: true,
        page: activePageData.page,
        totalWords: activePageData.recitableTokens.length,
      }));
      return;
    }
    setAutoReveal((prev) => ({
      ...prev,
      active: true,
      playing: true,
    }));
  }, [activePageData, clearPeekTimers]);

  const stepNextAyah = useCallback(() => {
    autoTurnTargetRef.current = null;
    const next = stepRevealNextAyah(autoRevealRef.current, activePageData);
    setAutoReveal(next);
    if (next.revealedWordCount > 0) {
      setRecallFrontier((rf) =>
        advanceRecallFrontier(rf, activePageData.page, next.revealedWordCount)
      );
    }
  }, [activePageData]);

  const stepPrevAyah = useCallback(() => {
    autoTurnTargetRef.current = null;
    const prevTotal =
      activePageData.page > 1
        ? getMushafPage(activePageData.page - 1).recitableTokens.length
        : 0;
    const next = stepHidePreviousAyah(autoRevealRef.current, activePageData);
    setAutoReveal(next);
    setMicProgress((mp) => ({ ...mp, [activePageData.page]: next.revealedWordCount }));
    setRecallFrontier(
      setRecallFrontierForPage(activePageData.page, next.revealedWordCount, prevTotal)
    );
  }, [activePageData]);

  const revealAllPage = useCallback(() => {
    autoTurnTargetRef.current = null;
    const next = revealEntirePage(autoRevealRef.current, activePageData);
    setAutoReveal(next);
    setRecallFrontier((rf) =>
      advanceRecallFrontier(rf, activePageData.page, next.revealedWordCount)
    );
  }, [activePageData]);

  const hideAllPage = useCallback(() => {
    const prevTotal =
      activePage > 1 ? getMushafPage(activePage - 1).recitableTokens.length : 0;
    clearPeekTimers();
    autoTurnTargetRef.current = null;
    setAutoReveal((prev) => ({
      ...hideEntirePage(prev),
      active: prev.active,
      playing: false,
    }));
    setManuallyRevealedWords({});
    setMicProgress((prev) => ({ ...prev, [activePage]: 0 }));
    setRecallFrontier(setRecallFrontierForPage(activePage, 0, prevTotal));
  }, [activePage, clearPeekTimers]);

  const setAutoNextPage = useCallback((enabled: boolean) => {
    setAutoNextPageState(enabled);
    autoNextPageRef.current = enabled;
    if (!enabled) {
      autoTurnTargetRef.current = null;
    }
    patchUxState({ revealAutoNextPage: enabled });
  }, []);

  const setRevealIntervalMs = useCallback((ms: number) => {
    const clamped = clampWordIntervalMs(ms);
    setAutoReveal((prev) => ({ ...prev, unit: 'word', wordIntervalMs: clamped }));
    patchUxState({ wordIntervalMs: clamped });
  }, []);

  const cycleRevealPace = useCallback(() => {
    const curr = autoRevealRef.current;
    const presets = [600, 1000, 1400, 2000];
    const idx = presets.findIndex((p) => p > curr.wordIntervalMs + 50);
    const nextMs = clampWordIntervalMs(presets[idx >= 0 ? idx : 0]!);
    setAutoReveal((prev) => ({ ...prev, unit: 'word', wordIntervalMs: nextMs }));
    patchUxState({ wordIntervalMs: nextMs });
  }, []);

  const toggleBlindMode = useCallback(
    (isMicActive: boolean, anchorFrontier?: RecallFrontier | null) => {
      clearPeekTimers();
      const nextBlind = !blindMode;
      setBlindMode(nextBlind);
      patchUxState({ blindMode: nextBlind });
      setAutoReveal((prev) => ({ ...hideEntirePage(prev), active: false, playing: false }));
      setManuallyRevealedWords({});
      if (!nextBlind) {
        setFloorFrontier(null);
        if (!isMicActive) {
          setMicProgress({});
          setRecallFrontier(null);
        }
        return;
      }
      const nextFloor = anchorFrontier ?? null;
      setFloorFrontier(nextFloor);
      setMicProgress(nextFloor ? { [nextFloor.page]: nextFloor.wordCount } : {});
      setRecallFrontier(nextFloor);
    },
    [blindMode, clearPeekTimers]
  );

  const updateBlindFloor = useCallback((anchorFrontier: RecallFrontier | null) => {
    setFloorFrontier(anchorFrontier);
    setManuallyRevealedWords({});
    setMicProgress(anchorFrontier ? { [anchorFrontier.page]: anchorFrontier.wordCount } : {});
    setRecallFrontier(anchorFrontier);
  }, []);

  const applyBlindModeOverride = useCallback(
    (enabled: boolean, floor?: RecallFrontier | null) => {
      clearPeekTimers();
      setBlindMode(enabled);
      patchUxState({ blindMode: enabled });
      setAutoReveal((prev) => ({ ...hideEntirePage(prev), active: false, playing: false }));
      setManuallyRevealedWords({});
      const nextFloor = enabled ? (floor ?? null) : null;
      setFloorFrontier(nextFloor);
      setMicProgress(nextFloor ? { [nextFloor.page]: nextFloor.wordCount } : {});
      setRecallFrontier(nextFloor);
    },
    [clearPeekTimers]
  );

  const peekWord = useCallback((wordId: string) => {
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

  const revealManualWord = useCallback((wordId: string) => {
    const existingPeek = peekTimersRef.current.get(wordId);
    if (existingPeek) {
      clearTimeout(existingPeek);
      peekTimersRef.current.delete(wordId);
    }
    setManuallyRevealedWords((prev) => (prev[wordId] ? prev : { ...prev, [wordId]: true }));
  }, []);

  const resetProgressForSessionStart = useCallback(
    (initialFloor?: RecallFrontier | null) => {
      clearPeekTimers();
      const effectiveFloor =
        initialFloor !== undefined ? initialFloor : floorFrontierRef.current;
      if (initialFloor !== undefined) {
        setFloorFrontier(effectiveFloor);
      }
      setMicProgress(
        effectiveFloor ? { [effectiveFloor.page]: effectiveFloor.wordCount } : {}
      );
      setRecallFrontier(effectiveFloor ?? null);
      setManuallyRevealedWords({});
      setAutoReveal((prev) => ({
        ...prev,
        peekingWordIds: {},
        revealedWordCount: prev.active ? 0 : prev.revealedWordCount,
      }));
    },
    [clearPeekTimers]
  );

  const advanceMicReveal = useCallback((page: number, count: number) => {
    if (count <= 0) return;
    setMicProgress((prev) => ((prev[page] ?? 0) >= count ? prev : { ...prev, [page]: count }));
    setRecallFrontier((prev) => advanceRecallFrontier(prev, page, count));
  }, []);

  const clampMicReveal = useCallback((page: number, count: number) => {
    setMicProgress((prev) => clampMicProgressForGate(prev, page, count));
    setRecallFrontier((prev) => clampFrontierForGate(prev, page, count));
    setManuallyRevealedWords((prev) => {
      const ids = Object.keys(prev);
      if (ids.length === 0) return prev;
      const allowedOnGatePage = new Set(
        getMushafPage(page)
          .recitableTokens.slice(0, Math.max(0, count))
          .map((tok) => tok.id)
      );
      const next: Record<string, true> = {};
      let changed = false;
      for (const id of ids) {
        const parts = id.split(':');
        const surah = Number(parts[0]);
        const ayah = Number(parts[1]);
        const word = Number(parts[2]);
        if (Number.isInteger(surah) && Number.isInteger(ayah) && Number.isInteger(word)) {
          const wordPage = getPageForWord({ surah, ayah, word });
          if (wordPage > page || (wordPage === page && !allowedOnGatePage.has(id))) {
            changed = true;
            continue;
          }
        }
        next[id] = true;
      }
      return changed ? next : prev;
    });
  }, []);

  const toggleAyahMask = useCallback(
    (surah: number, ayah: number, pageData: MushafPageData) => {
      if (!blindMode && !autoReveal.active) return;
      const ayahKey = `${surah}:${ayah}`;
      const bound = pageData.ayahWordBounds.find((b) => b.ayahKey === ayahKey);
      if (!bound) return;

      const baseMic = getEffectiveMicRevealedCount({
        page: pageData.page,
        pageTotalWords: pageData.recitableTokens.length,
        frontier: recallFrontierRef.current,
        micProgress: micProgressRef.current,
      });
      const floorMic =
        blindMode && floorFrontierRef.current
          ? getEffectiveMicRevealedCount({
              page: pageData.page,
              pageTotalWords: pageData.recitableTokens.length,
              frontier: floorFrontierRef.current,
              micProgress: EMPTY_MIC_PROGRESS,
            })
          : 0;
      const currentMic = Math.max(baseMic, floorMic);
      const ayahTokens = pageData.recitableTokens.slice(bound.startWordIdx, bound.endWordIdx + 1);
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
      const prevPageTotal =
        pageData.page > 1 ? getMushafPage(pageData.page - 1).recitableTokens.length : 0;

      setAutoReveal((prev) => ({
        ...prev,
        playing: false,
        ayahOverrides: {},
        peekingWordIds: {},
        revealedWordCount: targetCount,
      }));
      setMicProgress((prev) => ({ ...prev, [pageData.page]: targetCount }));
      setRecallFrontier(setRecallFrontierForPage(pageData.page, targetCount, prevPageTotal));
    },
    [autoReveal, blindMode]
  );

  const onPageCommitted = useCallback((targetData: MushafPageData) => {
    clearPeekTimers();
    const isAutoTurnLanding = autoTurnTargetRef.current === targetData.page;
    autoTurnTargetRef.current = null;
    const baseCount = getEffectiveMicRevealedCount({
      page: targetData.page,
      pageTotalWords: targetData.recitableTokens.length,
      frontier: recallFrontierRef.current,
      micProgress: micProgressRef.current,
    });
    const floorCount = floorFrontierRef.current
      ? getEffectiveMicRevealedCount({
          page: targetData.page,
          pageTotalWords: targetData.recitableTokens.length,
          frontier: floorFrontierRef.current,
          micProgress: EMPTY_MIC_PROGRESS,
        })
      : 0;
    const frontierCount = Math.max(baseCount, floorCount);
    setAutoReveal((previous) => {
      const continuePlaying =
        isAutoTurnLanding && previous.playing && previous.active && autoNextPageRef.current;
      return {
        ...createInitialAutoRevealState(targetData, {
          unit: 'word',
          wordIntervalMs: previous.wordIntervalMs,
          ayahIntervalMs: previous.ayahIntervalMs,
        }),
        active: previous.active,
        playing: continuePlaying,
        revealedWordCount:
          continuePlaying && targetData.recitableTokens.length > 0 ? 1 : frontierCount,
      };
    });
  }, [clearPeekTimers]);

  const getEffectiveRevealedCount = useCallback(
    (page: number, pageTotalWords: number) => {
      const base = getEffectiveMicRevealedCount({
        page,
        pageTotalWords,
        frontier: recallFrontier,
        micProgress,
      });
      if (!blindMode || !floorFrontier) return base;
      const floorCount = getEffectiveMicRevealedCount({
        page,
        pageTotalWords,
        frontier: floorFrontier,
        micProgress: EMPTY_MIC_PROGRESS,
      });
      return Math.max(base, floorCount);
    },
    [blindMode, floorFrontier, micProgress, recallFrontier]
  );

  const getWarmRevealMap = useCallback(
    (destination: number | null) => {
      const states = new Map<number, AutoRevealState>();
      for (const page of [activePage - 1, activePage + 1, destination]) {
        if (page === null || page < 1 || page > TOTAL_MUSHAF_PAGES) continue;
        states.set(page, {
          ...createInitialAutoRevealState(getMushafPage(page)),
          active: autoReveal.active,
        });
      }
      return states;
    },
    [activePage, autoReveal.active]
  );

  const isAnyWordHiddenInMask = useCallback(
    (words: readonly WordRef[]) => {
      if (!blindMode && !autoReveal.active) return false;
      return words.some((w) => {
        const p = getPageForWord(w);
        const pageData = getMushafPage(p);
        const tok = pageData.recitableTokens.find((t) => matchesWordRef(t, w));
        if (!tok) return true;
        const effectiveMic = getEffectiveRevealedCount(p, pageData.recitableTokens.length);
        const revealState =
          p === activePage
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
    },
    [activePage, autoReveal, blindMode, getEffectiveRevealedCount, manuallyRevealedWords]
  );

  return {
    blindMode,
    autoReveal,
    autoNextPage,
    masked: blindMode || autoReveal.active,
    micProgress,
    recallFrontier,
    manuallyRevealedWords,
    getEffectiveRevealedCount,
    getWarmRevealMap,
    isAnyWordHiddenInMask,
    enterRevealMode,
    stopAndClearReveal,
    pauseRevealTimer,
    toggleRevealPlay,
    stepNextAyah,
    stepPrevAyah,
    revealAllPage,
    hideAllPage,
    setAutoNextPage,
    setRevealIntervalMs,
    cycleRevealPace,
    toggleBlindMode,
    updateBlindFloor,
    applyBlindModeOverride,
    peekWord,
    revealManualWord,
    resetProgressForSessionStart,
    advanceMicReveal,
    clampMicReveal,
    toggleAyahMask,
    onPageCommitted,
  };
}
