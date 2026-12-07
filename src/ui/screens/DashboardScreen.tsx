import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BookOpen,
  Check,
  ChevronRight,
  ExternalLink,
} from 'lucide-react-native';
import { RatilButton, StatusPill } from '@/components/ui';
import {
  getRatilDatabase,
  type DashboardSummary,
  type SessionRecord,
} from '@/data/db';
import { getJuzStarts, getPageMeta } from '@/data/mushafRepository';
import { useI18n, type TranslationKey } from '@/i18n/useI18n';
import { triggerRatilHaptic } from '@/theme/motion';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';
import type { RecitationMode } from '@/ui/components/OverlayBarTypes';

interface DashboardScreenProps {
  theme: ThemePalette;
  refreshSignal: number;
  embedded?: boolean;
  onDatabaseChanged?: () => void;
  onJumpToMushaf: (opts: {
    page: number;
    mode?: RecitationMode;
    blindMode?: boolean;
  }) => void;
}

const JUZ_GRID_ROWS: readonly (readonly number[])[] = [
  [1, 2, 3, 4, 5, 6],
  [7, 8, 9, 10, 11, 12],
  [13, 14, 15, 16, 17, 18],
  [19, 20, 21, 22, 23, 24],
  [25, 26, 27, 28, 29, 30],
];

function getSessionModeLabelKey(mode: string): TranslationKey {
  switch (mode) {
    case 'free':
      return 'modeBar.subModes.free';
    case 'takrar':
      return 'modeBar.subModes.takrar';
    case 'alternate':
      return 'modes.alternate';
    case 'test':
      return 'modes.test';
    case 'listen':
      return 'modes.listen';
    case 'memorize':
    default:
      return 'modeBar.subModes.memorize';
  }
}

export function DashboardScreen({
  theme,
  refreshSignal,
  embedded = false,
  onDatabaseChanged,
  onJumpToMushaf,
}: DashboardScreenProps) {
  const tok = getRatilTokens(theme);
  const insets = useSafeAreaInsets();
  const { isRTL, dirStyle, textAlign, t, formatSurahName } = useI18n();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedJuz, setSelectedJuz] = useState<number | null>(null);
  const [updatingJuz, setUpdatingJuz] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      const db = await getRatilDatabase();
      const data = await db.getDashboardSummary(new Date());
      setSummary(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard, refreshSignal]);

  const juzStartsMap = useMemo(() => {
    const map = new Map<number, { page: number; surah: number }>();
    for (const item of getJuzStarts()) {
      map.set(item.juz, { page: item.page, surah: item.surah });
    }
    return map;
  }, []);

  const handleToggleJuz = useCallback(
    async (juz: number) => {
      if (updatingJuz) return;
      setUpdatingJuz(true);
      try {
        triggerRatilHaptic('selection');
        const db = await getRatilDatabase();
        await db.toggleMemorizedJuzStatus(juz, new Date());
        await loadDashboard();
        onDatabaseChanged?.();
      } finally {
        setUpdatingJuz(false);
      }
    },
    [loadDashboard, onDatabaseChanged, updatingJuz]
  );

  const memorizedJuzSet = useMemo(
    () => new Set(summary?.userProfile?.memorizedJuz ?? []),
    [summary?.userProfile?.memorizedJuz]
  );
  const inProgressJuzSet = useMemo(
    () => new Set(summary?.inProgressJuz ?? []),
    [summary?.inProgressJuz]
  );
  const recentSessions: SessionRecord[] = useMemo(
    () => (summary?.recentSessions ?? []).slice(0, 5),
    [summary?.recentSessions]
  );

  if (loading && !summary) {
    return (
      <View
        style={[
          styles.centered,
          { backgroundColor: tok.surfaceChrome, paddingTop: insets.top },
        ]}
      >
        <ActivityIndicator color={tok.brandPrimary} />
      </View>
    );
  }

  const todayPlan = summary?.todayPlan;

  const primaryActionPage =
    todayPlan?.nextRevisionPage ?? todayPlan?.nextNewPage ?? 1;
  const isRevisionPrimary =
    todayPlan !== undefined &&
    todayPlan.nextRevisionPage !== null &&
    (todayPlan.dailyNewGoalPages === 0 || todayPlan.dueRevisionCount > 0);

  const revisionGoal = Math.max(1, todayPlan?.dailyRevisionGoalPages ?? 5);
  const revisionCompleted = todayPlan?.revisionCompletedToday ?? 0;
  const revisionPct = Math.min(100, Math.round((revisionCompleted / revisionGoal) * 100));

  const nextNewPageSurahId =
    todayPlan?.nextNewPage !== null && todayPlan?.nextNewPage !== undefined
      ? getPageMeta(todayPlan.nextNewPage).surahs[0] ?? 1
      : null;

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: tok.surfaceChrome }]}
      contentContainerStyle={[
        styles.scrollPad,
        {
          paddingTop: embedded ? 12 : insets.top + 14,
          paddingBottom: Math.max(24, insets.bottom + 14),
        },
      ]}
    >
      <View style={[styles.content, dirStyle]}>
        {!embedded && (
          <View style={styles.topRow}>
            <Text style={[styles.title, { color: tok.mushafInk, textAlign }]}>
              {t('dashboard.title')}
            </Text>
          </View>
        )}

        {/* 1. Today's Plan Card (launches Follow Mode so pages advance continuously) */}
        {todayPlan && (
          <View
            style={[
              styles.planCard,
              { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
            ]}
          >
            <View style={styles.cardHeaderRow}>
              <Text style={[styles.planTitle, { color: tok.mushafInk, textAlign }]}>
                {t('dashboard.todayPlan')}
              </Text>
              <StatusPill
                label={
                  todayPlan.dueRevisionCount > 0
                    ? t('dashboard.dueTodayCount', {
                        count: todayPlan.dueRevisionCount,
                        unit:
                          todayPlan.dueRevisionCount === 1
                            ? t('dashboard.pageSingular')
                            : t('dashboard.pagePlural'),
                      })
                    : t('dashboard.onTrack')
                }
                theme={theme}
                variant={todayPlan.dueRevisionCount > 0 ? 'range' : 'sage'}
              />
            </View>

            {(todayPlan.memorizedPagesCount > 0 || todayPlan.dueRevisionCount > 0) && (
              <View style={styles.goalBlock}>
                <View style={styles.goalLabelRow}>
                  <Text style={[styles.goalLabel, { color: tok.textSecondary, textAlign }]}>
                    {t('dashboard.revisionGoalLabel')}
                  </Text>
                  <Text style={[styles.goalMetric, { color: tok.mushafInk }]}>
                    {revisionCompleted}/{revisionGoal} {t('common.pages')}
                  </Text>
                </View>
                <View style={[styles.progressTrack, { backgroundColor: tok.surfaceElevated }]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        backgroundColor: tok.brandPrimary,
                        width: `${Math.max(revisionCompleted > 0 ? 6 : 0, revisionPct)}%`,
                      },
                    ]}
                  />
                </View>
              </View>
            )}

            {todayPlan.dailyNewGoalPages > 0 && todayPlan.nextNewPage !== null && (
              <View style={[styles.goalRowCompact, { borderTopColor: tok.hairline }]}>
                <Text style={[styles.goalLabel, { color: tok.textSecondary, textAlign }]}>
                  {t('dashboard.newGoalLabel')}
                </Text>
                <Text style={[styles.goalMetric, { color: tok.accentText }]}>
                  {t('common.pageNum', { page: todayPlan.nextNewPage })}
                  {nextNewPageSurahId !== null ? ` · ${formatSurahName(nextNewPageSurahId)}` : ''}
                </Text>
              </View>
            )}

            <RatilButton
              label={
                isRevisionPrimary
                  ? t('dashboard.continueRevision')
                  : t('dashboard.startNewPage', { page: primaryActionPage })
              }
              theme={theme}
              variant="primary"
              onPress={() =>
                onJumpToMushaf({
                  page: primaryActionPage,
                  mode: 'free',
                  blindMode: isRevisionPrimary,
                })
              }
              fullWidth
            />
          </View>
        )}

        {/* 2. Memorized Qur'an: Compact tappable 30-Juz progress strip */}
        {todayPlan && (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.statsSectionTitle, { color: tok.mushafInk, textAlign }]}>
                {t('dashboard.quranCoverageTitle')}
              </Text>
              <Text style={[styles.sectionMetaText, { color: tok.textMuted }]}>
                {t('dashboard.coverageSummary', {
                  pages: todayPlan.memorizedPagesCount,
                  juz: todayPlan.memorizedJuzCount,
                })}
              </Text>
            </View>

            <View
              style={[
                styles.groupedCard,
                styles.juzCardPad,
                { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
              ]}
            >
              <View style={styles.juzMatrix}>
                {JUZ_GRID_ROWS.map((row, rowIdx) => (
                  <View key={rowIdx} style={styles.juzMatrixRow}>
                    {row.map((juz) => {
                      const isMemorized = memorizedJuzSet.has(juz);
                      const isInProgress = !isMemorized && inProgressJuzSet.has(juz);
                      const isSelected = selectedJuz === juz;

                      const cellBg = isMemorized
                        ? tok.brandPrimary
                        : isInProgress
                          ? tok.goldTintBg
                          : tok.surfaceChrome;
                      const cellBorder = isSelected
                        ? tok.mushafInk
                        : isMemorized
                          ? tok.brandPrimary
                          : isInProgress
                            ? tok.brandGold
                            : tok.hairline;
                      const cellText = isMemorized
                        ? tok.onBrand
                        : isInProgress
                          ? tok.brandGoldText
                          : tok.textMuted;

                      return (
                        <Pressable
                          key={juz}
                          accessibilityRole="button"
                          accessibilityLabel={t('common.juzNum', { juz })}
                          accessibilityState={{ selected: isSelected }}
                          onPress={() => {
                            triggerRatilHaptic('selection');
                            setSelectedJuz((cur) => (cur === juz ? null : juz));
                          }}
                          style={({ pressed }) => [
                            styles.juzCell,
                            {
                              backgroundColor: cellBg,
                              borderColor: cellBorder,
                              borderWidth: isSelected ? 1.75 : 1,
                            },
                            pressed && { opacity: 0.82 },
                          ]}
                        >
                          <Text style={[styles.juzCellNum, { color: cellText }]}>{juz}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
              </View>

              <View style={styles.juzLegendRow}>
                <View style={styles.juzLegendItem}>
                  <View style={[styles.juzLegendSwatch, { backgroundColor: tok.brandPrimary }]} />
                  <Text style={[styles.juzLegendText, { color: tok.textMuted }]}>
                    {t('dashboard.juzMemorizedStatus')}
                  </Text>
                </View>
                <View style={styles.juzLegendItem}>
                  <View
                    style={[
                      styles.juzLegendSwatch,
                      {
                        backgroundColor: tok.goldTintBg,
                        borderColor: tok.brandGold,
                        borderWidth: 1,
                      },
                    ]}
                  />
                  <Text style={[styles.juzLegendText, { color: tok.textMuted }]}>
                    {t('dashboard.juzInProgressStatus')}
                  </Text>
                </View>
                <View style={styles.juzLegendItem}>
                  <View
                    style={[
                      styles.juzLegendSwatch,
                      {
                        backgroundColor: tok.surfaceChrome,
                        borderColor: tok.hairline,
                        borderWidth: 1,
                      },
                    ]}
                  />
                  <Text style={[styles.juzLegendText, { color: tok.textMuted }]}>
                    {t('dashboard.juzUnstartedStatus')}
                  </Text>
                </View>
              </View>

              {selectedJuz !== null && (() => {
                const startMeta = juzStartsMap.get(selectedJuz) ?? { page: 1, surah: 1 };
                const isMemorized = memorizedJuzSet.has(selectedJuz);
                const isInProgress = !isMemorized && inProgressJuzSet.has(selectedJuz);
                const statusLabel = isMemorized
                  ? t('dashboard.juzMemorizedStatus')
                  : isInProgress
                    ? t('dashboard.juzInProgressStatus')
                    : t('dashboard.juzUnstartedStatus');
                return (
                  <View style={[styles.juzInspector, { borderTopColor: tok.hairline }]}>
                    <View style={styles.juzInspectorMeta}>
                      <Text style={[styles.juzInspectorTitle, { color: tok.mushafInk, textAlign }]}>
                        {t('common.juzNum', { juz: selectedJuz })} · {formatSurahName(startMeta.surah)}
                      </Text>
                      <Text style={[styles.juzInspectorSub, { color: tok.textMuted, textAlign }]}>
                        {statusLabel} · {t('common.pageNum', { page: startMeta.page })}
                      </Text>
                    </View>
                    <View style={styles.juzInspectorActions}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => void handleToggleJuz(selectedJuz)}
                        disabled={updatingJuz}
                        style={({ pressed }) => [
                          styles.juzActionChip,
                          {
                            backgroundColor: isMemorized ? tok.roseVeil : tok.surfaceChrome,
                            borderColor: isMemorized ? tok.brandPrimary : tok.borderStrong,
                            opacity: pressed ? 0.78 : 1,
                          },
                        ]}
                      >
                        <Check
                          size={13}
                          strokeWidth={2}
                          color={isMemorized ? tok.brandPrimary : tok.accentText}
                        />
                        <Text
                          style={[
                            styles.juzActionText,
                            { color: isMemorized ? tok.brandPrimary : tok.accentText },
                          ]}
                        >
                          {isMemorized
                            ? t('dashboard.unmarkMemorized')
                            : t('dashboard.markMemorized')}
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() =>
                          onJumpToMushaf({
                            page: startMeta.page,
                            mode: 'free',
                            blindMode: false,
                          })
                        }
                        style={({ pressed }) => [
                          styles.juzActionChip,
                          {
                            backgroundColor: tok.brandPrimary,
                            borderColor: tok.brandPrimary,
                            opacity: pressed ? 0.84 : 1,
                          },
                        ]}
                      >
                        <ExternalLink size={13} strokeWidth={1.9} color={tok.onBrand} />
                        <Text style={[styles.juzActionText, { color: tok.onBrand }]}>
                          {t('dashboard.jumpToJuz', { juz: selectedJuz })}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })()}
            </View>
          </View>
        )}

        {/* 3. Recent Activity: Inset-grouped list of the last 5 sessions */}
        <View style={styles.sectionBlock}>
          <Text style={[styles.statsSectionTitle, { color: tok.mushafInk, textAlign }]}>
            {t('dashboard.recentActivityTitle')}
          </Text>
          <View
            style={[
              styles.groupedCard,
              { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
            ]}
          >
            {recentSessions.length === 0 ? (
              <View style={styles.emptyActivityRow}>
                <Text style={[styles.emptyActivityText, { color: tok.textMuted, textAlign }]}>
                  {t('dashboard.noActivityYet')}
                </Text>
              </View>
            ) : (
              recentSessions.map((session, idx) => {
                const surahId =
                  session.surah ?? getPageMeta(session.primaryPage).surahs[0] ?? 1;
                const mins = Math.round(session.durationMs / 60_000);
                const durationLabel =
                  mins >= 1
                    ? t('dashboard.sessionDurationMins', { count: mins })
                    : t('dashboard.sessionDurationShort');
                const modeLabel = t(getSessionModeLabelKey(session.mode));
                const mistakeCount = session.confirmedCount + session.mutashabihatCount;
                const isClean = mistakeCount === 0 && session.hesitationCount === 0;
                const outcomeLabel = isClean
                  ? t('dashboard.sessionClean')
                  : mistakeCount === 1
                    ? t('heatmap.mistakeCountOne')
                    : mistakeCount > 1
                      ? t('heatmap.mistakeCountMany', { count: mistakeCount })
                      : session.hesitationCount === 1
                        ? t('heatmap.pauseCountOne')
                        : t('heatmap.pauseCountMany', { count: session.hesitationCount });
                const outcomeColor = isClean
                  ? tok.correctText
                  : mistakeCount > 0
                    ? tok.mistakeText
                    : tok.hesitationText;
                const isLast = idx === recentSessions.length - 1;

                return (
                  <React.Fragment key={session.id}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${formatSurahName(surahId)}, ${t('common.pageNum', { page: session.primaryPage })}`}
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        onJumpToMushaf({
                          page: session.primaryPage,
                          mode: session.mode === 'free' ? 'free' : 'memorize',
                          blindMode:
                            session.mode === 'memorize' || session.mode === 'takrar',
                        });
                      }}
                      style={({ pressed }) => [
                        styles.sessionRow,
                        pressed && { backgroundColor: tok.roseVeil },
                      ]}
                    >
                      <View
                        style={[
                          styles.sessionIconWrap,
                          {
                            backgroundColor: isClean ? tok.correctSoft : tok.roseVeil,
                          },
                        ]}
                      >
                        {isClean ? (
                          <Check size={15} strokeWidth={2.1} color={tok.correctText} />
                        ) : (
                          <BookOpen size={15} strokeWidth={1.85} color={tok.accentText} />
                        )}
                      </View>
                      <View style={styles.sessionTextCol}>
                        <Text
                          numberOfLines={1}
                          style={[styles.sessionTitle, { color: tok.mushafInk, textAlign }]}
                        >
                          {formatSurahName(surahId)} · {t('common.pageNum', { page: session.primaryPage })}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={[styles.sessionMeta, { color: tok.textMuted, textAlign }]}
                        >
                          {modeLabel} · {durationLabel} ·{' '}
                          <Text style={{ color: outcomeColor, fontFamily: FONT_FAMILIES.uiSemiBold }}>
                            {outcomeLabel}
                          </Text>
                        </Text>
                      </View>
                      <ChevronRight
                        size={16}
                        strokeWidth={1.85}
                        color={tok.textMuted}
                        style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined}
                      />
                    </Pressable>
                    {!isLast && (
                      <View
                        style={[
                          styles.alignedHairline,
                          { backgroundColor: tok.hairline },
                        ]}
                      />
                    )}
                  </React.Fragment>
                );
              })
            )}
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scrollPad: { paddingHorizontal: 16 },
  content: { gap: 18 },
  topRow: { paddingVertical: 4 },
  title: {
    fontFamily: FONT_FAMILIES.displayMedium,
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.4,
  },
  planCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 14,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  planTitle: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 21,
    lineHeight: 28,
    letterSpacing: -0.3,
  },
  goalBlock: {
    gap: 7,
  },
  goalLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  goalRowCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  goalLabel: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 13,
    lineHeight: 20,
  },
  goalMetric: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 6,
    borderRadius: RADII.pill,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: RADII.pill,
  },
  statsSectionTitle: {
    fontFamily: FONT_FAMILIES.displayMedium,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.35,
    paddingHorizontal: 2,
  },
  sectionBlock: {
    gap: 10,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 2,
  },
  sectionMetaText: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 12,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
  },
  groupedCard: {
    borderRadius: RADII.card,
    borderWidth: 1,
    overflow: 'hidden',
  },
  juzCardPad: {
    padding: 14,
    gap: 12,
  },
  juzMatrix: {
    gap: 6,
  },
  juzMatrixRow: {
    flexDirection: 'row',
    gap: 6,
  },
  juzCell: {
    flex: 1,
    height: 31,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  juzCellNum: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  juzLegendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
    paddingTop: 2,
  },
  juzLegendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  juzLegendSwatch: {
    width: 10,
    height: 10,
    borderRadius: 3,
  },
  juzLegendText: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 11.5,
    lineHeight: 17,
  },
  juzInspector: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
    gap: 10,
  },
  juzInspectorMeta: {
    gap: 2,
  },
  juzInspectorTitle: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 14,
    lineHeight: 20,
  },
  juzInspectorSub: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12,
    lineHeight: 18,
  },
  juzInspectorActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  juzActionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  juzActionText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
    lineHeight: 18,
  },
  emptyActivityRow: {
    paddingHorizontal: 16,
    paddingVertical: 18,
  },
  emptyActivityText: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 13,
    lineHeight: 20,
  },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 12,
  },
  sessionIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  sessionTitle: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 14,
    lineHeight: 20,
  },
  sessionMeta: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12.5,
    lineHeight: 18,
  },
  alignedHairline: {
    height: StyleSheet.hairlineWidth,
    marginStart: 60,
  },
});
