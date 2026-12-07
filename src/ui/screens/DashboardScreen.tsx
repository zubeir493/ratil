import React, { useCallback, useEffect, useState } from 'react';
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
  Award,
  BookMarked,
  BookOpen,
  Clock,
  FileText,
  Info,
  Mic,
  Sparkles,
  Star,
} from 'lucide-react-native';
import { RatilButton, StatusPill } from '@/components/ui';
import {
  getRatilDatabase,
  type DashboardSummary,
  type PeriodActivityStats,
  type StatsPeriod,
} from '@/data/db';
import { getPageMeta } from '@/data/mushafRepository';
import { useI18n, type TranslationKey } from '@/i18n/useI18n';
import { triggerRatilHaptic } from '@/theme/motion';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';
import type { RecitationMode } from '@/ui/components/OverlayBarTypes';

interface DashboardScreenProps {
  theme: ThemePalette;
  refreshSignal: number;
  embedded?: boolean;
  onJumpToMushaf: (opts: {
    page: number;
    mode?: RecitationMode;
    blindMode?: boolean;
  }) => void;
}

const PERIOD_OPTIONS: readonly { id: StatsPeriod; labelKey: TranslationKey }[] = [
  { id: 'day', labelKey: 'dashboard.periodDay' },
  { id: 'week', labelKey: 'dashboard.periodWeek' },
  { id: 'month', labelKey: 'dashboard.periodMonth' },
  { id: 'year', labelKey: 'dashboard.periodYear' },
  { id: 'lifetime', labelKey: 'dashboard.periodLifetime' },
];

const EMPTY_PERIOD_STATS: PeriodActivityStats = {
  engagementMs: 0,
  completionPct: 0,
  versesRecited: 0,
  recitationTimeMs: 0,
  streakDays: 0,
  deedsEstimated: 0,
  pagesPracticed: 0,
  cleanRepeats: 0,
  cleanAccuracyPct: null,
};

function formatDurationHMS(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${hours}:${pad(mins)}:${pad(secs)}`;
}

function formatCompactCount(val: number): string {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2).replace(/\.00$/, '')}M`;
  if (val >= 10_000) return `${(val / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return val.toLocaleString();
}

export function DashboardScreen({
  theme,
  refreshSignal,
  embedded = false,
  onJumpToMushaf,
}: DashboardScreenProps) {
  const tok = getRatilTokens(theme);
  const insets = useSafeAreaInsets();
  const { dirStyle, textAlign, t, formatSurahName } = useI18n();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<StatsPeriod>('lifetime');
  const [showDeedsInfo, setShowDeedsInfo] = useState(false);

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
  const stats = summary?.activity.statsByPeriod[period] ?? EMPTY_PERIOD_STATS;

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

  const streakLabelKey: TranslationKey =
    period === 'year' || period === 'lifetime'
      ? 'dashboard.statBestStreak'
      : 'dashboard.statDayStreak';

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

        {/* 2. Tarteel-Style Statistics Grid Card in Ratil's Brand Colors & Fonts */}
        <View style={styles.statsSection}>
          <Text style={[styles.statsSectionTitle, { color: tok.mushafInk, textAlign }]}>
            {t('dashboard.statsTitle')}
          </Text>

          <View
            style={[
              styles.statsCard,
              { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
            ]}
          >
            {/* Period Filter Pills: DAY | WEEK | MONTH | YEAR | LIFETIME */}
            <View style={[styles.periodBar, { borderBottomColor: tok.hairline }]}>
              {PERIOD_OPTIONS.map((opt) => {
                const active = period === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      triggerRatilHaptic('selection');
                      setPeriod(opt.id);
                    }}
                    style={[
                      styles.periodPill,
                      {
                        backgroundColor: active ? tok.brandPrimary : tok.surfaceChrome,
                        borderColor: active ? tok.brandPrimary : tok.hairline,
                      },
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.76}
                      style={[
                        styles.periodPillText,
                        { color: active ? tok.onBrand : tok.textMuted },
                      ]}
                    >
                      {t(opt.labelKey).toUpperCase()}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Row 1: Engagement | Completion */}
            <View style={[styles.gridRow, { borderBottomColor: tok.hairline }]}>
              <View style={styles.gridCell}>
                <View style={styles.cellTextCol}>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                    style={[styles.cellValue, { color: tok.mushafInk, textAlign }]}
                  >
                    {formatDurationHMS(stats.engagementMs)}
                  </Text>
                  <Text style={[styles.cellLabel, { color: tok.textMuted, textAlign }]}>
                    {t('dashboard.statEngagement')}
                  </Text>
                </View>
                <View style={[styles.iconCircleBadge, { backgroundColor: tok.brandPrimary }]}>
                  <Clock size={12} strokeWidth={2.2} color={tok.onBrand} />
                </View>
              </View>

              <View style={[styles.colHairline, { backgroundColor: tok.hairline }]} />

              <View style={styles.gridCell}>
                <View style={styles.cellTextCol}>
                  <Text style={[styles.cellValue, { color: tok.mushafInk, textAlign }]}>
                    {stats.completionPct}%
                  </Text>
                  <Text style={[styles.cellLabel, { color: tok.textMuted, textAlign }]}>
                    {t('dashboard.statCompletion')}
                  </Text>
                </View>
                <BookOpen size={19} strokeWidth={1.85} color={tok.brandPrimary} />
              </View>
            </View>

            {/* Row 2: Verses Recited | Recitation Time */}
            <View style={[styles.gridRow, { borderBottomColor: tok.hairline }]}>
              <View style={styles.gridCell}>
                <View style={styles.cellTextCol}>
                  <Text style={[styles.cellValue, { color: tok.mushafInk, textAlign }]}>
                    {stats.versesRecited.toLocaleString()}
                  </Text>
                  <Text style={[styles.cellLabel, { color: tok.textMuted, textAlign }]}>
                    {t('dashboard.statVersesRecited')}
                  </Text>
                </View>
                <Mic size={19} strokeWidth={1.9} color={tok.brandPrimary} />
              </View>

              <View style={[styles.colHairline, { backgroundColor: tok.hairline }]} />

              <View style={styles.gridCell}>
                <View style={styles.cellTextCol}>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                    style={[styles.cellValue, { color: tok.mushafInk, textAlign }]}
                  >
                    {formatDurationHMS(stats.recitationTimeMs)}
                  </Text>
                  <Text style={[styles.cellLabel, { color: tok.textMuted, textAlign }]}>
                    {t('dashboard.statRecitationTime')}
                  </Text>
                </View>
                <FileText size={19} strokeWidth={1.85} color={tok.brandPrimary} />
              </View>
            </View>

            {/* Row 3: Day Streak | Deeds Estimated */}
            <View style={[styles.gridRow, { borderBottomColor: tok.hairline }]}>
              <View style={styles.gridCell}>
                <View style={styles.cellTextCol}>
                  <Text style={[styles.cellValue, { color: tok.mushafInk, textAlign }]}>
                    {stats.streakDays}
                  </Text>
                  <Text style={[styles.cellLabel, { color: tok.textMuted, textAlign }]}>
                    {t(streakLabelKey)}
                  </Text>
                </View>
                <Award size={19} strokeWidth={1.9} color={tok.brandPrimary} />
              </View>

              <View style={[styles.colHairline, { backgroundColor: tok.hairline }]} />

              <View style={styles.gridCell}>
                <View style={styles.cellTextCol}>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                    style={[styles.cellValue, { color: tok.mushafInk, textAlign }]}
                  >
                    {formatCompactCount(stats.deedsEstimated)}
                  </Text>
                  <Text style={[styles.cellLabel, { color: tok.textMuted, textAlign }]}>
                    {t('dashboard.statDeedsEstimated')}
                  </Text>
                </View>
                <View style={styles.deedsIconsCol}>
                  <View style={[styles.iconCircleBadge, { backgroundColor: tok.brandGold }]}>
                    <Star size={11} strokeWidth={2.2} color={tok.onBrand} fill={tok.onBrand} />
                  </View>
                  <Pressable
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={t('dashboard.statDeedsEstimated')}
                    onPress={() => {
                      triggerRatilHaptic('selection');
                      setShowDeedsInfo((prev) => !prev);
                    }}
                  >
                    <Info size={14} strokeWidth={1.9} color={tok.textMuted} />
                  </Pressable>
                </View>
              </View>
            </View>

            {/* Row 4: Pages Practiced | Fluency */}
            <View style={styles.gridRowLast}>
              <View style={styles.gridCell}>
                <View style={styles.cellTextCol}>
                  <Text style={[styles.cellValue, { color: tok.mushafInk, textAlign }]}>
                    {stats.pagesPracticed.toLocaleString()}
                  </Text>
                  <Text style={[styles.cellLabel, { color: tok.textMuted, textAlign }]}>
                    {t('dashboard.statPagesPracticed')}
                  </Text>
                </View>
                <BookMarked size={19} strokeWidth={1.85} color={tok.brandPrimary} />
              </View>

              <View style={[styles.colHairline, { backgroundColor: tok.hairline }]} />

              <View style={styles.gridCell}>
                <View style={styles.cellTextCol}>
                  <Text style={[styles.cellValue, { color: tok.mushafInk, textAlign }]}>
                    {stats.cleanAccuracyPct !== null ? `${stats.cleanAccuracyPct}%` : '—'}
                  </Text>
                  <Text style={[styles.cellLabel, { color: tok.textMuted, textAlign }]}>
                    {t('dashboard.statCleanFluency')}
                  </Text>
                </View>
                <Sparkles size={19} strokeWidth={1.85} color={tok.brandGold} />
              </View>
            </View>

            {showDeedsInfo && (
              <View
                style={[
                  styles.infoFoot,
                  { borderTopColor: tok.hairline, backgroundColor: tok.goldTintBg },
                ]}
              >
                <Text style={[styles.infoFootText, { color: tok.brandGoldText, textAlign }]}>
                  {t('dashboard.statDeedsInfo')}
                </Text>
              </View>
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
  statsSection: {
    gap: 10,
  },
  statsSectionTitle: {
    fontFamily: FONT_FAMILIES.displayMedium,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.35,
    paddingHorizontal: 2,
  },
  statsCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  periodBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  periodPill: {
    flex: 1,
    paddingHorizontal: 6,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  periodPillText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11,
    lineHeight: 16,
    letterSpacing: 0.3,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  gridRowLast: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  colHairline: {
    width: StyleSheet.hairlineWidth,
  },
  gridCell: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 8,
  },
  cellTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  cellValue: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 23,
    lineHeight: 28,
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
  },
  cellLabel: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12.5,
    lineHeight: 18,
  },
  iconCircleBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  deedsIconsCol: {
    alignItems: 'center',
    gap: 10,
  },
  infoFoot: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  infoFootText: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 12,
    lineHeight: 18,
  },
});
