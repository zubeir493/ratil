import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createAudioPlayer,
  setAudioModeAsync,
  setIsAudioActiveAsync,
  type AudioPlayer,
  type AudioStatus,
} from 'expo-audio';
import type { WordRef } from '@tilawa/core';
import {
  QariAudioCache,
  buildAyahPlaybackQueue,
  getQariById,
  isSurahSupportedByQari,
  resolveWordForProgress,
  type NormalizedWordSegment,
  type QariDownloadProgress,
  type QariProfile,
  type QueuedAyah,
  type SurahDownloadStats,
  type WholeQuranDownloadStats,
} from '@/audio/qariAudio';
import {
  CONTINUOUS_TAIL_FADE_MS,
  collectUpcomingQueueTargets,
  computeContinuousHandoffDelayMs,
  computeEchoPauseDurationMs,
  computeNextPlaybackStep,
  type AyahRepeatOption,
  type PlaybackSpeedOption,
} from '@/audio/qariPlaybackEngine';
import { getPageForWord, getSurahMeta, type MushafPageData } from '@/data/mushafRepository';
import {
  defaultAyahRangeForPage,
  isPageWithinTarget,
  normalizeAyahRange,
  resolveReciteTarget,
  type AyahRangeSelection,
  type ReciteTargetScope,
  type ResolvedReciteTarget,
} from '@/hifdh/reciteTarget';
import {
  loadUxStateSync,
  patchUxState,
  resolveRestoredPassageSelection,
} from '@/state/uxPersistence';

export type QariPlaybackStatus =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'echo_pause'
  | 'error';

export interface OneShotQueueOptions {
  queue: QueuedAyah[];
  reciterId?: string;
  speed?: PlaybackSpeedOption;
  /** Keep audio session foreground-compatible for fast turn-by-turn PlayAndRecord handoffs. */
  forTurnHandoff?: boolean;
  onWordChange?: (word: WordRef | null) => void;
  onAyahChange?: (ayah: QueuedAyah) => void;
  onPlayingStarted?: () => void;
  onComplete: () => void;
  onError: (message: string) => void;
}

export interface UseQariPlayerOptions {
  activePage: number;
  activePageRef: React.MutableRefObject<number>;
  activePageData: MushafPageData;
  requestPage: (page: number) => void;
  onWillStartPlayback?: () => void;
}

export function useQariPlayer({
  activePage,
  activePageRef,
  activePageData,
  requestPage,
  onWillStartPlayback,
}: UseQariPlayerOptions) {
  const [initialUx] = useState(() => loadUxStateSync());
  const [initialListenSelection] = useState(() =>
    resolveRestoredPassageSelection(
      activePage,
      initialUx.listenAyahRange,
      initialUx.listenSurahId
    )
  );
  const [qariId, setQariIdState] = useState<string>(initialUx.reciterId);
  const [playbackSpeed, setPlaybackSpeedState] = useState<PlaybackSpeedOption>(
    initialUx.playbackSpeed
  );
  const [repeatPerAyah, setRepeatPerAyahState] = useState<AyahRepeatOption>(
    initialUx.repeatCount
  );
  const [loopRange, setLoopRangeState] = useState(initialUx.listenLoopRange);
  const [echoPauseEnabled, setEchoPauseEnabledState] = useState(initialUx.echoPause);

  const [listenScope, setListenScopeState] = useState<ReciteTargetScope>(
    initialUx.listenScope
  );
  const [listenAyahRange, setListenAyahRangeState] = useState<AyahRangeSelection>(
    initialListenSelection.ayahRange
  );
  const [listenSurahId, setListenSurahIdState] = useState<number>(
    initialListenSelection.surahId
  );

  const [status, setStatus] = useState<QariPlaybackStatus>('idle');
  const [activeAyah, setActiveAyah] = useState<QueuedAyah | null>(null);
  const [activeWord, setActiveWord] = useState<WordRef | null>(null);
  const [ayahRepetition, setAyahRepetition] = useState(1);
  const [queueIndex, setQueueIndex] = useState(0);
  const [queueLength, setQueueLength] = useState(0);
  const [echoRemainingMs, setEchoRemainingMs] = useState(0);
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  const cacheRef = useRef<QariAudioCache | null>(null);
  if (!cacheRef.current) cacheRef.current = new QariAudioCache();

  const [downloadProgress, setDownloadProgress] = useState<QariDownloadProgress | null>(null);
  const downloadAbortRef = useRef<AbortController | null>(null);

  const qariProfile: QariProfile = useMemo(() => getQariById(qariId), [qariId]);
  const listenTarget: ResolvedReciteTarget = useMemo(
    () =>
      resolveReciteTarget({
        scope: listenScope,
        pageData: activePageData,
        ayahRange: listenAyahRange,
        surahId: listenSurahId,
      }),
    [activePageData, listenAyahRange, listenScope, listenSurahId]
  );

  const activeSurahForStats = listenTarget.segments[0]?.surah ?? listenSurahId;

  const [surahDownloadStats, setSurahDownloadStats] = useState<SurahDownloadStats>(() => ({
    surah: activeSurahForStats,
    cachedTracks: 0,
    totalTracks: 0,
    isComplete: false,
    bytes: 0,
    supported: true,
  }));

  const [wholeQuranDownloadStats, setWholeQuranDownloadStats] = useState<WholeQuranDownloadStats>(
    () => ({
      cachedSurahs: 0,
      totalSurahs: 114,
      cachedTracks: 0,
      totalTracks: 6236,
      isComplete: false,
      bytes: 0,
    })
  );

  const refreshDownloadStats = useCallback(() => {
    const cache = cacheRef.current;
    if (!cache) return;
    setSurahDownloadStats(cache.getSurahDownloadStats(qariIdRef.current, activeSurahForStats));
    setWholeQuranDownloadStats(cache.getWholeQuranDownloadStats(qariIdRef.current));
  }, [activeSurahForStats]);

  const setListenScope = useCallback((next: ReciteTargetScope) => {
    setListenScopeState(next);
    patchUxState({ listenScope: next });
  }, []);

  const setListenSurahId = useCallback((next: number) => {
    setListenSurahIdState(next);
    patchUxState({ listenSurahId: next });
  }, []);

  const setListenAyahRange = useCallback((next: AyahRangeSelection) => {
    const normalized = normalizeAyahRange(next);
    setListenAyahRangeState(normalized);
    patchUxState({ listenAyahRange: normalized });
  }, []);

  // Keep page/range aligned when user turns pages while Listen is idle
  const prevSyncedPageRef = useRef(activePage);
  useEffect(() => {
    if (status !== 'idle') return;
    if (prevSyncedPageRef.current === activePage) return;
    prevSyncedPageRef.current = activePage;
    if (!activePageData.surahs.includes(listenSurahId)) {
      const nextSurah = activePageData.primaryPassage?.surah ?? activePageData.surahs[0] ?? 1;
      setListenSurahIdState(nextSurah);
      patchUxState({ listenSurahId: nextSurah });
    }
    if (!isPageWithinTarget(activePage, [listenAyahRange])) {
      const nextRange = defaultAyahRangeForPage(activePageData);
      setListenAyahRangeState(nextRange);
      patchUxState({ listenAyahRange: nextRange });
    }
  }, [activePage, activePageData, listenAyahRange, listenSurahId, status]);

  const decksRef = useRef<
    [
      { player: AudioPlayer; sub: { remove: () => void }; loadedUri: string | null },
      { player: AudioPlayer; sub: { remove: () => void }; loadedUri: string | null },
    ] | null
  >(null);
  const activeDeckIndexRef = useRef<0 | 1>(0);
  const unmountedRef = useRef(false);
  const generationRef = useRef(0);
  const preloadGenerationRef = useRef(0);
  const queueRef = useRef<QueuedAyah[]>([]);
  const queueIndexRef = useRef(0);
  const ayahRepRef = useRef(1);
  const activePlayTokenRef = useRef<string | null>(null);
  const handledFinishTokenRef = useRef<string | null>(null);
  const handoffScheduledTokenRef = useRef<string | null>(null);
  const handoffTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tailFadeTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const tailCooldownUntilRef = useRef<[number, number]>([0, 0]);
  const lastTrackDurationRef = useRef<number>(2.5);
  const echoIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const activeWordRef = useRef<WordRef | null>(null);
  const activeModeKindRef = useRef<'ayah-file' | 'chapter-timed' | 'chapter-untimed'>('ayah-file');
  const activeWordSegmentsRef = useRef<NormalizedWordSegment[] | undefined>(undefined);
  const activeReciterIdRef = useRef<string>(qariId);
  const preloadedNextRef = useRef<{
    deckIndex: 0 | 1;
    reciterId: string;
    queueIndex: number;
    rep: number;
    uri: string;
    wordSegments?: NormalizedWordSegment[];
    ready: boolean;
  } | null>(null);
  const chapterTimingRef = useRef<{
    surah: number;
    ayah: number;
    startMs: number;
    endMs: number;
    awaitingSeekSettled: boolean;
  } | null>(null);
  const hasObservedPlayingRef = useRef(false);
  const trackStartedAtRef = useRef(0);
  const consecutivePausedCountRef = useRef(0);
  const audioSessionModeRef = useRef<'background' | 'foreground' | 'recording' | null>(null);
  const playerKeepAliveRef = useRef<boolean>(true);
  const oneShotOptionsRef = useRef<OneShotQueueOptions | null>(null);
  const oneShotSpeedRef = useRef<PlaybackSpeedOption | null>(null);

  const qariIdRef = useRef(qariId);
  qariIdRef.current = qariId;
  const speedRef = useRef(playbackSpeed);
  speedRef.current = playbackSpeed;
  const repeatRef = useRef(repeatPerAyah);
  repeatRef.current = repeatPerAyah;
  const loopRangeRef = useRef(loopRange);
  loopRangeRef.current = loopRange;
  const echoEnabledRef = useRef(echoPauseEnabled);
  echoEnabledRef.current = echoPauseEnabled;
  const statusRef = useRef(status);
  statusRef.current = status;
  const updateStatus = useCallback((next: QariPlaybackStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);
  const listenTargetRef = useRef(listenTarget);
  listenTargetRef.current = listenTarget;

  const clearHandoffAndFadeTimers = useCallback(() => {
    if (handoffTimerRef.current) {
      clearTimeout(handoffTimerRef.current);
      handoffTimerRef.current = null;
    }
    handoffScheduledTokenRef.current = null;
    for (const timer of tailFadeTimersRef.current) {
      clearTimeout(timer);
    }
    tailFadeTimersRef.current.clear();
    tailCooldownUntilRef.current = [0, 0];
    if (decksRef.current) {
      for (let i = 0; i < 2; i++) {
        const slot = decksRef.current[i as 0 | 1];
        if (i !== activeDeckIndexRef.current) {
          try {
            slot.player.pause();
            slot.player.volume = 1;
          } catch {
            // Ignore cleanup
          }
        } else {
          try {
            slot.player.volume = 1;
          } catch {
            // Ignore cleanup
          }
        }
      }
    }
  }, []);

  const scheduleOutgoingFadeOut = useCallback((outgoingDeckIdx: 0 | 1) => {
    const decks = decksRef.current;
    if (!decks) return;
    const slot = decks[outgoingDeckIdx];
    const player = slot.player;
    const steps = [0.7, 0.35, 0.12];
    const stepMs = Math.max(20, Math.round(CONTINUOUS_TAIL_FADE_MS / (steps.length + 1)));
    tailCooldownUntilRef.current[outgoingDeckIdx] = Date.now() + CONTINUOUS_TAIL_FADE_MS + 25;

    steps.forEach((vol, i) => {
      const t = setTimeout(() => {
        tailFadeTimersRef.current.delete(t);
        if (unmountedRef.current || activeDeckIndexRef.current === outgoingDeckIdx) return;
        try {
          if (player.playing) {
            player.volume = vol;
          }
        } catch {
          // Ignore fade step failure
        }
      }, stepMs * (i + 1));
      tailFadeTimersRef.current.add(t);
    });

    const stopTimer = setTimeout(() => {
      tailFadeTimersRef.current.delete(stopTimer);
      if (unmountedRef.current || activeDeckIndexRef.current === outgoingDeckIdx) return;
      try {
        player.pause();
        player.volume = 1;
      } catch {
        // Ignore pause/reset failure
      }
    }, CONTINUOUS_TAIL_FADE_MS);
    tailFadeTimersRef.current.add(stopTimer);
  }, []);

  const commitActiveWord = useCallback(
    (next: WordRef | null) => {
      const prev = activeWordRef.current;
      if (
        prev?.surah === next?.surah &&
        prev?.ayah === next?.ayah &&
        prev?.word === next?.word
      ) {
        return;
      }
      activeWordRef.current = next;
      setActiveWord(next);
      oneShotOptionsRef.current?.onWordChange?.(next);
      if (next) {
        const wordPage = getPageForWord(next);
        if (wordPage !== activePageRef.current) {
          requestPage(wordPage);
        }
      }
    },
    [activePageRef, requestPage]
  );

  const clearEchoTimer = useCallback(() => {
    if (echoIntervalRef.current) {
      clearInterval(echoIntervalRef.current);
      echoIntervalRef.current = null;
    }
    setEchoRemainingMs(0);
  }, []);

  const disposePlayer = useCallback(() => {
    clearHandoffAndFadeTimers();
    preloadGenerationRef.current += 1;
    preloadedNextRef.current = null;
    const decks = decksRef.current;
    decksRef.current = null;
    activeDeckIndexRef.current = 0;
    if (!decks) return;
    for (const slot of decks) {
      slot.sub.remove();
      slot.loadedUri = null;
      try {
        slot.player.pause();
        slot.player.clearLockScreenControls?.();
        slot.player.setActiveForLockScreen?.(false);
        slot.player.replace(null);
        slot.player.remove();
      } catch {
        // Ignore cleanup errors on disposal
      }
    }
  }, [clearHandoffAndFadeTimers]);

  const stopPlayback = useCallback(() => {
    generationRef.current += 1;
    preloadGenerationRef.current += 1;
    clearEchoTimer();
    clearHandoffAndFadeTimers();
    preloadedNextRef.current = null;
    oneShotOptionsRef.current = null;
    oneShotSpeedRef.current = null;
    activePlayTokenRef.current = null;
    handledFinishTokenRef.current = null;
    activeWordSegmentsRef.current = undefined;
    chapterTimingRef.current = null;
    hasObservedPlayingRef.current = false;
    consecutivePausedCountRef.current = 0;
    audioSessionModeRef.current = null;
    commitActiveWord(null);
    if (decksRef.current) {
      for (const slot of decksRef.current) {
        slot.loadedUri = null;
        try {
          slot.player.pause();
          slot.player.volume = 1;
          slot.player.clearLockScreenControls?.();
          slot.player.setActiveForLockScreen?.(false);
        } catch {
          // Ignore cleanup errors on disposal
        }
      }
    }
    updateStatus('idle');
    setActiveAyah(null);
    setAyahRepetition(1);
    setQueueIndex(0);
    setQueueLength(0);
    setPlaybackError(null);
    void setIsAudioActiveAsync(false).catch(() => {});
  }, [clearEchoTimer, clearHandoffAndFadeTimers, commitActiveWord, updateStatus]);

  const playQueueEntryRef = useRef<
    (index: number, rep: number, reciterIdOverride?: string, continuousChapterHandoff?: boolean) => Promise<void>
  >(async () => {});

  const advanceAfterCurrentAyah = useCallback(
    (expectedToken: string) => {
      if (unmountedRef.current || activePlayTokenRef.current !== expectedToken) return;
      const oneShot = oneShotOptionsRef.current;

      if (activeModeKindRef.current === 'chapter-untimed') {
        const cur = queueRef.current[queueIndexRef.current];
        const nextSurahIndex = queueRef.current.findIndex(
          (item, i) => i > queueIndexRef.current && item.surah !== cur?.surah
        );
        if (nextSurahIndex >= 0) {
          void playQueueEntryRef.current(nextSurahIndex, 1);
          return;
        }
        if (!oneShot && loopRangeRef.current && queueRef.current.length > 0) {
          void playQueueEntryRef.current(0, 1);
          return;
        }
        const onDone = oneShot?.onComplete;
        stopPlayback();
        onDone?.();
        return;
      }

      const step = computeNextPlaybackStep({
        queueIndex: queueIndexRef.current,
        queueLength: queueRef.current.length,
        ayahRepetition: oneShot ? 1 : ayahRepRef.current,
        repeatPerAyah: oneShot ? 1 : repeatRef.current,
        loopRange: oneShot ? false : loopRangeRef.current,
      });

      if (step.action === 'complete') {
        const onDone = oneShot?.onComplete;
        stopPlayback();
        onDone?.();
        return;
      }

      const prevItem = queueRef.current[queueIndexRef.current];
      const nextItem = queueRef.current[step.nextQueueIndex];
      const continuousChapter =
        activeModeKindRef.current === 'chapter-timed' &&
        step.action === 'advance-ayah' &&
        (!echoEnabledRef.current || oneShot !== null) &&
        prevItem !== undefined &&
        nextItem !== undefined &&
        prevItem.surah === nextItem.surah &&
        nextItem.ayah === prevItem.ayah + 1;

      void playQueueEntryRef.current(
        step.nextQueueIndex,
        step.nextAyahRepetition,
        undefined,
        continuousChapter
      );
    },
    [stopPlayback]
  );

  const startEchoPause = useCallback(
    (expectedToken: string, durationSeconds: number) => {
      clearEchoTimer();
      const pauseMs = computeEchoPauseDurationMs(durationSeconds, speedRef.current);
      const deadline = Date.now() + pauseMs;
      commitActiveWord(null);
      updateStatus('echo_pause');
      setEchoRemainingMs(pauseMs);

      echoIntervalRef.current = setInterval(() => {
        if (unmountedRef.current || activePlayTokenRef.current !== expectedToken) {
          clearEchoTimer();
          return;
        }
        const remaining = Math.max(0, deadline - Date.now());
        setEchoRemainingMs(remaining);
        if (remaining <= 0) {
          clearEchoTimer();
          advanceAfterCurrentAyah(expectedToken);
        }
      }, 100);
    },
    [advanceAfterCurrentAyah, clearEchoTimer, commitActiveWord, updateStatus]
  );

  const configureAudioSessionFor = useCallback(
    async (mode: 'background' | 'foreground' | 'recording', force = false) => {
      if (!force && audioSessionModeRef.current === mode) return;
      if (mode === 'recording') {
        await setAudioModeAsync({
          playsInSilentMode: true,
          allowsRecording: true,
          interruptionMode: 'doNotMix',
          shouldPlayInBackground: false,
        });
      } else {
        await setIsAudioActiveAsync(true);
        await setAudioModeAsync({
          playsInSilentMode: true,
          allowsRecording: false,
          interruptionMode: 'doNotMix',
          shouldPlayInBackground: mode === 'background',
        });
      }
      audioSessionModeRef.current = mode;
    },
    []
  );

  const waitForPlayerLoaded = useCallback(
    async (
      player: AudioPlayer,
      checkValid: () => boolean,
      timeoutMs = 12000,
      waitFreshReplace = false
    ): Promise<boolean> => {
      if (waitFreshReplace) {
        await new Promise((r) => setTimeout(r, 40));
        if (!checkValid()) return false;
      }
      const deadline = Date.now() + timeoutMs;
      while (
        (!player.isLoaded || !Number.isFinite(player.duration) || player.duration <= 0) &&
        Date.now() < deadline
      ) {
        if (!checkValid()) return false;
        await new Promise((r) => setTimeout(r, 25));
      }
      return player.isLoaded && Number.isFinite(player.duration) && player.duration > 0;
    },
    []
  );

  const prepareStandbyForNextStepRef = useRef<
    (curIndex: number, curRep: number, activeQari: string, playGen: number) => void
  >(() => {});

  const performContinuousDeckHandoff = useCallback(
    (expectedToken: string, nextQueueIndex: number, nextRep: number) => {
      handoffTimerRef.current = null;
      if (unmountedRef.current || activePlayTokenRef.current !== expectedToken) return;
      const pre = preloadedNextRef.current;
      const decks = decksRef.current;
      const nextItem = queueRef.current[nextQueueIndex];
      if (!pre || !pre.ready || !decks || !nextItem) return;

      const oneShot = oneShotOptionsRef.current;
      const isEcho = echoEnabledRef.current && oneShot === null;
      if (isEcho) return;
      if (pre.queueIndex !== nextQueueIndex || pre.rep !== nextRep) return;
      if (pre.reciterId !== activeReciterIdRef.current) return;

      const outgoingDeckIdx = activeDeckIndexRef.current;
      const incomingDeckIdx = pre.deckIndex;
      if (outgoingDeckIdx === incomingDeckIdx) return;

      const incomingSlot = decks[incomingDeckIdx];
      if (!incomingSlot.player.isLoaded || incomingSlot.loadedUri !== pre.uri) return;

      handledFinishTokenRef.current = expectedToken;
      handoffScheduledTokenRef.current = null;
      preloadedNextRef.current = null;

      const nextGen = ++generationRef.current;
      const nextToken = `${nextGen}:${nextQueueIndex}:${nextRep}`;
      const effectiveSpeed = oneShotSpeedRef.current ?? speedRef.current;
      const reciter = getQariById(pre.reciterId);
      const surahName = getSurahMeta(nextItem.surah)?.nameSimple ?? `Surah ${nextItem.surah}`;

      // Promote standby deck FIRST before UI state updates so hardware playback starts with 0ms gap.
      activeDeckIndexRef.current = incomingDeckIdx;
      activePlayTokenRef.current = nextToken;
      handledFinishTokenRef.current = null;
      queueIndexRef.current = nextQueueIndex;
      ayahRepRef.current = nextRep;
      activeModeKindRef.current = 'ayah-file';
      chapterTimingRef.current = null;
      activeWordSegmentsRef.current = pre.wordSegments;
      hasObservedPlayingRef.current = false;
      consecutivePausedCountRef.current = 0;
      trackStartedAtRef.current = Date.now();
      lastTrackDurationRef.current =
        Number.isFinite(incomingSlot.player.duration) && incomingSlot.player.duration > 0
          ? incomingSlot.player.duration
          : 2.5;

      try {
        incomingSlot.player.volume = 1;
        incomingSlot.player.shouldCorrectPitch = true;
        incomingSlot.player.setPlaybackRate(effectiveSpeed);
        if (!oneShot?.forTurnHandoff) {
          incomingSlot.player.setActiveForLockScreen(
            true,
            {
              title: `${surahName} · Ayah ${nextItem.ayah}`,
              artist: reciter.shortName,
              albumTitle: reciter.nameEn,
            },
            { showSeekForward: true, showSeekBackward: true }
          );
        }
        incomingSlot.player.play();
      } catch {
        // Fallback through standard queue path if native play throws
        void playQueueEntryRef.current(nextQueueIndex, nextRep);
        return;
      }

      // Gently taper outgoing tail so any trailing encoder padding blends smoothly without clipping.
      scheduleOutgoingFadeOut(outgoingDeckIdx);

      setQueueIndex(nextQueueIndex);
      setQueueLength(queueRef.current.length);
      setAyahRepetition(nextRep);
      setActiveAyah(nextItem);
      setPlaybackError(null);
      oneShot?.onAyahChange?.(nextItem);
      if (nextItem.page !== activePageRef.current) {
        requestPage(nextItem.page);
      }
      commitActiveWord(
        resolveWordForProgress(nextItem.surah, nextItem.ayah, 0, pre.wordSegments)
      );
      if (statusRef.current !== 'playing') {
        updateStatus('playing');
      }

      const upcoming = collectUpcomingQueueTargets(
        queueRef.current,
        nextQueueIndex,
        6,
        oneShot ? false : loopRangeRef.current
      );
      if (upcoming.length > 0 && cacheRef.current) {
        void cacheRef.current.prefetch(pre.reciterId, upcoming);
      }
      prepareStandbyForNextStepRef.current(nextQueueIndex, nextRep, pre.reciterId, nextGen);
    },
    [activePageRef, commitActiveWord, requestPage, scheduleOutgoingFadeOut, updateStatus]
  );

  const ensureDecks = useCallback((keepAudioSessionActive = true) => {
    if (decksRef.current && playerKeepAliveRef.current === keepAudioSessionActive) {
      return decksRef.current;
    }
    if (decksRef.current) {
      disposePlayer();
    }
    playerKeepAliveRef.current = keepAudioSessionActive;

    const attachListener = (player: AudioPlayer, deckIdx: 0 | 1) =>
      player.addListener('playbackStatusUpdate', (st: AudioStatus) => {
        if (unmountedRef.current || deckIdx !== activeDeckIndexRef.current) return;
        const token = activePlayTokenRef.current;
        if (!token) return;

        if (st.error) {
          clearEchoTimer();
          clearHandoffAndFadeTimers();
          const oneShot = oneShotOptionsRef.current;
          if (oneShot) {
            stopPlayback();
            oneShot.onError(st.error);
            return;
          }
          updateStatus('error');
          setPlaybackError(st.error);
          return;
        }

        if (st.playing) {
          hasObservedPlayingRef.current = true;
          consecutivePausedCountRef.current = 0;
        } else if (
          hasObservedPlayingRef.current &&
          statusRef.current === 'playing' &&
          !st.isBuffering &&
          !st.didJustFinish &&
          st.isLoaded &&
          !chapterTimingRef.current?.awaitingSeekSettled &&
          Date.now() - trackStartedAtRef.current > 650 &&
          Number.isFinite(st.currentTime) &&
          st.currentTime > 0.12
        ) {
          consecutivePausedCountRef.current += 1;
          if (consecutivePausedCountRef.current >= 2) {
            // Another app took audio focus or OS lock-screen paused playback
            clearHandoffAndFadeTimers();
            hasObservedPlayingRef.current = false;
            consecutivePausedCountRef.current = 0;
            updateStatus('paused');
            return;
          }
        } else {
          consecutivePausedCountRef.current = 0;
        }

        if (Number.isFinite(st.duration) && st.duration > 0) {
          lastTrackDurationRef.current = st.duration;
        }

        const item = queueRef.current[queueIndexRef.current];
        if (!item) return;

        if (activeModeKindRef.current === 'chapter-timed' && chapterTimingRef.current) {
          const timing = chapterTimingRef.current;
          const currentMs = (Number.isFinite(st.currentTime) ? st.currentTime : 0) * 1000;

          if (timing.awaitingSeekSettled) {
            if (currentMs >= timing.startMs - 600 && currentMs < timing.endMs - 80) {
              timing.awaitingSeekSettled = false;
            } else {
              return;
            }
          }

          const spanMs = Math.max(1, timing.endMs - timing.startMs);
          const progress01 = Math.max(0, Math.min(1, (currentMs - timing.startMs) / spanMs));
          if (st.playing && statusRef.current === 'playing') {
            commitActiveWord(
              resolveWordForProgress(item.surah, item.ayah, progress01, activeWordSegmentsRef.current)
            );
          }

          if (
            (currentMs >= timing.endMs - 45 || st.didJustFinish) &&
            handledFinishTokenRef.current !== token
          ) {
            handledFinishTokenRef.current = token;
            const ayahDurationSec = spanMs / 1000;
            const isOneShot = oneShotOptionsRef.current !== null;
            if (echoEnabledRef.current && !isOneShot) {
              try {
                player.pause();
              } catch {
                // Ignore pause
              }
              startEchoPause(token, ayahDurationSec);
            } else {
              const step = computeNextPlaybackStep({
                queueIndex: queueIndexRef.current,
                queueLength: queueRef.current.length,
                ayahRepetition: isOneShot ? 1 : ayahRepRef.current,
                repeatPerAyah: isOneShot ? 1 : repeatRef.current,
                loopRange: isOneShot ? false : loopRangeRef.current,
              });
              const nextItem = queueRef.current[step.nextQueueIndex];
              const willNeedPauseOrSeek =
                step.action !== 'advance-ayah' ||
                !nextItem ||
                nextItem.surah !== item.surah ||
                nextItem.ayah !== item.ayah + 1;
              if (willNeedPauseOrSeek && step.action !== 'complete') {
                try {
                  player.pause();
                } catch {
                  // Ignore pause
                }
              }
              advanceAfterCurrentAyah(token);
            }
          }
          return;
        }

        if (activeModeKindRef.current === 'chapter-untimed') {
          commitActiveWord(null);
          if (st.didJustFinish && handledFinishTokenRef.current !== token) {
            handledFinishTokenRef.current = token;
            advanceAfterCurrentAyah(token);
          }
          return;
        }

        // Per-ayah MP3 playback + word-by-word cursor update
        const durationSec =
          Number.isFinite(st.duration) && st.duration > 0
            ? st.duration
            : lastTrackDurationRef.current;
        const currentSec = Number.isFinite(st.currentTime) ? st.currentTime : 0;
        const oneShot = oneShotOptionsRef.current;
        const isEcho = echoEnabledRef.current && oneShot === null;

        if (st.playing && statusRef.current === 'playing' && !st.didJustFinish) {
          const progress01 = durationSec > 0 ? Math.max(0, Math.min(1, currentSec / durationSec)) : 0;
          const wordSegs =
            activeWordSegmentsRef.current ??
            cacheRef.current?.getWordSegmentsForAyah(activeReciterIdRef.current, item.surah, item.ayah);
          if (wordSegs && !activeWordSegmentsRef.current) {
            activeWordSegmentsRef.current = wordSegs;
          }
          commitActiveWord(
            resolveWordForProgress(item.surah, item.ayah, progress01, wordSegs)
          );

          // Schedule seamless overlap handoff before EOF when standby deck is already buffered.
          if (
            !isEcho &&
            handledFinishTokenRef.current !== token &&
            handoffScheduledTokenRef.current !== token
          ) {
            const step = computeNextPlaybackStep({
              queueIndex: queueIndexRef.current,
              queueLength: queueRef.current.length,
              ayahRepetition: oneShot ? 1 : ayahRepRef.current,
              repeatPerAyah: oneShot ? 1 : repeatRef.current,
              loopRange: oneShot ? false : loopRangeRef.current,
            });
            const pre = preloadedNextRef.current;
            const standbyMatches =
              step.action !== 'complete' &&
              pre !== null &&
              pre.ready &&
              pre.deckIndex !== deckIdx &&
              pre.reciterId === activeReciterIdRef.current &&
              pre.queueIndex === step.nextQueueIndex &&
              pre.rep === step.nextAyahRepetition;

            if (standbyMatches) {
              const effectiveSpeed = oneShotSpeedRef.current ?? speedRef.current;
              const delayMs = computeContinuousHandoffDelayMs({
                currentTimeSec: currentSec,
                durationSec,
                playbackRate: effectiveSpeed,
                echoPauseEnabled: false,
                hasNextStep: true,
              });
              if (delayMs !== null) {
                handoffScheduledTokenRef.current = token;
                const targetQueueIdx = step.nextQueueIndex;
                const targetRep = step.nextAyahRepetition;
                if (delayMs <= 8) {
                  performContinuousDeckHandoff(token, targetQueueIdx, targetRep);
                  return;
                }
                handoffTimerRef.current = setTimeout(() => {
                  performContinuousDeckHandoff(token, targetQueueIdx, targetRep);
                }, delayMs);
              }
            }
          }
        }

        if (st.didJustFinish && handledFinishTokenRef.current !== token) {
          clearHandoffAndFadeTimers();
          handledFinishTokenRef.current = token;
          if (isEcho) {
            const trackDuration =
              Number.isFinite(st.duration) && st.duration > 0
                ? st.duration
                : currentSec > 0
                  ? currentSec
                  : lastTrackDurationRef.current;
            startEchoPause(token, trackDuration);
          } else {
            advanceAfterCurrentAyah(token);
          }
        }
      });

    const p0 = createAudioPlayer(null, { updateInterval: 50, keepAudioSessionActive });
    const p1 = createAudioPlayer(null, { updateInterval: 50, keepAudioSessionActive });
    decksRef.current = [
      { player: p0, sub: attachListener(p0, 0), loadedUri: null },
      { player: p1, sub: attachListener(p1, 1), loadedUri: null },
    ];
    activeDeckIndexRef.current = 0;
    return decksRef.current;
  }, [
    advanceAfterCurrentAyah,
    clearEchoTimer,
    clearHandoffAndFadeTimers,
    commitActiveWord,
    disposePlayer,
    performContinuousDeckHandoff,
    startEchoPause,
    stopPlayback,
    updateStatus,
  ]);

  const prepareStandbyForNextStep = useCallback(
    (curIndex: number, curRep: number, activeQari: string, playGen: number) => {
      const oneShot = oneShotOptionsRef.current;
      const step = computeNextPlaybackStep({
        queueIndex: curIndex,
        queueLength: queueRef.current.length,
        ayahRepetition: oneShot ? 1 : curRep,
        repeatPerAyah: oneShot ? 1 : repeatRef.current,
        loopRange: oneShot ? false : loopRangeRef.current,
      });
      if (step.action === 'complete') {
        preloadGenerationRef.current += 1;
        preloadedNextRef.current = null;
        return;
      }

      const nextItem = queueRef.current[step.nextQueueIndex];
      const decks = decksRef.current;
      if (!nextItem || !decks) return;

      const standbyIdx: 0 | 1 = activeDeckIndexRef.current === 0 ? 1 : 0;
      const existing = preloadedNextRef.current;
      if (
        existing &&
        existing.deckIndex === standbyIdx &&
        existing.reciterId === activeQari &&
        existing.queueIndex === step.nextQueueIndex &&
        existing.rep === step.nextAyahRepetition &&
        existing.ready
      ) {
        return;
      }

      const preloadGen = ++preloadGenerationRef.current;
      const cache = cacheRef.current!;

      void (async () => {
        try {
          // Wait until any outgoing tail fade on the standby deck finishes before calling replace().
          const waitUntil = tailCooldownUntilRef.current[standbyIdx];
          if (waitUntil > Date.now()) {
            await new Promise((r) => setTimeout(r, waitUntil - Date.now()));
          }
          if (
            unmountedRef.current ||
            generationRef.current !== playGen ||
            preloadGenerationRef.current !== preloadGen
          ) {
            return;
          }

          const resolved =
            cache.resolveCachedFast(activeQari, nextItem.surah, nextItem.ayah) ??
            (await cache.resolveAudioForAyah(activeQari, nextItem.surah, nextItem.ayah));
          if (
            unmountedRef.current ||
            generationRef.current !== playGen ||
            preloadGenerationRef.current !== preloadGen ||
            resolved.kind !== 'ayah-file'
          ) {
            return;
          }

          const currentStandbyIdx: 0 | 1 = activeDeckIndexRef.current === 0 ? 1 : 0;
          if (currentStandbyIdx !== standbyIdx) return;
          const standbySlot = decksRef.current?.[standbyIdx];
          if (!standbySlot) return;

          const effectiveSpeed = oneShotSpeedRef.current ?? speedRef.current;
          const alreadyLoadedSameUri =
            standbySlot.loadedUri === resolved.uri &&
            standbySlot.player.isLoaded &&
            Number.isFinite(standbySlot.player.duration) &&
            standbySlot.player.duration > 0;

          if (!alreadyLoadedSameUri) {
            try {
              standbySlot.player.pause();
            } catch {
              // Ignore pause
            }
            standbySlot.player.volume = 1;
            standbySlot.player.replace({ uri: resolved.uri });
            standbySlot.loadedUri = resolved.uri;
            preloadedNextRef.current = {
              deckIndex: standbyIdx,
              reciterId: activeQari,
              queueIndex: step.nextQueueIndex,
              rep: step.nextAyahRepetition,
              uri: resolved.uri,
              wordSegments: resolved.wordSegments,
              ready: false,
            };
            const loaded = await waitForPlayerLoaded(
              standbySlot.player,
              () =>
                !unmountedRef.current &&
                generationRef.current === playGen &&
                preloadGenerationRef.current === preloadGen &&
                activeDeckIndexRef.current !== standbyIdx,
              12000,
              true
            );
            if (!loaded) return;
          } else {
            standbySlot.player.volume = 1;
          }

          standbySlot.player.shouldCorrectPitch = true;
          standbySlot.player.setPlaybackRate(effectiveSpeed);
          const freshSegs =
            resolved.wordSegments ??
            cache.getWordSegmentsForAyah(activeQari, nextItem.surah, nextItem.ayah);

          preloadedNextRef.current = {
            deckIndex: standbyIdx,
            reciterId: activeQari,
            queueIndex: step.nextQueueIndex,
            rep: step.nextAyahRepetition,
            uri: resolved.uri,
            wordSegments: freshSegs,
            ready: true,
          };
        } catch {
          // Non-fatal preload miss: fallback path handles resolution at track end
        }
      })();
    },
    [waitForPlayerLoaded]
  );
  prepareStandbyForNextStepRef.current = prepareStandbyForNextStep;

  const waitForSeekSettled = useCallback(
    async (
      player: AudioPlayer,
      gen: number,
      targetMs: number,
      timeoutMs = 1800
    ): Promise<void> => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (unmountedRef.current || generationRef.current !== gen) return;
        const posMs = (Number.isFinite(player.currentTime) ? player.currentTime : 0) * 1000;
        if (posMs >= Math.max(0, targetMs - 1400) && posMs <= targetMs + 2500) {
          return;
        }
        await new Promise((r) => setTimeout(r, 30));
      }
    },
    []
  );

  const playQueueEntry = useCallback(
    async (
      index: number,
      rep: number,
      reciterIdOverride?: string,
      continuousChapterHandoff = false
    ) => {
      const queue = queueRef.current;
      const item = queue[index];
      if (!item) {
        stopPlayback();
        return;
      }

      const gen = ++generationRef.current;
      const playToken = `${gen}:${index}:${rep}`;
      clearEchoTimer();
      clearHandoffAndFadeTimers();
      activePlayTokenRef.current = playToken;
      handledFinishTokenRef.current = null;
      lastTrackDurationRef.current = 2.5;
      queueIndexRef.current = index;
      ayahRepRef.current = rep;
      hasObservedPlayingRef.current = continuousChapterHandoff;
      consecutivePausedCountRef.current = 0;

      setQueueIndex(index);
      setQueueLength(queue.length);
      setAyahRepetition(rep);
      setActiveAyah(item);
      setPlaybackError(null);
      oneShotOptionsRef.current?.onAyahChange?.(item);

      if (item.page !== activePageRef.current) {
        requestPage(item.page);
      }

      const activeQari = reciterIdOverride ?? activeReciterIdRef.current ?? qariIdRef.current;
      activeReciterIdRef.current = activeQari;
      const reciter = getQariById(activeQari);
      const cache = cacheRef.current!;
      const oneShot = oneShotOptionsRef.current;
      const effectiveSpeed = oneShotSpeedRef.current ?? speedRef.current;
      const targetAudioMode = oneShot?.forTurnHandoff ? 'foreground' : 'background';

      // Check synchronous fast path so already-cached / prefetched ayahs switch without spinner lag
      const fastResolved = cache.resolveCachedFast(activeQari, item.surah, item.ayah);
      if (!fastResolved && !continuousChapterHandoff) {
        updateStatus('loading');
      }

      try {
        if (!oneShot) {
          onWillStartPlayback?.();
        }
        const forceAudioMode = Boolean(oneShot?.forTurnHandoff && index === 0);
        if (forceAudioMode || audioSessionModeRef.current !== targetAudioMode) {
          await configureAudioSessionFor(targetAudioMode, forceAudioMode);
        }

        const resolved =
          fastResolved ?? (await cache.resolveAudioForAyah(activeQari, item.surah, item.ayah));
        if (unmountedRef.current || generationRef.current !== gen) return;

        const decks = ensureDecks(!oneShot?.forTurnHandoff);
        let deckSlot = decks[activeDeckIndexRef.current];
        let player = deckSlot.player;
        const surahName = getSurahMeta(item.surah)?.nameSimple ?? `Surah ${item.surah}`;
        trackStartedAtRef.current = Date.now();
        consecutivePausedCountRef.current = 0;

        if (resolved.kind === 'chapter-file') {
          preloadGenerationRef.current += 1;
          preloadedNextRef.current = null;
          activeWordSegmentsRef.current = undefined;
          if (
            resolved.supportsAyahTiming &&
            resolved.ayahStartMs !== null &&
            resolved.ayahEndMs !== null
          ) {
            activeModeKindRef.current = 'chapter-timed';
            const sameUri = deckSlot.loadedUri === resolved.uri && player.isLoaded;
            const preRollMs = 180;
            const seekStartMs = Math.max(0, resolved.ayahStartMs - preRollMs);
            const seekEndMs = resolved.ayahEndMs + 120;
            const currentPosMs = (player.currentTime ?? 0) * 1000;
            const seamlessAlreadyHere =
              continuousChapterHandoff &&
              sameUri &&
              player.playing &&
              Math.abs(resolved.ayahStartMs - currentPosMs) <= 400;

            chapterTimingRef.current = {
              surah: item.surah,
              ayah: item.ayah,
              startMs: seekStartMs,
              endMs: seekEndMs,
              awaitingSeekSettled: !seamlessAlreadyHere,
            };

            if (!sameUri) {
              hasObservedPlayingRef.current = false;
              try {
                player.pause();
              } catch {
                // Ignore pause before replace
              }
              player.volume = 1;
              player.replace({ uri: resolved.uri });
              deckSlot.loadedUri = resolved.uri;
              await waitForPlayerLoaded(
                player,
                () => !unmountedRef.current && generationRef.current === gen,
                12000,
                true
              );
              if (unmountedRef.current || generationRef.current !== gen) return;
            }
            if (!seamlessAlreadyHere) {
              if (player.playing) {
                try {
                  player.pause();
                } catch {
                  // Ignore pause before seek
                }
              }
              await player.seekTo(seekStartMs / 1000);
              if (unmountedRef.current || generationRef.current !== gen) return;
              await waitForSeekSettled(player, gen, seekStartMs, 1800);
              if (unmountedRef.current || generationRef.current !== gen) return;
            }
            player.shouldCorrectPitch = true;
            player.setPlaybackRate(effectiveSpeed);
            if (!oneShot?.forTurnHandoff) {
              player.setActiveForLockScreen(
                true,
                {
                  title: `${surahName} · Ayah ${item.ayah}`,
                  artist: reciter.shortName,
                  albumTitle: reciter.nameEn,
                },
                { showSeekForward: true, showSeekBackward: true }
              );
            }
            if (!player.playing) {
              player.play();
            }
            commitActiveWord(resolveWordForProgress(item.surah, item.ayah, 0));
          } else {
            // Untimed chapter reciters play a continuous surah stream.
            activeModeKindRef.current = 'chapter-untimed';
            chapterTimingRef.current = null;
            commitActiveWord(null);
            if (deckSlot.loadedUri !== resolved.uri || !player.isLoaded) {
              hasObservedPlayingRef.current = false;
              try {
                player.pause();
              } catch {
                // Ignore pause before replace
              }
              player.volume = 1;
              player.replace({ uri: resolved.uri });
              deckSlot.loadedUri = resolved.uri;
            }
            player.shouldCorrectPitch = true;
            player.setPlaybackRate(effectiveSpeed);
            if (!oneShot?.forTurnHandoff) {
              player.setActiveForLockScreen(true, {
                title: surahName,
                artist: reciter.shortName,
                albumTitle: reciter.nameEn,
              });
            }
            player.play();
          }
        } else {
          // Per-ayah file (EveryAyah + non-blocking Quran.com word segments)
          activeModeKindRef.current = 'ayah-file';
          chapterTimingRef.current = null;
          activeWordSegmentsRef.current = resolved.wordSegments;
          hasObservedPlayingRef.current = false;

          const pre = preloadedNextRef.current;
          const canUsePreloadedDeck =
            pre !== null &&
            pre.ready &&
            pre.reciterId === activeQari &&
            pre.uri === resolved.uri &&
            decks[pre.deckIndex].loadedUri === resolved.uri &&
            decks[pre.deckIndex].player.isLoaded;

          if (canUsePreloadedDeck) {
            const prevDeckIdx = activeDeckIndexRef.current;
            preloadedNextRef.current = null;
            activeDeckIndexRef.current = pre.deckIndex;
            deckSlot = decks[pre.deckIndex];
            player = deckSlot.player;
            if (prevDeckIdx !== pre.deckIndex) {
              try {
                decks[prevDeckIdx].player.pause();
              } catch {
                // Ignore pause on previous deck
              }
            }
            player.volume = 1;
            player.shouldCorrectPitch = true;
            player.setPlaybackRate(effectiveSpeed);
            if (!oneShot?.forTurnHandoff) {
              player.setActiveForLockScreen(
                true,
                {
                  title: `${surahName} · Ayah ${item.ayah}`,
                  artist: reciter.shortName,
                  albumTitle: reciter.nameEn,
                },
                { showSeekForward: true, showSeekBackward: true }
              );
            }
            player.play();
          } else {
            preloadGenerationRef.current += 1;
            preloadedNextRef.current = null;
            try {
              player.pause();
            } catch {
              // Ignore pause before replace
            }
            player.volume = 1;
            player.replace({ uri: resolved.uri });
            deckSlot.loadedUri = resolved.uri;
            player.shouldCorrectPitch = true;
            player.setPlaybackRate(effectiveSpeed);
            if (!oneShot?.forTurnHandoff) {
              player.setActiveForLockScreen(
                true,
                {
                  title: `${surahName} · Ayah ${item.ayah}`,
                  artist: reciter.shortName,
                  albumTitle: reciter.nameEn,
                },
                { showSeekForward: true, showSeekBackward: true }
              );
            }
            player.play();
          }
          commitActiveWord(
            resolveWordForProgress(item.surah, item.ayah, 0, resolved.wordSegments)
          );
        }

        if (statusRef.current !== 'playing') {
          updateStatus('playing');
        }
        oneShotOptionsRef.current?.onPlayingStarted?.();

        const upcoming = collectUpcomingQueueTargets(
          queue,
          index,
          6,
          oneShot ? false : loopRangeRef.current
        );
        if (upcoming.length > 0) {
          void cache.prefetch(activeQari, upcoming);
        }
        if (resolved.kind === 'ayah-file') {
          prepareStandbyForNextStep(index, rep, activeQari, gen);
        }
      } catch (err) {
        if (unmountedRef.current || generationRef.current !== gen) return;
        const msg = err instanceof Error ? err.message : String(err);
        const activeOneShot = oneShotOptionsRef.current;
        if (activeOneShot) {
          stopPlayback();
          activeOneShot.onError(msg);
          return;
        }
        commitActiveWord(null);
        updateStatus('error');
        setPlaybackError(msg);
      }
    },
    [
      activePageRef,
      clearEchoTimer,
      clearHandoffAndFadeTimers,
      commitActiveWord,
      configureAudioSessionFor,
      ensureDecks,
      onWillStartPlayback,
      prepareStandbyForNextStep,
      requestPage,
      stopPlayback,
      updateStatus,
      waitForPlayerLoaded,
      waitForSeekSettled,
    ]
  );
  playQueueEntryRef.current = playQueueEntry;

  const startPlayback = useCallback(
    async (startAt?: { surah: number; ayah: number }) => {
      oneShotOptionsRef.current = null;
      oneShotSpeedRef.current = null;
      activeReciterIdRef.current = qariIdRef.current;
      const { queue, initialIndex } = buildAyahPlaybackQueue(
        listenTargetRef.current.segments,
        startAt
      );
      if (queue.length === 0) return;
      queueRef.current = queue;
      await playQueueEntry(initialIndex, 1);
    },
    [playQueueEntry]
  );

  const startOneShotQueue = useCallback(
    async (options: OneShotQueueOptions) => {
      if (options.queue.length === 0) {
        options.onComplete();
        return;
      }
      const targetReciter = getQariById(options.reciterId ?? qariIdRef.current);
      const unsupported = options.queue.find((q) => !isSurahSupportedByQari(targetReciter, q.surah));
      if (unsupported) {
        const surahName = getSurahMeta(unsupported.surah)?.nameSimple ?? `Surah ${unsupported.surah}`;
        options.onError(
          `${targetReciter.shortName} does not include ${surahName} (${unsupported.surah}). Pick another Qari.`
        );
        return;
      }
      oneShotOptionsRef.current = options;
      oneShotSpeedRef.current = options.speed ?? speedRef.current;
      activeReciterIdRef.current = targetReciter.id;
      queueRef.current = options.queue;
      await playQueueEntry(0, 1, targetReciter.id, false);
    },
    [playQueueEntry]
  );

  const prepareForExternalRecording = useCallback(async () => {
    generationRef.current += 1;
    preloadGenerationRef.current += 1;
    clearEchoTimer();
    clearHandoffAndFadeTimers();
    preloadedNextRef.current = null;
    oneShotOptionsRef.current = null;
    oneShotSpeedRef.current = null;
    activePlayTokenRef.current = null;
    handledFinishTokenRef.current = null;
    activeWordSegmentsRef.current = undefined;
    chapterTimingRef.current = null;
    hasObservedPlayingRef.current = false;
    consecutivePausedCountRef.current = 0;
    commitActiveWord(null);
    disposePlayer();
    updateStatus('idle');
    setActiveAyah(null);
    try {
      await setIsAudioActiveAsync(false);
    } catch {
      // Ignore audio session deactivation error
    }
    try {
      await configureAudioSessionFor('recording', true);
    } catch {
      // Non-fatal audio mode switch
    }
  }, [
    clearEchoTimer,
    clearHandoffAndFadeTimers,
    commitActiveWord,
    configureAudioSessionFor,
    disposePlayer,
    updateStatus,
  ]);

  const prefetchAyahs = useCallback(
    async (ayahs: readonly { surah: number; ayah: number }[], reciterIdOverride?: string) => {
      if (ayahs.length === 0) return;
      await cacheRef.current?.prefetch(reciterIdOverride ?? qariIdRef.current, ayahs);
    },
    []
  );

  const pausePlayback = useCallback(() => {
    if (
      statusRef.current !== 'playing' &&
      statusRef.current !== 'echo_pause' &&
      statusRef.current !== 'loading'
    ) {
      return;
    }
    generationRef.current += 1;
    clearEchoTimer();
    clearHandoffAndFadeTimers();
    hasObservedPlayingRef.current = false;
    if (decksRef.current) {
      for (const slot of decksRef.current) {
        try {
          slot.player.pause();
          slot.player.volume = 1;
        } catch {
          // Ignore pause error
        }
      }
    }
    updateStatus('paused');
  }, [clearEchoTimer, clearHandoffAndFadeTimers, updateStatus]);

  const resumePlayback = useCallback(async () => {
    if (statusRef.current !== 'paused') {
      await startPlayback();
      return;
    }
    const queue = queueRef.current;
    const item = queue[queueIndexRef.current];
    if (!item) {
      await startPlayback();
      return;
    }

    const gen = ++generationRef.current;
    const token = `${gen}:${queueIndexRef.current}:${ayahRepRef.current}`;
    activePlayTokenRef.current = token;
    handledFinishTokenRef.current = null;
    handoffScheduledTokenRef.current = null;
    hasObservedPlayingRef.current = false;
    consecutivePausedCountRef.current = 0;
    trackStartedAtRef.current = Date.now();
    try {
      onWillStartPlayback?.();
      const desiredAudioMode = oneShotOptionsRef.current?.forTurnHandoff
        ? 'foreground'
        : 'background';
      if (audioSessionModeRef.current !== desiredAudioMode) {
        await configureAudioSessionFor(desiredAudioMode);
      }
      const decks = ensureDecks(!oneShotOptionsRef.current?.forTurnHandoff);
      const slot = decks[activeDeckIndexRef.current];
      const player = slot.player;
      if (player.isLoaded && slot.loadedUri) {
        const reciter = getQariById(activeReciterIdRef.current ?? qariIdRef.current);
        const surahName = getSurahMeta(item.surah)?.nameSimple ?? `Surah ${item.surah}`;
        player.volume = 1;
        player.setPlaybackRate(oneShotSpeedRef.current ?? speedRef.current);
        player.setActiveForLockScreen(true, {
          title: `${surahName} · Ayah ${item.ayah}`,
          artist: reciter.shortName,
          albumTitle: reciter.nameEn,
        });
        player.play();
        updateStatus('playing');
        if (activeModeKindRef.current === 'ayah-file') {
          prepareStandbyForNextStep(
            queueIndexRef.current,
            ayahRepRef.current,
            reciter.id,
            gen
          );
        }
      } else {
        await playQueueEntry(queueIndexRef.current, ayahRepRef.current);
      }
    } catch (err) {
      if (unmountedRef.current || generationRef.current !== gen) return;
      updateStatus('error');
      setPlaybackError(err instanceof Error ? err.message : String(err));
    }
  }, [
    configureAudioSessionFor,
    ensureDecks,
    onWillStartPlayback,
    playQueueEntry,
    prepareStandbyForNextStep,
    startPlayback,
    updateStatus,
  ]);

  const togglePlayPause = useCallback(async () => {
    const s = statusRef.current;
    if (s === 'playing' || s === 'echo_pause' || s === 'loading') {
      pausePlayback();
      return;
    }
    if (s === 'paused') {
      await resumePlayback();
      return;
    }
    await startPlayback();
  }, [pausePlayback, resumePlayback, startPlayback]);

  const skipNext = useCallback(async () => {
    const queue = queueRef.current;
    if (queue.length === 0) return;
    if (activeModeKindRef.current === 'chapter-untimed') {
      const cur = queue[queueIndexRef.current];
      const nextSurah = queue.findIndex(
        (item, i) => i > queueIndexRef.current && item.surah !== cur?.surah
      );
      const targetIdx = nextSurah >= 0 ? nextSurah : loopRangeRef.current ? 0 : queueIndexRef.current;
      await playQueueEntry(targetIdx, 1);
      return;
    }
    const nextIdx =
      queueIndexRef.current + 1 < queue.length
        ? queueIndexRef.current + 1
        : loopRangeRef.current
          ? 0
          : queueIndexRef.current;
    if (nextIdx === queueIndexRef.current && !loopRangeRef.current && queue.length > 1) return;
    await playQueueEntry(nextIdx, 1);
  }, [playQueueEntry]);

  const skipPrev = useCallback(async () => {
    const queue = queueRef.current;
    if (queue.length === 0) return;
    if (activeModeKindRef.current === 'chapter-untimed') {
      await playQueueEntry(0, 1);
      return;
    }
    const prevIdx =
      queueIndexRef.current > 0
        ? queueIndexRef.current - 1
        : loopRangeRef.current
          ? queue.length - 1
          : 0;
    await playQueueEntry(prevIdx, 1);
  }, [playQueueEntry]);

  const selectQari = useCallback(
    (id: string) => {
      const next = getQariById(id).id;
      if (next === qariIdRef.current) return;
      setQariIdState(next);
      qariIdRef.current = next;
      patchUxState({ reciterId: next });
      preloadGenerationRef.current += 1;
      preloadedNextRef.current = null;
      if (decksRef.current) {
        for (const slot of decksRef.current) {
          slot.loadedUri = null;
        }
      }
      chapterTimingRef.current = null;
      activeWordSegmentsRef.current = undefined;
      if (
        statusRef.current === 'playing' ||
        statusRef.current === 'loading' ||
        statusRef.current === 'echo_pause'
      ) {
        void playQueueEntry(queueIndexRef.current, ayahRepRef.current, next);
      } else if (statusRef.current === 'paused') {
        stopPlayback();
      }
    },
    [playQueueEntry, stopPlayback]
  );

  const changePlaybackSpeed = useCallback((speed: PlaybackSpeedOption) => {
    setPlaybackSpeedState(speed);
    speedRef.current = speed;
    patchUxState({ playbackSpeed: speed });
    if (decksRef.current) {
      for (const slot of decksRef.current) {
        try {
          if (slot.player.isLoaded) {
            slot.player.setPlaybackRate(speed);
          }
        } catch {
          // Ignore if player not yet loaded
        }
      }
    }
    // Cancel any already-scheduled EOF timer so remaining time recalculates at new rate
    if (handoffTimerRef.current) {
      clearTimeout(handoffTimerRef.current);
      handoffTimerRef.current = null;
      handoffScheduledTokenRef.current = null;
    }
  }, []);

  const changeRepeatPerAyah = useCallback(
    (rep: AyahRepeatOption) => {
      setRepeatPerAyahState(rep);
      repeatRef.current = rep;
      patchUxState({ repeatCount: rep });
      if (
        (statusRef.current === 'playing' || statusRef.current === 'echo_pause') &&
        activeModeKindRef.current === 'ayah-file' &&
        oneShotOptionsRef.current === null
      ) {
        prepareStandbyForNextStep(
          queueIndexRef.current,
          ayahRepRef.current,
          activeReciterIdRef.current,
          generationRef.current
        );
      }
    },
    [prepareStandbyForNextStep]
  );

  const toggleLoopRange = useCallback(() => {
    const next = !loopRangeRef.current;
    loopRangeRef.current = next;
    setLoopRangeState(next);
    patchUxState({ listenLoopRange: next });
    if (
      (statusRef.current === 'playing' || statusRef.current === 'echo_pause') &&
      activeModeKindRef.current === 'ayah-file' &&
      oneShotOptionsRef.current === null
    ) {
      prepareStandbyForNextStep(
        queueIndexRef.current,
        ayahRepRef.current,
        activeReciterIdRef.current,
        generationRef.current
      );
    }
  }, [prepareStandbyForNextStep]);

  const toggleEchoPause = useCallback(() => {
    const next = !echoEnabledRef.current;
    echoEnabledRef.current = next;
    setEchoPauseEnabledState(next);
    patchUxState({ echoPause: next });
    if (next && handoffTimerRef.current) {
      clearTimeout(handoffTimerRef.current);
      handoffTimerRef.current = null;
      handoffScheduledTokenRef.current = null;
    }
    if (!next && statusRef.current === 'echo_pause' && activePlayTokenRef.current) {
      clearEchoTimer();
      advanceAfterCurrentAyah(activePlayTokenRef.current);
    }
  }, [advanceAfterCurrentAyah, clearEchoTimer]);

  const clearPlaybackError = useCallback(() => {
    setPlaybackError(null);
    if (statusRef.current === 'error') {
      setStatus('idle');
    }
  }, []);

  const downloadSurah = useCallback(
    async (surahOverride?: number) => {
      if (downloadAbortRef.current) {
        downloadAbortRef.current.abort();
      }
      const controller = new AbortController();
      downloadAbortRef.current = controller;
      const targetSurah = surahOverride ?? activeSurahForStats;

      await cacheRef.current!.downloadSurah(qariIdRef.current, targetSurah, {
        signal: controller.signal,
        onProgress: (prog) => {
          if (!unmountedRef.current) setDownloadProgress(prog);
        },
      });
      if (downloadAbortRef.current === controller) {
        downloadAbortRef.current = null;
      }
      if (!unmountedRef.current) {
        refreshDownloadStats();
      }
    },
    [activeSurahForStats, refreshDownloadStats]
  );

  const downloadWholeQuran = useCallback(async () => {
    if (downloadAbortRef.current) {
      downloadAbortRef.current.abort();
    }
    const controller = new AbortController();
    downloadAbortRef.current = controller;

    await cacheRef.current!.downloadWholeQuran(qariIdRef.current, {
      signal: controller.signal,
      onProgress: (prog) => {
        if (!unmountedRef.current) setDownloadProgress(prog);
      },
    });
    if (downloadAbortRef.current === controller) {
      downloadAbortRef.current = null;
    }
    if (!unmountedRef.current) {
      refreshDownloadStats();
    }
  }, [refreshDownloadStats]);

  const cancelDownload = useCallback(() => {
    downloadAbortRef.current?.abort();
    downloadAbortRef.current = null;
    setDownloadProgress((prev) => (prev ? { ...prev, active: false, cancelled: true } : null));
    refreshDownloadStats();
  }, [refreshDownloadStats]);

  const deleteDownloads = useCallback(
    (reciterOverride?: string) => {
      const targetId = reciterOverride ?? qariIdRef.current;
      if (downloadAbortRef.current) {
        downloadAbortRef.current.abort();
        downloadAbortRef.current = null;
      }
      setDownloadProgress(null);
      cacheRef.current!.deleteReciterDownloads(targetId);
      refreshDownloadStats();
    },
    [refreshDownloadStats]
  );

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      generationRef.current += 1;
      preloadGenerationRef.current += 1;
      downloadAbortRef.current?.abort();
      clearEchoTimer();
      disposePlayer();
      audioSessionModeRef.current = null;
      void setIsAudioActiveAsync(false).catch(() => {});
    };
  }, [clearEchoTimer, disposePlayer]);

  const isPlaying = status === 'playing' || status === 'echo_pause';
  const isBusy = status === 'loading';
  const progressFraction =
    queueLength > 0 ? Math.min(1, (queueIndex + 1) / queueLength) : 0;
  const supportsAyahTracking = qariProfile.sourceType === 'everyayah' || Boolean(qariProfile.supportsAyahTiming);

  return {
    qariId,
    qariProfile,
    selectQari,
    playbackSpeed,
    changePlaybackSpeed,
    repeatPerAyah,
    changeRepeatPerAyah,
    loopRange,
    toggleLoopRange,
    echoPauseEnabled,
    toggleEchoPause,
    listenScope,
    setListenScope,
    listenAyahRange,
    setListenAyahRange,
    listenSurahId,
    setListenSurahId,
    listenTarget,
    activeSurahForStats,
    supportsAyahTracking,
    status,
    isPlaying,
    isBusy,
    activeAyah,
    activeWord,
    ayahRepetition,
    queueIndex,
    queueLength,
    progressFraction,
    echoRemainingMs,
    playbackError,
    clearPlaybackError,
    surahDownloadStats,
    wholeQuranDownloadStats,
    downloadProgress,
    downloadSurah,
    downloadWholeQuran,
    cancelDownload,
    deleteDownloads,
    refreshDownloadStats,
    startPlayback,
    startOneShotQueue,
    prepareForExternalRecording,
    prefetchAyahs,
    pausePlayback,
    resumePlayback,
    togglePlayPause,
    stopPlayback,
    skipNext,
    skipPrev,
  };
}
