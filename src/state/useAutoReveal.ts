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
import { clampFrontierForGate, clampMicProgressForGate } from '@/hifdh/errorGate';

export interface UseAutoRevealOptions {
  activePage: number;
  activePageData: MushafPageData;
}

export function useAutoReveal({ activePage, activePageData }: UseAutoRevealOptions) {
  const [blindMode, setBlindMode] = useState(false);
  const [micProgress, setMicProgress] = useState<Record<number, number>>({});
  const [recallFrontier, setRecallFrontier] = useState<RecallFrontier | null>(null);
  const [manuallyRevealedWords, setManuallyRevealedWords] = useState<Record<string, true>>({});
  const [autoReveal, setAutoReveal] = useState<AutoRevealState>(() =>
    createInitialAutoRevealState(getMushafPage(1))
  );

  const autoRevealRef = useRef(autoReveal);
  autoRevealRef.current = autoReveal;
  const micProgressRef = useRef(micProgress);
  micProgressRef.current = micProgress;
  const recallFrontierRef = useRef(recallFrontier);
  recallFrontierRef.current = recallFrontier;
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

  // Timed Auto-Reveal ticker (100% mic-free).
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

  const enterRevealMode = useCallback(
    (pageData: MushafPageData) => {
      clearPeekTimers();
      setBlindMode(false);
      setManuallyRevealedWords({});
      setMicProgress({});
      setRecallFrontier(null);
      setAutoReveal((prev) => ({
        ...createInitialAutoRevealState(pageData, {
          unit: prev.unit,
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
    setBlindMode(false);
    setManuallyRevealedWords({});
    setMicProgress({});
    setRecallFrontier(null);
    setAutoReveal((prev) => ({
      ...hideEntirePage(prev),
      active: false,
      playing: false,
    }));
  }, [clearPeekTimers]);

  const pauseRevealTimer = useCallback(() => {
    setAutoReveal((prev) => (prev.playing ? { ...prev, playing: false } : prev));
  }, []);

  const toggleRevealPlay = useCallback(() => {
    clearPeekTimers();
    const prev = autoRevealRef.current;
    if (!prev.playing && prev.revealedWordCount >= activePageData.recitableTokens.length) {
      const prevTotal =
        activePageData.page > 1
          ? getMushafPage(activePageData.page - 1).recitableTokens.length
          : 0;
      setMicProgress((m) => ({ ...m, [activePageData.page]: 0 }));
      setRecallFrontier(setRecallFrontierForPage(activePageData.page, 0, prevTotal));
      setAutoReveal({
        ...hideEntirePage(prev),
        active: true,
        playing: true,
        page: activePageData.page,
        totalWords: activePageData.recitableTokens.length,
      });
      return;
    }
    setAutoReveal({
      ...prev,
      active: true,
      playing: !prev.playing,
    });
  }, [activePageData, clearPeekTimers]);

  const stepNextAyah = useCallback(() => {
    const next = stepRevealNextAyah(autoRevealRef.current, activePageData);
    setAutoReveal(next);
    if (next.revealedWordCount > 0) {
      setRecallFrontier((rf) =>
        advanceRecallFrontier(rf, activePageData.page, next.revealedWordCount)
      );
    }
  }, [activePageData]);

  const stepPrevAyah = useCallback(() => {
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
    setAutoReveal((prev) => ({
      ...hideEntirePage(prev),
      active: prev.active,
      playing: false,
    }));
    setManuallyRevealedWords({});
    setMicProgress((prev) => ({ ...prev, [activePage]: 0 }));
    setRecallFrontier(setRecallFrontierForPage(activePage, 0, prevTotal));
  }, [activePage, clearPeekTimers]);

  const setRevealUnit = useCallback((unit: RevealUnit) => {
    setAutoReveal((prev) => ({ ...prev, unit }));
  }, []);

  const setRevealIntervalMs = useCallback((ms: number) => {
    setAutoReveal((prev) =>
      prev.unit === 'word'
        ? { ...prev, wordIntervalMs: clampWordIntervalMs(ms) }
        : { ...prev, ayahIntervalMs: clampAyahIntervalMs(ms) }
    );
  }, []);

  const cycleRevealPace = useCallback(() => {
    setAutoReveal((prev) => {
      const presets =
        prev.unit === 'word' ? [600, 1000, 1400, 2000] : [2500, 4500, 7000, 10000];
      const current = prev.unit === 'word' ? prev.wordIntervalMs : prev.ayahIntervalMs;
      const idx = presets.findIndex((p) => p > current + 50);
      const nextMs = presets[idx >= 0 ? idx : 0]!;
      return prev.unit === 'word'
        ? { ...prev, wordIntervalMs: clampWordIntervalMs(nextMs) }
        : { ...prev, ayahIntervalMs: clampAyahIntervalMs(nextMs) };
    });
  }, []);

  const toggleBlindMode = useCallback(
    (isMicActive: boolean) => {
      clearPeekTimers();
      const nextBlind = !blindMode;
      setBlindMode(nextBlind);
      setAutoReveal((prev) => ({ ...hideEntirePage(prev), active: false, playing: false }));
      setManuallyRevealedWords({});
      if (!nextBlind || !isMicActive) {
        setMicProgress({});
        setRecallFrontier(null);
      }
    },
    [blindMode, clearPeekTimers]
  );

  const applyBlindModeOverride = useCallback(
    (enabled: boolean) => {
      clearPeekTimers();
      setBlindMode(enabled);
      setAutoReveal((prev) => ({ ...hideEntirePage(prev), active: false, playing: false }));
      setManuallyRevealedWords({});
      setMicProgress({});
      setRecallFrontier(null);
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

  const resetProgressForSessionStart = useCallback(() => {
    clearPeekTimers();
    setMicProgress({});
    setRecallFrontier(null);
    setManuallyRevealedWords({});
    setAutoReveal((prev) => ({
      ...prev,
      peekingWordIds: {},
      revealedWordCount: prev.active ? 0 : prev.revealedWordCount,
    }));
  }, [clearPeekTimers]);

  const advanceMicReveal = useCallback((page: number, count: number) => {
    if (count <= 0) return;
    setMicProgress((prev) => ((prev[page] ?? 0) >= count ? prev : { ...prev, [page]: count }));
    setRecallFrontier((prev) => advanceRecallFrontier(prev, page, count));
  }, []);

  const clampMicReveal = useCallback((page: number, count: number) => {
    setMicProgress((prev) => clampMicProgressForGate(prev, page, count));
    setRecallFrontier((prev) => clampFrontierForGate(prev, page, count));
  }, []);

  const toggleAyahMask = useCallback(
    (surah: number, ayah: number, pageData: MushafPageData) => {
      if (!blindMode && !autoReveal.active) return;
      const ayahKey = `${surah}:${ayah}`;
      const bound = pageData.ayahWordBounds.find((b) => b.ayahKey === ayahKey);
      if (!bound) return;

      const currentMic = getEffectiveMicRevealedCount({
        page: pageData.page,
        pageTotalWords: pageData.recitableTokens.length,
        frontier: recallFrontierRef.current,
        micProgress: micProgressRef.current,
      });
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
    const frontierCount = getEffectiveMicRevealedCount({
      page: targetData.page,
      pageTotalWords: targetData.recitableTokens.length,
      frontier: recallFrontierRef.current,
      micProgress: micProgressRef.current,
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
  }, [clearPeekTimers]);

  const getEffectiveRevealedCount = useCallback(
    (page: number, pageTotalWords: number) =>
      getEffectiveMicRevealedCount({
        page,
        pageTotalWords,
        frontier: recallFrontier,
        micProgress,
      }),
    [micProgress, recallFrontier]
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
    setRevealUnit,
    setRevealIntervalMs,
    cycleRevealPace,
    toggleBlindMode,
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
