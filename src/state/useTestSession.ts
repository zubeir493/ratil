import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';
import type { WordRef } from '@tilawa/core';
import { getQariById, type QariProfile } from '@/audio/qariAudio';
import { getRatilDatabase } from '@/data/db';
import {
  TOTAL_MUSHAF_PAGES,
  ayahCoordKey,
  getMushafPage,
  matchesWordRef,
  type MushafPageData,
} from '@/data/mushafRepository';
import { getAlternateQariCatalog, resolveAlternateQariId } from '@/hifdh/alternateEngine';
import {
  AUTO_NEXT_QUESTION_MS,
  applyHintTokenToAttempt,
  applyLockedWordToAttempt,
  buildContinuousQuestionPageData,
  buildTestPromptDeck,
  buildWeakSpotPool,
  createInitialPromptAttempts,
  finalizePromptAttempt,
  formatTestScopeLabel,
  getNextHintToken,
  getQuestionPageNumbers,
  isPromptContinuationCompleted,
  summarizeTestExam,
  type ContinuationAyahsOption,
  type PromptAttemptResult,
  type QuizWordToken,
  type TestExamSummary,
  type TestLengthOption,
  type TestPromptItem,
  type TestPromptType,
  type TestQuestionSpan,
  type TestQuizConfig,
  type TestScopeType,
  type TestViewPhase,
  type WeakSpotDatabaseSnapshot,
} from '@/hifdh/testEngine';
import type { useQariPlayer } from '@/state/useQariPlayer';
import { tCurrent, useI18n } from '@/i18n/useI18n';
import type { useRecitationSession } from '@/state/useRecitationSession';
import { loadUxStateSync, patchUxState } from '@/state/uxPersistence';
import type { AlwaysVisibleUpToRef } from '@/ui/components/MushafPage';

const INTRO_BEAT_MS = 580;
const AUDIO_TO_MIC_DECAY_MS = 280;
const EXACT_FINAL_SETTLE_MS = 480;
const PENULTIMATE_FINAL_SETTLE_MS = 1800;

export interface UseTestSessionOptions {
  active: boolean;
  activePage: number;
  activePageRef: React.MutableRefObject<number>;
  activePageData: MushafPageData;
  requestPage: (page: number) => void;
  qari: ReturnType<typeof useQariPlayer>;
  recitation: ReturnType<typeof useRecitationSession>;
}

const EMPTY_WEAK_SNAPSHOT: WeakSpotDatabaseSnapshot = {
  dueCards: [],
  heatmaps: [],
  wordEvents: [],
  ranges: [],
  fallbackPage: 1,
};

export function useTestSession({
  active,
  activePage,
  activePageRef,
  activePageData,
  requestPage,
  qari,
  recitation,
}: UseTestSessionOptions) {
  const { language, t, formatSurahName } = useI18n();
  const qariResolution = useMemo(
    () => resolveAlternateQariId(qari.qariId),
    [qari.qariId]
  );

  const [initialUx] = useState(() => loadUxStateSync());
  const [config, setConfig] = useState<TestQuizConfig>(() => ({
    scope: initialUx.testScope,
    surahId: initialUx.testSurahId,
    juzNumber: initialUx.testJuzNumber,
    fromPage: initialUx.testFromPage,
    toPage: initialUx.testToPage,
    questionCount: initialUx.testQuestionCount,
    continuationLength: initialUx.testContinuationLength,
    promptType: initialUx.testPromptType,
    qariId: qariResolution.qariId,
  }));

  const [viewPhase, setViewPhase] = useState<TestViewPhase>('setup');
  const [setupModalOpen, setSetupModalOpen] = useState(false);
  const [introBeat, setIntroBeat] = useState(3);
  const [weakSnapshot, setWeakSnapshot] = useState<WeakSpotDatabaseSnapshot>(EMPTY_WEAK_SNAPSHOT);
  const [loadingWeakData, setLoadingWeakData] = useState(false);

  const [prompts, setPrompts] = useState<TestPromptItem[]>([]);
  const [attempts, setAttempts] = useState<PromptAttemptResult[]>([]);
  const [currentPromptIndex, setCurrentPromptIndex] = useState(0);
  const [promptCompletedWaitingNext, setPromptCompletedWaitingNext] = useState(false);
  const [autoAdvanceRemainingMs, setAutoAdvanceRemainingMs] = useState(AUTO_NEXT_QUESTION_MS);
  const [autoAdvancePaused, setAutoAdvancePaused] = useState(false);
  const [isPlayingAudioPrompt, setIsPlayingAudioPrompt] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [examSummary, setExamSummary] = useState<TestExamSummary | null>(null);
  const [finalizingExam, setFinalizingExam] = useState(false);
  const [activeRunScopeLabel, setActiveRunScopeLabel] = useState<string | null>(null);

  const viewPhaseRef = useRef(viewPhase);
  viewPhaseRef.current = viewPhase;
  const configRef = useRef(config);
  configRef.current = config;
  const promptsRef = useRef(prompts);
  promptsRef.current = prompts;
  const attemptsRef = useRef(attempts);
  attemptsRef.current = attempts;
  const currentIdxRef = useRef(currentPromptIndex);
  currentIdxRef.current = currentPromptIndex;
  const promptCompletedRef = useRef(promptCompletedWaitingNext);
  promptCompletedRef.current = promptCompletedWaitingNext;

  const sessionTokenRef = useRef(0);
  const audioExecSeqRef = useRef(0);
  const unmountedRef = useRef(false);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const introTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoAdvanceIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoAdvanceDeadlineRef = useRef<number>(0);
  const autoAdvanceRemainingRef = useRef<number>(AUTO_NEXT_QUESTION_MS);
  const seenConfirmedIdsRef = useRef<Set<string>>(new Set());
  const seenResolvedIdsRef = useRef<Set<string>>(new Set());
  const seenHesitationIdsRef = useRef<Set<string>>(new Set());

  const clearSettleTimer = useCallback(() => {
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }, []);

  const clearIntroTimer = useCallback(() => {
    if (introTimerRef.current) {
      clearTimeout(introTimerRef.current);
      introTimerRef.current = null;
    }
  }, []);

  const clearAutoAdvanceTimer = useCallback(() => {
    if (autoAdvanceIntervalRef.current) {
      clearInterval(autoAdvanceIntervalRef.current);
      autoAdvanceIntervalRef.current = null;
    }
    autoAdvanceDeadlineRef.current = 0;
  }, []);

  const clearAllTimers = useCallback(() => {
    clearSettleTimer();
    clearIntroTimer();
    clearAutoAdvanceTimer();
  }, [clearAutoAdvanceTimer, clearIntroTimer, clearSettleTimer]);

  const refreshWeakData = useCallback(async () => {
    setLoadingWeakData(true);
    try {
      const db = await getRatilDatabase();
      const [dueCards, heatmaps, wordEvents, ranges] = await Promise.all([
        db.getDueFSRSCards(new Date()),
        db.getAllPageHeatmaps(new Date()),
        db.getWordEventLogs({ eventType: 'all', limit: 150 }),
        db.getHifdhRanges(new Date()),
      ]);
      if (!unmountedRef.current) {
        setWeakSnapshot({
          dueCards,
          heatmaps,
          wordEvents,
          ranges,
          fallbackPage: activePageRef.current,
        });
      }
    } catch {
      // Keep non-fatal fallback
    } finally {
      if (!unmountedRef.current) setLoadingWeakData(false);
    }
  }, [activePageRef]);

  useEffect(() => {
    if (active) {
      void refreshWeakData();
    }
  }, [active, recitation.heatmapRevision, refreshWeakData]);

  const prevSyncedPageRef = useRef(activePage);
  useEffect(() => {
    if (viewPhase !== 'setup') return;
    if (prevSyncedPageRef.current === activePage) {
      if (!configRef.current.qariId && qariResolution.qariId) {
        setConfig((prev) => ({ ...prev, qariId: qariResolution.qariId }));
      }
      return;
    }
    prevSyncedPageRef.current = activePage;
    setConfig((prev) => ({
      ...prev,
      surahId: activePageData.surahs.includes(prev.surahId)
        ? prev.surahId
        : (activePageData.primaryPassage?.surah ?? activePageData.surahs[0] ?? 1),
      qariId: prev.qariId || qariResolution.qariId,
    }));
  }, [activePage, activePageData, qariResolution.qariId, viewPhase]);

  const effectiveQariCatalog = useMemo(() => getAlternateQariCatalog(), []);
  const effectiveQariProfile: QariProfile = useMemo(() => {
    const resolved = resolveAlternateQariId(config.qariId);
    return getQariById(resolved.qariId);
  }, [config.qariId]);

  const weakInfo = useMemo(
    () => buildWeakSpotPool({ ...weakSnapshot, fallbackPage: activePage }),
    [activePage, weakSnapshot]
  );

  const previewDeckInfo = useMemo(
    () => buildTestPromptDeck(config, { ...weakSnapshot, fallbackPage: activePage }),
    [activePage, config, weakSnapshot]
  );

  const currentPrompt: TestPromptItem | null =
    viewPhase === 'active' || viewPhase === 'countdown'
      ? prompts[currentPromptIndex] ?? null
      : null;
  const currentAttempt: PromptAttemptResult | null =
    viewPhase === 'active' || viewPhase === 'countdown'
      ? attempts[currentPromptIndex] ?? null
      : null;

  const commitAttempts = useCallback(
    (updater: (prev: PromptAttemptResult[]) => PromptAttemptResult[]) => {
      const next = updater(attemptsRef.current);
      attemptsRef.current = next;
      setAttempts(next);
      return next;
    },
    []
  );

  const updateAttemptAt = useCallback(
    (index: number, updater: (cur: PromptAttemptResult) => PromptAttemptResult) => {
      commitAttempts((prev) => {
        const cur = prev[index];
        if (!cur) return prev;
        const updated = updater(cur);
        if (updated === cur) return prev;
        const next = [...prev];
        next[index] = updated;
        return next;
      });
    },
    [commitAttempts]
  );

  const nextPromptRef = useRef<() => Promise<void>>(async () => {});
  const playAudioPromptRef = useRef<
    (promptIndex: number, expectedToken: number, autoArmMic?: boolean) => Promise<void>
  >(async () => {});
  const startRecitingRef = useRef<(forceStart?: boolean) => Promise<void>>(async () => {});

  const startAutoAdvanceClock = useCallback(
    (initialRemainingMs: number, expectedToken: number, promptIdx: number) => {
      clearAutoAdvanceTimer();
      const clampedMs = Math.max(0, initialRemainingMs);
      autoAdvanceRemainingRef.current = clampedMs;
      setAutoAdvanceRemainingMs(clampedMs);
      setAutoAdvancePaused(false);
      if (clampedMs === 0) {
        void nextPromptRef.current();
        return;
      }

      const deadline = Date.now() + clampedMs;
      autoAdvanceDeadlineRef.current = deadline;
      autoAdvanceIntervalRef.current = setInterval(() => {
        if (
          unmountedRef.current ||
          sessionTokenRef.current !== expectedToken ||
          currentIdxRef.current !== promptIdx ||
          viewPhaseRef.current !== 'active'
        ) {
          clearAutoAdvanceTimer();
          return;
        }
        const remaining = Math.max(0, deadline - Date.now());
        autoAdvanceRemainingRef.current = remaining;
        setAutoAdvanceRemainingMs(remaining);
        if (remaining <= 0) {
          clearAutoAdvanceTimer();
          void nextPromptRef.current();
        }
      }, 100);
    },
    [clearAutoAdvanceTimer]
  );

  const toggleAutoAdvancePause = useCallback(() => {
    if (!promptCompletedRef.current || viewPhaseRef.current !== 'active') return;
    triggerHapticLight();
    setAutoAdvancePaused((paused) => {
      if (!paused) {
        // Freeze remaining countdown safely
        const rem = Math.max(
          200,
          autoAdvanceDeadlineRef.current > 0
            ? autoAdvanceDeadlineRef.current - Date.now()
            : autoAdvanceRemainingRef.current
        );
        clearAutoAdvanceTimer();
        autoAdvanceRemainingRef.current = rem;
        setAutoAdvanceRemainingMs(rem);
        return true;
      }
      startAutoAdvanceClock(
        autoAdvanceRemainingRef.current,
        sessionTokenRef.current,
        currentIdxRef.current
      );
      return false;
    });
  }, [clearAutoAdvanceTimer, startAutoAdvanceClock]);

  const handlePromptAutoCompleted = useCallback(
    (expectedToken: number, promptIdx: number) => {
      if (unmountedRef.current || sessionTokenRef.current !== expectedToken) return;
      if (currentIdxRef.current !== promptIdx || viewPhaseRef.current !== 'active') return;
      if (promptCompletedRef.current) return;
      clearSettleTimer();

      const completedPrompt = promptsRef.current[promptIdx];
      updateAttemptAt(promptIdx, (cur) => {
        let finalized = cur;
        if (completedPrompt && completedPrompt.continuationAyahs.length > 0) {
          const lastAyah =
            completedPrompt.continuationAyahs[completedPrompt.continuationAyahs.length - 1]!;
          const lastTok = lastAyah.tokens[lastAyah.tokens.length - 1];
          if (lastTok) {
            finalized = applyLockedWordToAttempt(completedPrompt, finalized, {
              surah: lastTok.surah,
              ayah: lastTok.ayah,
              word: lastTok.wordEnd ?? lastTok.word,
            });
          }
        }
        return finalizePromptAttempt(finalized, 'completed');
      });
      promptCompletedRef.current = true;
      setPromptCompletedWaitingNext(true);
      setStatusMessage(null);
      startAutoAdvanceClock(AUTO_NEXT_QUESTION_MS, expectedToken, promptIdx);

      void (async () => {
        await recitation.stopScopedTurnRecitation({ keepHighlights: true });
        if (unmountedRef.current || sessionTokenRef.current !== expectedToken) return;
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          () => {}
        );
      })();
    },
    [clearSettleTimer, recitation, startAutoAdvanceClock, updateAttemptAt]
  );

  const playAudioPrompt = useCallback(
    async (promptIndex: number, expectedToken: number, autoArmMic = true) => {
      if (unmountedRef.current || sessionTokenRef.current !== expectedToken) return;
      const prompt = promptsRef.current[promptIndex];
      if (!prompt) return;

      const execSeq = ++audioExecSeqRef.current;
      const isStale = () =>
        unmountedRef.current ||
        sessionTokenRef.current !== expectedToken ||
        audioExecSeqRef.current !== execSeq;

      clearSettleTimer();
      clearAutoAdvanceTimer();
      setPromptCompletedWaitingNext(false);
      await recitation.stopScopedTurnRecitation({ keepHighlights: true });
      if (isStale()) return;

      if (activePageRef.current !== prompt.promptRef.page) {
        requestPage(prompt.promptRef.page);
      }

      setIsPlayingAudioPrompt(true);
      setStatusMessage(
        tCurrent('test.listeningQari', {
          reciter:
            language === 'ar' ? effectiveQariProfile.nameAr : effectiveQariProfile.shortName,
        })
      );

      await qari.startOneShotQueue({
        queue: [
          {
            surah: prompt.promptRef.surah,
            ayah: prompt.promptRef.ayah,
            page: prompt.promptRef.page,
          },
        ],
        reciterId: effectiveQariProfile.id,
        speed: qari.playbackSpeed,
        forTurnHandoff: true,
        onPlayingStarted: () => {
          if (isStale()) return;
          setIsPlayingAudioPrompt(true);
        },
        onComplete: () => {
          if (isStale()) return;
          setIsPlayingAudioPrompt(false);
          void (async () => {
            await qari.prepareForExternalRecording();
            if (isStale()) return;
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            if (autoArmMic) {
              setTimeout(() => {
                if (isStale() || viewPhaseRef.current !== 'active') return;
                void startRecitingRef.current(true);
              }, AUDIO_TO_MIC_DECAY_MS);
            } else {
              setStatusMessage(tCurrent('test.reciteFromMemory'));
            }
          })();
        },
        onError: (msg) => {
          if (isStale()) return;
          setIsPlayingAudioPrompt(false);
          setStatusMessage(msg);
          void qari.prepareForExternalRecording();
        },
      });
    },
    [
      activePageRef,
      clearAutoAdvanceTimer,
      clearSettleTimer,
      effectiveQariProfile.id,
      effectiveQariProfile.nameAr,
      effectiveQariProfile.shortName,
      language,
      qari,
      recitation,
      requestPage,
    ]
  );
  playAudioPromptRef.current = playAudioPrompt;

  const startRecitingCurrentPrompt = useCallback(
    async (forceStart = false) => {
      if (viewPhaseRef.current !== 'active') return;
      const token = sessionTokenRef.current;
      const promptIdx = currentIdxRef.current;
      const prompt = promptsRef.current[promptIdx];
      if (!prompt) return;

      if (!forceStart && (recitation.isListening || recitation.startingMic)) {
        await recitation.stopScopedTurnRecitation({ keepHighlights: true });
        return;
      }

      const execSeq = ++audioExecSeqRef.current;
      const isStale = () =>
        unmountedRef.current ||
        sessionTokenRef.current !== token ||
        audioExecSeqRef.current !== execSeq;

      clearSettleTimer();
      clearAutoAdvanceTimer();
      promptCompletedRef.current = false;
      setPromptCompletedWaitingNext(false);
      setAutoAdvancePaused(false);
      setIsPlayingAudioPrompt(false);
      await qari.prepareForExternalRecording();
      if (isStale()) return;

      setStatusMessage(tCurrent('test.reciteFromMemoryWait'));

      const started = await recitation.startScopedTurnRecitation({
        passage: prompt.continuationRange,
        startPage: prompt.continuationRange.startPage,
        preserveHighlights: true,
        onTurnWordLocked: (word, gateActive, isOvershoot) => {
          if (isStale() || currentIdxRef.current !== promptIdx) return;

          clearSettleTimer();
          if (!isOvershoot) {
            updateAttemptAt(promptIdx, (cur) =>
              applyLockedWordToAttempt(prompt, cur, word, { contiguousOnly: true })
            );
          } else {
            updateAttemptAt(promptIdx, (cur) =>
              applyLockedWordToAttempt(prompt, cur, word)
            );
          }

          const check = isPromptContinuationCompleted({
            prompt,
            word,
            errorGateActive: gateActive,
          });
          if (check === 'overshoot') {
            handlePromptAutoCompleted(token, promptIdx);
          } else if (check === 'exact-final') {
            settleTimerRef.current = setTimeout(() => {
              settleTimerRef.current = null;
              handlePromptAutoCompleted(token, promptIdx);
            }, EXACT_FINAL_SETTLE_MS);
          } else if (check === 'penultimate-long-ayah') {
            settleTimerRef.current = setTimeout(() => {
              settleTimerRef.current = null;
              handlePromptAutoCompleted(token, promptIdx);
            }, PENULTIMATE_FINAL_SETTLE_MS);
          }
        },
        onTurnGateCleared: (lastWord) => {
          if (isStale() || currentIdxRef.current !== promptIdx || !lastWord) return;
          updateAttemptAt(promptIdx, (cur) =>
            applyLockedWordToAttempt(prompt, cur, lastWord)
          );
          const check = isPromptContinuationCompleted({
            prompt,
            word: lastWord,
            errorGateActive: false,
          });
          if (check === 'exact-final' || check === 'overshoot') {
            settleTimerRef.current = setTimeout(() => {
              settleTimerRef.current = null;
              handlePromptAutoCompleted(token, promptIdx);
            }, EXACT_FINAL_SETTLE_MS);
          }
        },
        onTurnCheckerBlocked: () => {
          clearSettleTimer();
        },
        onTurnCheckerConfirmed: (words, event) => {
          if (isStale() || currentIdxRef.current !== promptIdx) return;
          const eventKey = `${promptIdx}:${event.id}`;
          const firstSeen = !seenConfirmedIdsRef.current.has(eventKey);
          seenConfirmedIdsRef.current.add(eventKey);

          updateAttemptAt(promptIdx, (cur) => {
            const nextConfirmed = { ...cur.confirmedWordIds };
            for (const ayahBlock of prompt.continuationAyahs) {
              for (const tok of ayahBlock.tokens) {
                if (
                  words.some((w) =>
                    matchesWordRef({ ...tok, glyphs: '', advance: 0, pageWordIndex: 0 }, w)
                  )
                ) {
                  nextConfirmed[tok.id] = true;
                }
              }
            }
            return {
              ...cur,
              confirmedWordIds: nextConfirmed,
              confirmedCount: firstSeen ? cur.confirmedCount + 1 : cur.confirmedCount,
            };
          });
        },
        onTurnCheckerResolved: (words, eventId) => {
          if (isStale() || currentIdxRef.current !== promptIdx) return;
          const eventKey = `${promptIdx}:${eventId}`;
          const firstSeen = !seenResolvedIdsRef.current.has(eventKey);
          seenResolvedIdsRef.current.add(eventKey);

          updateAttemptAt(promptIdx, (cur) => {
            const nextResolved = { ...cur.resolvedWordIds };
            for (const ayahBlock of prompt.continuationAyahs) {
              for (const tok of ayahBlock.tokens) {
                if (
                  words.some((w) =>
                    matchesWordRef({ ...tok, glyphs: '', advance: 0, pageWordIndex: 0 }, w)
                  )
                ) {
                  nextResolved[tok.id] = true;
                }
              }
            }
            return {
              ...cur,
              resolvedWordIds: nextResolved,
              resolvedCount: firstSeen ? cur.resolvedCount + 1 : cur.resolvedCount,
            };
          });
        },
        onTurnHesitation: (word, eventId) => {
          if (isStale() || currentIdxRef.current !== promptIdx) return;
          const eventKey = `${promptIdx}:${eventId}`;
          const firstSeen = !seenHesitationIdsRef.current.has(eventKey);
          seenHesitationIdsRef.current.add(eventKey);

          updateAttemptAt(promptIdx, (cur) => {
            const nextHes = { ...cur.hesitationWordIds };
            for (const ayahBlock of prompt.continuationAyahs) {
              for (const tok of ayahBlock.tokens) {
                if (matchesWordRef({ ...tok, glyphs: '', advance: 0, pageWordIndex: 0 }, word)) {
                  nextHes[tok.id] = true;
                }
              }
            }
            return {
              ...cur,
              hesitationWordIds: nextHes,
              hesitationCount: firstSeen ? cur.hesitationCount + 1 : cur.hesitationCount,
            };
          });
        },
        onTurnEngineError: (msg) => {
          if (isStale()) return;
          setStatusMessage(msg);
        },
      });

      if (isStale()) return;
      if (!started) {
        setStatusMessage(tCurrent('test.modelNotReady'));
      }
    },
    [
      clearAutoAdvanceTimer,
      clearSettleTimer,
      handlePromptAutoCompleted,
      qari,
      recitation,
      updateAttemptAt,
    ]
  );
  startRecitingRef.current = startRecitingCurrentPrompt;

  const beginPromptExecution = useCallback(
    (promptIndex: number, expectedToken: number) => {
      if (unmountedRef.current || sessionTokenRef.current !== expectedToken) return;
      const prompt = promptsRef.current[promptIndex];
      if (!prompt) return;

      clearIntroTimer();
      viewPhaseRef.current = 'active';
      setViewPhase('active');
      requestPage(prompt.promptRef.page);

      if (configRef.current.promptType === 'audio') {
        void playAudioPromptRef.current(promptIndex, expectedToken, true);
      } else {
        void startRecitingRef.current(true);
      }
    },
    [clearIntroTimer, requestPage]
  );

  const finishExam = useCallback(
    async (finalAttempts: PromptAttemptResult[]) => {
      const token = ++sessionTokenRef.current;
      audioExecSeqRef.current += 1;
      clearAllTimers();
      setIsPlayingAudioPrompt(false);
      promptCompletedRef.current = false;
      setPromptCompletedWaitingNext(false);
      setFinalizingExam(true);

      qari.stopPlayback();
      await recitation.stopScopedTurnRecitation({ keepHighlights: false });
      const saveResult = await recitation.finishTestTelemetry(activePageRef.current);

      if (unmountedRef.current || sessionTokenRef.current !== token) return;

      const summary = summarizeTestExam(promptsRef.current, finalAttempts, saveResult);
      setExamSummary(summary);
      setFinalizingExam(false);
      setStatusMessage(null);
      viewPhaseRef.current = 'summary';
      setViewPhase('summary');
      void refreshWeakData();
    },
    [activePageRef, clearAllTimers, qari, recitation, refreshWeakData]
  );

  const startQuiz = useCallback(
    async (override?: Partial<TestQuizConfig>) => {
      const token = ++sessionTokenRef.current;
      audioExecSeqRef.current += 1;
      clearAllTimers();
      seenConfirmedIdsRef.current.clear();
      seenResolvedIdsRef.current.clear();
      seenHesitationIdsRef.current.clear();
      setSetupModalOpen(false);

      const runConfig: TestQuizConfig = override
        ? { ...configRef.current, ...override }
        : configRef.current;
      if (override && override.scope !== 'weak-spots') {
        configRef.current = runConfig;
        setConfig(runConfig);
      }
      setActiveRunScopeLabel(formatTestScopeLabel(runConfig));

      qari.stopPlayback();
      await recitation.stopListening();
      await recitation.stopScopedTurnRecitation({ keepHighlights: false });

      if (unmountedRef.current || sessionTokenRef.current !== token) return;

      const latestWeak = { ...weakSnapshot, fallbackPage: activePageRef.current };
      const built = buildTestPromptDeck(runConfig, latestWeak);
      if (built.prompts.length === 0) {
        setStatusMessage(tCurrent('test.noEligiblePrompts'));
        return;
      }

      const initAttempts = createInitialPromptAttempts(built.prompts);
      promptsRef.current = built.prompts;
      attemptsRef.current = initAttempts;
      currentIdxRef.current = 0;

      setPrompts(built.prompts);
      setAttempts(initAttempts);
      setCurrentPromptIndex(0);
      promptCompletedRef.current = false;
      setPromptCompletedWaitingNext(false);
      setAutoAdvanceRemainingMs(AUTO_NEXT_QUESTION_MS);
      setAutoAdvancePaused(false);
      setIsPlayingAudioPrompt(false);
      setExamSummary(null);
      setStatusMessage(null);

      // Jump Mushaf underneath the 3-2-1 countdown so QPC V4 font renders immediately
      requestPage(built.prompts[0]!.promptRef.page);
      recitation.beginTestTelemetry(built.prompts[0]!.continuationRange);
      // Warm cached ONNX session in parallel with countdown & audio prompt if not ready yet
      void recitation.preloadEngine();

      if (runConfig.promptType === 'audio') {
        const audioQariId = resolveAlternateQariId(runConfig.qariId).qariId;
        const toPrefetch = built.prompts.slice(0, 3).map((p) => ({
          surah: p.promptRef.surah,
          ayah: p.promptRef.ayah,
        }));
        void qari.prefetchAyahs(toPrefetch, audioQariId);
      }

      // Snappy 3-2-1 intro countdown (Tarteel style)
      setIntroBeat(3);
      viewPhaseRef.current = 'countdown';
      setViewPhase('countdown');

      const stepCountdown = (beat: number) => {
        introTimerRef.current = setTimeout(() => {
          introTimerRef.current = null;
          if (unmountedRef.current || sessionTokenRef.current !== token) return;
          if (beat > 1) {
            setIntroBeat(beat - 1);
            void Haptics.selectionAsync().catch(() => {});
            stepCountdown(beat - 1);
          } else {
            beginPromptExecution(0, token);
          }
        }, INTRO_BEAT_MS);
      };
      stepCountdown(3);
    },
    [activePageRef, beginPromptExecution, clearAllTimers, qari, recitation, requestPage, weakSnapshot]
  );

  const skipIntroCountdown = useCallback(() => {
    if (viewPhaseRef.current !== 'countdown') return;
    beginPromptExecution(currentIdxRef.current, sessionTokenRef.current);
  }, [beginPromptExecution]);

  const replayAudioPrompt = useCallback(() => {
    if (viewPhaseRef.current !== 'active') return;
    void playAudioPromptRef.current(currentIdxRef.current, sessionTokenRef.current, true);
  }, []);

  const revealSingleToken = useCallback(
    (tok: QuizWordToken) => {
      if (viewPhaseRef.current !== 'active') return;
      const promptIdx = currentIdxRef.current;
      void Haptics.selectionAsync().catch(() => {});
      updateAttemptAt(promptIdx, (cur) => applyHintTokenToAttempt(cur, tok));
      if (recitation.isListening) {
        recitation.resolveBlockedGateForHint({
          surah: tok.surah,
          ayah: tok.ayah,
          word: tok.wordEnd ?? tok.word,
        });
      }
    },
    [recitation, updateAttemptAt]
  );

  const peekWordById = useCallback(
    (wordId: string) => {
      if (viewPhaseRef.current !== 'active') return;
      const prompt = promptsRef.current[currentIdxRef.current];
      if (!prompt) return;
      for (const ayahBlock of prompt.continuationAyahs) {
        const hit = ayahBlock.tokens.find((tok) => tok.id === wordId);
        if (hit) {
          revealSingleToken(hit);
          return;
        }
      }
    },
    [revealSingleToken]
  );

  const triggerHint = useCallback(() => {
    if (viewPhaseRef.current !== 'active') return;
    const promptIdx = currentIdxRef.current;
    const prompt = promptsRef.current[promptIdx];
    const attempt = attemptsRef.current[promptIdx];
    if (!prompt || !attempt) return;

    const nextTok = getNextHintToken(prompt, attempt);
    if (!nextTok) {
      setStatusMessage(tCurrent('test.allWordsRevealed'));
      return;
    }
    revealSingleToken(nextTok);
  }, [revealSingleToken]);

  const togglePeekAudioPromptText = useCallback(() => {
    if (viewPhaseRef.current !== 'active') return;
    const promptIdx = currentIdxRef.current;
    updateAttemptAt(promptIdx, (cur) => ({
      ...cur,
      promptTextPeeked: !cur.promptTextPeeked,
    }));
  }, [updateAttemptAt]);

  const nextPrompt = useCallback(async () => {
    if (viewPhaseRef.current !== 'active') return;
    const token = sessionTokenRef.current;
    const idx = currentIdxRef.current;
    const isLast = idx + 1 >= promptsRef.current.length;

    audioExecSeqRef.current += 1;
    clearAllTimers();
    setIsPlayingAudioPrompt(false);
    qari.stopPlayback();
    await recitation.stopScopedTurnRecitation({ keepHighlights: false });
    if (unmountedRef.current || sessionTokenRef.current !== token) return;

    const wasCompleted = promptCompletedRef.current;
    const finalized = attemptsRef.current.map((a, i) => {
      if (i === idx) {
        return finalizePromptAttempt(a, wasCompleted ? 'completed' : 'next');
      }
      if (!isLast && i === idx + 1) {
        return { ...a, status: 'active' as const };
      }
      return a;
    });
    commitAttempts(() => finalized);
    promptCompletedRef.current = false;
    setPromptCompletedWaitingNext(false);
    setAutoAdvanceRemainingMs(AUTO_NEXT_QUESTION_MS);
    setAutoAdvancePaused(false);
    setStatusMessage(null);

    if (isLast) {
      await finishExam(finalized);
      return;
    }

    const nextIdx = idx + 1;
    currentIdxRef.current = nextIdx;
    setCurrentPromptIndex(nextIdx);

    const upcoming = promptsRef.current[nextIdx]!;
    requestPage(upcoming.promptRef.page);

    if (configRef.current.promptType === 'audio') {
      const lookahead = promptsRef.current.slice(nextIdx, nextIdx + 3).map((p) => ({
        surah: p.promptRef.surah,
        ayah: p.promptRef.ayah,
      }));
      void qari.prefetchAyahs(lookahead, effectiveQariProfile.id);
    }

    beginPromptExecution(nextIdx, token);
  }, [
    beginPromptExecution,
    clearAllTimers,
    commitAttempts,
    effectiveQariProfile.id,
    finishExam,
    qari,
    recitation,
    requestPage,
  ]);
  nextPromptRef.current = nextPrompt;

  const exitQuiz = useCallback(async () => {
    const idx = currentIdxRef.current;
    const hasProgress = attemptsRef.current.some(
      (a) =>
        a.wordsCompletedCount > 0 ||
        a.confirmedCount > 0 ||
        a.hintsCount > 0 ||
        a.status === 'clean' ||
        a.status === 'mistakes'
    );
    if (!hasProgress || (viewPhaseRef.current !== 'active' && viewPhaseRef.current !== 'countdown')) {
      sessionTokenRef.current += 1;
      audioExecSeqRef.current += 1;
      clearAllTimers();
      qari.stopPlayback();
      await recitation.stopScopedTurnRecitation({ keepHighlights: false });
      await recitation.finishTestTelemetry(activePageRef.current);
      setIsPlayingAudioPrompt(false);
      promptCompletedRef.current = false;
      setPromptCompletedWaitingNext(false);
      setStatusMessage(null);
      setExamSummary(null);
      setActiveRunScopeLabel(null);
      viewPhaseRef.current = 'setup';
      setViewPhase('setup');
      return;
    }

    const finalized = attemptsRef.current
      .slice(0, idx + 1)
      .map((a, i) =>
        i === idx
          ? finalizePromptAttempt(a, promptCompletedRef.current ? 'completed' : 'next')
          : a.status === 'active'
            ? finalizePromptAttempt(a, 'next')
            : a
      );
    await finishExam(finalized);
  }, [activePageRef, clearAllTimers, finishExam, qari, recitation]);

  const backToSetup = useCallback(() => {
    clearAllTimers();
    setExamSummary(null);
    setPrompts([]);
    setAttempts([]);
    promptCompletedRef.current = false;
    setPromptCompletedWaitingNext(false);
    setStatusMessage(null);
    setActiveRunScopeLabel(null);
    viewPhaseRef.current = 'setup';
    setViewPhase('setup');
    void refreshWeakData();
  }, [clearAllTimers, refreshWeakData]);

  const stopTestSync = useCallback(() => {
    sessionTokenRef.current += 1;
    audioExecSeqRef.current += 1;
    clearAllTimers();
    setSetupModalOpen(false);
    setIsPlayingAudioPrompt(false);
    promptCompletedRef.current = false;
    setPromptCompletedWaitingNext(false);
    qari.stopPlayback();
    void recitation.stopScopedTurnRecitation({ keepHighlights: false });
    void recitation.finishTestTelemetry(activePageRef.current);
    setStatusMessage(null);
    setActiveRunScopeLabel(null);
    viewPhaseRef.current = 'setup';
    setViewPhase('setup');
  }, [activePageRef, clearAllTimers, qari, recitation]);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      sessionTokenRef.current += 1;
      audioExecSeqRef.current += 1;
      clearAllTimers();
    };
  }, [clearAllTimers]);

  // Mushaf page overlay bindings for genuine 15-line QPC V4 presentation
  const promptHighlightAyahs = useMemo(() => {
    if (viewPhase !== 'active' || !currentPrompt) return null;
    return [
      {
        surah: currentPrompt.promptRef.surah,
        ayah: currentPrompt.promptRef.ayah,
      },
    ];
  }, [currentPrompt, viewPhase]);

  const alwaysVisibleUpToRef: AlwaysVisibleUpToRef | null = useMemo(() => {
    if ((viewPhase !== 'active' && viewPhase !== 'countdown') || !currentPrompt) {
      return null;
    }
    return {
      surah: currentPrompt.promptRef.surah,
      ayah: currentPrompt.promptRef.ayah,
      includeAyah: true,
    };
  }, [currentPrompt, viewPhase]);

  const alwaysVisibleAyahKeys: Readonly<Record<string, true>> | undefined = useMemo(() => {
    if (!alwaysVisibleUpToRef) return undefined;
    return {
      [ayahCoordKey(alwaysVisibleUpToRef.surah, alwaysVisibleUpToRef.ayah)]: true,
    };
  }, [alwaysVisibleUpToRef]);

  const questionSpan: TestQuestionSpan | null = useMemo(() => {
    if ((viewPhase !== 'active' && viewPhase !== 'countdown') || !currentPrompt) {
      return null;
    }
    return {
      surah: currentPrompt.promptRef.surah,
      fromAyah: currentPrompt.promptRef.ayah,
      toAyah: currentPrompt.continuationRange.toAyah,
    };
  }, [currentPrompt, viewPhase]);

  const questionPages: readonly number[] | null = useMemo(() => {
    if ((viewPhase !== 'active' && viewPhase !== 'countdown') || !currentPrompt) {
      return null;
    }
    return getQuestionPageNumbers(currentPrompt);
  }, [currentPrompt, viewPhase]);

  const questionRenderKey = useMemo(() => {
    if (!currentPrompt) return '';
    return `${currentPromptIndex}:${currentPrompt.promptRef.surah}:${currentPrompt.promptRef.ayah}:${currentPrompt.continuationRange.toAyah}`;
  }, [currentPrompt, currentPromptIndex]);

  const continuousQuestionPageData = useMemo(() => {
    if ((viewPhase !== 'active' && viewPhase !== 'countdown') || !currentPrompt) {
      return null;
    }
    return buildContinuousQuestionPageData(currentPrompt);
  }, [currentPrompt, viewPhase]);

  const revealedWordIdsForPrompt: Readonly<Record<string, true>> | undefined = useMemo(() => {
    if ((viewPhase !== 'active' && viewPhase !== 'countdown') || !currentAttempt) {
      return undefined;
    }
    return {
      ...currentAttempt.revealedWordIds,
      ...currentAttempt.hintedWordIds,
    };
  }, [currentAttempt, viewPhase]);

  const updateAndPersistConfig = useCallback(
    (updater: (prev: TestQuizConfig) => TestQuizConfig) => {
      const next = updater(configRef.current);
      configRef.current = next;
      setConfig(next);
      patchUxState({
        testScope: next.scope,
        testSurahId: next.surahId,
        testJuzNumber: next.juzNumber,
        testFromPage: next.fromPage,
        testToPage: next.toPage,
        testQuestionCount: next.questionCount,
        testContinuationLength: next.continuationLength,
        testPromptType: next.promptType,
      });
    },
    []
  );

  const updateScope = useCallback(
    (scope: TestScopeType) => updateAndPersistConfig((prev) => ({ ...prev, scope })),
    [updateAndPersistConfig]
  );

  const updateSurahId = useCallback(
    (surahId: number) =>
      updateAndPersistConfig((prev) => ({
        ...prev,
        surahId: Math.max(1, Math.min(114, Math.trunc(surahId))),
      })),
    [updateAndPersistConfig]
  );

  const updateJuzNumber = useCallback(
    (juzNumber: number) =>
      updateAndPersistConfig((prev) => ({
        ...prev,
        juzNumber: Math.max(1, Math.min(30, Math.trunc(juzNumber))),
      })),
    [updateAndPersistConfig]
  );

  const updatePageBounds = useCallback(
    (fromPage: number, toPage: number) => {
      const low = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, Math.trunc(fromPage)));
      const high = Math.max(low, Math.min(TOTAL_MUSHAF_PAGES, Math.trunc(toPage)));
      updateAndPersistConfig((prev) => ({ ...prev, fromPage: low, toPage: high }));
    },
    [updateAndPersistConfig]
  );

  const updateQuestionCount = useCallback(
    (questionCount: TestLengthOption) =>
      updateAndPersistConfig((prev) => ({ ...prev, questionCount })),
    [updateAndPersistConfig]
  );

  const updateContinuationLength = useCallback(
    (continuationLength: ContinuationAyahsOption) =>
      updateAndPersistConfig((prev) => ({ ...prev, continuationLength })),
    [updateAndPersistConfig]
  );

  const updatePromptType = useCallback(
    (promptType: TestPromptType) =>
      updateAndPersistConfig((prev) => ({ ...prev, promptType })),
    [updateAndPersistConfig]
  );

  const cycleQuestionCount = useCallback(() => {
    updateAndPersistConfig((prev) => {
      const idx = [5, 10, 20].indexOf(prev.questionCount);
      const next = ([5, 10, 20] as const)[(idx + 1) % 3]!;
      return { ...prev, questionCount: next };
    });
  }, [updateAndPersistConfig]);

  const cycleContinuationLength = useCallback(() => {
    updateAndPersistConfig((prev) => {
      const idx = [3, 5, 7].indexOf(prev.continuationLength);
      const next = ([3, 5, 7] as const)[(idx + 1) % 3]!;
      return { ...prev, continuationLength: next };
    });
  }, [updateAndPersistConfig]);

  const togglePromptType = useCallback(() => {
    updateAndPersistConfig((prev) => ({
      ...prev,
      promptType: prev.promptType === 'text' ? 'audio' : 'text',
    }));
  }, [updateAndPersistConfig]);

  const updateQariId = useCallback((qariId: string) => {
    setConfig((prev) => ({ ...prev, qariId }));
  }, []);

  const applySetupPresetRange = useCallback(
    (fromPage: number, toPage: number) => {
      const low = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, Math.trunc(fromPage)));
      const high = Math.max(low, Math.min(TOTAL_MUSHAF_PAGES, Math.trunc(toPage)));
      updateAndPersistConfig((prev) => ({
        ...prev,
        scope: 'page-range',
        fromPage: low,
        toPage: high,
      }));
    },
    [updateAndPersistConfig]
  );

  const getCurrentPageSeedSurah = useCallback((): number => {
    const pageData = getMushafPage(activePage);
    return pageData.primaryPassage?.surah ?? pageData.surahs[0] ?? 1;
  }, [activePage]);

  const localizedScopeLabel = useMemo(() => {
    switch (config.scope) {
      case 'surah':
        return formatSurahName(config.surahId);
      case 'juz':
        return t('common.juzNum', { juz: config.juzNumber });
      case 'page-range': {
        const low = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, Math.min(config.fromPage, config.toPage)));
        const high = Math.max(low, Math.min(TOTAL_MUSHAF_PAGES, Math.max(config.fromPage, config.toPage)));
        return low === high
          ? t('common.pageNum', { page: low })
          : t('common.pagesRange', { from: low, to: high });
      }
      case 'weak-spots':
        return t('test.scopeWeakSpots');
    }
  }, [config.fromPage, config.juzNumber, config.scope, config.surahId, config.toPage, formatSurahName, t]);

  return {
    config,
    scopeLabel:
      viewPhase === 'setup'
        ? localizedScopeLabel
        : config.scope === 'weak-spots'
          ? localizedScopeLabel
          : (activeRunScopeLabel && language === 'en' ? activeRunScopeLabel : localizedScopeLabel),
    viewPhase,
    setupModalOpen,
    setSetupModalOpen,
    introBeat,
    prompts,
    attempts,
    currentPromptIndex,
    currentPrompt,
    currentAttempt,
    promptCompletedWaitingNext,
    autoAdvanceRemainingMs,
    autoAdvancePaused,
    isPlayingAudioPrompt,
    isListening: recitation.isListening,
    startingMic: recitation.startingMic,
    preparingModel: recitation.isPreparingModel,
    statusMessage,
    examSummary,
    finalizingExam,
    loadingWeakData,
    weakSnapshot,
    weakInfo,
    previewDeckInfo,
    effectiveQariCatalog,
    effectiveQariProfile,
    promptHighlightAyahs,
    alwaysVisibleAyahKeys,
    alwaysVisibleUpToRef,
    questionSpan,
    questionPages,
    questionRenderKey,
    continuousQuestionPageData,
    revealedWordIdsForPrompt,
    updateScope,
    updateSurahId,
    updateJuzNumber,
    updatePageBounds,
    updateQuestionCount,
    updateContinuationLength,
    updatePromptType,
    cycleQuestionCount,
    cycleContinuationLength,
    togglePromptType,
    updateQariId,
    applySetupPresetRange,
    getCurrentPageSeedSurah,
    startQuiz,
    skipIntroCountdown,
    replayAudioPrompt,
    startRecitingCurrentPrompt,
    toggleAutoAdvancePause,
    triggerHint,
    peekWordById,
    revealSingleToken,
    togglePeekAudioPromptText,
    nextPrompt,
    exitQuiz,
    backToSetup,
    stopTestSync,
  };
}

function triggerHapticLight() {
  void Haptics.selectionAsync().catch(() => {});
}
