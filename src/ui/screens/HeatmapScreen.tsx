import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Defs, G, Line, Path, RadialGradient, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Award,
  BookMarked,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Info,
  Mic,
  Sparkles,
  Star,
} from 'lucide-react-native';
import {
  getRatilDatabase,
  type DashboardSummary,
  type NeedsReviewAyahEntry,
  type PageHeatmapSummary,
  type PeriodActivityStats,
  type StatsPeriod,
} from '@/data/db';
import { getQpcTokensForAyah } from '@/data/mushafRepository';
import { formatTajweedRuleLabel, useI18n, type TranslationKey } from '@/i18n/useI18n';
import { triggerRatilHaptic } from '@/theme/motion';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';
import { QpcGlyphText, type QpcGlyphItem } from '@/ui/components/QpcGlyphText';

interface HeatmapScreenProps {
  theme: ThemePalette;
  refreshSignal: number;
  embedded?: boolean;
  onJumpToMushaf: (opts: {
    page: number;
    blindMode?: boolean;
  }) => void;
  onDatabaseChanged?: () => void;
  onResetHeatmap?: () => Promise<void> | void;
}

type ReviewStatsPeriod = Exclude<StatsPeriod, 'lifetime'>;

const PERIOD_OPTIONS: readonly { id: ReviewStatsPeriod; labelKey: TranslationKey }[] = [
  { id: 'day', labelKey: 'dashboard.periodDay' },
  { id: 'week', labelKey: 'dashboard.periodWeek' },
  { id: 'month', labelKey: 'dashboard.periodMonth' },
  { id: 'year', labelKey: 'dashboard.periodYear' },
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

const TIER_LABEL_KEYS: Record<'mastered' | 'review' | 'fragile' | 'unseen', TranslationKey> = {
  mastered: 'heatmap.tierMastered',
  review: 'heatmap.tierReview',
  fragile: 'heatmap.tierFragile',
  unseen: 'heatmap.tierUnseen',
};

const DIAL_SIZE = 276;
const DIAL_CX = DIAL_SIZE / 2;
const DIAL_CY = DIAL_SIZE / 2;
const DIAL_TICK_MARKS = new Set([1, 5, 10, 15, 20, 25, 30]);
const SKYLINE_SVG_H = 74;
const SKYLINE_BASELINE_Y = 64;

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

function polarToCartesian(cx: number, cy: number, r: number, angleRad: number) {
  return {
    x: cx + r * Math.cos(angleRad),
    y: cy + r * Math.sin(angleRad),
  };
}

function buildAnnularArcPath(
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  startRad: number,
  endRad: number
): string {
  const p1 = polarToCartesian(cx, cy, rOut, startRad);
  const p2 = polarToCartesian(cx, cy, rOut, endRad);
  const p3 = polarToCartesian(cx, cy, rIn, endRad);
  const p4 = polarToCartesian(cx, cy, rIn, startRad);
  const largeArc = endRad - startRad > Math.PI ? 1 : 0;
  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${rOut} ${rOut} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${rIn} ${rIn} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function resolveJuzFromDialPoint(x: number, y: number): number | null {
  const dx = x - DIAL_CX;
  const dy = y - DIAL_CY;
  const dist = Math.hypot(dx, dy);
  if (dist < 62 || dist > 138) return null;
  const angleFromTop = (Math.atan2(dy, dx) + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2);
  const rawIdx = Math.floor((angleFromTop / (Math.PI * 2)) * 30);
  return Math.max(1, Math.min(30, rawIdx + 1));
}

export function HeatmapScreen({
  theme,
  refreshSignal,
  embedded = false,
  onJumpToMushaf,
}: HeatmapScreenProps) {
  const tok = getRatilTokens(theme);
  const insets = useSafeAreaInsets();
  const { language, isRTL, dirStyle, textAlign, t, formatSurahName } = useI18n();

  const [loading, setLoading] = useState(true);
  const [pages, setPages] = useState<PageHeatmapSummary[]>([]);
  const [needsReview, setNeedsReview] = useState<NeedsReviewAyahEntry[]>([]);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [selectedJuz, setSelectedJuz] = useState<number>(1);
  const [selectedPage, setSelectedPage] = useState<number | null>(null);
  const [period, setPeriod] = useState<ReviewStatsPeriod>('week');
  const [showDeedsInfo, setShowDeedsInfo] = useState(false);
  const [skylineWidth, setSkylineWidth] = useState(300);

  const lastDialJuzRef = useRef(selectedJuz);
  lastDialJuzRef.current = selectedJuz;
  const lastSkylinePageRef = useRef<number | null>(selectedPage);
  lastSkylinePageRef.current = selectedPage;

  const loadData = useCallback(async () => {
    try {
      const db = await getRatilDatabase();
      const [grid, ayahs, dash] = await Promise.all([
        db.getAllPageHeatmaps(new Date()),
        db.getNeedsReviewAyahs({
          pageNumber: selectedPage ?? undefined,
          limit: 5,
        }),
        db.getDashboardSummary(new Date()),
      ]);
      setPages(grid);
      setNeedsReview(ayahs);
      setSummary(dash);
    } finally {
      setLoading(false);
    }
  }, [selectedPage]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshSignal]);

  const pagesByJuz = useMemo(() => {
    const grouped = new Map<number, PageHeatmapSummary[]>();
    for (let j = 1; j <= 30; j++) grouped.set(j, []);
    for (const p of pages) {
      grouped.get(p.juz)?.push(p);
    }
    return grouped;
  }, [pages]);

  const juzHealth = useMemo(() => {
    const out: Record<
      number,
      {
        status: 'unseen' | 'mastered' | 'review' | 'fragile';
        practicedCount: number;
        totalCount: number;
        dueCount: number;
        avgScore: number;
        firstSurah: number;
        firstPage: number;
        lastPage: number;
      }
    > = {};
    for (let j = 1; j <= 30; j++) {
      const list = pagesByJuz.get(j) ?? [];
      let practicedCount = 0;
      let dueCount = 0;
      let scoreSum = 0;
      let hasFragile = false;
      let hasReview = false;
      for (const p of list) {
        if (p.tier !== 'unseen') {
          practicedCount += 1;
          scoreSum += p.stabilityScore;
        }
        if (p.tier === 'fragile') hasFragile = true;
        if (p.tier === 'review' || p.isDue) hasReview = true;
        if (p.isDue) dueCount += 1;
      }
      const status: 'unseen' | 'mastered' | 'review' | 'fragile' =
        practicedCount === 0
          ? 'unseen'
          : hasFragile
            ? 'fragile'
            : hasReview
              ? 'review'
              : 'mastered';
      out[j] = {
        status,
        practicedCount,
        totalCount: list.length,
        dueCount,
        avgScore: practicedCount > 0 ? Math.round(scoreSum / practicedCount) : 0,
        firstSurah: list[0]?.surah ?? 1,
        firstPage: list[0]?.page ?? 1,
        lastPage: list[list.length - 1]?.page ?? 1,
      };
    }
    return out;
  }, [pagesByJuz]);

  const activeJuzPages = useMemo(
    () => pagesByJuz.get(selectedJuz) ?? [],
    [pagesByJuz, selectedJuz]
  );
  const displaySkylinePages = useMemo(
    () => (isRTL ? [...activeJuzPages].reverse() : activeJuzPages),
    [activeJuzPages, isRTL]
  );
  const displaySkylineRef = useRef(displaySkylinePages);
  displaySkylineRef.current = displaySkylinePages;
  const skylineWidthRef = useRef(skylineWidth);
  skylineWidthRef.current = skylineWidth;

  const inspectedPage = useMemo(
    () => (selectedPage ? pages.find((p) => p.page === selectedPage) ?? null : null),
    [pages, selectedPage]
  );

  const activeJuzMeta = juzHealth[selectedJuz] ?? {
    status: 'unseen' as const,
    practicedCount: 0,
    totalCount: 20,
    dueCount: 0,
    avgScore: 0,
    firstSurah: 1,
    firstPage: 1,
    lastPage: 20,
  };

  const selectJuz = useCallback((nextJuz: number) => {
    const clamped = ((nextJuz - 1 + 30) % 30) + 1;
    if (clamped !== lastDialJuzRef.current) {
      triggerRatilHaptic('selection');
      setSelectedJuz(clamped);
      setSelectedPage(null);
    }
  }, []);

  const dialPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: (evt) =>
          resolveJuzFromDialPoint(evt.nativeEvent.locationX, evt.nativeEvent.locationY) !== null,
        onMoveShouldSetPanResponder: (evt, gs) =>
          Math.hypot(gs.dx, gs.dy) > 6 &&
          resolveJuzFromDialPoint(evt.nativeEvent.locationX, evt.nativeEvent.locationY) !== null,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt) => {
          const j = resolveJuzFromDialPoint(
            evt.nativeEvent.locationX,
            evt.nativeEvent.locationY
          );
          if (j !== null) selectJuz(j);
        },
        onPanResponderMove: (evt) => {
          const j = resolveJuzFromDialPoint(
            evt.nativeEvent.locationX,
            evt.nativeEvent.locationY
          );
          if (j !== null) selectJuz(j);
        },
      }),
    [selectJuz]
  );

  const resolveSkylinePageAtX = useCallback((x: number): number | null => {
    const list = displaySkylineRef.current;
    const width = Math.max(1, skylineWidthRef.current);
    if (list.length === 0) return null;
    const ratio = Math.max(0, Math.min(0.999, x / width));
    const idx = Math.floor(ratio * list.length);
    return list[idx]?.page ?? null;
  }, []);

  const skylineDidDragRef = useRef(false);
  const skylineGrantSamePageRef = useRef(false);
  const skylinePanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_evt, gs) =>
          Math.abs(gs.dx) > Math.abs(gs.dy) * 1.15 && Math.abs(gs.dx) > 5,
        onPanResponderTerminationRequest: (_evt, gs) => Math.abs(gs.dy) > Math.abs(gs.dx),
        onPanResponderGrant: (evt) => {
          skylineDidDragRef.current = false;
          const p = resolveSkylinePageAtX(evt.nativeEvent.locationX);
          skylineGrantSamePageRef.current = p !== null && p === lastSkylinePageRef.current;
          if (p !== null && p !== lastSkylinePageRef.current) {
            triggerRatilHaptic('selection');
            setSelectedPage(p);
          }
        },
        onPanResponderMove: (evt, gs) => {
          if (Math.abs(gs.dx) > 6) skylineDidDragRef.current = true;
          const p = resolveSkylinePageAtX(evt.nativeEvent.locationX);
          if (p !== null && p !== lastSkylinePageRef.current) {
            triggerRatilHaptic('selection');
            setSelectedPage(p);
          }
        },
        onPanResponderRelease: () => {
          if (!skylineDidDragRef.current && skylineGrantSamePageRef.current) {
            triggerRatilHaptic('selection');
            setSelectedPage(null);
          }
        },
      }),
    [resolveSkylinePageAtX]
  );

  const tierColors = useMemo(
    () => ({
      mastered: {
        fill: tok.correct,
        soft: tok.correctSoft,
        border: tok.correctBorder,
        text: tok.correctText,
      },
      review: {
        fill: tok.brandGold,
        soft: tok.hesitationSoft,
        border: tok.hesitationBorder,
        text: tok.hesitationText,
      },
      fragile: {
        fill: tok.brandPrimary,
        soft: tok.roseVeilStrong,
        border: tok.roseVeilBorder,
        text: tok.accentText,
      },
      unseen: {
        fill: tok.surfaceElevated,
        soft: tok.surfaceChrome,
        border: tok.hairline,
        text: tok.textMuted,
      },
    }),
    [tok]
  );

  const stats = summary?.activity.statsByPeriod[period] ?? EMPTY_PERIOD_STATS;
  const streakLabelKey: TranslationKey =
    period === 'year' ? 'dashboard.statBestStreak' : 'dashboard.statDayStreak';

  const glowId = 'ratilReviewDialGlow';

  if (loading && pages.length === 0) {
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
              {t('heatmap.title')}
            </Text>
          </View>
        )}

        {/* 1. Illuminated 30-Juz Mastery Compass + Manuscript Folio Skyline */}
        <View
          style={[
            styles.sanctuaryCard,
            { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
          ]}
        >
          {/* Compass Dial Stage */}
          <View style={styles.dialStageWrap}>
            <View
              style={styles.dialSvgHost}
              {...dialPanResponder.panHandlers}
            >
              <Svg width={DIAL_SIZE} height={DIAL_SIZE} viewBox={`0 0 ${DIAL_SIZE} ${DIAL_SIZE}`}>
                <Defs>
                  <RadialGradient id={glowId} cx="50%" cy="50%" rx="50%" ry="50%">
                    <Stop offset="0%" stopColor={tok.brandGold} stopOpacity={tok.isDark ? 0.16 : 0.12} />
                    <Stop offset="65%" stopColor={tok.brandPrimary} stopOpacity={0.04} />
                    <Stop offset="100%" stopColor={tok.mushafPaper} stopOpacity={0} />
                  </RadialGradient>
                </Defs>

                <Circle cx={DIAL_CX} cy={DIAL_CY} r={120} fill={`url(#${glowId})`} />

                {/* Fine compass perimeter ticks & landmark Juz numerals */}
                {Array.from({ length: 30 }, (_, idx) => {
                  const juz = idx + 1;
                  const midAngle = -Math.PI / 2 + ((idx + 0.5) / 30) * Math.PI * 2;
                  const boundaryAngle = -Math.PI / 2 + (idx / 30) * Math.PI * 2;
                  const tIn = polarToCartesian(DIAL_CX, DIAL_CY, 118, boundaryAngle);
                  const tOut = polarToCartesian(
                    DIAL_CX,
                    DIAL_CY,
                    juz % 5 === 1 ? 124 : 121.5,
                    boundaryAngle
                  );
                  const numPos = polarToCartesian(DIAL_CX, DIAL_CY, 129, midAngle);
                  const isSel = juz === selectedJuz;
                  return (
                    <G key={`tick-${juz}`}>
                      <Line
                        x1={tIn.x}
                        y1={tIn.y}
                        x2={tOut.x}
                        y2={tOut.y}
                        stroke={tok.borderStrong}
                        strokeWidth={juz % 5 === 1 ? 1.2 : 0.7}
                        strokeOpacity={0.65}
                      />
                      {(DIAL_TICK_MARKS.has(juz) || isSel) && (
                        <SvgText
                          x={numPos.x}
                          y={numPos.y + 3.2}
                          textAnchor="middle"
                          fontSize={isSel ? 10.5 : 9}
                          fontWeight={isSel ? '700' : '500'}
                          fill={isSel ? tok.brandPrimary : tok.textMuted}
                        >
                          {juz}
                        </SvgText>
                      )}
                    </G>
                  );
                })}

                {/* 30 Curved Juz Annular Segments */}
                {Array.from({ length: 30 }, (_, idx) => {
                  const juz = idx + 1;
                  const health = juzHealth[juz]!;
                  const isSelected = juz === selectedJuz;
                  const wedgePalette = tierColors[health.status];
                  const segStep = (Math.PI * 2) / 30;
                  const gap = 0.036;
                  const startRad = -Math.PI / 2 + idx * segStep + gap / 2;
                  const endRad = -Math.PI / 2 + (idx + 1) * segStep - gap / 2;
                  const rIn = isSelected ? 80 : 84;
                  const rOut = isSelected ? 114 : 109;
                  const pathD = buildAnnularArcPath(DIAL_CX, DIAL_CY, rIn, rOut, startRad, endRad);
                  const midRad = (startRad + endRad) / 2;
                  const pipPos = polarToCartesian(DIAL_CX, DIAL_CY, 74.5, midRad);

                  return (
                    <G key={`arc-${juz}`}>
                      <Path
                        d={pathD}
                        fill={wedgePalette.fill}
                        fillOpacity={health.status === 'unseen' ? (isSelected ? 0.9 : 0.52) : isSelected ? 1 : 0.84}
                        stroke={isSelected ? tok.mushafInk : health.status === 'unseen' ? tok.hairline : tok.mushafPaper}
                        strokeWidth={isSelected ? 1.5 : 0.6}
                      />
                      {isSelected && (
                        <Circle cx={pipPos.x} cy={pipPos.y} r={2.8} fill={tok.brandPrimary} />
                      )}
                    </G>
                  );
                })}

                {/* Classical Rub-el-Hizb Filigree Medallion Frame */}
                <Rect
                  x={DIAL_CX - 46}
                  y={DIAL_CY - 46}
                  width={92}
                  height={92}
                  rx={4}
                  fill="none"
                  stroke={tok.brandGold}
                  strokeOpacity={0.26}
                  strokeWidth={1}
                />
                <Rect
                  x={DIAL_CX - 46}
                  y={DIAL_CY - 46}
                  width={92}
                  height={92}
                  rx={4}
                  fill="none"
                  stroke={tok.brandGold}
                  strokeOpacity={0.26}
                  strokeWidth={1}
                  transform={`rotate(45 ${DIAL_CX} ${DIAL_CY})`}
                />
                <Circle
                  cx={DIAL_CX}
                  cy={DIAL_CY}
                  r={63}
                  fill={tok.mushafPaper}
                  stroke={tok.hairline}
                  strokeWidth={1}
                />
              </Svg>

              {/* Crisp Typography Centerpiece Readout */}
              <View pointerEvents="none" style={styles.dialCenterOverlay}>
                <Text style={[styles.dialEyebrow, { color: tok.brandGoldText }]}>
                  {t('common.juzNum', { juz: selectedJuz })}
                </Text>
                <Text style={[styles.dialHeroMetric, { color: tok.mushafInk }]}>
                  {activeJuzMeta.practicedCount > 0 ? `${activeJuzMeta.avgScore}%` : '—'}
                </Text>
                <Text numberOfLines={1} style={[styles.dialSurahText, { color: tok.textSecondary }]}>
                  {formatSurahName(activeJuzMeta.firstSurah)}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.dialStatusSub,
                    {
                      color:
                        activeJuzMeta.dueCount > 0
                          ? tok.accentText
                          : activeJuzMeta.practicedCount > 0
                            ? tok.correctText
                            : tok.textMuted,
                    },
                  ]}
                >
                  {activeJuzMeta.dueCount > 0
                    ? t('heatmap.juzDuePagesCount', { count: activeJuzMeta.dueCount })
                    : t('heatmap.pagesPracticedOfTotal', {
                        done: activeJuzMeta.practicedCount,
                        total: activeJuzMeta.totalCount,
                      })}
                </Text>
              </View>
            </View>

            {/* Stepper Controls Flanking Dial Bottom Corners */}
            <View style={styles.dialStepperRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isRTL ? t('heatmap.nextJuzA11y') : t('heatmap.prevJuzA11y')}
                hitSlop={10}
                onPress={() => selectJuz(isRTL ? selectedJuz + 1 : selectedJuz - 1)}
                style={({ pressed }) => [
                  styles.dialStepBtn,
                  { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
                  pressed && { backgroundColor: tok.roseVeil },
                ]}
              >
                <ChevronLeft size={16} strokeWidth={1.9} color={tok.mushafInk} />
              </Pressable>

              <Text style={[styles.dialMasteryHint, { color: tok.textMuted }]}>
                {t('heatmap.masteryLabel')}
              </Text>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isRTL ? t('heatmap.prevJuzA11y') : t('heatmap.nextJuzA11y')}
                hitSlop={10}
                onPress={() => selectJuz(isRTL ? selectedJuz - 1 : selectedJuz + 1)}
                style={({ pressed }) => [
                  styles.dialStepBtn,
                  { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
                  pressed && { backgroundColor: tok.roseVeil },
                ]}
              >
                <ChevronRight size={16} strokeWidth={1.9} color={tok.mushafInk} />
              </Pressable>
            </View>
          </View>

          <View style={[styles.sectionHairline, { backgroundColor: tok.hairline }]} />

          {/* Lower Stage: Manuscript Folio Skyline for the Selected Juz */}
          <View style={styles.folioSection}>
            <View style={styles.folioHeaderRow}>
              <View style={styles.folioHeaderLeft}>
                <Text style={[styles.sectionTitle, { color: tok.mushafInk, textAlign }]}>
                  {t('heatmap.juzPages', { juz: selectedJuz })}
                </Text>
                <Text style={[styles.folioSubMeta, { color: tok.textMuted, textAlign }]}>
                  {t('heatmap.folioSpanMeta', {
                    surah: formatSurahName(activeJuzMeta.firstSurah),
                    start: activeJuzMeta.firstPage,
                    end: activeJuzMeta.lastPage,
                  })}
                </Text>
              </View>
              {selectedPage !== null && (
                <Pressable
                  hitSlop={8}
                  onPress={() => {
                    triggerRatilHaptic('selection');
                    setSelectedPage(null);
                  }}
                >
                  <Text style={[styles.clearPageFilter, { color: tok.accentText }]}>
                    {t('heatmap.showAllPages')}
                  </Text>
                </Pressable>
              )}
            </View>

            <View
              style={styles.skylineSvgWrap}
              onLayout={({ nativeEvent }) => {
                const nextW = Math.round(nativeEvent.layout.width);
                if (nextW > 40 && Math.abs(nextW - skylineWidth) > 2) {
                  setSkylineWidth(nextW);
                }
              }}
              {...skylinePanResponder.panHandlers}
            >
              <Svg width={skylineWidth} height={SKYLINE_SVG_H} viewBox={`0 0 ${skylineWidth} ${SKYLINE_SVG_H}`}>
                <Line
                  x1={0}
                  y1={SKYLINE_BASELINE_Y + 2}
                  x2={skylineWidth}
                  y2={SKYLINE_BASELINE_Y + 2}
                  stroke={tok.hairline}
                  strokeWidth={1}
                />

                {displaySkylinePages.map((item, idx) => {
                  const total = Math.max(1, displaySkylinePages.length);
                  const slotW = skylineWidth / total;
                  const gap = Math.min(4, Math.max(2, slotW * 0.22));
                  const barW = Math.max(4, slotW - gap);
                  const x = idx * slotW + gap / 2;
                  const cx = x + barW / 2;
                  const palette = tierColors[item.tier];
                  const isSel = selectedPage === item.page;

                  const barH =
                    item.tier === 'unseen'
                      ? 15
                      : item.tier === 'fragile'
                        ? 34
                        : item.tier === 'review'
                          ? 43
                          : 42 + Math.round((item.stabilityScore / 100) * 14);
                  const yTop = SKYLINE_BASELINE_Y - barH;

                  return (
                    <G key={item.page}>
                      {isSel && (
                        <>
                          <Line
                            x1={cx}
                            y1={4}
                            x2={cx}
                            y2={SKYLINE_BASELINE_Y + 5}
                            stroke={tok.brandPrimary}
                            strokeWidth={1.25}
                            strokeOpacity={0.45}
                          />
                          <Circle cx={cx} cy={5} r={3} fill={tok.brandPrimary} />
                        </>
                      )}
                      <Rect
                        x={x}
                        y={yTop}
                        width={barW}
                        height={barH}
                        rx={Math.min(4, barW / 2)}
                        fill={palette.fill}
                        fillOpacity={item.tier === 'unseen' ? (isSel ? 0.95 : 0.55) : isSel ? 1 : 0.82}
                        stroke={isSel ? tok.mushafInk : palette.border}
                        strokeWidth={isSel ? 1.5 : 0.6}
                      />
                      {item.isDue && !isSel && (
                        <Circle
                          cx={cx}
                          cy={yTop - 5.5}
                          r={2.1}
                          fill={item.tier === 'fragile' ? tok.brandPrimary : tok.brandGold}
                        />
                      )}
                    </G>
                  );
                })}
              </Svg>

              {displaySkylinePages.length > 0 && (
                <View style={styles.skylineAnchorsRow}>
                  <Text style={[styles.skylineAnchorText, { color: tok.textMuted }]}>
                    {displaySkylinePages[0]!.page}
                  </Text>
                  <Text style={[styles.skylineAnchorText, { color: tok.textMuted }]}>
                    {displaySkylinePages[Math.floor(displaySkylinePages.length / 2)]!.page}
                  </Text>
                  <Text style={[styles.skylineAnchorText, { color: tok.textMuted }]}>
                    {displaySkylinePages[displaySkylinePages.length - 1]!.page}
                  </Text>
                </View>
              )}
            </View>

            {/* Tonal Legend */}
            <View style={styles.legendRow}>
              {(['mastered', 'review', 'fragile', 'unseen'] as const).map((tier) => (
                <View key={tier} style={styles.legendItem}>
                  <View
                    style={[
                      styles.legendDot,
                      {
                        backgroundColor: tierColors[tier].fill,
                        borderColor: tierColors[tier].border,
                        opacity: tier === 'unseen' ? 0.7 : 0.9,
                      },
                    ]}
                  />
                  <Text style={[styles.legendLabel, { color: tok.textMuted }]}>
                    {t(TIER_LABEL_KEYS[tier])}
                  </Text>
                </View>
              ))}
            </View>

            {inspectedPage && (
              <View style={[styles.inspectBar, { borderTopColor: tok.hairline }]}>
                <View style={styles.fill}>
                  <Text style={[styles.inspectTitle, { color: tok.mushafInk, textAlign }]}>
                    {t('heatmap.pageInspectTitle', {
                      page: inspectedPage.page,
                      surah: formatSurahName(inspectedPage.surah),
                      score: inspectedPage.stabilityScore,
                    })}
                  </Text>
                  <Text style={[styles.inspectMeta, { color: tok.textMuted, textAlign }]}>
                    {t('heatmap.pageInspectMeta', {
                      errors: inspectedPage.confirmedCount,
                      resolved: inspectedPage.resolvedCount,
                      hesitations: inspectedPage.hesitationCount,
                    })}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerRatilHaptic('selection');
                    onJumpToMushaf({
                      page: inspectedPage.page,
                      blindMode: true,
                    });
                  }}
                  style={({ pressed }) => [
                    styles.practiceBtn,
                    { backgroundColor: tok.brandPrimary },
                    pressed && { backgroundColor: tok.brandPressed },
                  ]}
                >
                  <Text style={[styles.practiceBtnText, { color: tok.onBrand }]}>
                    {t('heatmap.practicePage')}
                  </Text>
                </Pressable>
              </View>
            )}
          </View>
        </View>

        {/* 2. Statistics Grid (Moved from Hifdh tab, Day | Week | Month | Year without Lifetime) */}
        <View style={styles.sectionBlock}>
          <Text style={[styles.sectionHeading, { color: tok.mushafInk, textAlign }]}>
            {t('dashboard.statsTitle')}
          </Text>

          <View
            style={[
              styles.insetGroupCard,
              { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
            ]}
          >
            {/* Period Filter Pills: DAY | WEEK | MONTH | YEAR */}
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
                      style={[
                        styles.periodPillText,
                        { color: active ? tok.onBrand : tok.textMuted },
                      ]}
                    >
                      {t(opt.labelKey)}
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

        {/* 2b. Tajweed Focus (Shown only when confirmed slips exist in the last 7 days) */}
        {summary?.tajweedFocus7d && summary.tajweedFocus7d.length > 0 ? (
          <View style={styles.sectionBlock}>
            <View style={styles.tajweedSectionHeader}>
              <Text style={[styles.sectionHeading, { color: tok.mushafInk, textAlign }]}>
                {t('tajweed.focusTitle')}
              </Text>
              <Text style={[styles.tajweedFocusSubtitle, { color: tok.textMuted, textAlign }]}>
                {t('tajweed.focusSubtitle')}
              </Text>
            </View>
            <View
              style={[
                styles.insetGroupCard,
                { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
              ]}
            >
              {summary.tajweedFocus7d.map((item, idx) => {
                const isLast = idx === summary.tajweedFocus7d.length - 1;
                return (
                  <React.Fragment key={item.ruleGroup}>
                    <View style={styles.tajweedFocusRow}>
                      <View style={styles.tajweedFocusRuleWrap}>
                        <View
                          style={[
                            styles.tajweedRuleDot,
                            { backgroundColor: tok.brandGold },
                          ]}
                        />
                        <Text
                          style={[styles.tajweedFocusRuleText, { color: tok.mushafInk, textAlign }]}
                        >
                          {formatTajweedRuleLabel(item.ruleGroup, language)}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.tajweedCountPill,
                          {
                            backgroundColor: tok.goldTintBg,
                            borderColor: tok.goldTintBorder,
                          },
                        ]}
                      >
                        <Text style={[styles.tajweedCountText, { color: tok.brandGoldText }]}>
                          {t(
                            item.count === 1
                              ? 'tajweed.focusCountOne'
                              : 'tajweed.focusCountMany',
                            { count: item.count }
                          )}
                        </Text>
                      </View>
                    </View>
                    {!isLast ? (
                      <View style={[styles.alignedHairline, { backgroundColor: tok.hairline }]} />
                    ) : null}
                  </React.Fragment>
                );
              })}
            </View>
          </View>
        ) : null}

        {/* 3. Needs Review: Top 5 Ayahs Inset-Grouped List (QUL QPC Mushaf Glyph Font) */}
        <View style={styles.sectionBlock}>
          <Text style={[styles.sectionHeading, { color: tok.mushafInk, textAlign }]}>
            {selectedPage
              ? t('heatmap.needsReviewPageTitle', { page: selectedPage })
              : t('heatmap.needsReviewTitle')}
          </Text>

          <View
            style={[
              styles.insetGroupCard,
              { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
            ]}
          >
            {needsReview.length === 0 ? (
              <View style={styles.emptyRow}>
                <Text style={[styles.emptyText, { color: tok.textMuted, textAlign }]}>
                  {t('heatmap.needsReviewEmpty')}
                </Text>
              </View>
            ) : (
              needsReview.map((entry, idx) => {
                const isLast = idx === needsReview.length - 1;
                const qpcRaw = getQpcTokensForAyah(entry.surah, entry.ayah, {
                  includeMarker: true,
                  pageHint: entry.pageNumber,
                });
                const qpcItems: QpcGlyphItem[] = qpcRaw.map((item) => {
                  const tokWord = item.token;
                  const isFocus =
                    !tokWord.isMarkerOnly &&
                    (entry.focusWord === tokWord.word ||
                      (tokWord.wordEnd !== undefined &&
                        entry.focusWord >= tokWord.word &&
                        entry.focusWord <= tokWord.wordEnd));
                  return isFocus
                    ? {
                        ...item,
                        highlightBg:
                          entry.mistakeCount > 0 ? tok.roseVeilStrong : tok.hesitationSoft,
                        highlightColor:
                          entry.mistakeCount > 0 ? tok.accentText : tok.hesitationText,
                      }
                    : item;
                });

                const mistakePart =
                  entry.mistakeCount === 1
                    ? t('heatmap.mistakeCountOne')
                    : entry.mistakeCount > 1
                      ? t('heatmap.mistakeCountMany', { count: entry.mistakeCount })
                      : null;
                const pausePart =
                  entry.hesitationCount === 1
                    ? t('heatmap.pauseCountOne')
                    : entry.hesitationCount > 1
                      ? t('heatmap.pauseCountMany', { count: entry.hesitationCount })
                      : null;
                const issueSummary = [mistakePart, pausePart].filter(Boolean).join(' · ');

                return (
                  <React.Fragment key={`${entry.surah}:${entry.ayah}`}>
                    <View style={styles.reviewRow}>
                      <View style={styles.reviewRowTop}>
                        <View style={styles.reviewMetaCol}>
                          <Text
                            numberOfLines={1}
                            style={[styles.reviewRefText, { color: tok.mushafInk, textAlign }]}
                          >
                            {t('heatmap.ayahRefMeta', {
                              surah: formatSurahName(entry.surah),
                              surahNum: entry.surah,
                              ayah: entry.ayah,
                              page: entry.pageNumber,
                            })}
                          </Text>
                          {issueSummary ? (
                            <Text
                              numberOfLines={1}
                              style={[
                                styles.reviewCountsText,
                                {
                                  color:
                                    entry.mistakeCount > 0 ? tok.accentText : tok.hesitationText,
                                  textAlign,
                                },
                              ]}
                            >
                              {issueSummary}
                            </Text>
                          ) : null}
                        </View>

                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`${t('heatmap.practicePassage')} · ${formatSurahName(entry.surah)} ${entry.surah}:${entry.ayah}`}
                          onPress={() => {
                            triggerRatilHaptic('selection');
                            onJumpToMushaf({
                              page: entry.pageNumber,
                              blindMode: true,
                            });
                          }}
                          style={({ pressed }) => [
                            styles.practiceBtn,
                            { backgroundColor: tok.brandPrimary },
                            pressed && { backgroundColor: tok.brandPressed },
                          ]}
                        >
                          <Text style={[styles.practiceBtnText, { color: tok.onBrand }]}>
                            {t('heatmap.practicePassage')}
                          </Text>
                        </Pressable>
                      </View>

                      {qpcItems.length > 0 ? (
                        <QpcGlyphText
                          items={qpcItems}
                          theme={theme}
                          fontSize={21}
                          lineHeight={38}
                          maxLines={3}
                          align="right"
                        />
                      ) : null}
                    </View>
                    {!isLast && (
                      <View style={[styles.alignedHairline, { backgroundColor: tok.hairline }]} />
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
  content: { gap: 18, maxWidth: 680, alignSelf: 'center', width: '100%' },
  topRow: { paddingVertical: 4 },
  title: {
    fontFamily: FONT_FAMILIES.displayMedium,
    fontSize: 25,
    lineHeight: 30,
    letterSpacing: -0.4,
  },
  sanctuaryCard: {
    borderWidth: 1,
    borderRadius: 20,
    overflow: 'hidden',
  },
  dialStageWrap: {
    paddingTop: 14,
    paddingBottom: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    gap: 4,
  },
  dialSvgHost: {
    width: DIAL_SIZE,
    height: DIAL_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    direction: 'ltr',
  },
  dialCenterOverlay: {
    position: 'absolute',
    width: 112,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  dialEyebrow: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 10.5,
    lineHeight: 15,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  dialHeroMetric: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 31,
    lineHeight: 36,
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  },
  dialSurahText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
    lineHeight: 17,
  },
  dialStatusSub: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 10.5,
    lineHeight: 15,
  },
  dialStepperRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    direction: 'ltr',
  },
  dialStepBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialMasteryHint: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 11.5,
    lineHeight: 16,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  sectionHairline: {
    height: StyleSheet.hairlineWidth,
  },
  folioSection: {
    padding: 15,
    gap: 12,
  },
  folioHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  folioHeaderLeft: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  sectionTitle: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 17,
    lineHeight: 24,
  },
  folioSubMeta: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12,
    lineHeight: 18,
  },
  clearPageFilter: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
    lineHeight: 18,
  },
  skylineSvgWrap: {
    width: '100%',
    direction: 'ltr',
  },
  skylineAnchorsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 2,
    direction: 'ltr',
  },
  skylineAnchorText: {
    fontFamily: FONT_FAMILIES.monoRegular,
    fontSize: 10.5,
    lineHeight: 14,
    fontVariant: ['tabular-nums'],
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
    paddingTop: 2,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 3,
    borderWidth: 1,
  },
  legendLabel: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 11.5,
    lineHeight: 17,
  },
  inspectBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
  },
  fill: {
    flex: 1,
    gap: 2,
  },
  inspectTitle: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13.5,
    lineHeight: 20,
  },
  inspectMeta: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12,
    lineHeight: 18,
  },
  practiceBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  practiceBtnText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
    lineHeight: 18,
  },
  sectionBlock: {
    gap: 10,
  },
  sectionHeading: {
    fontFamily: FONT_FAMILIES.displayMedium,
    fontSize: 21,
    lineHeight: 27,
    letterSpacing: -0.35,
    paddingHorizontal: 2,
  },
  insetGroupCard: {
    borderWidth: 1,
    borderRadius: RADII.card,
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
    flexGrow: 1,
    flexBasis: 'auto',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  periodPillText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
    lineHeight: 16,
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
  emptyRow: {
    paddingHorizontal: 16,
    paddingVertical: 18,
  },
  emptyText: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 13,
    lineHeight: 20,
  },
  reviewRow: {
    paddingHorizontal: 15,
    paddingVertical: 14,
    gap: 10,
  },
  reviewRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  reviewMetaCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  reviewRefText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13.5,
    lineHeight: 20,
  },
  reviewCountsText: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 12,
    lineHeight: 18,
  },
  alignedHairline: {
    height: StyleSheet.hairlineWidth,
    marginStart: 15,
  },
  tajweedSectionHeader: {
    gap: 2,
  },
  tajweedFocusSubtitle: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12,
    lineHeight: 17,
    paddingHorizontal: 2,
  },
  tajweedFocusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 15,
    paddingVertical: 13,
    gap: 12,
  },
  tajweedFocusRuleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  tajweedRuleDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  tajweedFocusRuleText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 14,
    lineHeight: 20,
    flexShrink: 1,
  },
  tajweedCountPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  tajweedCountText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
});
