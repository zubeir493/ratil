import React, { useId, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Headphones,
  History,
  Minus,
  Pause,
  Play,
  Plus,
  Search,
  SkipForward,
  Target,
  X,
} from 'lucide-react-native';
import { SegmentedControl, StatusPill } from '@/components/ui';
import {
  TOTAL_MUSHAF_PAGES,
  getQpcTokensForAyah,
  getSurahList,
  getSurahMeta,
} from '@/data/mushafRepository';
import { QpcGlyphText } from '@/ui/components/QpcGlyphText';
import {
  AUTO_NEXT_QUESTION_MS,
  CONTINUATION_LENGTH_OPTIONS,
  TEST_LENGTH_OPTIONS,
  TEST_SCOPE_META,
  getJuzPageRange,
  type ContinuationAyahsOption,
  type TestExamSummary,
  type TestLengthOption,
  type TestPromptType,
  type TestScopeType,
} from '@/hifdh/testEngine';
import type { useTestSession } from '@/state/useTestSession';
import { triggerRatilHaptic } from '@/theme/motion';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';

export interface TestScreenProps {
  theme: ThemePalette;
  currentPage: number;
  session: ReturnType<typeof useTestSession>;
  onOpenHistory: () => void;
  onOpenOnMushaf: (page: number) => void;
}

const SCOPE_OPTIONS: { id: Exclude<TestScopeType, 'weak-spots'>; label: string }[] = [
  { id: 'surah', label: 'Surah' },
  { id: 'juz', label: 'Juz' },
  { id: 'page-range', label: 'Pages' },
];

const ALL_JUZ_NUMBERS = Array.from({ length: 30 }, (_, idx) => idx + 1);

function formatDueShort(dueIso: string): string {
  const diffHours = Math.round((new Date(dueIso).getTime() - Date.now()) / 3600000);
  if (diffHours <= 0) return 'Due now';
  if (diffHours < 24) return `${diffHours}h`;
  return `${Math.round(diffHours / 24)}d`;
}

export function TestScreen({
  theme,
  currentPage,
  session,
  onOpenHistory,
  onOpenOnMushaf,
}: TestScreenProps) {
  if (session.viewPhase === 'summary' && session.examSummary) {
    return (
      <ExamSummaryView
        theme={theme}
        scopeLabel={session.scopeLabel}
        summary={session.examSummary}
        onBackToSetup={session.backToSetup}
        onOpenOnMushaf={onOpenOnMushaf}
      />
    );
  }

  return (
    <TestHubSetupView
      theme={theme}
      currentPage={currentPage}
      session={session}
      onOpenHistory={onOpenHistory}
    />
  );
}

/**
 * Tarteel-style active Quiz chrome & overlays mounted directly on top of the live 15-line QPC V4 Mushaf.
 * Keeps genuine Mushaf verses front and center with blind veil + word-by-word unlock + 5s auto-next.
 */
export function TestQuizTopBar({
  theme,
  session,
}: {
  theme: ThemePalette;
  session: ReturnType<typeof useTestSession>;
}) {
  const t = getRatilTokens(theme);
  const insets = useSafeAreaInsets();
  const prompt = session.currentPrompt;
  const attempt = session.currentAttempt;
  if (!prompt || !attempt) return null;

  const total = session.prompts.length;
  const idx = session.currentPromptIndex;
  const isAudio = session.config.promptType === 'audio';
  const progressFraction = total > 0 ? Math.min(1, (idx + 1) / total) : 0;

  return (
    <View
      style={[
        styles.quizTopBar,
        {
          paddingTop: Math.max(insets.top, 8),
          backgroundColor: t.surfaceChrome,
          borderBottomColor: t.hairline,
        },
      ]}
    >
      <View style={styles.quizTopRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Exit test"
          onPress={() => {
            triggerRatilHaptic('selection');
            void session.exitQuiz();
          }}
          style={({ pressed }) => [
            styles.quizExitCircle,
            { backgroundColor: t.mushafPaper, borderColor: t.hairline },
            pressed && { backgroundColor: t.roseVeil },
          ]}
        >
          <X size={16} strokeWidth={1.9} color={t.mushafInk} />
        </Pressable>

        <View style={styles.quizTopCenter}>
          <Text style={[styles.quizTopCounter, { color: t.mushafInk }]}>
            Question {idx + 1} of {total}
          </Text>
          <Text numberOfLines={1} style={[styles.quizTopScope, { color: t.textMuted }]}>
            {`${prompt.promptRef.surahName.toUpperCase()} ${prompt.promptRef.surah}:${prompt.promptRef.ayah} · CONTINUE ${prompt.continuationAyahs.length}`}
          </Text>
        </View>

        <View style={styles.quizTopRight}>
          {isAudio ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Replay audio prompt"
              onPress={() => {
                triggerRatilHaptic('selection');
                session.replayAudioPrompt();
              }}
              style={({ pressed }) => [
                styles.iconSquareBtn,
                {
                  backgroundColor: session.isPlayingAudioPrompt ? t.goldTintBg : t.roseVeil,
                  borderColor: session.isPlayingAudioPrompt
                    ? t.goldTintBorder
                    : t.brandPrimary,
                },
                pressed && { opacity: 0.8 },
              ]}
            >
              {session.isPlayingAudioPrompt ? (
                <ActivityIndicator size="small" color={t.brandGoldText} />
              ) : (
                <Headphones size={15} strokeWidth={1.9} color={t.brandPrimary} />
              )}
            </Pressable>
          ) : (
            <View
              style={[
                styles.topProgressPill,
                {
                  backgroundColor:
                    attempt.confirmedCount > 0 ? t.mistakeSoft : t.mushafPaper,
                  borderColor:
                    attempt.confirmedCount > 0 ? t.mistakeBorder : t.hairline,
                },
              ]}
            >
              <Text
                style={[
                  styles.topStatText,
                  {
                    color: attempt.confirmedCount > 0 ? t.mistakeText : t.mushafInk,
                  },
                ]}
              >
                {attempt.confirmedCount > 0
                  ? `${attempt.confirmedCount} err`
                  : `${attempt.wordsCompletedCount}/${attempt.totalContinuationWords}`}
              </Text>
            </View>
          )}
        </View>
      </View>

      <View style={[styles.progressHairlineTrack, { backgroundColor: t.hairline }]}>
        <View
          style={[
            styles.progressHairlineFill,
            {
              backgroundColor: t.brandPrimary,
              width: `${Math.round(progressFraction * 100)}%`,
            },
          ]}
        />
      </View>
    </View>
  );
}

export function TestActiveOverlay({
  theme,
  session,
}: {
  theme: ThemePalette;
  activePage?: number;
  session: ReturnType<typeof useTestSession>;
}) {
  const t = getRatilTokens(theme);
  const insets = useSafeAreaInsets();
  const [inspectingMushaf, setInspectingMushaf] = useState(false);
  const prompt = session.currentPrompt;
  const attempt = session.currentAttempt;

  React.useEffect(() => {
    if (!session.promptCompletedWaitingNext) {
      setInspectingMushaf(false);
    }
  }, [session.promptCompletedWaitingNext]);

  if (!prompt || !attempt) return null;

  const total = session.prompts.length;
  const idx = session.currentPromptIndex;
  const isLast = idx + 1 >= total;
  const isAudio = session.config.promptType === 'audio';
  const nextPrompt = !isLast ? session.prompts[idx + 1] ?? null : null;

  if (session.viewPhase === 'countdown') {
    return (
      <Modal
        visible
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => void session.exitQuiz()}
      >
        <View style={[styles.countdownOverlay, { backgroundColor: t.scrim }]}>
          <View
            style={[
              styles.countdownCard,
              { backgroundColor: t.surfaceChrome, borderColor: t.goldTintBorder },
            ]}
          >
            <Text style={[styles.countdownEyebrow, { color: t.brandGoldText }]}>
              {session.scopeLabel.toUpperCase()}
            </Text>
            <View
              style={[
                styles.countdownCircle,
                { backgroundColor: t.roseVeil, borderColor: t.brandPrimary },
              ]}
            >
              <Text style={[styles.countdownDigit, { color: t.brandPrimary }]}>
                {session.introBeat}
              </Text>
            </View>
            <Text style={[styles.countdownTitle, { color: t.mushafInk }]}>
              Question {idx + 1} of {total}
            </Text>
            <Text style={[styles.countdownSub, { color: t.textMuted }]}>
              {isAudio
                ? `Audio Prompt · ${session.effectiveQariProfile.shortName}`
                : `${prompt.promptRef.surahName} ${prompt.promptRef.surah}:${prompt.promptRef.ayah} · Continue ${session.config.continuationLength} ayahs`}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Skip countdown and begin immediately"
              onPress={() => {
                triggerRatilHaptic('selection');
                session.skipIntroCountdown();
              }}
              style={({ pressed }) => [
                styles.skipCountdownPill,
                { backgroundColor: t.surfaceElevated, borderColor: t.borderStrong },
                pressed && { opacity: 0.8 },
              ]}
            >
              <Text style={[styles.skipCountdownText, { color: t.mushafInk }]}>Start Now</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    );
  }

  const remainingSec = Math.max(1, Math.ceil(session.autoAdvanceRemainingMs / 1000));
  const autoFillPct = Math.max(
    0,
    Math.min(100, Math.round((session.autoAdvanceRemainingMs / AUTO_NEXT_QUESTION_MS) * 100))
  );
  const showFullScreenBetweenQuestions =
    session.promptCompletedWaitingNext && !inspectingMushaf;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* Compact resume pill ONLY if user paused and chose Inspect Mushaf */}
      {session.promptCompletedWaitingNext && inspectingMushaf && (
        <View style={styles.autoNextAnchor} pointerEvents="box-none">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Return to next question countdown"
            onPress={() => setInspectingMushaf(false)}
            style={({ pressed }) => [
              styles.floatingContextChip,
              { backgroundColor: t.brandPrimary, borderColor: t.brandPrimary },
              pressed && { opacity: 0.88 },
            ]}
          >
            <SkipForward size={14} strokeWidth={2.1} color={t.onBrand} />
            <Text style={[styles.floatingContextText, { color: t.onBrand }]}>
              {isLast ? 'Return to Summary Countdown' : `Return to Q${idx + 2} Countdown`}
            </Text>
          </Pressable>
        </View>
      )}

      {/* Full-Screen 5-Second Automatic Next Question Counter */}
      <Modal
        visible={showFullScreenBetweenQuestions}
        transparent={false}
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => {
          if (!session.autoAdvancePaused) {
            session.toggleAutoAdvancePause();
          }
          setInspectingMushaf(true);
        }}
      >
        <View
          style={[
            styles.betweenQuestionsRoot,
            {
              backgroundColor: t.mushafPaper,
              paddingTop: Math.max(insets.top, 16) + 8,
              paddingBottom: Math.max(insets.bottom, 20) + 8,
            },
          ]}
        >
          <View style={styles.betweenTopBar}>
            <View
              style={[
                styles.betweenStepPill,
                { backgroundColor: t.surfaceChrome, borderColor: t.hairline },
              ]}
            >
              <Text style={[styles.betweenStepText, { color: t.textMuted }]}>
                Question {idx + 1} of {total} Complete
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Inspect highlighted Mushaf page"
              onPress={() => {
                if (!session.autoAdvancePaused) {
                  session.toggleAutoAdvancePause();
                }
                setInspectingMushaf(true);
              }}
              style={({ pressed }) => [
                styles.betweenInspectBtn,
                { backgroundColor: t.surfaceChrome, borderColor: t.borderStrong },
                pressed && { opacity: 0.78 },
              ]}
            >
              <BookOpen size={14} strokeWidth={1.85} color={t.mushafInk} />
              <Text style={[styles.betweenInspectLabel, { color: t.mushafInk }]}>
                Inspect Page
              </Text>
            </Pressable>
          </View>

          <View style={styles.betweenCenterCol}>
            <View
              style={[
                styles.betweenOutcomePill,
                {
                  backgroundColor:
                    attempt.confirmedCount === 0 ? t.correctSoft : t.mistakeSoft,
                  borderColor:
                    attempt.confirmedCount === 0 ? t.correctBorder : t.mistakeBorder,
                },
              ]}
            >
              {attempt.confirmedCount === 0 ? (
                <CheckCircle2 size={16} strokeWidth={2.2} color={t.correct} />
              ) : (
                <AlertCircle size={16} strokeWidth={2.2} color={t.mistake} />
              )}
              <Text
                style={[
                  styles.betweenOutcomeText,
                  {
                    color: attempt.confirmedCount === 0 ? t.correctText : t.mistakeText,
                  },
                ]}
              >
                {attempt.confirmedCount === 0
                  ? 'Clean recitation'
                  : `${attempt.confirmedCount} ${attempt.confirmedCount === 1 ? 'mistake' : 'mistakes'} noted`}
              </Text>
            </View>

            <View
              style={[
                styles.betweenDialCircle,
                {
                  backgroundColor: t.roseVeil,
                  borderColor: session.autoAdvancePaused ? t.borderStrong : t.brandPrimary,
                },
              ]}
            >
              <Text style={[styles.betweenDialDigit, { color: t.brandPrimary }]}>
                {remainingSec}
              </Text>
              <Text style={[styles.betweenDialUnit, { color: t.textMuted }]}>
                {session.autoAdvancePaused ? 'PAUSED' : 'SEC'}
              </Text>
            </View>

            <View style={styles.betweenHeadingCol}>
              <Text style={[styles.betweenHeadline, { color: t.mushafInk }]}>
                {session.autoAdvancePaused
                  ? 'Countdown on hold'
                  : isLast
                    ? 'Preparing Exam Summary'
                    : `Loading Question ${idx + 2}`}
              </Text>
              <Text style={[styles.betweenNextPreview, { color: t.textMuted }]}>
                {nextPrompt
                  ? `Up next: ${nextPrompt.promptRef.surahName} ${nextPrompt.promptRef.surah}:${nextPrompt.promptRef.ayah} · ${nextPrompt.continuationAyahs.length} ayahs`
                  : `All ${total} questions complete · View score & review`}
              </Text>
            </View>

            <View style={[styles.betweenTrack, { backgroundColor: t.hairline }]}>
              <View
                style={[
                  styles.autoNextFill,
                  {
                    backgroundColor:
                      attempt.confirmedCount === 0 ? t.correct : t.brandPrimary,
                    width: `${autoFillPct}%`,
                  },
                ]}
              />
            </View>
          </View>

          <View style={styles.betweenBottomRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                session.autoAdvancePaused ? 'Resume countdown' : 'Hold countdown'
              }
              onPress={session.toggleAutoAdvancePause}
              style={({ pressed }) => [
                styles.betweenHoldBtn,
                { backgroundColor: t.surfaceChrome, borderColor: t.borderStrong },
                pressed && { opacity: 0.78 },
              ]}
            >
              {session.autoAdvancePaused ? (
                <Play size={16} strokeWidth={2} color={t.mushafInk} fill={t.mushafInk} />
              ) : (
                <Pause size={16} strokeWidth={2} color={t.mushafInk} />
              )}
              <Text style={[styles.betweenHoldText, { color: t.mushafInk }]}>
                {session.autoAdvancePaused ? 'Resume' : 'Hold'}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isLast ? 'Open exam summary now' : 'Start next question now'}
              onPress={() => {
                triggerRatilHaptic('selection');
                void session.nextPrompt();
              }}
              style={({ pressed }) => [
                styles.betweenGoBtn,
                { backgroundColor: t.brandPrimary },
                pressed && { opacity: 0.88 },
              ]}
            >
              <Text style={[styles.betweenGoText, { color: t.onBrand }]}>
                {isLast ? 'View Summary' : 'Next Question'}
              </Text>
              <SkipForward size={17} strokeWidth={2.1} color={t.onBrand} />
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

interface TestHubSetupViewProps {
  theme: ThemePalette;
  currentPage: number;
  session: ReturnType<typeof useTestSession>;
  onOpenHistory: () => void;
}

function TestHubSetupView({
  theme,
  currentPage,
  session,
  onOpenHistory,
}: TestHubSetupViewProps) {
  const t = getRatilTokens(theme);
  const insets = useSafeAreaInsets();
  const [surahModalOpen, setSurahModalOpen] = useState(false);
  const [qariDrawerOpen, setQariDrawerOpen] = useState(false);

  const selectedSurahMeta = getSurahMeta(session.config.surahId);
  const pageSeedSurahId = session.getCurrentPageSeedSurah();
  const pageSeedSurahMeta = getSurahMeta(pageSeedSurahId);
  const juzInfo = useMemo(
    () => getJuzPageRange(session.config.juzNumber),
    [session.config.juzNumber]
  );

  const primaryRange = session.weakSnapshot.ranges[0] ?? null;
  const weakCandidateCount = session.weakInfo.candidates.length;
  const hasTargetedWeak = !session.weakInfo.usedFallback && weakCandidateCount > 0;
  const isSurahPickerOpen = surahModalOpen || session.setupModalOpen;

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.hubScrollContent}
      >
        <View style={styles.hubHeaderRow}>
          <View style={styles.hubTitlePair}>
            <Text style={[styles.hubHeaderTitle, { color: t.mushafInk }]}>Test</Text>
            <Text style={[styles.hubHeaderAr, { color: t.accentText }]}>الاختبار</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open test history and stability heatmap"
            onPress={() => {
              triggerRatilHaptic('selection');
              onOpenHistory();
            }}
            style={({ pressed }) => [
              styles.historyCircle,
              { backgroundColor: t.surfaceChrome, borderColor: t.hairline },
              pressed && { opacity: 0.72 },
            ]}
          >
            <History size={16} strokeWidth={1.8} color={t.accentText} />
          </Pressable>
        </View>

        {/* Passage Target */}
        <View style={styles.groupBlock}>
          <Text style={[styles.groupCaption, { color: t.textMuted }]}>PASSAGE</Text>
          <SegmentedControl
            options={SCOPE_OPTIONS}
            selectedId={session.config.scope === 'weak-spots' ? 'surah' : session.config.scope}
            theme={theme}
            onSelect={(id) => {
              setQariDrawerOpen(false);
              session.updateScope(id);
            }}
          />

          <View
            style={[
              styles.groupedSheet,
              { backgroundColor: t.surfaceChrome, borderColor: t.hairline },
            ]}
          >
            {session.config.scope === 'surah' && selectedSurahMeta && (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Select surah, currently ${selectedSurahMeta.nameSimple}`}
                  onPress={() => {
                    triggerRatilHaptic('selection');
                    setSurahModalOpen(true);
                  }}
                  style={({ pressed }) => [
                    styles.listRow,
                    pressed && { backgroundColor: t.roseVeil },
                  ]}
                >
                  <Text style={[styles.listRowLabel, { color: t.mushafInk }]}>Surah</Text>
                  <View style={styles.listRowRight}>
                    <Text style={[styles.listRowValue, { color: t.textMuted }]}>
                      {selectedSurahMeta.id}. {selectedSurahMeta.nameSimple} ·{' '}
                      {selectedSurahMeta.nameArabic}
                    </Text>
                    <ChevronRight size={16} strokeWidth={1.8} color={t.textMuted} />
                  </View>
                </Pressable>

                {pageSeedSurahMeta && pageSeedSurahMeta.id !== selectedSurahMeta.id && (
                  <>
                    <View style={[styles.rowHairline, { backgroundColor: t.hairline }]} />
                    <Pressable
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        session.updateSurahId(pageSeedSurahMeta.id);
                      }}
                      style={({ pressed }) => [
                        styles.listRow,
                        pressed && { opacity: 0.75 },
                      ]}
                    >
                      <Text style={[styles.listRowSubAction, { color: t.accentText }]}>
                        Use Current Page ({pageSeedSurahMeta.nameSimple})
                      </Text>
                      <Text style={[styles.listRowMeta, { color: t.textMuted }]}>
                        p.{currentPage}
                      </Text>
                    </Pressable>
                  </>
                )}
              </>
            )}

            {session.config.scope === 'juz' && (
              <>
                <View style={styles.listRow}>
                  <View style={styles.rowTextStack}>
                    <Text style={[styles.listRowLabel, { color: t.mushafInk }]}>
                      Juz {juzInfo.juz}
                    </Text>
                    <Text style={[styles.listRowMeta, { color: t.textMuted }]}>
                      Pages {juzInfo.fromPage}–{juzInfo.toPage}
                    </Text>
                  </View>
                  <View style={styles.stepperButtons}>
                    <Pressable
                      accessibilityLabel="Previous Juz"
                      disabled={session.config.juzNumber <= 1}
                      onPress={() => session.updateJuzNumber(session.config.juzNumber - 1)}
                      style={[
                        styles.roundStepperBtn,
                        {
                          backgroundColor: t.mushafPaper,
                          borderColor: t.borderStrong,
                          opacity: session.config.juzNumber <= 1 ? 0.45 : 1,
                        },
                      ]}
                    >
                      <Minus size={14} strokeWidth={1.9} color={t.brandPrimary} />
                    </Pressable>
                    <Text style={[styles.stepperValue, { color: t.mushafInk }]}>
                      {juzInfo.juz}
                    </Text>
                    <Pressable
                      accessibilityLabel="Next Juz"
                      disabled={session.config.juzNumber >= 30}
                      onPress={() => session.updateJuzNumber(session.config.juzNumber + 1)}
                      style={[
                        styles.roundStepperBtn,
                        {
                          backgroundColor: t.mushafPaper,
                          borderColor: t.borderStrong,
                          opacity: session.config.juzNumber >= 30 ? 0.45 : 1,
                        },
                      ]}
                    >
                      <Plus size={14} strokeWidth={1.9} color={t.brandPrimary} />
                    </Pressable>
                  </View>
                </View>
                <View style={[styles.rowHairline, { backgroundColor: t.hairline }]} />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.juzRailContent}
                >
                  {ALL_JUZ_NUMBERS.map((j) => {
                    const active = session.config.juzNumber === j;
                    return (
                      <Pressable
                        key={j}
                        onPress={() => {
                          triggerRatilHaptic('selection');
                          session.updateJuzNumber(j);
                        }}
                        style={[
                          styles.juzPill,
                          {
                            backgroundColor: active ? t.brandPrimary : t.mushafPaper,
                            borderColor: active ? t.brandPrimary : t.hairline,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.juzPillText,
                            { color: active ? t.onBrand : t.mushafInk },
                          ]}
                        >
                          {j}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </>
            )}

            {session.config.scope === 'page-range' && (
              <>
                <View style={styles.listRow}>
                  <Text style={[styles.listRowLabel, { color: t.mushafInk }]}>Start Page</Text>
                  <View style={styles.stepperButtons}>
                    <Pressable
                      accessibilityLabel="Decrease start page"
                      onPress={() =>
                        session.updatePageBounds(
                          Math.max(1, session.config.fromPage - 1),
                          session.config.toPage
                        )
                      }
                      style={[styles.roundStepperBtn, { borderColor: t.borderStrong }]}
                    >
                      <Minus size={14} strokeWidth={1.85} color={t.brandPrimary} />
                    </Pressable>
                    <Text style={[styles.stepperValue, { color: t.mushafInk }]}>
                      {session.config.fromPage}
                    </Text>
                    <Pressable
                      accessibilityLabel="Increase start page"
                      onPress={() =>
                        session.updatePageBounds(
                          Math.min(TOTAL_MUSHAF_PAGES, session.config.fromPage + 1),
                          Math.max(session.config.toPage, session.config.fromPage + 1)
                        )
                      }
                      style={[styles.roundStepperBtn, { borderColor: t.borderStrong }]}
                    >
                      <Plus size={14} strokeWidth={1.85} color={t.brandPrimary} />
                    </Pressable>
                  </View>
                </View>
                <View style={[styles.rowHairline, { backgroundColor: t.hairline }]} />
                <View style={styles.listRow}>
                  <Text style={[styles.listRowLabel, { color: t.mushafInk }]}>End Page</Text>
                  <View style={styles.stepperButtons}>
                    <Pressable
                      accessibilityLabel="Decrease end page"
                      onPress={() => {
                        const nextTo = Math.max(1, session.config.toPage - 1);
                        session.updatePageBounds(
                          Math.min(session.config.fromPage, nextTo),
                          nextTo
                        );
                      }}
                      style={[styles.roundStepperBtn, { borderColor: t.borderStrong }]}
                    >
                      <Minus size={14} strokeWidth={1.85} color={t.brandPrimary} />
                    </Pressable>
                    <Text style={[styles.stepperValue, { color: t.mushafInk }]}>
                      {session.config.toPage}
                    </Text>
                    <Pressable
                      accessibilityLabel="Increase end page"
                      onPress={() =>
                        session.updatePageBounds(
                          session.config.fromPage,
                          Math.min(TOTAL_MUSHAF_PAGES, session.config.toPage + 1)
                        )
                      }
                      style={[styles.roundStepperBtn, { borderColor: t.borderStrong }]}
                    >
                      <Plus size={14} strokeWidth={1.85} color={t.brandPrimary} />
                    </Pressable>
                  </View>
                </View>
                <View style={[styles.rowHairline, { backgroundColor: t.hairline }]} />
                <View style={styles.presetFooterRow}>
                  <Pressable
                    onPress={() => session.applySetupPresetRange(currentPage, currentPage)}
                    style={[
                      styles.miniChip,
                      { backgroundColor: t.mushafPaper, borderColor: t.hairline },
                    ]}
                  >
                    <Text style={[styles.miniChipText, { color: t.mushafInk }]}>
                      Page {currentPage}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() =>
                      session.applySetupPresetRange(
                        currentPage,
                        Math.min(TOTAL_MUSHAF_PAGES, currentPage + 4)
                      )
                    }
                    style={[
                      styles.miniChip,
                      { backgroundColor: t.mushafPaper, borderColor: t.hairline },
                    ]}
                  >
                    <Text style={[styles.miniChipText, { color: t.mushafInk }]}>
                      +5 Pages
                    </Text>
                  </Pressable>
                  {primaryRange && (
                    <Pressable
                      onPress={() =>
                        session.applySetupPresetRange(
                          primaryRange.startPage,
                          primaryRange.endPage
                        )
                      }
                      style={[
                        styles.miniChip,
                        { backgroundColor: t.goldTintBg, borderColor: t.goldTintBorder },
                      ]}
                    >
                      <Text style={[styles.miniChipText, { color: t.brandGoldText }]}>
                        {primaryRange.label}
                      </Text>
                    </Pressable>
                  )}
                </View>
              </>
            )}
          </View>
        </View>

        {/* Options Grouped Table */}
        <View style={styles.groupBlock}>
          <Text style={[styles.groupCaption, { color: t.textMuted }]}>OPTIONS</Text>
          <View
            style={[
              styles.groupedSheet,
              { backgroundColor: t.surfaceChrome, borderColor: t.hairline },
            ]}
          >
            <View style={styles.listRow}>
              <Text style={[styles.listRowLabel, { color: t.mushafInk }]}>Questions</Text>
              <View style={styles.inlineSegment}>
                {TEST_LENGTH_OPTIONS.map((opt) => {
                  const selected = session.config.questionCount === opt;
                  return (
                    <Pressable
                      key={opt}
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        session.updateQuestionCount(opt);
                      }}
                      style={[
                        styles.inlineSegBtn,
                        {
                          backgroundColor: selected ? t.brandPrimary : t.mushafPaper,
                          borderColor: selected ? t.brandPrimary : t.hairline,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.inlineSegText,
                          { color: selected ? t.onBrand : t.mushafInk },
                        ]}
                      >
                        {opt}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={[styles.rowHairline, { backgroundColor: t.hairline }]} />

            <View style={styles.listRow}>
              <Text style={[styles.listRowLabel, { color: t.mushafInk }]}>
                Ayahs per Answer
              </Text>
              <View style={styles.inlineSegment}>
                {CONTINUATION_LENGTH_OPTIONS.map((opt) => {
                  const selected = session.config.continuationLength === opt;
                  return (
                    <Pressable
                      key={opt}
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        session.updateContinuationLength(opt);
                      }}
                      style={[
                        styles.inlineSegBtn,
                        {
                          backgroundColor: selected ? t.brandPrimary : t.mushafPaper,
                          borderColor: selected ? t.brandPrimary : t.hairline,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.inlineSegText,
                          { color: selected ? t.onBrand : t.mushafInk },
                        ]}
                      >
                        {opt}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={[styles.rowHairline, { backgroundColor: t.hairline }]} />

            <View style={styles.listRow}>
              <Text style={[styles.listRowLabel, { color: t.mushafInk }]}>Prompt</Text>
              <View style={styles.inlineSegment}>
                {(['text', 'audio'] as const).map((mode) => {
                  const selected = session.config.promptType === mode;
                  return (
                    <Pressable
                      key={mode}
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        if (mode === 'text') setQariDrawerOpen(false);
                        session.updatePromptType(mode);
                      }}
                      style={[
                        styles.inlineSegBtnWide,
                        {
                          backgroundColor: selected ? t.brandPrimary : t.mushafPaper,
                          borderColor: selected ? t.brandPrimary : t.hairline,
                        },
                      ]}
                    >
                      {mode === 'text' ? (
                        <BookOpen
                          size={13}
                          strokeWidth={1.9}
                          color={selected ? t.onBrand : t.mushafInk}
                        />
                      ) : (
                        <Headphones
                          size={13}
                          strokeWidth={1.9}
                          color={selected ? t.onBrand : t.mushafInk}
                        />
                      )}
                      <Text
                        style={[
                          styles.inlineSegText,
                          { color: selected ? t.onBrand : t.mushafInk },
                        ]}
                      >
                        {mode === 'text' ? 'Text' : 'Audio'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {session.config.promptType === 'audio' && (
              <>
                <View style={[styles.rowHairline, { backgroundColor: t.hairline }]} />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setQariDrawerOpen((open) => !open)}
                  style={styles.listRow}
                >
                  <Text style={[styles.listRowLabel, { color: t.mushafInk }]}>Reciter</Text>
                  <View style={styles.listRowRight}>
                    <Text style={[styles.listRowValue, { color: t.textMuted }]}>
                      {session.effectiveQariProfile.shortName}
                    </Text>
                    <ChevronDown
                      size={16}
                      strokeWidth={1.8}
                      color={t.textMuted}
                      style={qariDrawerOpen ? { transform: [{ rotate: '180deg' }] } : undefined}
                    />
                  </View>
                </Pressable>

                {qariDrawerOpen &&
                  session.effectiveQariCatalog.map((rec) => {
                    const chosen = rec.id === session.effectiveQariProfile.id;
                    return (
                      <React.Fragment key={rec.id}>
                        <View style={[styles.rowHairline, { backgroundColor: t.hairline }]} />
                        <Pressable
                          onPress={() => {
                            triggerRatilHaptic('selection');
                            session.updateQariId(rec.id);
                            setQariDrawerOpen(false);
                          }}
                          style={styles.listRow}
                        >
                          <Text
                            style={[
                              styles.listRowSubAction,
                              { color: chosen ? t.accentText : t.mushafInk },
                            ]}
                          >
                            {rec.shortName}
                          </Text>
                          {chosen && <Check size={15} strokeWidth={2.1} color={t.brandPrimary} />}
                        </Pressable>
                      </React.Fragment>
                    );
                  })}
              </>
            )}
          </View>
        </View>

        {hasTargetedWeak && session.config.scope !== 'weak-spots' && (
          <View
            style={[
              styles.groupedSheet,
              { backgroundColor: t.surfaceChrome, borderColor: t.hairline },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Practice ${weakCandidateCount} weak spots now`}
              onPress={() => {
                triggerRatilHaptic('fabPress');
                void session.startQuiz({ scope: 'weak-spots' });
              }}
              style={({ pressed }) => [styles.listRow, pressed && { opacity: 0.72 }]}
            >
              <View style={styles.listRowLeftIcon}>
                <Target size={15} strokeWidth={1.9} color={t.brandPrimary} />
                <Text style={[styles.listRowLabel, { color: t.mushafInk }]}>
                  Practice Weak Spots
                </Text>
              </View>
              <View style={styles.listRowRight}>
                <Text style={[styles.listRowMeta, { color: t.textMuted }]}>
                  {weakCandidateCount} ayahs
                </Text>
                <ChevronRight size={16} strokeWidth={1.8} color={t.textMuted} />
              </View>
            </Pressable>
          </View>
        )}

        {session.statusMessage && (
          <Text style={[styles.hubNotice, { color: t.mistakeText }]}>
            {session.statusMessage}
          </Text>
        )}
      </ScrollView>

      <SurahPickerModal
        visible={isSurahPickerOpen}
        theme={theme}
        topInset={insets.top}
        bottomInset={insets.bottom}
        selectedSurahId={session.config.surahId}
        onSelect={(id) => {
          session.updateScope('surah');
          session.updateSurahId(id);
          setSurahModalOpen(false);
          session.setSetupModalOpen(false);
        }}
        onClose={() => {
          setSurahModalOpen(false);
          session.setSetupModalOpen(false);
        }}
      />
    </View>
  );
}

function SurahPickerModal({
  visible,
  theme,
  topInset,
  bottomInset,
  selectedSurahId,
  onSelect,
  onClose,
}: {
  visible: boolean;
  theme: ThemePalette;
  topInset: number;
  bottomInset: number;
  selectedSurahId: number;
  onSelect: (surahId: number) => void;
  onClose: () => void;
}) {
  const t = getRatilTokens(theme);
  const [surahQuery, setSurahQuery] = useState('');
  const surahs = useMemo(() => getSurahList(), []);
  const filteredSurahs = useMemo(() => {
    const q = surahQuery.trim().toLowerCase();
    if (!q) return surahs;
    return surahs.filter(
      (s) =>
        s.nameSimple.toLowerCase().includes(q) ||
        s.nameArabic.includes(q) ||
        String(s.id) === q
    );
  }, [surahQuery, surahs]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.modalRoot,
          {
            backgroundColor: t.mushafPaper,
            paddingTop: Math.max(topInset, 16),
            paddingBottom: Math.max(bottomInset, 16),
          },
        ]}
      >
        <View style={[styles.modalTopBar, { borderBottomColor: t.hairline }]}>
          <Text style={[styles.modalTitle, { color: t.mushafInk }]}>Select Surah</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close surah selector"
            onPress={onClose}
            style={({ pressed }) => [
              styles.modalCloseBtn,
              { backgroundColor: t.surfaceChrome, borderColor: t.hairline },
              pressed && { opacity: 0.75 },
            ]}
          >
            <X size={18} strokeWidth={2} color={t.mushafInk} />
          </Pressable>
        </View>

        <View style={styles.surahModalSearchWrap}>
          <View
            style={[
              styles.searchInputWrap,
              { backgroundColor: t.surfaceChrome, borderColor: t.borderStrong },
            ]}
          >
            <Search size={15} strokeWidth={1.8} color={t.textMuted} />
            <TextInput
              value={surahQuery}
              onChangeText={setSurahQuery}
              placeholder="Search by Surah name or number…"
              placeholderTextColor={t.textMuted}
              style={[styles.searchInput, { color: t.mushafInk }]}
            />
            {surahQuery.length > 0 && (
              <Pressable onPress={() => setSurahQuery('')} hitSlop={8}>
                <X size={15} strokeWidth={1.8} color={t.textMuted} />
              </Pressable>
            )}
          </View>
        </View>

        <FlatList
          data={filteredSurahs}
          keyExtractor={(item) => String(item.id)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.surahListContent}
          renderItem={({ item }) => {
            const chosen = item.id === selectedSurahId;
            return (
              <Pressable
                onPress={() => {
                  triggerRatilHaptic('selection');
                  onSelect(item.id);
                }}
                style={({ pressed }) => [
                  styles.surahModalRow,
                  {
                    backgroundColor: chosen ? t.roseVeil : t.surfaceChrome,
                    borderColor: chosen ? t.brandPrimary : t.hairline,
                  },
                  pressed && { opacity: 0.85 },
                ]}
              >
                <View style={styles.surahModalLeft}>
                  <Text
                    style={[
                      styles.surahModalNum,
                      { color: chosen ? t.accentText : t.textMuted },
                    ]}
                  >
                    {item.id}
                  </Text>
                  <View style={styles.surahModalTitles}>
                    <Text
                      style={[
                        styles.dropdownEn,
                        { color: chosen ? t.accentText : t.mushafInk },
                      ]}
                    >
                      {item.nameSimple}
                    </Text>
                    <Text style={[styles.selectSub, { color: t.textMuted }]}>
                      Pages {item.startPage}–{item.endPage} · {item.versesCount} ayahs
                    </Text>
                  </View>
                </View>
                <Text style={[styles.surahModalArabic, { color: chosen ? t.accentText : t.mushafInk }]}>
                  {item.nameArabic}
                </Text>
              </Pressable>
            );
          }}
        />
      </View>
    </Modal>
  );
}

function ExamSummaryView({
  theme,
  scopeLabel,
  summary,
  onBackToSetup,
  onOpenOnMushaf,
}: {
  theme: ThemePalette;
  scopeLabel: string;
  summary: TestExamSummary;
  onBackToSetup: () => void;
  onOpenOnMushaf: (page: number) => void;
}) {
  const t = getRatilTokens(theme);
  const insets = useSafeAreaInsets();
  const reviewList =
    summary.missedPrompts.length > 0 ? summary.missedPrompts : summary.allResults;

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: t.isDark ? t.mushafPaper : '#FCFBFB',
          paddingTop: Math.max(insets.top, 8),
        },
      ]}
    >
      <View style={[styles.summaryTopHeader, { borderBottomColor: t.hairline }]}>
        <View style={styles.titleCol}>
          <Text style={[styles.summaryHeaderTitle, { color: t.mushafInk }]}>
            Exam Results
          </Text>
          <Text style={[styles.configLbl, { color: t.textMuted }]}>
            {scopeLabel} · {summary.completedCount} of {summary.totalPrompts} questions
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close summary to Test Setup"
          onPress={onBackToSetup}
          style={({ pressed }) => [
            styles.quizExitCircle,
            { backgroundColor: t.surfaceChrome, borderColor: t.hairline },
            pressed && { backgroundColor: t.roseVeil },
          ]}
        >
          <X size={16} strokeWidth={1.9} color={t.mushafInk} />
        </Pressable>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.hubScrollContent}
      >
        <View
          style={[
            styles.summaryHero,
            { backgroundColor: t.surfaceChrome, borderColor: t.hairline },
          ]}
        >
          <View style={styles.heroScoreCenter}>
            <Text style={[styles.heroPct, { color: t.brandPrimary }]}>
              {summary.accuracyPct}%
            </Text>
            <StatusPill
              label={summary.accuracyPct >= 80 ? 'Strong Recall' : 'Needs Review'}
              theme={theme}
              variant={summary.accuracyPct >= 80 ? 'sage' : 'amber'}
            />
          </View>

          <View style={[styles.statDividerRow, { borderTopColor: t.hairline }]}>
            <View style={styles.statCell}>
              <Text style={[styles.statVal, { color: t.correctText }]}>
                {summary.cleanCount}
              </Text>
              <Text style={[styles.statLbl, { color: t.textMuted }]}>Clean</Text>
            </View>
            <View style={[styles.vertDivider, { backgroundColor: t.hairline }]} />
            <View style={styles.statCell}>
              <Text style={[styles.statVal, { color: t.mistakeText }]}>
                {summary.mistakesCount}
              </Text>
              <Text style={[styles.statLbl, { color: t.textMuted }]}>Mistakes</Text>
            </View>
            <View style={[styles.vertDivider, { backgroundColor: t.hairline }]} />
            <View style={styles.statCell}>
              <Text style={[styles.statVal, { color: t.hesitationText }]}>
                {summary.totalHesitations + summary.totalHintsUsed}
              </Text>
              <Text style={[styles.statLbl, { color: t.textMuted }]}>Hints</Text>
            </View>
            <View style={[styles.vertDivider, { backgroundColor: t.hairline }]} />
            <View style={styles.statCell}>
              <Text style={[styles.statVal, { color: t.textMuted }]}>
                {summary.skippedCount}
              </Text>
              <Text style={[styles.statLbl, { color: t.textMuted }]}>Skipped</Text>
            </View>
          </View>
        </View>

        <View
          style={[
            styles.fsrsCard,
            { backgroundColor: t.goldTintBg, borderColor: t.goldTintBorder },
          ]}
        >
          <View style={styles.fsrsHeaderRow}>
            <CheckCircle2 size={16} strokeWidth={2} color={t.brandGoldText} />
            <Text style={[styles.fsrsTitle, { color: t.brandGoldText }]}>
              {summary.saveResult?.outcome
                ? `FSRS Updated · ${summary.saveResult.updatedCards.length} ${
                    summary.saveResult.updatedCards.length === 1 ? 'Page' : 'Pages'
                  } Scheduled (${summary.saveResult.outcome.label})`
                : 'Exam Logged Locally'}
            </Text>
          </View>
          <Text style={[styles.fsrsSub, { color: t.mushafInk }]}>
            {summary.saveResult?.outcome
              ? `Next review intervals saved from ${summary.totalConfirmedMistakes} confirmed errors and ${summary.totalHesitations} pauses.`
              : 'Recite aloud during questions to schedule FSRS page intervals.'}
          </Text>
          {summary.saveResult && summary.saveResult.updatedCards.length > 0 && (
            <View style={styles.chipRow}>
              {summary.saveResult.updatedCards.slice(0, 6).map((c) => (
                <View
                  key={c.cardKey}
                  style={[
                    styles.miniChip,
                    { backgroundColor: t.surfaceChrome, borderColor: t.goldTintBorder },
                  ]}
                >
                  <Text style={[styles.miniChipText, { color: t.mushafInk }]}>
                    Page {c.pageNumber} · {c.lastGrade ?? 'Good'} ({formatDueShort(c.dueAt)})
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>

        <View style={styles.sectionLabelRow}>
          <BookOpen size={14} strokeWidth={1.85} color={t.brandPrimary} />
          <Text style={[styles.sectionLabel, { color: t.mushafInk }]}>
            {summary.missedPrompts.length > 0
              ? `Weak Links (${summary.missedPrompts.length})`
              : 'Tested Passages'}
          </Text>
        </View>

        {reviewList.map((item) => {
          const targetPage = item.continuationRange.startPage;
          const statusColor =
            item.status === 'clean'
              ? t.correctText
              : item.status === 'mistakes'
                ? t.mistakeText
                : t.textMuted;
          const statusLabel =
            item.status === 'clean'
              ? 'Clean'
              : item.status === 'mistakes'
                ? `${item.confirmedCount} Mistake${item.confirmedCount === 1 ? '' : 's'}`
                : 'Skipped';

          return (
            <View
              key={item.promptIndex}
              style={[
                styles.reviewItemCard,
                { backgroundColor: t.surfaceChrome, borderColor: t.hairline },
              ]}
            >
              <View style={styles.reviewItemTop}>
                <View style={styles.reviewItemTitleCol}>
                  <View style={styles.reviewBadgeRow}>
                    <AlertCircle size={13} strokeWidth={2} color={statusColor} />
                    <Text style={[styles.reviewStatusText, { color: statusColor }]}>
                      {statusLabel}
                      {item.hintsCount > 0 ? ` · ${item.hintsCount} hint` : ''}
                    </Text>
                  </View>
                  <Text style={[styles.reviewRefTitle, { color: t.mushafInk }]}>
                    {item.promptRef.surahName} {item.promptRef.surah}:{item.promptRef.ayah} →{' '}
                    {item.continuationRange.fromAyah}–{item.continuationRange.toAyah}
                  </Text>
                  <Text style={[styles.configLbl, { color: t.textMuted }]}>
                    Page {targetPage} · {item.wordsCompletedCount}/
                    {item.totalContinuationWords} words
                  </Text>
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Open Page ${targetPage} on Mushaf`}
                  onPress={() => {
                    triggerRatilHaptic('selection');
                    onOpenOnMushaf(targetPage);
                  }}
                  style={({ pressed }) => [
                    styles.openMushafBtn,
                    { backgroundColor: t.roseVeil, borderColor: t.brandPrimary },
                    pressed && { opacity: 0.8 },
                  ]}
                >
                  <Text style={[styles.openMushafText, { color: t.accentText }]}>
                    Open on Mushaf
                  </Text>
                  <ExternalLink size={12} strokeWidth={2} color={t.accentText} />
                </Pressable>
              </View>

              <QpcGlyphText
                items={getQpcTokensForAyah(item.promptRef.surah, item.promptRef.ayah, {
                  includeMarker: true,
                  pageHint: targetPage,
                })}
                theme={theme}
                fontSize={21}
                lineHeight={36}
                maxLines={2}
                align="right"
              />
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  // Countdown Overlay over Mushaf
  countdownOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    zIndex: 30,
  },
  countdownCard: {
    width: '100%',
    maxWidth: 320,
    borderRadius: 24,
    borderWidth: 1,
    paddingVertical: 28,
    paddingHorizontal: 24,
    alignItems: 'center',
    gap: 12,
    shadowColor: '#1A1718',
    shadowOpacity: 0.16,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
  countdownEyebrow: {
    fontFamily: FONT_FAMILIES.uiBold,
    fontSize: 10.5,
    letterSpacing: 1.1,
  },
  countdownCircle: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 4,
  },
  countdownDigit: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 40,
    lineHeight: 44,
    fontVariant: ['tabular-nums'],
  },
  countdownTitle: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 20,
    lineHeight: 24,
  },
  countdownSub: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12.5,
    textAlign: 'center',
  },
  skipCountdownPill: {
    marginTop: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  skipCountdownText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
  },
  // Active Mushaf Overlay Chrome
  quizTopBar: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  quizTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 9,
    gap: 10,
  },
  quizExitCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quizTopCenter: {
    flex: 1,
    alignItems: 'center',
    gap: 1,
  },
  quizTopCounter: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 16.5,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
  },
  quizTopScope: {
    fontFamily: FONT_FAMILIES.uiBold,
    fontSize: 10,
    letterSpacing: 0.8,
  },
  quizTopRight: {
    minWidth: 34,
    alignItems: 'flex-end',
  },
  audioTopPills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconSquareBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topProgressPill: {
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  topStatText: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  progressHairlineTrack: {
    height: 2,
    width: '100%',
    overflow: 'hidden',
  },
  progressHairlineFill: {
    height: '100%',
  },
  floatingBannerStack: {
    alignItems: 'center',
    paddingTop: 8,
    paddingHorizontal: 16,
    gap: 6,
  },
  floatingContextChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
    maxWidth: '92%',
  },
  floatingContextText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
  },
  autoNextAnchor: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 12,
    alignItems: 'center',
    zIndex: 25,
  },
  betweenQuestionsRoot: {
    flex: 1,
    paddingHorizontal: 22,
    justifyContent: 'space-between',
  },
  betweenTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  betweenStepPill: {
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 13,
    paddingVertical: 6,
  },
  betweenStepText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  betweenInspectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  betweenInspectLabel: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
  },
  betweenCenterCol: {
    alignItems: 'center',
    gap: 20,
    paddingHorizontal: 12,
  },
  betweenOutcomePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  betweenOutcomeText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13,
  },
  betweenDialCircle: {
    width: 124,
    height: 124,
    borderRadius: 62,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  betweenDialDigit: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 48,
    lineHeight: 54,
    fontVariant: ['tabular-nums'],
  },
  betweenDialUnit: {
    fontFamily: FONT_FAMILIES.uiBold,
    fontSize: 10,
    letterSpacing: 1.2,
  },
  betweenHeadingCol: {
    alignItems: 'center',
    gap: 6,
  },
  betweenHeadline: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 23,
    textAlign: 'center',
  },
  betweenNextPreview: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 20,
  },
  betweenTrack: {
    width: '100%',
    maxWidth: 320,
    height: 5,
    borderRadius: 3,
    overflow: 'hidden',
  },
  betweenBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  betweenHoldBtn: {
    flex: 1,
    height: 50,
    borderRadius: RADII.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  betweenHoldText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 15,
  },
  betweenGoBtn: {
    flex: 1.4,
    height: 50,
    borderRadius: RADII.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  betweenGoText: {
    fontFamily: FONT_FAMILIES.uiBold,
    fontSize: 15,
  },
  autoNextGoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: RADII.pill,
    paddingHorizontal: 11,
    paddingVertical: 6.5,
  },
  autoNextBtnLabel: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11.5,
  },
  autoNextTrack: {
    height: 3,
    width: '100%',
  },
  autoNextFill: {
    height: '100%',
  },
  // Clean Native Test Setup Styles
  hubScrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 28,
    gap: 18,
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  hubHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  hubTitlePair: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 9,
  },
  hubHeaderTitle: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 28,
    lineHeight: 33,
    letterSpacing: -0.4,
  },
  hubHeaderAr: {
    fontFamily: FONT_FAMILIES.arabicUiSemiBold,
    fontSize: 16,
  },
  titleCol: {
    flex: 1,
    gap: 2,
  },
  historyCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupBlock: {
    gap: 8,
  },
  groupCaption: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11,
    letterSpacing: 0.6,
    paddingLeft: 4,
  },
  groupedSheet: {
    borderWidth: 1,
    borderRadius: 14,
    overflow: 'hidden',
  },
  listRow: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  rowHairline: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 14,
  },
  listRowLabel: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 14.5,
  },
  listRowSubAction: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 13.5,
  },
  listRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  listRowValue: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 14,
    flexShrink: 1,
    textAlign: 'right',
  },
  listRowMeta: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  listRowNote: {
    flex: 1,
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 13,
    lineHeight: 18,
  },
  listRowLeftIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowTextStack: {
    gap: 1,
  },
  juzRailContent: {
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  juzPill: {
    width: 34,
    height: 34,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  juzPillText: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  presetFooterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  inlineSegment: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  inlineSegBtn: {
    minWidth: 36,
    height: 32,
    paddingHorizontal: 9,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineSegBtnWide: {
    flexDirection: 'row',
    height: 32,
    paddingHorizontal: 11,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  inlineSegText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
  },
  surahModalSearchWrap: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 6,
  },
  surahListContent: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 24,
    gap: 7,
  },
  surahModalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 13,
    paddingVertical: 10,
    gap: 12,
  },
  surahModalLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    flex: 1,
  },
  surahModalNum: {
    width: 26,
    textAlign: 'center',
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
  },
  surahModalTitles: {
    flex: 1,
    gap: 2,
  },
  surahModalArabic: {
    fontFamily: FONT_FAMILIES.arabicUiSemiBold,
    fontSize: 18,
  },
  configLbl: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11,
  },
  sectionLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  sectionLabel: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13.5,
  },
  hubNotice: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 12,
    textAlign: 'center',
  },
  modalRoot: {
    flex: 1,
  },
  modalTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalTitle: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 20,
    lineHeight: 24,
  },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  blockLabel: {
    fontFamily: FONT_FAMILIES.uiBold,
    fontSize: 10,
    letterSpacing: 0.7,
  },
  scopeInner: {
    gap: 9,
  },
  selectTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: RADII.control,
    borderWidth: 1,
  },
  selectTextCol: {
    flex: 1,
    gap: 2,
  },
  selectPrimary: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 14,
  },
  selectSub: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11.5,
  },
  searchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: RADII.segmented,
    paddingHorizontal: 11,
    height: 40,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 13.5,
    paddingVertical: 0,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: RADII.segmentItem,
    borderWidth: 1,
    marginBottom: 4,
  },
  dropdownEn: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 13.5,
  },
  stepperStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  stepperButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  roundStepperBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperValue: {
    minWidth: 30,
    textAlign: 'center',
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 13.5,
    fontVariant: ['tabular-nums'],
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  miniChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  miniChipText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
  },
  weakBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  weakBannerText: {
    flex: 1,
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
    lineHeight: 17,
  },
  qariList: {
    gap: 6,
  },
  // Summary
  summaryTopHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  summaryHeaderTitle: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 22,
    lineHeight: 26,
    letterSpacing: -0.3,
  },
  summaryHero: {
    borderWidth: 1,
    borderRadius: 18,
    paddingTop: 18,
    paddingHorizontal: 16,
    paddingBottom: 14,
    gap: 16,
  },
  heroScoreCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroPct: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 42,
    lineHeight: 46,
    fontVariant: ['tabular-nums'],
  },
  statDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
  },
  statCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  vertDivider: {
    width: StyleSheet.hairlineWidth,
    height: 26,
  },
  statVal: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 16,
    fontVariant: ['tabular-nums'],
  },
  statLbl: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11,
  },
  fsrsCard: {
    borderWidth: 1,
    borderRadius: RADII.card,
    padding: 14,
    gap: 8,
  },
  fsrsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  fsrsTitle: {
    flex: 1,
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13.5,
  },
  fsrsSub: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  reviewItemCard: {
    borderWidth: 1,
    borderRadius: RADII.card,
    padding: 14,
    gap: 9,
  },
  reviewItemTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  reviewItemTitleCol: {
    flex: 1,
    gap: 2,
  },
  reviewBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  reviewStatusText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11.5,
  },
  reviewRefTitle: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 14,
  },
  openMushafBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  openMushafText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11.5,
  },
});
