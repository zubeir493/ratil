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
  getJuzPageRange,
  type TestExamSummary,
  type TestScopeType,
} from '@/hifdh/testEngine';
import { useI18n } from '@/i18n/useI18n';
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

const ALL_JUZ_NUMBERS = Array.from({ length: 30 }, (_, idx) => idx + 1);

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
  const tok = getRatilTokens(theme);
  const tTokens = tok;
  const insets = useSafeAreaInsets();
  const { language, dirStyle, t, formatSurahName } = useI18n();
  const prompt = session.currentPrompt;
  const attempt = session.currentAttempt;
  if (!prompt || !attempt) return null;

  const total = session.prompts.length;
  const idx = session.currentPromptIndex;
  const isAudio = session.config.promptType === 'audio';
  const progressFraction = total > 0 ? Math.min(1, (idx + 1) / total) : 0;
  const promptSurahName = formatSurahName(prompt.promptRef.surah);

  return (
    <View
      style={[
        styles.quizTopBar,
        dirStyle,
        {
          paddingTop: Math.max(insets.top, 8),
          backgroundColor: tTokens.surfaceChrome,
          borderBottomColor: tTokens.hairline,
        },
      ]}
    >
      <View style={styles.quizTopRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          onPress={() => {
            triggerRatilHaptic('selection');
            void session.exitQuiz();
          }}
          style={({ pressed }) => [
            styles.quizExitCircle,
            { backgroundColor: tTokens.mushafPaper, borderColor: tTokens.hairline },
            pressed && { backgroundColor: tTokens.roseVeil },
          ]}
        >
          <X size={16} strokeWidth={1.9} color={tTokens.mushafInk} />
        </Pressable>

        <View style={styles.quizTopCenter}>
          <Text style={[styles.quizTopCounter, { color: tTokens.mushafInk }]}>
            {t('test.questionCounter', { current: idx + 1, total })}
          </Text>
          <Text numberOfLines={1} style={[styles.quizTopScope, { color: tTokens.textMuted }]}>
            {t('test.topScopeContinue', {
              surah: language === 'ar' ? promptSurahName : promptSurahName.toUpperCase(),
              s: prompt.promptRef.surah,
              a: prompt.promptRef.ayah,
              count: prompt.continuationAyahs.length,
            })}
          </Text>
        </View>

        <View style={styles.quizTopRight}>
          {isAudio ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('test.promptAudio')}
              onPress={() => {
                triggerRatilHaptic('selection');
                session.replayAudioPrompt();
              }}
              style={({ pressed }) => [
                styles.iconSquareBtn,
                {
                  backgroundColor: session.isPlayingAudioPrompt ? tTokens.goldTintBg : tTokens.roseVeil,
                  borderColor: session.isPlayingAudioPrompt
                    ? tTokens.goldTintBorder
                    : tTokens.brandPrimary,
                },
                pressed && { opacity: 0.8 },
              ]}
            >
              {session.isPlayingAudioPrompt ? (
                <ActivityIndicator size="small" color={tTokens.brandGoldText} />
              ) : (
                <Headphones size={15} strokeWidth={1.9} color={tTokens.brandPrimary} />
              )}
            </Pressable>
          ) : (
            <View
              style={[
                styles.topProgressPill,
                {
                  backgroundColor:
                    attempt.confirmedCount > 0 ? tTokens.mistakeSoft : tTokens.mushafPaper,
                  borderColor:
                    attempt.confirmedCount > 0 ? tTokens.mistakeBorder : tTokens.hairline,
                },
              ]}
            >
              <Text
                style={[
                  styles.topStatText,
                  {
                    color: attempt.confirmedCount > 0 ? tTokens.mistakeText : tTokens.mushafInk,
                  },
                ]}
              >
                {attempt.confirmedCount > 0
                  ? t('test.errShort', { count: attempt.confirmedCount })
                  : `${attempt.wordsCompletedCount}/${attempt.totalContinuationWords}`}
              </Text>
            </View>
          )}
        </View>
      </View>

      <View style={[styles.progressHairlineTrack, { backgroundColor: tTokens.hairline }]}>
        <View
          style={[
            styles.progressHairlineFill,
            {
              backgroundColor: tTokens.brandPrimary,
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
  const tok = getRatilTokens(theme);
  const insets = useSafeAreaInsets();
  const { language, dirStyle, t, formatSurahName } = useI18n();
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
  const qariName =
    language === 'ar'
      ? session.effectiveQariProfile.nameAr
      : session.effectiveQariProfile.shortName;

  if (session.viewPhase === 'countdown') {
    return (
      <Modal
        visible
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => void session.exitQuiz()}
      >
        <View style={[styles.countdownOverlay, dirStyle, { backgroundColor: tok.scrim }]}>
          <View
            style={[
              styles.countdownCard,
              { backgroundColor: tok.surfaceChrome, borderColor: tok.goldTintBorder },
            ]}
          >
            <Text style={[styles.countdownEyebrow, { color: tok.brandGoldText }]}>
              {language === 'ar' ? session.scopeLabel : session.scopeLabel.toUpperCase()}
            </Text>
            <View
              style={[
                styles.countdownCircle,
                { backgroundColor: tok.roseVeil, borderColor: tok.brandPrimary },
              ]}
            >
              <Text style={[styles.countdownDigit, { color: tok.brandPrimary }]}>
                {session.introBeat}
              </Text>
            </View>
            <Text style={[styles.countdownTitle, { color: tok.mushafInk }]}>
              {t('test.questionCounter', { current: idx + 1, total })}
            </Text>
            <Text style={[styles.countdownSub, { color: tok.textMuted }]}>
              {isAudio
                ? t('test.audioPromptSubtitle', { reciter: qariName })
                : t('test.textPromptSubtitle', {
                    surah: formatSurahName(prompt.promptRef.surah),
                    s: prompt.promptRef.surah,
                    a: prompt.promptRef.ayah,
                    count: session.config.continuationLength,
                  })}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('test.startNow')}
              onPress={() => {
                triggerRatilHaptic('selection');
                session.skipIntroCountdown();
              }}
              style={({ pressed }) => [
                styles.skipCountdownPill,
                { backgroundColor: tok.surfaceElevated, borderColor: tok.borderStrong },
                pressed && { opacity: 0.8 },
              ]}
            >
              <Text style={[styles.skipCountdownText, { color: tok.mushafInk }]}>
                {t('test.startNow')}
              </Text>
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
    <View style={[StyleSheet.absoluteFill, dirStyle]} pointerEvents="box-none">
      {session.promptCompletedWaitingNext && inspectingMushaf && (
        <View style={styles.autoNextAnchor} pointerEvents="box-none">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('test.returnCountdown', { next: idx + 2 })}
            onPress={() => setInspectingMushaf(false)}
            style={({ pressed }) => [
              styles.floatingContextChip,
              { backgroundColor: tok.brandPrimary, borderColor: tok.brandPrimary },
              pressed && { opacity: 0.88 },
            ]}
          >
            <SkipForward size={14} strokeWidth={2.1} color={tok.onBrand} />
            <Text style={[styles.floatingContextText, { color: tok.onBrand }]}>
              {isLast
                ? t('test.returnSummaryCountdown')
                : t('test.returnCountdown', { next: idx + 2 })}
            </Text>
          </Pressable>
        </View>
      )}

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
            dirStyle,
            {
              backgroundColor: tok.mushafPaper,
              paddingTop: Math.max(insets.top, 16) + 8,
              paddingBottom: Math.max(insets.bottom, 20) + 8,
            },
          ]}
        >
          <View style={styles.betweenTopBar}>
            <View
              style={[
                styles.betweenStepPill,
                { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
              ]}
            >
              <Text style={[styles.betweenStepText, { color: tok.textMuted }]}>
                {t('test.questionComplete', { current: idx + 1, total })}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('test.inspectPage')}
              onPress={() => {
                if (!session.autoAdvancePaused) {
                  session.toggleAutoAdvancePause();
                }
                setInspectingMushaf(true);
              }}
              style={({ pressed }) => [
                styles.betweenInspectBtn,
                { backgroundColor: tok.surfaceChrome, borderColor: tok.borderStrong },
                pressed && { opacity: 0.78 },
              ]}
            >
              <BookOpen size={14} strokeWidth={1.85} color={tok.mushafInk} />
              <Text style={[styles.betweenInspectLabel, { color: tok.mushafInk }]}>
                {t('test.inspectPage')}
              </Text>
            </Pressable>
          </View>

          <View style={styles.betweenCenterCol}>
            <View
              style={[
                styles.betweenOutcomePill,
                {
                  backgroundColor:
                    attempt.confirmedCount === 0 ? tok.correctSoft : tok.mistakeSoft,
                  borderColor:
                    attempt.confirmedCount === 0 ? tok.correctBorder : tok.mistakeBorder,
                },
              ]}
            >
              {attempt.confirmedCount === 0 ? (
                <CheckCircle2 size={16} strokeWidth={2.2} color={tok.correct} />
              ) : (
                <AlertCircle size={16} strokeWidth={2.2} color={tok.mistake} />
              )}
              <Text
                style={[
                  styles.betweenOutcomeText,
                  {
                    color: attempt.confirmedCount === 0 ? tok.correctText : tok.mistakeText,
                  },
                ]}
              >
                {attempt.confirmedCount === 0
                  ? t('test.cleanRecitation')
                  : attempt.confirmedCount === 1
                    ? t('test.mistakeSingle')
                    : t('test.mistakesPlural', { count: attempt.confirmedCount })}
              </Text>
            </View>

            <View
              style={[
                styles.betweenDialCircle,
                {
                  backgroundColor: tok.roseVeil,
                  borderColor: session.autoAdvancePaused ? tok.borderStrong : tok.brandPrimary,
                },
              ]}
            >
              <Text style={[styles.betweenDialDigit, { color: tok.brandPrimary }]}>
                {remainingSec}
              </Text>
              <Text style={[styles.betweenDialUnit, { color: tok.textMuted }]}>
                {session.autoAdvancePaused ? t('test.pausedUnit') : t('test.secUnit')}
              </Text>
            </View>

            <View style={styles.betweenHeadingCol}>
              <Text style={[styles.betweenHeadline, { color: tok.mushafInk }]}>
                {session.autoAdvancePaused
                  ? t('test.countdownHold')
                  : isLast
                    ? t('test.preparingSummary')
                    : t('test.loadingQuestion', { next: idx + 2 })}
              </Text>
              <Text style={[styles.betweenNextPreview, { color: tok.textMuted }]}>
                {nextPrompt
                  ? t('test.upNext', {
                      surah: formatSurahName(nextPrompt.promptRef.surah),
                      s: nextPrompt.promptRef.surah,
                      a: nextPrompt.promptRef.ayah,
                      count: nextPrompt.continuationAyahs.length,
                    })
                  : t('test.summaryReadySub', { total })}
              </Text>
            </View>

            <View style={[styles.betweenTrack, { backgroundColor: tok.hairline }]}>
              <View
                style={[
                  styles.autoNextFill,
                  {
                    backgroundColor:
                      attempt.confirmedCount === 0 ? tok.correct : tok.brandPrimary,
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
                session.autoAdvancePaused ? t('common.resume') : t('common.hold')
              }
              onPress={session.toggleAutoAdvancePause}
              style={({ pressed }) => [
                styles.betweenHoldBtn,
                { backgroundColor: tok.surfaceChrome, borderColor: tok.borderStrong },
                pressed && { opacity: 0.78 },
              ]}
            >
              {session.autoAdvancePaused ? (
                <Play size={16} strokeWidth={2} color={tok.mushafInk} fill={tok.mushafInk} />
              ) : (
                <Pause size={16} strokeWidth={2} color={tok.mushafInk} />
              )}
              <Text style={[styles.betweenHoldText, { color: tok.mushafInk }]}>
                {session.autoAdvancePaused ? t('common.resume') : t('common.hold')}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isLast ? t('test.viewSummary') : t('test.nextQuestion')}
              onPress={() => {
                triggerRatilHaptic('selection');
                void session.nextPrompt();
              }}
              style={({ pressed }) => [
                styles.betweenGoBtn,
                { backgroundColor: tok.brandPrimary },
                pressed && { opacity: 0.88 },
              ]}
            >
              <Text style={[styles.betweenGoText, { color: tok.onBrand }]}>
                {isLast ? t('test.viewSummary') : t('test.nextQuestion')}
              </Text>
              <SkipForward size={17} strokeWidth={2.1} color={tok.onBrand} />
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
  const tok = getRatilTokens(theme);
  const insets = useSafeAreaInsets();
  const { language, isRTL, dirStyle, textAlign, t, formatSurahName } = useI18n();
  const [surahModalOpen, setSurahModalOpen] = useState(false);
  const [qariDrawerOpen, setQariDrawerOpen] = useState(false);

  const scopeOptions: { id: Exclude<TestScopeType, 'weak-spots'>; label: string }[] = useMemo(
    () => [
      { id: 'surah', label: t('test.scopeSurah') },
      { id: 'juz', label: t('test.scopeJuz') },
      { id: 'page-range', label: t('test.scopePages') },
    ],
    [t]
  );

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
  const qariDisplayName =
    language === 'ar'
      ? session.effectiveQariProfile.nameAr
      : session.effectiveQariProfile.shortName;

  return (
    <View style={[styles.root, dirStyle, { backgroundColor: theme.background }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.hubScrollContent}
      >
        <View style={styles.hubHeaderRow}>
          <Text style={[styles.hubHeaderTitle, { color: tok.mushafInk, textAlign }]}>
            {t('test.title')}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('test.historyA11y')}
            onPress={() => {
              triggerRatilHaptic('selection');
              onOpenHistory();
            }}
            style={({ pressed }) => [
              styles.historyCircle,
              { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
              pressed && { opacity: 0.72 },
            ]}
          >
            <History size={16} strokeWidth={1.8} color={tok.accentText} />
          </Pressable>
        </View>

        {/* Passage Target */}
        <View style={styles.groupBlock}>
          <Text style={[styles.groupCaption, { color: tok.textMuted, textAlign }]}>
            {t('test.passage')}
          </Text>
          <SegmentedControl
            options={scopeOptions}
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
              { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
            ]}
          >
            {session.config.scope === 'surah' && selectedSurahMeta && (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={formatSurahName(selectedSurahMeta.id)}
                  onPress={() => {
                    triggerRatilHaptic('selection');
                    setSurahModalOpen(true);
                  }}
                  style={({ pressed }) => [
                    styles.listRow,
                    pressed && { backgroundColor: tok.roseVeil },
                  ]}
                >
                  <Text style={[styles.listRowLabel, { color: tok.mushafInk, textAlign }]}>
                    {t('test.surah')}
                  </Text>
                  <View style={styles.listRowRight}>
                    <Text style={[styles.listRowValue, { color: tok.textMuted }]}>
                      {selectedSurahMeta.id}. {formatSurahName(selectedSurahMeta.id)}
                    </Text>
                    <ChevronRight
                      size={16}
                      strokeWidth={1.8}
                      color={tok.textMuted}
                      style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined}
                    />
                  </View>
                </Pressable>

                {pageSeedSurahMeta && pageSeedSurahMeta.id !== selectedSurahMeta.id && (
                  <>
                    <View style={[styles.rowHairline, { backgroundColor: tok.hairline }]} />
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
                      <Text style={[styles.listRowSubAction, { color: tok.accentText, textAlign }]}>
                        {t('test.useCurrentPage', { surah: formatSurahName(pageSeedSurahMeta.id) })}
                      </Text>
                      <Text style={[styles.listRowMeta, { color: tok.textMuted }]}>
                        {t('test.pageShort', { page: currentPage })}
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
                    <Text style={[styles.listRowLabel, { color: tok.mushafInk, textAlign }]}>
                      {t('common.juzNum', { juz: juzInfo.juz })}
                    </Text>
                    <Text style={[styles.listRowMeta, { color: tok.textMuted, textAlign }]}>
                      {t('common.pagesRange', { from: juzInfo.fromPage, to: juzInfo.toPage })}
                    </Text>
                  </View>
                  <View style={styles.stepperButtons}>
                    <Pressable
                      accessibilityLabel={t('jumpSheet.previous')}
                      disabled={session.config.juzNumber <= 1}
                      onPress={() => session.updateJuzNumber(session.config.juzNumber - 1)}
                      style={[
                        styles.roundStepperBtn,
                        {
                          backgroundColor: tok.mushafPaper,
                          borderColor: tok.borderStrong,
                          opacity: session.config.juzNumber <= 1 ? 0.45 : 1,
                        },
                      ]}
                    >
                      <Minus size={14} strokeWidth={1.9} color={tok.brandPrimary} />
                    </Pressable>
                    <Text style={[styles.stepperValue, { color: tok.mushafInk }]}>
                      {juzInfo.juz}
                    </Text>
                    <Pressable
                      accessibilityLabel={t('jumpSheet.next')}
                      disabled={session.config.juzNumber >= 30}
                      onPress={() => session.updateJuzNumber(session.config.juzNumber + 1)}
                      style={[
                        styles.roundStepperBtn,
                        {
                          backgroundColor: tok.mushafPaper,
                          borderColor: tok.borderStrong,
                          opacity: session.config.juzNumber >= 30 ? 0.45 : 1,
                        },
                      ]}
                    >
                      <Plus size={14} strokeWidth={1.9} color={tok.brandPrimary} />
                    </Pressable>
                  </View>
                </View>
                <View style={[styles.rowHairline, { backgroundColor: tok.hairline }]} />
                <ScrollView
                  horizontal
                  style={{ direction: 'ltr' }}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.juzRailContent}
                >
                  {(isRTL ? [...ALL_JUZ_NUMBERS].reverse() : ALL_JUZ_NUMBERS).map((j) => {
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
                            backgroundColor: active ? tok.brandPrimary : tok.mushafPaper,
                            borderColor: active ? tok.brandPrimary : tok.hairline,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.juzPillText,
                            { color: active ? tok.onBrand : tok.mushafInk },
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
                  <Text style={[styles.listRowLabel, { color: tok.mushafInk, textAlign }]}>
                    {t('test.startPage')}
                  </Text>
                  <View style={styles.stepperButtons}>
                    <Pressable
                      accessibilityLabel={t('test.startPage')}
                      onPress={() =>
                        session.updatePageBounds(
                          Math.max(1, session.config.fromPage - 1),
                          session.config.toPage
                        )
                      }
                      style={[styles.roundStepperBtn, { borderColor: tok.borderStrong }]}
                    >
                      <Minus size={14} strokeWidth={1.85} color={tok.brandPrimary} />
                    </Pressable>
                    <Text style={[styles.stepperValue, { color: tok.mushafInk }]}>
                      {session.config.fromPage}
                    </Text>
                    <Pressable
                      accessibilityLabel={t('test.startPage')}
                      onPress={() =>
                        session.updatePageBounds(
                          Math.min(TOTAL_MUSHAF_PAGES, session.config.fromPage + 1),
                          Math.max(session.config.toPage, session.config.fromPage + 1)
                        )
                      }
                      style={[styles.roundStepperBtn, { borderColor: tok.borderStrong }]}
                    >
                      <Plus size={14} strokeWidth={1.85} color={tok.brandPrimary} />
                    </Pressable>
                  </View>
                </View>
                <View style={[styles.rowHairline, { backgroundColor: tok.hairline }]} />
                <View style={styles.listRow}>
                  <Text style={[styles.listRowLabel, { color: tok.mushafInk, textAlign }]}>
                    {t('test.endPage')}
                  </Text>
                  <View style={styles.stepperButtons}>
                    <Pressable
                      accessibilityLabel={t('test.endPage')}
                      onPress={() => {
                        const nextTo = Math.max(1, session.config.toPage - 1);
                        session.updatePageBounds(
                          Math.min(session.config.fromPage, nextTo),
                          nextTo
                        );
                      }}
                      style={[styles.roundStepperBtn, { borderColor: tok.borderStrong }]}
                    >
                      <Minus size={14} strokeWidth={1.85} color={tok.brandPrimary} />
                    </Pressable>
                    <Text style={[styles.stepperValue, { color: tok.mushafInk }]}>
                      {session.config.toPage}
                    </Text>
                    <Pressable
                      accessibilityLabel={t('test.endPage')}
                      onPress={() =>
                        session.updatePageBounds(
                          session.config.fromPage,
                          Math.min(TOTAL_MUSHAF_PAGES, session.config.toPage + 1)
                        )
                      }
                      style={[styles.roundStepperBtn, { borderColor: tok.borderStrong }]}
                    >
                      <Plus size={14} strokeWidth={1.85} color={tok.brandPrimary} />
                    </Pressable>
                  </View>
                </View>
                <View style={[styles.rowHairline, { backgroundColor: tok.hairline }]} />
                <View style={styles.presetFooterRow}>
                  <Pressable
                    onPress={() => session.applySetupPresetRange(currentPage, currentPage)}
                    style={[
                      styles.miniChip,
                      { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
                    ]}
                  >
                    <Text style={[styles.miniChipText, { color: tok.mushafInk }]}>
                      {t('common.pageNum', { page: currentPage })}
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
                      { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
                    ]}
                  >
                    <Text style={[styles.miniChipText, { color: tok.mushafInk }]}>
                      {t('test.plus5Pages')}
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
                        { backgroundColor: tok.goldTintBg, borderColor: tok.goldTintBorder },
                      ]}
                    >
                      <Text style={[styles.miniChipText, { color: tok.brandGoldText }]}>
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
          <Text style={[styles.groupCaption, { color: tok.textMuted, textAlign }]}>
            {t('test.options')}
          </Text>
          <View
            style={[
              styles.groupedSheet,
              { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
            ]}
          >
            <View style={styles.listRow}>
              <Text style={[styles.listRowLabel, { color: tok.mushafInk }]}>
                {t('test.questions')}
              </Text>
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
                          backgroundColor: selected ? tok.brandPrimary : tok.mushafPaper,
                          borderColor: selected ? tok.brandPrimary : tok.hairline,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.inlineSegText,
                          { color: selected ? tok.onBrand : tok.mushafInk },
                        ]}
                      >
                        {opt}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={[styles.rowHairline, { backgroundColor: tok.hairline }]} />

            <View style={styles.listRow}>
              <Text style={[styles.listRowLabel, { color: tok.mushafInk }]}>
                {t('test.ayahsPerAnswer')}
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
                          backgroundColor: selected ? tok.brandPrimary : tok.mushafPaper,
                          borderColor: selected ? tok.brandPrimary : tok.hairline,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.inlineSegText,
                          { color: selected ? tok.onBrand : tok.mushafInk },
                        ]}
                      >
                        {opt}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={[styles.rowHairline, { backgroundColor: tok.hairline }]} />

            <View style={styles.listRow}>
              <Text style={[styles.listRowLabel, { color: tok.mushafInk }]}>
                {t('test.prompt')}
              </Text>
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
                          backgroundColor: selected ? tok.brandPrimary : tok.mushafPaper,
                          borderColor: selected ? tok.brandPrimary : tok.hairline,
                        },
                      ]}
                    >
                      {mode === 'text' ? (
                        <BookOpen
                          size={13}
                          strokeWidth={1.9}
                          color={selected ? tok.onBrand : tok.mushafInk}
                        />
                      ) : (
                        <Headphones
                          size={13}
                          strokeWidth={1.9}
                          color={selected ? tok.onBrand : tok.mushafInk}
                        />
                      )}
                      <Text
                        style={[
                          styles.inlineSegText,
                          { color: selected ? tok.onBrand : tok.mushafInk },
                        ]}
                      >
                        {mode === 'text' ? t('test.promptText') : t('test.promptAudio')}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {session.config.promptType === 'audio' && (
              <>
                <View style={[styles.rowHairline, { backgroundColor: tok.hairline }]} />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setQariDrawerOpen((open) => !open)}
                  style={styles.listRow}
                >
                  <Text style={[styles.listRowLabel, { color: tok.mushafInk, textAlign }]}>
                    {t('test.reciter')}
                  </Text>
                  <View style={styles.listRowRight}>
                    <Text style={[styles.listRowValue, { color: tok.textMuted }]}>
                      {qariDisplayName}
                    </Text>
                    <ChevronDown
                      size={16}
                      strokeWidth={1.8}
                      color={tok.textMuted}
                      style={qariDrawerOpen ? { transform: [{ rotate: '180deg' }] } : undefined}
                    />
                  </View>
                </Pressable>

                {qariDrawerOpen &&
                  session.effectiveQariCatalog.map((rec) => {
                    const chosen = rec.id === session.effectiveQariProfile.id;
                    const recName = language === 'ar' ? rec.nameAr : rec.shortName;
                    return (
                      <React.Fragment key={rec.id}>
                        <View style={[styles.rowHairline, { backgroundColor: tok.hairline }]} />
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
                              { color: chosen ? tok.accentText : tok.mushafInk, textAlign },
                            ]}
                          >
                            {recName}
                          </Text>
                          {chosen && <Check size={15} strokeWidth={2.1} color={tok.brandPrimary} />}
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
              { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('test.practiceWeakSpots')}
              onPress={() => {
                triggerRatilHaptic('fabPress');
                void session.startQuiz({ scope: 'weak-spots' });
              }}
              style={({ pressed }) => [styles.listRow, pressed && { opacity: 0.72 }]}
            >
              <View style={styles.listRowLeftIcon}>
                <Target size={15} strokeWidth={1.9} color={tok.brandPrimary} />
                <Text style={[styles.listRowLabel, { color: tok.mushafInk, textAlign }]}>
                  {t('test.practiceWeakSpots')}
                </Text>
              </View>
              <View style={styles.listRowRight}>
                <Text style={[styles.listRowMeta, { color: tok.textMuted }]}>
                  {t('test.weakAyahsCount', { count: weakCandidateCount })}
                </Text>
                <ChevronRight
                  size={16}
                  strokeWidth={1.8}
                  color={tok.textMuted}
                  style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined}
                />
              </View>
            </Pressable>
          </View>
        )}

        {session.statusMessage && (
          <Text style={[styles.hubNotice, { color: tok.mistakeText }]}>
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
  const tok = getRatilTokens(theme);
  const { language, dirStyle, textAlign, writingDirection, t, formatSurahName } = useI18n();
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
          dirStyle,
          {
            backgroundColor: tok.mushafPaper,
            paddingTop: Math.max(topInset, 16),
            paddingBottom: Math.max(bottomInset, 16),
          },
        ]}
      >
        <View style={[styles.modalTopBar, { borderBottomColor: tok.hairline }]}>
          <Text style={[styles.modalTitle, { color: tok.mushafInk }]}>
            {t('test.selectSurah')}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.close')}
            onPress={onClose}
            style={({ pressed }) => [
              styles.modalCloseBtn,
              { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
              pressed && { opacity: 0.75 },
            ]}
          >
            <X size={18} strokeWidth={2} color={tok.mushafInk} />
          </Pressable>
        </View>

        <View style={styles.surahModalSearchWrap}>
          <View
            style={[
              styles.searchInputWrap,
              { backgroundColor: tok.surfaceChrome, borderColor: tok.borderStrong },
            ]}
          >
            <Search size={15} strokeWidth={1.8} color={tok.textMuted} />
            <TextInput
              value={surahQuery}
              onChangeText={setSurahQuery}
              placeholder={t('test.searchSurahsPlaceholder')}
              placeholderTextColor={tok.textMuted}
              style={[styles.searchInput, { color: tok.mushafInk, textAlign, writingDirection }]}
            />
            {surahQuery.length > 0 && (
              <Pressable onPress={() => setSurahQuery('')} hitSlop={8}>
                <X size={15} strokeWidth={1.8} color={tok.textMuted} />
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
                    backgroundColor: chosen ? tok.roseVeil : tok.surfaceChrome,
                    borderColor: chosen ? tok.brandPrimary : tok.hairline,
                  },
                  pressed && { opacity: 0.85 },
                ]}
              >
                <View style={styles.surahModalLeft}>
                  <Text
                    style={[
                      styles.surahModalNum,
                      { color: chosen ? tok.accentText : tok.textMuted },
                    ]}
                  >
                    {item.id}
                  </Text>
                  <View style={styles.surahModalTitles}>
                    <Text
                      style={[
                        styles.dropdownEn,
                        { color: chosen ? tok.accentText : tok.mushafInk, textAlign },
                      ]}
                    >
                      {formatSurahName(item.id)}
                    </Text>
                    <Text style={[styles.selectSub, { color: tok.textMuted, textAlign }]}>
                      {t('test.surahPickerSub', {
                        from: item.startPage,
                        to: item.endPage,
                        count: item.versesCount,
                      })}
                    </Text>
                  </View>
                </View>
                {language === 'en' ? (
                  <Text style={[styles.surahModalArabic, { color: chosen ? tok.accentText : tok.mushafInk }]}>
                    {item.nameArabic}
                  </Text>
                ) : null}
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
  const tok = getRatilTokens(theme);
  const insets = useSafeAreaInsets();
  const { dirStyle, textAlign, t, formatSurahName, formatGradeLabel } = useI18n();
  const reviewList =
    summary.missedPrompts.length > 0 ? summary.missedPrompts : summary.allResults;

  const formatDueShort = (dueIso: string): string => {
    const diffHours = Math.round((new Date(dueIso).getTime() - Date.now()) / 3600000);
    if (diffHours <= 0) return t('dashboard.dueNow');
    if (diffHours < 24) return t('dashboard.dueInHours', { hours: diffHours });
    return t('dashboard.dueInDays', { days: Math.round(diffHours / 24) });
  };

  const pageUnit =
    summary.saveResult && summary.saveResult.updatedCards.length === 1
      ? t('dashboard.pageSingular')
      : t('dashboard.pagePlural');

  return (
    <View
      style={[
        styles.root,
        dirStyle,
        {
          backgroundColor: tok.isDark ? tok.mushafPaper : '#FCFBFB',
          paddingTop: Math.max(insets.top, 8),
        },
      ]}
    >
      <View style={[styles.summaryTopHeader, { borderBottomColor: tok.hairline }]}>
        <View style={styles.titleCol}>
          <Text style={[styles.summaryHeaderTitle, { color: tok.mushafInk, textAlign }]}>
            {t('test.examResults')}
          </Text>
          <Text style={[styles.configLbl, { color: tok.textMuted, textAlign }]}>
            {t('test.questionsCompleted', {
              scope: scopeLabel,
              completed: summary.completedCount,
              total: summary.totalPrompts,
            })}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          onPress={onBackToSetup}
          style={({ pressed }) => [
            styles.quizExitCircle,
            { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
            pressed && { backgroundColor: tok.roseVeil },
          ]}
        >
          <X size={16} strokeWidth={1.9} color={tok.mushafInk} />
        </Pressable>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.hubScrollContent}
      >
        <View
          style={[
            styles.summaryHero,
            { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
          ]}
        >
          <View style={styles.heroScoreCenter}>
            <Text style={[styles.heroPct, { color: tok.brandPrimary }]}>
              {summary.accuracyPct}%
            </Text>
            <StatusPill
              label={summary.accuracyPct >= 80 ? t('test.strongRecall') : t('test.needsReview')}
              theme={theme}
              variant={summary.accuracyPct >= 80 ? 'sage' : 'amber'}
            />
          </View>

          <View style={[styles.statDividerRow, { borderTopColor: tok.hairline }]}>
            <View style={styles.statCell}>
              <Text style={[styles.statVal, { color: tok.correctText }]}>
                {summary.cleanCount}
              </Text>
              <Text style={[styles.statLbl, { color: tok.textMuted }]}>{t('test.clean')}</Text>
            </View>
            <View style={[styles.vertDivider, { backgroundColor: tok.hairline }]} />
            <View style={styles.statCell}>
              <Text style={[styles.statVal, { color: tok.mistakeText }]}>
                {summary.mistakesCount}
              </Text>
              <Text style={[styles.statLbl, { color: tok.textMuted }]}>{t('test.mistakes')}</Text>
            </View>
            <View style={[styles.vertDivider, { backgroundColor: tok.hairline }]} />
            <View style={styles.statCell}>
              <Text style={[styles.statVal, { color: tok.hesitationText }]}>
                {summary.totalHesitations + summary.totalHintsUsed}
              </Text>
              <Text style={[styles.statLbl, { color: tok.textMuted }]}>{t('test.hints')}</Text>
            </View>
            <View style={[styles.vertDivider, { backgroundColor: tok.hairline }]} />
            <View style={styles.statCell}>
              <Text style={[styles.statVal, { color: tok.textMuted }]}>
                {summary.skippedCount}
              </Text>
              <Text style={[styles.statLbl, { color: tok.textMuted }]}>{t('test.skipped')}</Text>
            </View>
          </View>
        </View>

        <View
          style={[
            styles.fsrsCard,
            { backgroundColor: tok.goldTintBg, borderColor: tok.goldTintBorder },
          ]}
        >
          <View style={styles.fsrsHeaderRow}>
            <CheckCircle2 size={16} strokeWidth={2} color={tok.brandGoldText} />
            <Text style={[styles.fsrsTitle, { color: tok.brandGoldText, textAlign }]}>
              {summary.saveResult?.outcome
                ? t('test.scheduleUpdatedTitle', {
                    count: summary.saveResult.updatedCards.length,
                    pageUnit,
                    grade: formatGradeLabel(summary.saveResult.outcome.label),
                  })
                : t('test.scheduleEmptyTitle')}
            </Text>
          </View>
          <Text style={[styles.fsrsSub, { color: tok.mushafInk, textAlign }]}>
            {summary.saveResult?.outcome
              ? t('test.scheduleUpdatedSub', {
                  mistakes: summary.totalConfirmedMistakes,
                  pauses: summary.totalHesitations,
                })
              : t('test.scheduleEmptySub')}
          </Text>
          {summary.saveResult && summary.saveResult.updatedCards.length > 0 && (
            <View style={styles.chipRow}>
              {summary.saveResult.updatedCards.slice(0, 6).map((c) => (
                <View
                  key={c.cardKey}
                  style={[
                    styles.miniChip,
                    { backgroundColor: tok.surfaceChrome, borderColor: tok.goldTintBorder },
                  ]}
                >
                  <Text style={[styles.miniChipText, { color: tok.mushafInk }]}>
                    {t('test.pageScheduleChip', {
                      page: c.pageNumber,
                      grade: formatGradeLabel(c.lastGrade ?? 'Good'),
                      due: formatDueShort(c.dueAt),
                    })}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>

        <View style={styles.sectionLabelRow}>
          <BookOpen size={14} strokeWidth={1.85} color={tok.brandPrimary} />
          <Text style={[styles.sectionLabel, { color: tok.mushafInk }]}>
            {summary.missedPrompts.length > 0
              ? t('test.weakLinksTitle', { count: summary.missedPrompts.length })
              : t('test.testedPassagesTitle')}
          </Text>
        </View>

        {reviewList.map((item) => {
          const targetPage = item.continuationRange.startPage;
          const statusColor =
            item.status === 'clean'
              ? tok.correctText
              : item.status === 'mistakes'
                ? tok.mistakeText
                : tok.textMuted;
          const statusLabel =
            item.status === 'clean'
              ? t('test.clean')
              : item.status === 'mistakes'
                ? item.confirmedCount === 1
                  ? t('test.mistakeSingle')
                  : t('test.mistakesPlural', { count: item.confirmedCount })
                : t('test.skipped');

          return (
            <View
              key={item.promptIndex}
              style={[
                styles.reviewItemCard,
                { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
              ]}
            >
              <View style={styles.reviewItemTop}>
                <View style={styles.reviewItemTitleCol}>
                  <View style={styles.reviewBadgeRow}>
                    <AlertCircle size={13} strokeWidth={2} color={statusColor} />
                    <Text style={[styles.reviewStatusText, { color: statusColor }]}>
                      {statusLabel}
                      {item.hintsCount > 0 ? t('test.hintMeta', { count: item.hintsCount }) : ''}
                    </Text>
                  </View>
                  <Text style={[styles.reviewRefTitle, { color: tok.mushafInk, textAlign }]}>
                    {formatSurahName(item.promptRef.surah)} {item.promptRef.surah}:{item.promptRef.ayah} →{' '}
                    {item.continuationRange.fromAyah}–{item.continuationRange.toAyah}
                  </Text>
                  <Text style={[styles.configLbl, { color: tok.textMuted, textAlign }]}>
                    {t('test.wordsProgress', {
                      page: targetPage,
                      done: item.wordsCompletedCount,
                      total: item.totalContinuationWords,
                    })}
                  </Text>
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('test.openOnMushaf')}
                  onPress={() => {
                    triggerRatilHaptic('selection');
                    onOpenOnMushaf(targetPage);
                  }}
                  style={({ pressed }) => [
                    styles.openMushafBtn,
                    { backgroundColor: tok.roseVeil, borderColor: tok.brandPrimary },
                    pressed && { opacity: 0.8 },
                  ]}
                >
                  <Text style={[styles.openMushafText, { color: tok.accentText }]}>
                    {t('test.openOnMushaf')}
                  </Text>
                  <ExternalLink size={12} strokeWidth={2} color={tok.accentText} />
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
    paddingStart: 4,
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
    marginStart: 14,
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
