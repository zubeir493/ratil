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
  ArrowRightLeft,
  ExternalLink,
  RotateCcw,
} from 'lucide-react-native';
import {
  getRatilDatabase,
  type PageHeatmapSummary,
  type WordEventLogEntry,
} from '@/data/db';
import {
  getQpcTokenForWord,
} from '@/data/mushafRepository';
import {
  getMutashabihatByPairId,
  type MutashabihatSlip,
} from '@/hifdh/mutashabihatDetector';
import type { PersistedWordEventType } from '@/hifdh/sessionReducer';
import { useI18n, type TranslationKey } from '@/i18n/useI18n';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';
import { MutashabihatModal } from '@/ui/components/MutashabihatModal';
import { QpcGlyphText } from '@/ui/components/QpcGlyphText';
import type { RecitationMode } from '@/ui/components/OverlayBarTypes';

interface HeatmapScreenProps {
  theme: ThemePalette;
  refreshSignal: number;
  embedded?: boolean;
  onJumpToMushaf: (opts: {
    page: number;
    mode?: RecitationMode;
    blindMode?: boolean;
  }) => void;
  onDatabaseChanged?: () => void;
  onResetHeatmap?: () => Promise<void> | void;
}

type LogFilter = 'all' | PersistedWordEventType;

const LOG_FILTER_KEYS: { id: LogFilter; labelKey: TranslationKey }[] = [
  { id: 'all', labelKey: 'heatmap.filterAll' },
  { id: 'confirmed', labelKey: 'heatmap.filterMistakes' },
  { id: 'mutashabihat', labelKey: 'heatmap.filterSimilar' },
  { id: 'resolved', labelKey: 'heatmap.filterSelfCorrected' },
  { id: 'hesitation', labelKey: 'heatmap.filterHesitations' },
  { id: 'manual_mark', labelKey: 'heatmap.filterMarked' },
];

const TIER_LABEL_KEYS: Record<'mastered' | 'review' | 'fragile' | 'unseen', TranslationKey> = {
  mastered: 'heatmap.tierMastered',
  review: 'heatmap.tierReview',
  fragile: 'heatmap.tierFragile',
  unseen: 'heatmap.tierUnseen',
};

export function HeatmapScreen({
  theme,
  refreshSignal,
  embedded = false,
  onJumpToMushaf,
  onDatabaseChanged,
  onResetHeatmap,
}: HeatmapScreenProps) {
  const tok = getRatilTokens(theme);
  const insets = useSafeAreaInsets();
  const { isRTL, dirStyle, textAlign, t, formatSurahName, formatErrorClassLabel } = useI18n();
  const [loading, setLoading] = useState(true);
  const [pages, setPages] = useState<PageHeatmapSummary[]>([]);
  const [selectedJuz, setSelectedJuz] = useState<number>(1);
  const [selectedPage, setSelectedPage] = useState<number | null>(null);
  const [logFilter, setLogFilter] = useState<LogFilter>('all');
  const [logs, setLogs] = useState<WordEventLogEntry[]>([]);
  const [compareSlip, setCompareSlip] = useState<MutashabihatSlip | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const db = await getRatilDatabase();
      const [grid, entries] = await Promise.all([
        db.getAllPageHeatmaps(new Date()),
        db.getWordEventLogs({
          eventType: logFilter,
          pageNumber: selectedPage ?? undefined,
          limit: 80,
        }),
      ]);
      setPages(grid);
      setLogs(entries);
    } finally {
      setLoading(false);
    }
  }, [logFilter, selectedPage]);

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

  const activeJuzPages = pagesByJuz.get(selectedJuz) ?? [];
  const inspectedPage = useMemo(
    () => (selectedPage ? pages.find((p) => p.page === selectedPage) ?? null : null),
    [pages, selectedPage]
  );

  const tierColors = useMemo(
    () => ({
      mastered: {
        bg: tok.correctSoft,
        border: tok.correctBorder,
        text: tok.correctText,
      },
      review: {
        bg: tok.hesitationSoft,
        border: tok.hesitationBorder,
        text: tok.hesitationText,
      },
      fragile: {
        bg: tok.mistakeSoft,
        border: tok.mistakeBorder,
        text: tok.mistakeText,
      },
      unseen: {
        bg: tok.surfaceElevated,
        border: tok.hairline,
        text: tok.textMuted,
      },
    }),
    [tok]
  );

  const handleClearEntry = useCallback(
    async (entry: WordEventLogEntry) => {
      const db = await getRatilDatabase();
      await db.deleteWordEventsForCoord(entry.surah, entry.ayah, entry.word);
      await loadData();
      onDatabaseChanged?.();
    },
    [loadData, onDatabaseChanged]
  );

  const handleResetHeatmap = useCallback(async () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setConfirmReset(false);
    if (onResetHeatmap) {
      await onResetHeatmap();
    } else {
      const db = await getRatilDatabase();
      await db.resetStabilityHeatmap();
    }
    await loadData();
    onDatabaseChanged?.();
  }, [confirmReset, loadData, onDatabaseChanged, onResetHeatmap]);

  const handleOpenMutashabihatLog = useCallback((entry: WordEventLogEntry) => {
    if (!entry.mutashabihatPairId) return;
    const cat = getMutashabihatByPairId(entry.mutashabihatPairId);
    if (!cat) return;
    const sideAIsSelf =
      cat.sideA.surah === entry.surah && cat.sideA.ayah === entry.ayah;
    setCompareSlip({
      pairId: cat.pairId,
      sharedContext: cat.sharedContext,
      expected: sideAIsSelf ? cat.sideA : cat.sideB,
      sibling: sideAIsSelf ? cat.sideB : cat.sideA,
      matchSource: 'checker_observed',
    });
  }, []);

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
          paddingBottom: Math.max(24, insets.bottom + 12),
        },
      ]}
    >
      <View style={[styles.content, dirStyle]}>
      {!embedded && (
        <View>
          <Text style={[styles.title, { color: tok.mushafInk, textAlign }]}>
            {t('heatmap.title')}
          </Text>
        </View>
      )}

      <View style={styles.legendBar}>
        <View style={styles.legendRow}>
          {(['mastered', 'review', 'fragile', 'unseen'] as const).map((tier) => (
            <View key={tier} style={styles.legendItem}>
              <View
                style={[
                  styles.legendDot,
                  {
                    backgroundColor: tierColors[tier].bg,
                    borderColor: tierColors[tier].border,
                  },
                ]}
              />
              <Text style={[styles.legendLabel, { color: tok.textMuted }]}>
                {t(TIER_LABEL_KEYS[tier])}
              </Text>
            </View>
          ))}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={confirmReset ? t('common.tapToReset') : t('common.reset')}
          onPress={() => void handleResetHeatmap()}
          style={({ pressed }) => [
            styles.logBtn,
            {
              backgroundColor: confirmReset ? tok.mistakeSoft : tok.surfaceElevated,
              borderColor: confirmReset ? tok.mistake : tok.hairline,
              borderWidth: 1,
            },
            pressed && { opacity: 0.78 },
          ]}
        >
          <RotateCcw
            size={12}
            strokeWidth={1.85}
            color={confirmReset ? tok.mistakeText : tok.accentText}
          />
          <Text
            style={[
              styles.logBtnText,
              { color: confirmReset ? tok.mistakeText : tok.accentText },
            ]}
          >
            {confirmReset ? t('common.tapToReset') : t('common.reset')}
          </Text>
        </Pressable>
      </View>

      <ScrollView
        horizontal
        style={{ direction: 'ltr' }}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.juzStrip}
      >
        {(isRTL ? Array.from({ length: 30 }, (_, idx) => 30 - idx) : Array.from({ length: 30 }, (_, idx) => idx + 1)).map((juz) => {
          const juzPages = pagesByJuz.get(juz) ?? [];
          const hasFragile = juzPages.some((p) => p.tier === 'fragile');
          const hasDue = juzPages.some((p) => p.isDue);
          const selected = selectedJuz === juz;
          return (
            <Pressable
              key={juz}
              onPress={() => {
                setSelectedJuz(juz);
                setSelectedPage(null);
              }}
              style={[
                styles.juzPill,
                {
                  backgroundColor: selected ? tok.brandPrimary : tok.mushafPaper,
                  borderColor: selected
                    ? tok.brandPrimary
                    : hasFragile
                      ? tok.mistake
                      : tok.hairline,
                },
              ]}
            >
              <Text
                style={[
                  styles.juzPillText,
                  { color: selected ? tok.onBrand : tok.mushafInk },
                ]}
              >
                {t('common.juzNum', { juz })}
              </Text>
              {hasDue && !selected && (
                <View style={[styles.dueMini, { backgroundColor: tok.hesitation }]} />
              )}
            </Pressable>
          );
        })}
      </ScrollView>

      <View
        style={[
          styles.gridCard,
          { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
        ]}
      >
        <View style={styles.gridHeader}>
          <Text style={[styles.sectionTitle, { color: tok.mushafInk, textAlign }]}>
            {t('heatmap.juzPages', { juz: selectedJuz })}
          </Text>
          {selectedPage !== null && (
            <Pressable onPress={() => setSelectedPage(null)}>
              <Text style={[styles.clearPageFilter, { color: tok.accentText }]}>
                {t('heatmap.showAllPages')}
              </Text>
            </Pressable>
          )}
        </View>
        <View style={styles.pageGrid}>
          {activeJuzPages.map((item) => {
            const palette = tierColors[item.tier];
            const isSelected = selectedPage === item.page;
            return (
              <Pressable
                key={item.page}
                onPress={() =>
                  setSelectedPage((cur) => (cur === item.page ? null : item.page))
                }
                style={[
                  styles.pageTile,
                  {
                    backgroundColor: palette.bg,
                    borderColor: isSelected ? tok.mushafInk : palette.border,
                    borderWidth: isSelected ? 2 : 1,
                  },
                ]}
              >
                <Text style={[styles.pageTileNum, { color: palette.text }]}>
                  {item.page}
                </Text>
                {item.isDue && (
                  <View
                    style={[styles.dueCornerDot, { backgroundColor: tok.mistake }]}
                  />
                )}
              </Pressable>
            );
          })}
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
              onPress={() =>
                onJumpToMushaf({
                  page: inspectedPage.page,
                  mode: 'memorize',
                  blindMode: true,
                })
              }
              style={[styles.drillBtn, { backgroundColor: tok.brandPrimary }]}
            >
              <Text style={[styles.drillBtnText, { color: tok.onBrand }]}>
                {t('heatmap.practicePage')}
              </Text>
            </Pressable>
          </View>
        )}
      </View>

      <View style={styles.logSection}>
        <Text style={[styles.sectionTitle, { color: tok.mushafInk, textAlign }]}>
          {selectedPage
            ? t('heatmap.mistakeLogPage', { page: selectedPage })
            : t('heatmap.mistakeLog')}
        </Text>
        <View style={styles.filterRowWrap}>
          {LOG_FILTER_KEYS.map((flt) => {
            const active = logFilter === flt.id;
            return (
              <Pressable
                key={flt.id}
                onPress={() => setLogFilter(flt.id)}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active ? tok.roseVeil : tok.mushafPaper,
                    borderColor: active ? tok.brandPrimary : tok.hairline,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.filterLabel,
                    { color: active ? tok.accentText : tok.textMuted },
                  ]}
                >
                  {t(flt.labelKey)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {logs.length === 0 ? (
          <View
            style={[
              styles.emptyCard,
              { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
            ]}
          >
            <Text style={[styles.emptyText, { color: tok.textMuted, textAlign }]}>
              {t('heatmap.emptyLogs')}
            </Text>
          </View>
        ) : (
          <View style={styles.logList}>
            {logs.map((entry) => {
              const qpcToken = getQpcTokenForWord({
                surah: entry.surah,
                ayah: entry.ayah,
                word: Math.max(1, entry.word),
              });
              const accentColor =
                entry.eventType === 'confirmed'
                  ? tok.mistakeText
                  : entry.eventType === 'mutashabihat' ||
                      entry.eventType === 'resolved'
                    ? tok.hesitationText
                    : entry.eventType === 'hesitation'
                      ? tok.brandGoldText
                      : tok.accentText;
              const eventTag =
                entry.eventType === 'mutashabihat'
                  ? t('heatmap.tagSimilar')
                  : entry.eventType === 'hesitation'
                    ? t('heatmap.tagHesitation', {
                        sec: ((entry.latencyMs ?? 0) / 1000).toFixed(1),
                      })
                    : entry.eventType === 'resolved'
                      ? t('heatmap.tagSelfCorrected')
                      : entry.eventType === 'manual_mark'
                        ? t('heatmap.tagBookmark')
                        : entry.errorClass
                          ? formatErrorClassLabel(entry.errorClass)
                          : t('heatmap.tagMistake');

              return (
                <View
                  key={entry.id}
                  style={[
                    styles.logCard,
                    { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
                  ]}
                >
                  <View style={styles.logTop}>
                    <View style={styles.fill}>
                      <Text style={[styles.logTag, { color: accentColor, textAlign }]}>
                        {eventTag}
                        {entry.occurrences > 1 ? ` · ×${entry.occurrences}` : ''}
                      </Text>
                      <Text style={[styles.logCoord, { color: tok.textMuted, textAlign }]}>
                        {t('heatmap.logCoord', {
                          surah: formatSurahName(entry.surah),
                          ayah: entry.ayah,
                          word: entry.word,
                          page: entry.pageNumber,
                        })}
                      </Text>
                    </View>
                    {qpcToken ? (
                      <QpcGlyphText
                        items={[qpcToken]}
                        theme={theme}
                        fontSize={22}
                        lineHeight={32}
                        singleLine
                        maxSingleLineWidth={145}
                        align="center"
                      />
                    ) : null}
                  </View>

                  <View style={styles.logActions}>
                    {entry.mutashabihatPairId && (
                      <Pressable
                        onPress={() => handleOpenMutashabihatLog(entry)}
                        style={[
                          styles.logBtn,
                          { backgroundColor: tok.hesitationSoft },
                        ]}
                      >
                        <ArrowRightLeft
                          size={13}
                          strokeWidth={1.75}
                          color={tok.hesitationText}
                        />
                        <Text style={[styles.logBtnText, { color: tok.hesitationText }]}>
                          {t('heatmap.compareSimilar')}
                        </Text>
                      </Pressable>
                    )}
                    <Pressable
                      onPress={() =>
                        onJumpToMushaf({
                          page: entry.pageNumber,
                          mode: 'memorize',
                          blindMode: true,
                        })
                      }
                      style={[styles.logBtn, { backgroundColor: tok.roseVeil }]}
                    >
                      <ExternalLink size={13} strokeWidth={1.75} color={tok.accentText} />
                      <Text style={[styles.logBtnText, { color: tok.accentText }]}>
                        {t('heatmap.practicePassage')}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void handleClearEntry(entry)}
                      hitSlop={8}
                      style={[styles.logBtn, { backgroundColor: tok.surfaceElevated }]}
                    >
                      <RotateCcw size={13} strokeWidth={1.6} color={tok.textMuted} />
                      <Text style={[styles.logBtnText, { color: tok.textMuted }]}>
                        {t('common.clear')}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>

      <MutashabihatModal
        visible={compareSlip !== null}
        theme={theme}
        slip={compareSlip}
        onClose={() => setCompareSlip(null)}
        onJumpToPage={(page) => {
          setCompareSlip(null);
          onJumpToMushaf({ page, mode: 'free', blindMode: false });
        }}
      />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scrollPad: { paddingHorizontal: 16 },
  content: { gap: 14, maxWidth: 680, alignSelf: 'center', width: '100%' },
  title: { fontFamily: FONT_FAMILIES.displayMedium, fontSize: 25, lineHeight: 29, letterSpacing: -0.4 },
  legendBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, flex: 1 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 11, height: 11, borderRadius: 4, borderWidth: 1 },
  legendLabel: { fontFamily: FONT_FAMILIES.uiSemiBold, fontSize: 11 },
  juzStrip: { gap: 8, paddingVertical: 2 },
  juzPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  juzPillText: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  dueMini: { width: 6, height: 6, borderRadius: 3 },
  gridCard: { borderWidth: 1, borderRadius: RADII.card, padding: 14, gap: 12 },
  gridHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontFamily: FONT_FAMILIES.uiSemiBold, fontSize: 15 },
  clearPageFilter: { fontFamily: FONT_FAMILIES.uiSemiBold, fontSize: 12 },
  pageGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  pageTile: {
    width: '18%',
    minWidth: 48,
    height: 40,
    borderRadius: RADII.segmented,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  pageTileNum: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  dueCornerDot: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  inspectBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderTopWidth: 1,
    paddingTop: 10,
  },
  fill: { flex: 1, gap: 2 },
  inspectTitle: { fontFamily: FONT_FAMILIES.uiSemiBold, fontSize: 13 },
  inspectMeta: { fontFamily: FONT_FAMILIES.uiRegular, fontSize: 11 },
  drillBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: RADII.pill },
  drillBtnText: { fontFamily: FONT_FAMILIES.uiSemiBold, fontSize: 12 },
  logSection: { gap: 10 },
  filterRowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  filterLabel: { fontFamily: FONT_FAMILIES.uiSemiBold, fontSize: 12 },
  emptyCard: { borderWidth: 1, borderRadius: RADII.card, padding: 16 },
  emptyText: { fontFamily: FONT_FAMILIES.uiRegular, fontSize: 12, lineHeight: 18 },
  logList: { gap: 10 },
  logCard: { borderWidth: 1, borderRadius: RADII.card, padding: 13, gap: 10 },
  logTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logTag: { fontFamily: FONT_FAMILIES.uiSemiBold, fontSize: 12 },
  logCoord: {
    fontFamily: FONT_FAMILIES.monoRegular,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  logActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  logBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.pill,
  },
  logBtnText: { fontFamily: FONT_FAMILIES.uiSemiBold, fontSize: 12 },
});
