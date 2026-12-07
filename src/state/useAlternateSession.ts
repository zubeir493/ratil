import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';
import type { WordRef } from '@tilawa/core';
import { getQariById, type QariProfile } from '@/audio/qariAudio';
import type { PlaybackSpeedOption } from '@/audio/qariPlaybackEngine';
import {
  ayahCoordKey,
  getMushafPage,
  getPageAyahRanges,
  getSurahMeta,
  type MushafPageData,
} from '@/data/mushafRepository';
import {
  buildAlternateTurnQueue,
  buildQariQueueForTurn,
  clampCustomAyahTurnUnit,
  createInitialAlternateState,
  getUpcomingQariTurnAyahs,
  isAlternateSessionActivePhase,
  isMicCapturePhase,
  isSpeakerAudioPhase,
  isUserTurnFinalWordLocked,
  nextTurnUnit,
  reduceAlternateState,
  resolveAlternateQariId,
  type AlternateMachineState,
  type AlternatePhase,
  type AlternateStarter,
  type AlternateTurn,
  type AlternateTurnUnit,
} from '@/hifdh/alternateEngine';
import {
  defaultAyahRangeForPage,
  isPageWithinTarget,
  normalizeAyahRange,
  resolveReciteTarget,
  type AyahRangeSelection,
  type ReciteTargetScope,
  type ResolvedReciteTarget,
} from '@/hifdh/reciteTarget';
import { tCurrent } from '@/i18n/useI18n';
import type { useAutoReveal } from '@/state/useAutoReveal';
import type { useQariPlayer } from '@/state/useQariPlayer';
import type { useRecitationSession } from '@/state/useRecitationSession';
import {
  loadUxStateSync,
  patchUxState,
  resolveRestoredPassageSelection,
} from '@/state/uxPersistence';

const QARI_TO_USER_DECAY_MS = 280;
const USER_TO_QARI_TEARDOWN_MS = 120;
const EXACT_FINAL_SETTLE_MS = 480;
const PENULTIMATE_FINAL_SETTLE_MS = 1800;

export interface UseAlternateSessionOptions {
  activePage: number;
  activePageRef: React.MutableRefObject<number>;
  activePageData: MushafPageData;
  requestPage: (page: number) => void;
  qari: ReturnType<typeof useQariPlayer>;
  recitation: ReturnType<typeof useRecitationSession>;
  reveal: ReturnType<typeof useAutoReveal>;
}

export function useAlternateSession({
  activePage,
  activePageRef,
  activePageData,
  requestPage,
  qari,
  recitation,
  reveal,
}: UseAlternateSessionOptions) {
  const [initialUx] = useState(() => loadUxStateSync());
  const [initialAltSelection] = useState(() =>
    resolveRestoredPassageSelection(
      activePage,
      initialUx.altAyahRange,
      initialUx.altSurahId
    )
  );
  const [altScope, setAltScopeState] = useState<ReciteTargetScope>(initialUx.altScope);
  const [altAyahRange, setAltAyahRangeState] = useState<AyahRangeSelection>(
    initialAltSelection.ayahRange
  );
  const [altSurahId, setAltSurahIdState] = useState<number>(initialAltSelection.surahId);
  const [turnUnit, setTurnUnitState] = useState<AlternateTurnUnit>(initialUx.turnSize);
  const [starter, setStarterState] = useState<AlternateStarter>(initialUx.starter);
  const [loopPassage, setLoopPassageState] = useState(initialUx.altLoopPassage);

  const [machine, setMachine] = useState<AlternateMachineState>(createInitialAlternateState);
  const [activeQariTurnWord, setActiveQariTurnWord] = useState<WordRef | null>(null);
  const [visibleAyahKeys, setVisibleAyahKeys] = useState<Record<string, true>>({});
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const machineRef = useRef(machine);
  machineRef.current = machine;

  const sessionTokenRef = useRef(0);
  const turnExecSeqRef = useRef(0);
  const unmountedRef = useRef(false);
  const handoffTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tailSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loopPassageRef = useRef(loopPassage);
  loopPassageRef.current = loopPassage;
  const turnUnitRef = useRef(turnUnit);
  turnUnitRef.current = turnUnit;
  const starterRef = useRef(starter);
  starterRef.current = starter;

  const setAltScope = useCallback((next: ReciteTargetScope) => {
    setAltScopeState(next);
    patchUxState({ altScope: next });
  }, []);

  const setAltSurahId = useCallback((next: number) => {
    setAltSurahIdState(next);
    patchUxState({ altSurahId: next });
  }, []);

  const setAltAyahRange = useCallback((next: AyahRangeSelection) => {
    const normalized = normalizeAyahRange(next);
    setAltAyahRangeState(normalized);
    patchUxState({ altAyahRange: normalized });
  }, []);

  const setStarter = useCallback((next: AlternateStarter) => {
    starterRef.current = next;
    setStarterState(next);
    patchUxState({ starter: next });
  }, []);

  const altTarget: ResolvedReciteTarget = useMemo(
    () =>
      resolveReciteTarget({
        scope: altScope,
        pageData: activePageData,
        ayahRange: altAyahRange,
        surahId: altSurahId,
      }),
    [activePageData, altAyahRange, altScope, altSurahId]
  );

  const targetSurahMeta = useMemo(() => {
    const surahId =
      altScope === 'surah'
        ? altSurahId
        : altScope === 'ayah-range'
          ? altAyahRange.surah
          : (activePageData.primaryPassage?.surah ?? activePageData.surahs[0] ?? 1);
    return getSurahMeta(surahId);
  }, [activePageData, altAyahRange.surah, altScope, altSurahId]);

  const allowPageUnit = altTarget.startPage < altTarget.endPage;
  const canSelectPageTurnUnit =
    allowPageUnit ||
    (targetSurahMeta !== undefined && targetSurahMeta.endPage > targetSurahMeta.startPage);
  const effectiveTurnUnit: AlternateTurnUnit =
    turnUnit === 'page' && !allowPageUnit ? 1 : turnUnit;

  const previewTurns = useMemo(
    () =>
      buildAlternateTurnQueue({
        segments: altTarget.segments,
        turnUnit: effectiveTurnUnit,
        starter,
      }),
    [altTarget.segments, effectiveTurnUnit, starter]
  );

  const qariResolution = useMemo(
    () => resolveAlternateQariId(qari.qariId),
    [qari.qariId]
  );
  const effectiveQariProfile: QariProfile = useMemo(
    () => getQariById(qariResolution.qariId),
    [qariResolution.qariId]
  );
  const effectiveQariIdRef = useRef(effectiveQariProfile.id);
  effectiveQariIdRef.current = effectiveQariProfile.id;

  const playbackSpeedRef = useRef<PlaybackSpeedOption>(qari.playbackSpeed);
  playbackSpeedRef.current = qari.playbackSpeed;

  // Keep page/range synced when Alternate session is idle/completed/error
  const prevSyncedPageRef = useRef(activePage);
  useEffect(() => {
    if (isAlternateSessionActivePhase(machine.phase)) return;
    if (prevSyncedPageRef.current === activePage) return;
    prevSyncedPageRef.current = activePage;
    if (!activePageData.surahs.includes(altSurahId)) {
      const nextSurah = activePageData.primaryPassage?.surah ?? activePageData.surahs[0] ?? 1;
      setAltSurahIdState(nextSurah);
      patchUxState({ altSurahId: nextSurah });
    }
    if (!isPageWithinTarget(activePage, [altAyahRange])) {
      const nextRange = defaultAyahRangeForPage(activePageData);
      setAltAyahRangeState(nextRange);
      patchUxState({ altAyahRange: nextRange });
    }
  }, [activePage, activePageData, altAyahRange, altSurahId, machine.phase]);

  const clearTimers = useCallback(() => {
    if (handoffTimerRef.current) {
      clearTimeout(handoffTimerRef.current);
      handoffTimerRef.current = null;
    }
    if (tailSettleTimerRef.current) {
      clearTimeout(tailSettleTimerRef.current);
      tailSettleTimerRef.current = null;
    }
  }, []);

  const commitMachine = useCallback(
    (action: Parameters<typeof reduceAlternateState>[1]): AlternateMachineState => {
      const next = reduceAlternateState(machineRef.current, action);
      machineRef.current = next;
      setMachine(next);
      return next;
    },
    []
  );

  const revealTurnAyahs = useCallback((turn: AlternateTurn) => {
    setVisibleAyahKeys((prev) => {
      const next = { ...prev };
      let changed = false;
      for (let a = turn.fromAyah; a <= turn.toAyah; a++) {
        const key = ayahCoordKey(turn.surah, a);
        if (!next[key]) {
          next[key] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const executeTurnRef = useRef<(turnIndex: number, expectedToken: number) => Promise<void>>(
    async () => {}
  );

  const handleSessionCompleted = useCallback(
    async (completionNotice: string) => {
      setActiveQariTurnWord(null);
      await recitation.stopScopedTurnRecitation({ keepHighlights: true });
      await recitation.finishAlternateTelemetry(activePageRef.current);
      if (!unmountedRef.current) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          () => {}
        );
        setStatusMessage(completionNotice);
      }
    },
    [activePageRef, recitation]
  );

  const handleTurnFailure = useCallback(
    (message: string, expectedToken: number) => {
      if (unmountedRef.current || sessionTokenRef.current !== expectedToken) return;
      clearTimers();
      setActiveQariTurnWord(null);
      qari.stopPlayback();
      void recitation.stopScopedTurnRecitation({ keepHighlights: true });
      void recitation.finishAlternateTelemetry(activePageRef.current);
      commitMachine({ type: 'FAIL', message });
      setStatusMessage(message);
    },
    [activePageRef, clearTimers, commitMachine, qari, recitation]
  );

  const handleQariTurnFinished = useCallback(
    (expectedToken: number, expectedTurnIndex: number) => {
      if (unmountedRef.current || sessionTokenRef.current !== expectedToken) return;
      const prev = machineRef.current;
      if (
        prev.currentTurnIndex !== expectedTurnIndex ||
        (prev.phase !== 'qari_turn' && prev.phase !== 'qari_loading')
      ) {
        return;
      }
      clearTimers();
      setActiveQariTurnWord(null);
      const nextState = commitMachine({ type: 'QARI_AUDIO_FINISHED' });
      if (nextState.phase === 'completed') {
        void handleSessionCompleted(
          tCurrent('modeBar.alternate.completeNotice', { turns: nextState.turns.length })
        );
        return;
      }

      const nextTurn = nextState.turns[nextState.currentTurnIndex];
      if (!nextTurn) return;

      void (async () => {
        await qari.prepareForExternalRecording();
        if (unmountedRef.current || sessionTokenRef.current !== expectedToken) return;

        handoffTimerRef.current = setTimeout(() => {
          handoffTimerRef.current = null;
          if (unmountedRef.current || sessionTokenRef.current !== expectedToken) return;
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          if (activePageRef.current !== nextTurn.startPage) {
            requestPage(nextTurn.startPage);
          }
          void executeTurnRef.current(nextState.currentTurnIndex, expectedToken);
        }, QARI_TO_USER_DECAY_MS);
      })();
    },
    [
      activePageRef,
      clearTimers,
      commitMachine,
      handleSessionCompleted,
      qari,
      requestPage,
    ]
  );

  const handleUserTurnFinished = useCallback(
    (expectedToken: number, expectedTurnIndex: number) => {
      if (unmountedRef.current || sessionTokenRef.current !== expectedToken) return;
      const prev = machineRef.current;
      if (
        prev.currentTurnIndex !== expectedTurnIndex ||
        (prev.phase !== 'user_turn' && prev.phase !== 'user_starting')
      ) {
        return;
      }
      clearTimers();

      const nextState = commitMachine({ type: 'USER_TURN_FINISHED' });

      void (async () => {
        await recitation.stopScopedTurnRecitation({ keepHighlights: true });
        if (unmountedRef.current || sessionTokenRef.current !== expectedToken) return;

        if (nextState.phase === 'completed') {
          await handleSessionCompleted(
            tCurrent('modeBar.alternate.completeNotice', { turns: nextState.turns.length })
          );
          return;
        }

        const nextTurn = nextState.turns[nextState.currentTurnIndex];
        if (!nextTurn) return;

        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        handoffTimerRef.current = setTimeout(() => {
          handoffTimerRef.current = null;
          if (unmountedRef.current || sessionTokenRef.current !== expectedToken) return;
          if (activePageRef.current !== nextTurn.startPage) {
            requestPage(nextTurn.startPage);
          }
          void executeTurnRef.current(nextState.currentTurnIndex, expectedToken);
        }, USER_TO_QARI_TEARDOWN_MS);
      })();
    },
    [
      activePageRef,
      clearTimers,
      commitMachine,
      handleSessionCompleted,
      recitation,
      requestPage,
    ]
  );

  const handleUserWordLocked = useCallback(
    (
      turn: AlternateTurn,
      word: WordRef,
      errorGateActive: boolean,
      expectedToken: number
    ) => {
      if (unmountedRef.current || sessionTokenRef.current !== expectedToken) return;
      const current = machineRef.current;
      if (
        current.currentTurnIndex !== turn.index ||
        !isMicCapturePhase(current.phase)
      ) {
        return;
      }

      if (tailSettleTimerRef.current) {
        clearTimeout(tailSettleTimerRef.current);
        tailSettleTimerRef.current = null;
      }

      const completion = isUserTurnFinalWordLocked({
        turn,
        word,
        errorGateActive,
      });

      if (completion === 'overshoot') {
        handleUserTurnFinished(expectedToken, turn.index);
        return;
      }
      if (completion === 'exact-final') {
        tailSettleTimerRef.current = setTimeout(() => {
          tailSettleTimerRef.current = null;
          handleUserTurnFinished(expectedToken, turn.index);
        }, EXACT_FINAL_SETTLE_MS);
        return;
      }
      if (completion === 'penultimate-long-ayah') {
        tailSettleTimerRef.current = setTimeout(() => {
          tailSettleTimerRef.current = null;
          handleUserTurnFinished(expectedToken, turn.index);
        }, PENULTIMATE_FINAL_SETTLE_MS);
      }
    },
    [handleUserTurnFinished]
  );

  const executeTurn = useCallback(
    async (turnIndex: number, expectedToken: number) => {
      if (unmountedRef.current || sessionTokenRef.current !== expectedToken) return;
      const state = machineRef.current;
      if (state.currentTurnIndex !== turnIndex) return;
      const turn = state.turns[turnIndex];
      if (!turn) return;

      const execSeq = ++turnExecSeqRef.current;
      const isStale = () =>
        unmountedRef.current ||
        sessionTokenRef.current !== expectedToken ||
        turnExecSeqRef.current !== execSeq;

      const upcomingQari = getUpcomingQariTurnAyahs(state.turns, turnIndex + 1, 2);
      if (upcomingQari.length > 0) {
        void qari.prefetchAyahs(upcomingQari, effectiveQariIdRef.current);
      }

      if (turn.speaker === 'qari') {
        await recitation.stopScopedTurnRecitation({ keepHighlights: true });
        if (isStale()) return;

        if (activePageRef.current !== turn.startPage) {
          requestPage(turn.startPage);
        }
        revealTurnAyahs(turn);
        setActiveQariTurnWord(null);

        const turnQueue = buildQariQueueForTurn(turn);
        await qari.startOneShotQueue({
          queue: turnQueue,
          reciterId: effectiveQariIdRef.current,
          speed: playbackSpeedRef.current,
          forTurnHandoff: true,
          onWordChange: (w) => {
            if (isStale()) return;
            setActiveQariTurnWord(w);
          },
          onPlayingStarted: () => {
            if (isStale()) return;
            commitMachine({ type: 'QARI_AUDIO_PLAYING' });
          },
          onComplete: () => {
            if (isStale()) return;
            handleQariTurnFinished(expectedToken, turn.index);
          },
          onError: (msg) => {
            if (isStale()) return;
            handleTurnFailure(msg, expectedToken);
          },
        });
        return;
      }

      // speaker === 'user' -> ensure speaker is strictly silent and audio session allows recording
      await qari.prepareForExternalRecording();
      if (isStale()) return;

      const started = await recitation.startScopedTurnRecitation({
        passage: {
          surah: turn.surah,
          fromAyah: turn.fromAyah,
          toAyah: turn.toAyah,
        },
        startPage: turn.startPage,
        preserveHighlights: true,
        onTurnWordLocked: (word, gateActive) => {
          if (isStale()) return;
          handleUserWordLocked(turn, word, gateActive, expectedToken);
        },
        onTurnGateCleared: (lastWord) => {
          if (isStale()) return;
          if (lastWord) {
            handleUserWordLocked(turn, lastWord, false, expectedToken);
          }
        },
        onTurnCheckerBlocked: () => {
          if (isStale()) return;
          if (tailSettleTimerRef.current) {
            clearTimeout(tailSettleTimerRef.current);
            tailSettleTimerRef.current = null;
          }
        },
        onTurnEngineError: (msg) => {
          if (isStale()) return;
          handleTurnFailure(msg, expectedToken);
        },
      });

      if (isStale()) return;
      if (!started) {
        await recitation.finishAlternateTelemetry(activePageRef.current);
        commitMachine({ type: 'STOP' });
        return;
      }
      commitMachine({ type: 'MIC_LISTENING' });
    },
    [
      activePageRef,
      commitMachine,
      handleQariTurnFinished,
      handleTurnFailure,
      handleUserWordLocked,
      qari,
      recitation,
      requestPage,
      revealTurnAyahs,
    ]
  );
  executeTurnRef.current = executeTurn;

  const startAlternate = useCallback(async () => {
    const turns = buildAlternateTurnQueue({
      segments: altTarget.segments,
      turnUnit: effectiveTurnUnit,
      starter,
    });
    if (turns.length === 0) return;

    const token = ++sessionTokenRef.current;
    turnExecSeqRef.current += 1;
    clearTimers();
    setStatusMessage(null);
    setActiveQariTurnWord(null);
    setVisibleAyahKeys({});
    reveal.resetProgressForSessionStart();
    qari.stopPlayback();
    await recitation.stopListening();

    if (unmountedRef.current || sessionTokenRef.current !== token) return;

    const firstTurn = turns[0]!;
    recitation.beginAlternateTelemetry({
      surah: firstTurn.surah,
      fromAyah: firstTurn.fromAyah,
      toAyah: turns[turns.length - 1]!.surah === firstTurn.surah
        ? turns[turns.length - 1]!.toAyah
        : firstTurn.toAyah,
    });

    commitMachine({
      type: 'START',
      turns,
      loopPassage: loopPassageRef.current,
    });
    await executeTurn(0, token);
  }, [
    altTarget.segments,
    clearTimers,
    commitMachine,
    effectiveTurnUnit,
    executeTurn,
    qari,
    recitation,
    reveal,
    starter,
  ]);

  const stopAlternate = useCallback(async () => {
    sessionTokenRef.current += 1;
    turnExecSeqRef.current += 1;
    clearTimers();
    setActiveQariTurnWord(null);
    setVisibleAyahKeys({});
    setStatusMessage(null);
    qari.stopPlayback();
    await recitation.stopScopedTurnRecitation({ keepHighlights: false });
    await recitation.finishAlternateTelemetry(activePageRef.current);
    commitMachine({ type: 'STOP' });
  }, [activePageRef, clearTimers, commitMachine, qari, recitation]);

  const stopAlternateSync = useCallback(() => {
    void stopAlternate();
  }, [stopAlternate]);

  const pauseAlternate = useCallback(async () => {
    if (!isAlternateSessionActivePhase(machineRef.current.phase)) return;
    if (machineRef.current.phase === 'paused') return;
    sessionTokenRef.current += 1;
    turnExecSeqRef.current += 1;
    clearTimers();
    setActiveQariTurnWord(null);
    qari.stopPlayback();
    await recitation.stopScopedTurnRecitation({ keepHighlights: true });
    commitMachine({ type: 'PAUSE' });
  }, [clearTimers, commitMachine, qari, recitation]);

  const resumeAlternate = useCallback(async () => {
    if (machineRef.current.phase !== 'paused') {
      await startAlternate();
      return;
    }
    const token = ++sessionTokenRef.current;
    turnExecSeqRef.current += 1;
    clearTimers();
    setStatusMessage(null);
    const next = commitMachine({ type: 'RESUME' });
    await executeTurn(next.currentTurnIndex, token);
  }, [clearTimers, commitMachine, executeTurn, startAlternate]);

  const togglePlayPause = useCallback(async () => {
    const p: AlternatePhase = machineRef.current.phase;
    if (p === 'idle' || p === 'completed' || p === 'error') {
      await startAlternate();
      return;
    }
    if (p === 'paused') {
      await resumeAlternate();
      return;
    }
    await pauseAlternate();
  }, [pauseAlternate, resumeAlternate, startAlternate]);

  const skipTurn = useCallback(async () => {
    const prevState = machineRef.current;
    if (!isAlternateSessionActivePhase(prevState.phase) && prevState.phase !== 'paused') {
      return;
    }
    const token = ++sessionTokenRef.current;
    turnExecSeqRef.current += 1;
    clearTimers();
    setActiveQariTurnWord(null);
    qari.stopPlayback();
    await recitation.stopScopedTurnRecitation({ keepHighlights: true });
    if (unmountedRef.current || sessionTokenRef.current !== token) return;

    void Haptics.selectionAsync().catch(() => {});
    const next = commitMachine({ type: 'SKIP_TURN' });
    if (next.phase === 'completed') {
      await handleSessionCompleted(
        tCurrent('modeBar.alternate.completeNotice', { turns: next.turns.length })
      );
      return;
    }
    await executeTurn(next.currentTurnIndex, token);
  }, [clearTimers, commitMachine, executeTurn, handleSessionCompleted, qari, recitation]);

  const selectTurnUnit = useCallback(
    (unit: AlternateTurnUnit) => {
      if (isAlternateSessionActivePhase(machineRef.current.phase)) return;
      if (unit === 'page') {
        if (
          !allowPageUnit &&
          targetSurahMeta &&
          targetSurahMeta.endPage > targetSurahMeta.startPage
        ) {
          const surahId = targetSurahMeta.id;
          const currentAnchored = Math.max(
            targetSurahMeta.startPage,
            Math.min(targetSurahMeta.endPage, activePageRef.current)
          );
          const firstPage =
            currentAnchored >= targetSurahMeta.endPage
              ? Math.max(targetSurahMeta.startPage, currentAnchored - 1)
              : currentAnchored;
          const secondPage = Math.min(targetSurahMeta.endPage, firstPage + 1);
          const firstSeg = getPageAyahRanges(getMushafPage(firstPage)).find(
            (r) => r.surah === surahId
          );
          const secondSeg = getPageAyahRanges(getMushafPage(secondPage)).find(
            (r) => r.surah === surahId
          );
          const fromAyah = firstSeg?.fromAyah ?? 1;
          const toAyah = secondSeg?.toAyah ?? targetSurahMeta.versesCount;
          setAltScopeState('ayah-range');
          const nextRange = normalizeAyahRange({ surah: surahId, fromAyah, toAyah });
          setAltAyahRangeState(nextRange);
          setTurnUnitState('page');
          turnUnitRef.current = 'page';
          patchUxState({
            altScope: 'ayah-range',
            altAyahRange: nextRange,
            turnSize: 'page',
          });
          return;
        }
        setTurnUnitState('page');
        turnUnitRef.current = 'page';
        patchUxState({ turnSize: 'page' });
        return;
      }
      if (unit === 'half-page') {
        setTurnUnitState('half-page');
        turnUnitRef.current = 'half-page';
        patchUxState({ turnSize: 'half-page' });
        return;
      }
      const clamped = clampCustomAyahTurnUnit(unit);
      setTurnUnitState(clamped);
      turnUnitRef.current = clamped;
      patchUxState({ turnSize: clamped });
    },
    [activePageRef, allowPageUnit, targetSurahMeta]
  );

  const cycleTurnUnit = useCallback(() => {
    if (isAlternateSessionActivePhase(machineRef.current.phase)) return;
    const next = nextTurnUnit(turnUnitRef.current, allowPageUnit);
    turnUnitRef.current = next;
    setTurnUnitState(next);
    patchUxState({ turnSize: next });
  }, [allowPageUnit]);

  const toggleStarter = useCallback(() => {
    if (isAlternateSessionActivePhase(machineRef.current.phase)) return;
    const next: AlternateStarter = starterRef.current === 'qari' ? 'user' : 'qari';
    starterRef.current = next;
    setStarterState(next);
    patchUxState({ starter: next });
  }, []);

  const toggleLoopPassage = useCallback(() => {
    const next = !loopPassageRef.current;
    loopPassageRef.current = next;
    setLoopPassageState(next);
    patchUxState({ altLoopPassage: next });
  }, []);

  const clearStatusMessage = useCallback(() => {
    setStatusMessage(null);
    if (machineRef.current.phase === 'error' || machineRef.current.phase === 'completed') {
      commitMachine({ type: 'STOP' });
    }
  }, [commitMachine]);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      sessionTokenRef.current += 1;
      turnExecSeqRef.current += 1;
      clearTimers();
    };
  }, [clearTimers]);

  const isSessionActive = isAlternateSessionActivePhase(machine.phase);
  const currentTurn: AlternateTurn | null = isSessionActive
    ? machine.turns[machine.currentTurnIndex] ?? null
    : null;

  const activeQariTurnAyahs: ReadonlyArray<{ surah: number; ayah: number }> | null =
    useMemo(() => {
      if (!currentTurn || !isSpeakerAudioPhase(machine.phase)) return null;
      const out: { surah: number; ayah: number }[] = [];
      for (let a = currentTurn.fromAyah; a <= currentTurn.toAyah; a++) {
        out.push({ surah: currentTurn.surah, ayah: a });
      }
      return out;
    }, [currentTurn, machine.phase]);

  const progressFraction =
    machine.turns.length > 0 && isSessionActive
      ? Math.min(1, (machine.currentTurnIndex + 1) / machine.turns.length)
      : 0;

  return {
    altScope,
    setAltScope,
    altAyahRange,
    setAltAyahRange,
    altSurahId,
    setAltSurahId,
    altTarget,
    allowPageUnit,
    canSelectPageTurnUnit,
    turnUnit: effectiveTurnUnit,
    setTurnUnit: selectTurnUnit,
    cycleTurnUnit,
    starter,
    setStarter,
    toggleStarter,
    loopPassage,
    toggleLoopPassage,
    previewTurns,
    effectiveQariProfile,
    fellBackFromUnsupportedQari: qariResolution.fellBackFromUnsupported,
    phase: machine.phase,
    turns: machine.turns,
    currentTurn,
    currentTurnIndex: machine.currentTurnIndex,
    isSessionActive,
    isQariSpeaking: isSpeakerAudioPhase(machine.phase),
    isUserMicActive: isMicCapturePhase(machine.phase),
    activeQariTurnAyahs,
    activeQariTurnWord,
    visibleAyahKeys,
    progressFraction,
    statusMessage,
    clearStatusMessage,
    startAlternate,
    pauseAlternate,
    resumeAlternate,
    togglePlayPause,
    skipTurn,
    stopAlternate,
    stopAlternateSync,
  };
}
