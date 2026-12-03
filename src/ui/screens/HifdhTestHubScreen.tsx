import React, { useCallback, useEffect, useId, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Polygon, Rect, Stop } from 'react-native-svg';
import {
  AlignRight,
  BookOpen,
  Clock,
  Coffee,
  History,
  Play,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Star,
  Target,
} from 'lucide-react-native';
import { ReciteFab, StatusPill } from '@/components/ui';
import { getRatilDatabase, type HifdhRangeRecord } from '@/data/db';
import { getSurahMeta } from '@/data/mushafRepository';
import { triggerRatilHaptic } from '@/theme/motion';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';
import type { RecitationMode } from '@/ui/components/OverlayBarTypes';

export interface HifdhTestHubScreenProps {
  theme: ThemePalette;
  currentRangeLabel: string;
  currentPage: number;
  refreshSignal: number;
  onOpenHistory: () => void;
  onOpenCustomRangePicker: () => void;
  onOpenModePicker: () => void;
  onStartTestSession: (opts: {
    page: number;
    mode: RecitationMode;
    blindMode: boolean;
    notice?: string;
  }) => void;
}

const QUESTION_COUNTS = [3, 5, 10] as const;
const LINE_LENGTHS = [2, 4, 8] as const;

export function HifdhTestHubScreen({
  theme,
  currentRangeLabel,
  currentPage,
  refreshSignal,
  onOpenHistory,
  onOpenCustomRangePicker,
  onOpenModePicker,
  onStartTestSession,
}: HifdhTestHubScreenProps) {
  const t = getRatilTokens(theme);
  const insets = useSafeAreaInsets();
  const warmupGradId = useId().replace(/:/g, '_');
  const weakGradId = useId().replace(/:/g, '_');

  const [questionIdx, setQuestionIdx] = useState(0);
  const [lineIdx, setLineIdx] = useState(0);
  const [primaryRange, setPrimaryRange] = useState<HifdhRangeRecord | null>(null);
  const [weakestPage, setWeakestPage] = useState<number>(currentPage);
  const [warmupPage, setWarmupPage] = useState<number>(1);

  const loadHubData = useCallback(async () => {
    try {
      const db = await getRatilDatabase();
      const [summary, heatmaps] = await Promise.all([
        db.getDashboardSummary(new Date()),
        db.getAllPageHeatmaps(new Date()),
      ]);
      const memRange =
        summary.sabaqRanges[0] ??
        summary.sabqiRanges[0] ??
        summary.manzilRanges[0] ??
        null;
      setPrimaryRange(memRange);

      if (memRange) {
        setWarmupPage(memRange.startPage);
      } else if (summary.dueCards[0]) {
        setWarmupPage(summary.dueCards[0].pageNumber);
      }

      const fragile = heatmaps
        .filter((p) => p.confirmedCount > 0 || p.hesitationCount > 0)
        .sort((a, b) => a.stabilityScore - b.stabilityScore)[0];
      if (fragile) {
        setWeakestPage(fragile.page);
      } else if (summary.dueCards[0]) {
        setWeakestPage(summary.dueCards[0].pageNumber);
      } else {
        setWeakestPage(currentPage);
      }
    } catch {
      // Non-fatal fallback to current page
    }
  }, [currentPage]);

  useEffect(() => {
    void loadHubData();
  }, [loadHubData, refreshSignal]);

  const questions = QUESTION_COUNTS[questionIdx]!;
  const lines = LINE_LENGTHS[lineIdx]!;

  const memRangeLabel = primaryRange
    ? `${primaryRange.label} · Pages ${primaryRange.startPage}–${primaryRange.endPage}`
    : 'Sabaq & Sabqi range';

  const memStartPage = primaryRange?.startPage ?? currentPage;
  const activeSurah = getSurahMeta(1)?.nameSimple ?? 'Al-Baqarah';
  const effectiveRangePill = primaryRange?.label ?? (currentRangeLabel || `${activeSurah} 1 - 286`);

  return (
    <View style={[styles.root, { backgroundColor: t.isDark ? t.mushafPaper : '#FCFBFB' }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Header: Newsreader "Test" + circular history button */}
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: t.mushafInk }]}>Test</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open test history and stability heatmap"
            onPress={() => {
              triggerRatilHaptic('selection');
              onOpenHistory();
            }}
            style={({ pressed }) => [
              styles.historyCircle,
              {
                backgroundColor: t.surfaceChrome,
                borderColor: t.borderStrong,
              },
              pressed && { backgroundColor: t.roseVeil },
            ]}
          >
            <History size={16} strokeWidth={1.75} color={t.accentText} />
          </Pressable>
        </View>

        {/* Hairline Config Strip */}
        <View
          style={[
            styles.configBar,
            {
              backgroundColor: t.surfaceChrome,
              borderColor: t.hairline,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Duration ${questions} Questions. Tap to adjust`}
            onPress={() => {
              triggerRatilHaptic('selection');
              setQuestionIdx((i) => (i + 1) % QUESTION_COUNTS.length);
            }}
            style={styles.configItem}
          >
            <View style={[styles.configBadge, { backgroundColor: t.brandPrimary }]}>
              <Clock size={14} strokeWidth={2} color={t.onBrand} />
            </View>
            <View>
              <Text style={[styles.configVal, { color: t.mushafInk }]}>
                {questions} Questions
              </Text>
              <Text style={[styles.configLbl, { color: t.textMuted }]}>Duration</Text>
            </View>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Length ${lines} Lines. Tap to adjust`}
            onPress={() => {
              triggerRatilHaptic('selection');
              setLineIdx((i) => (i + 1) % LINE_LENGTHS.length);
            }}
            style={styles.configItem}
          >
            <View style={[styles.configBadge, { backgroundColor: t.brandGold }]}>
              <AlignRight size={14} strokeWidth={2} color="#FFFFFF" />
            </View>
            <View>
              <Text style={[styles.configVal, { color: t.mushafInk }]}>
                {lines} Lines
              </Text>
              <Text style={[styles.configLbl, { color: t.textMuted }]}>Length</Text>
            </View>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Configure Hifdh ranges and test settings"
            onPress={onOpenCustomRangePicker}
            hitSlop={8}
            style={styles.configGear}
          >
            <SlidersHorizontal size={17} strokeWidth={1.75} color={t.mushafInk} />
          </Pressable>
        </View>

        {/* Suggested for you */}
        <View style={styles.sectionLabelRow}>
          <Sparkles size={14} strokeWidth={1.85} color={t.brandPrimary} />
          <Text style={[styles.sectionLabel, { color: t.mushafInk }]}>
            Suggested for you
          </Text>
        </View>

        <View style={styles.suggestRow}>
          {/* Warm-Up Dark Nocturnal Card */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Start Warm-Up blind recitation test"
            onPress={() => {
              triggerRatilHaptic('fabPress');
              onStartTestSession({
                page: warmupPage,
                mode: 'memorize',
                blindMode: true,
                notice: `Warm-Up Test · Page ${warmupPage} (${questions}Q · ${lines}L)`,
              });
            }}
            style={({ pressed }) => [
              styles.suggestTile,
              { borderColor: t.warmupBorder },
              pressed && { opacity: 0.9 },
            ]}
          >
            <Svg style={StyleSheet.absoluteFill} viewBox="0 0 100 100" preserveAspectRatio="none">
              <Defs>
                <LinearGradient id={warmupGradId} x1="0%" y1="0%" x2="85%" y2="100%">
                  <Stop offset="0%" stopColor={t.warmupGradient[0]} />
                  <Stop offset="65%" stopColor={t.warmupGradient[1]} />
                  <Stop offset="100%" stopColor={t.warmupGradient[2]} />
                </LinearGradient>
              </Defs>
              <Rect x="0" y="0" width="100" height="100" fill={`url(#${warmupGradId})`} />
            </Svg>

            <View style={styles.tileTop}>
              <Coffee size={17} strokeWidth={1.85} color={t.brandGoldText} />
              <Text style={styles.tileTitle}>Warm-Up</Text>
              <Text style={styles.tileSub}>A gentle start with familiar verses</Text>
            </View>

            <View style={styles.tileCta}>
              <Play size={10} fill="#FFFFFF" color="#FFFFFF" />
              <Text style={styles.tileCtaText}>START TEST</Text>
            </View>
          </Pressable>

          {/* Weakest Areas Oxblood Card */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Start Weakest Areas blind recitation test"
            onPress={() => {
              triggerRatilHaptic('fabPress');
              onStartTestSession({
                page: weakestPage,
                mode: 'memorize',
                blindMode: true,
                notice: `Weakest Areas Test · Page ${weakestPage} (${questions}Q · ${lines}L)`,
              });
            }}
            style={({ pressed }) => [
              styles.suggestTile,
              { borderColor: t.weakBorder },
              pressed && { opacity: 0.9 },
            ]}
          >
            <Svg style={StyleSheet.absoluteFill} viewBox="0 0 100 100" preserveAspectRatio="none">
              <Defs>
                <LinearGradient id={weakGradId} x1="0%" y1="0%" x2="85%" y2="100%">
                  <Stop offset="0%" stopColor={t.weakGradient[0]} />
                  <Stop offset="65%" stopColor={t.weakGradient[1]} />
                  <Stop offset="100%" stopColor={t.weakGradient[2]} />
                </LinearGradient>
              </Defs>
              <Rect x="0" y="0" width="100" height="100" fill={`url(#${weakGradId})`} />
            </Svg>

            <View style={styles.tileTop}>
              <Target size={17} strokeWidth={1.85} color={t.brandGoldText} />
              <Text style={styles.tileTitle}>Weakest Areas</Text>
              <Text style={styles.tileSub}>Test the ayahs you miss most</Text>
            </View>

            <View style={styles.tileCta}>
              <Play size={10} fill="#FFFFFF" color="#FFFFFF" />
              <Text style={styles.tileCtaText}>START TEST</Text>
            </View>
          </Pressable>
        </View>

        {/* Your Ranges */}
        <View style={styles.sectionLabelRow}>
          <Star size={14} strokeWidth={1.85} color={t.brandGold} fill={t.brandGold} />
          <Text style={[styles.sectionLabel, { color: t.mushafInk }]}>Your Ranges</Text>
        </View>

        {/* Champagne-gold-tinted Your Memorization row */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Test Your Memorization range"
          onPress={() => {
            triggerRatilHaptic('fabPress');
            onStartTestSession({
              page: memStartPage,
              mode: 'memorize',
              blindMode: true,
              notice: `Memorization Test · Page ${memStartPage}`,
            });
          }}
          style={({ pressed }) => [
            styles.rangeTile,
            {
              backgroundColor: t.goldTintBg,
              borderColor: t.goldTintBorder,
            },
            pressed && { opacity: 0.85 },
          ]}
        >
          <View style={styles.rangeLeft}>
            <View
              style={[
                styles.rangeIcon,
                { backgroundColor: t.surfaceChrome, borderColor: t.goldTintBorder, borderWidth: 1 },
              ]}
            >
              <BookOpen size={15} strokeWidth={1.8} color={t.brandPrimary} />
            </View>
            <View style={styles.rangeTextCol}>
              <Text style={[styles.rangeTitle, { color: t.mushafInk }]}>
                Your Memorization
              </Text>
              <Text numberOfLines={1} style={[styles.rangeSub, { color: t.textMuted }]}>
                {memRangeLabel}
              </Text>
            </View>
          </View>
          <Svg width={20} height={20} viewBox="0 0 24 24">
            <Circle
              cx="12"
              cy="12"
              r="9"
              fill="none"
              stroke={t.brandPrimary}
              strokeWidth="1.8"
              strokeDasharray="4 3"
            />
            <Polygon points="10,8 16,12 10,16" fill={t.brandPrimary} />
          </Svg>
        </Pressable>

        {/* Crisp white Create Custom Range row */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Create custom test range"
          onPress={() => {
            triggerRatilHaptic('selection');
            onOpenCustomRangePicker();
          }}
          style={({ pressed }) => [
            styles.rangeTile,
            {
              backgroundColor: t.surfaceChrome,
              borderColor: t.hairline,
            },
            pressed && { backgroundColor: t.roseVeil },
          ]}
        >
          <View style={styles.rangeLeft}>
            <View style={[styles.rangeIcon, { backgroundColor: t.roseVeil }]}>
              <Plus size={16} strokeWidth={2.1} color={t.brandPrimary} />
            </View>
            <View style={styles.rangeTextCol}>
              <Text style={[styles.rangeTitle, { color: t.mushafInk }]}>
                Create Custom Range
              </Text>
              <Text style={[styles.rangeSub, { color: t.textMuted }]}>
                Select pages, Juz, or Surah
              </Text>
            </View>
          </View>
        </Pressable>
      </ScrollView>

      {/* Sticky Bottom Bar with Current Range pill + glowing burgundy Test FAB */}
      <View
        style={[
          styles.hubFooter,
          {
            backgroundColor: t.surfaceChrome,
            borderTopColor: t.hairline,
            paddingBottom: Math.max(insets.bottom, 10),
          },
        ]}
      >
        <View style={styles.footerRangeWrap}>
          <Text style={[styles.footerRangeLbl, { color: t.textMuted }]}>Current Range</Text>
          <StatusPill
            label={effectiveRangePill}
            theme={theme}
            variant="range"
            onPress={onOpenCustomRangePicker}
          />
        </View>

        <ReciteFab
          theme={theme}
          size={56}
          state="idle"
          iconKind="test"
          accessibilityLabel="Start Test on current range. Hold to switch mode"
          accessibilityHint="Double-tap and hold to open the 5-mode picker"
          onPress={() =>
            onStartTestSession({
              page: memStartPage,
              mode: 'memorize',
              blindMode: true,
              notice: `Test Started · ${effectiveRangePill}`,
            })
          }
          onLongPress={onOpenModePicker}
          customIcon={
            <Svg width={24} height={24} viewBox="0 0 24 24">
              <Circle
                cx="12"
                cy="12"
                r="9"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="1.8"
                strokeDasharray="4 3"
              />
              <Polygon points="10,8 16,12 10,16" fill="#FFFFFF" />
            </Svg>
          }
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 20,
    gap: 14,
    maxWidth: 660,
    width: '100%',
    alignSelf: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontFamily: FONT_FAMILIES.displayMedium,
    fontSize: 28,
    lineHeight: 32,
    letterSpacing: -0.4,
  },
  historyCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  configBar: {
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 12,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  configItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  configBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  configVal: {
    fontFamily: FONT_FAMILIES.uiBold,
    fontSize: 12.5,
    lineHeight: 15,
    fontVariant: ['tabular-nums'],
  },
  configLbl: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11.5,
    lineHeight: 14,
  },
  configGear: {
    padding: 4,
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
    lineHeight: 18,
  },
  suggestRow: {
    flexDirection: 'row',
    gap: 10,
  },
  suggestTile: {
    flex: 1,
    minHeight: 158,
    borderRadius: RADII.tile,
    borderWidth: 1,
    padding: 13,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  tileTop: {
    gap: 4,
  },
  tileTitle: {
    fontFamily: FONT_FAMILIES.displayMedium,
    fontSize: 17,
    lineHeight: 21,
    color: '#FFFFFF',
    marginTop: 6,
  },
  tileSub: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12,
    lineHeight: 16,
    color: '#E5D7DB',
  },
  tileCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    marginTop: 10,
  },
  tileCtaText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11.5,
    letterSpacing: 0.4,
    color: '#FFFFFF',
  },
  rangeTile: {
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 12,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  rangeLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  rangeIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rangeTextCol: {
    flex: 1,
    gap: 2,
  },
  rangeTitle: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13.5,
    lineHeight: 17,
  },
  rangeSub: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12,
    lineHeight: 16,
  },
  hubFooter: {
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  footerRangeWrap: {
    flex: 1,
    gap: 6,
  },
  footerRangeLbl: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
  },
});
