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

  const playerRef = useRef<AudioPlayer | null>(null);
  const statusSubRef = useRef<{ remove: () => void } | null>(null);
  const unmountedRef = useRef(false);
  const generationRef = useRef(0);
  const queueRef = useRef<QueuedAyah[]>([]);
  const queueIndexRef = useRef(0);
  const ayahRepRef = useRef(1);
  const activePlayTokenRef = useRef<string | null>(null);
  const handledFinishTokenRef = useRef<string | null>(null);
  const lastTrackDurationRef = useRef<number>(2.5);
  const echoIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const activeWordRef = useRef<WordRef | null>(null);
  const activeModeKindRef = useRef<'ayah-file' | 'chapter-timed' | 'chapter-untimed'>('ayah-file');
  const activeWordSegmentsRef = useRef<NormalizedWordSegment[] | undefined>(undefined);
  const activeReciterIdRef = useRef<string>(qariId);
  const loadedSourceUriRef = useRef<string | null>(null);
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
    statusSubRef.current?.remove();
    statusSubRef.current = null;
    const player = playerRef.current;
    playerRef.current = null;
    loadedSourceUriRef.current = null;
    if (!player) return;
    try {
      player.pause();
      player.clearLockScreenControls?.();
      player.setActiveForLockScreen?.(false);
      player.replace(null);
      player.remove();
    } catch {
      // Ignore cleanup errors on disposal
    }
  }, []);

  const stopPlayback = useCallback(() => {
    generationRef.current += 1;
    clearEchoTimer();
    oneShotOptionsRef.current = null;
    oneShotSpeedRef.current = null;
    activePlayTokenRef.current = null;
    handledFinishTokenRef.current = null;
    activeWordSegmentsRef.current = undefined;
    chapterTimingRef.current = null;
    hasObservedPlayingRef.current = false;
    consecutivePausedCountRef.current = 0;
    audioSessionModeRef.current = null;
    loadedSourceUriRef.current = null;
    commitActiveWord(null);
    try {
      playerRef.current?.pause();
      playerRef.current?.clearLockScreenControls?.();
      playerRef.current?.setActiveForLockScreen?.(false);
    } catch {
      // Ignore cleanup errors on disposal
    }
    updateStatus('idle');
    setActiveAyah(null);
    setAyahRepetition(1);
    setQueueIndex(0);
    setQueueLength(0);
    setPlaybackError(null);
    void setIsAudioActiveAsync(false).catch(() => {});
  }, [clearEchoTimer, commitActiveWord, updateStatus]);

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

  const ensurePlayer = useCallback((keepAudioSessionActive = true): AudioPlayer => {
    if (playerRef.current && playerKeepAliveRef.current === keepAudioSessionActive) {
      return playerRef.current;
    }
    if (playerRef.current) {
      disposePlayer();
    }
    playerKeepAliveRef.current = keepAudioSessionActive;
    const player = createAudioPlayer(null, {
      updateInterval: 80,
      keepAudioSessionActive,
    });
    statusSubRef.current = player.addListener('playbackStatusUpdate', (st: AudioStatus) => {
      if (unmountedRef.current) return;
      const token = activePlayTokenRef.current;
      if (!token) return;

      if (st.error) {
        clearEchoTimer();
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
      }

      if (st.didJustFinish && handledFinishTokenRef.current !== token) {
        handledFinishTokenRef.current = token;
        if (echoEnabledRef.current && !oneShotOptionsRef.current) {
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
    playerRef.current = player;
    return player;
  }, [advanceAfterCurrentAyah, clearEchoTimer, commitActiveWord, disposePlayer, startEchoPause, stopPlayback, updateStatus]);

  const waitForPlayerLoaded = useCallback(
    async (
      player: AudioPlayer,
      gen: number,
      timeoutMs = 12000,
      waitFreshReplace = false
    ): Promise<void> => {
      if (waitFreshReplace) {
        await new Promise((r) => setTimeout(r, 40));
        if (unmountedRef.current || generationRef.current !== gen) return;
      }
      const deadline = Date.now() + timeoutMs;
      while (
        (!player.isLoaded || !Number.isFinite(player.duration) || player.duration <= 0) &&
        Date.now() < deadline
      ) {
        if (unmountedRef.current || generationRef.current !== gen) return;
        await new Promise((r) => setTimeout(r, 30));
      }
    },
    []
  );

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

        const player = ensurePlayer(!oneShot?.forTurnHandoff);
        const surahName = getSurahMeta(item.surah)?.nameSimple ?? `Surah ${item.surah}`;
        trackStartedAtRef.current = Date.now();
        consecutivePausedCountRef.current = 0;

        if (resolved.kind === 'chapter-file') {
          activeWordSegmentsRef.current = undefined;
          if (
            resolved.supportsAyahTiming &&
            resolved.ayahStartMs !== null &&
            resolved.ayahEndMs !== null
          ) {
            activeModeKindRef.current = 'chapter-timed';
            const sameUri = loadedSourceUriRef.current === resolved.uri && player.isLoaded;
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
              player.replace({ uri: resolved.uri });
              loadedSourceUriRef.current = resolved.uri;
              await waitForPlayerLoaded(player, gen, 12000, true);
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
            // Untimed chapter reciter (e.g. Al-Luhaidan): continuous surah stream
            activeModeKindRef.current = 'chapter-untimed';
            chapterTimingRef.current = null;
            commitActiveWord(null);
            if (loadedSourceUriRef.current !== resolved.uri || !player.isLoaded) {
              hasObservedPlayingRef.current = false;
              try {
                player.pause();
              } catch {
                // Ignore pause before replace
              }
              player.replace({ uri: resolved.uri });
              loadedSourceUriRef.current = resolved.uri;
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
          try {
            player.pause();
          } catch {
            // Ignore pause before replace
          }
          player.replace({ uri: resolved.uri });
          loadedSourceUriRef.current = resolved.uri;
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
          commitActiveWord(
            resolveWordForProgress(item.surah, item.ayah, 0, resolved.wordSegments)
          );
        }

        if (statusRef.current !== 'playing') {
          updateStatus('playing');
        }
        oneShotOptionsRef.current?.onPlayingStarted?.();

        const upcoming = queue.slice(index + 1, index + 5);
        if (upcoming.length > 0) {
          void cache.prefetch(activeQari, upcoming);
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
      commitActiveWord,
      configureAudioSessionFor,
      ensurePlayer,
      onWillStartPlayback,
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
    clearEchoTimer();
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
  }, [clearEchoTimer, commitActiveWord, configureAudioSessionFor, disposePlayer, updateStatus]);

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
    hasObservedPlayingRef.current = false;
    try {
      playerRef.current?.pause();
    } catch {
      // Ignore pause error
    }
    updateStatus('paused');
  }, [clearEchoTimer, updateStatus]);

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
      const player = ensurePlayer();
      if (player.isLoaded && loadedSourceUriRef.current) {
        const reciter = getQariById(activeReciterIdRef.current ?? qariIdRef.current);
        const surahName = getSurahMeta(item.surah)?.nameSimple ?? `Surah ${item.surah}`;
        player.setPlaybackRate(oneShotSpeedRef.current ?? speedRef.current);
        player.setActiveForLockScreen(true, {
          title: `${surahName} · Ayah ${item.ayah}`,
          artist: reciter.shortName,
          albumTitle: reciter.nameEn,
        });
        player.play();
        updateStatus('playing');
      } else {
        await playQueueEntry(queueIndexRef.current, ayahRepRef.current);
      }
    } catch (err) {
      if (unmountedRef.current || generationRef.current !== gen) return;
      updateStatus('error');
      setPlaybackError(err instanceof Error ? err.message : String(err));
    }
  }, [configureAudioSessionFor, ensurePlayer, onWillStartPlayback, playQueueEntry, startPlayback, updateStatus]);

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
      loadedSourceUriRef.current = null;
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
    try {
      playerRef.current?.setPlaybackRate(speed);
    } catch {
      // Ignore if player not yet loaded
    }
  }, []);

  const changeRepeatPerAyah = useCallback((rep: AyahRepeatOption) => {
    setRepeatPerAyahState(rep);
    repeatRef.current = rep;
    patchUxState({ repeatCount: rep });
  }, []);

  const toggleLoopRange = useCallback(() => {
    const next = !loopRangeRef.current;
    loopRangeRef.current = next;
    setLoopRangeState(next);
    patchUxState({ listenLoopRange: next });
  }, []);

  const toggleEchoPause = useCallback(() => {
    const next = !echoEnabledRef.current;
    echoEnabledRef.current = next;
    setEchoPauseEnabledState(next);
    patchUxState({ echoPause: next });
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
      downloadAbortRef.current?.abort();
      clearEchoTimer();
      statusSubRef.current?.remove();
      statusSubRef.current = null;
      try {
        playerRef.current?.pause();
        playerRef.current?.clearLockScreenControls?.();
        playerRef.current?.setActiveForLockScreen?.(false);
        playerRef.current?.remove();
      } catch {
        // Ignore cleanup failure
      }
      audioSessionModeRef.current = null;
      playerRef.current = null;
      void setIsAudioActiveAsync(false).catch(() => {});
    };
  }, [clearEchoTimer]);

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
