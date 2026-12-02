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
  getArabicTextForLocation,
  getSurahMeta,
} from '@/data/mushafRepository';
import { BUNDLED_FONTS } from '@/data/QcfFontManager';
import {
  getMutashabihatByPairId,
  type MutashabihatSlip,
} from '@/hifdh/mutashabihatDetector';
import type { PersistedWordEventType } from '@/hifdh/sessionReducer';
import { MutashabihatModal } from '@/ui/components/MutashabihatModal';
import type { RecitationMode } from '@/ui/components/OverlayBarTypes';
import type { ThemePalette } from '@/ui/theme';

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
}

type LogFilter = 'all' | PersistedWordEventType;

const LOG_FILTERS: { id: LogFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'confirmed', label: 'Mistakes' },
  { id: 'mutashabihat', label: 'Mutashabihat' },
  { id: 'resolved', label: 'Self-Corrected' },
  { id: 'hesitation', label: 'Hesitations' },
  { id: 'manual_mark', label: 'Marked' },
];

export function HeatmapScreen({
  theme,
  refreshSignal,
  embedded = false,
  onJumpToMushaf,
  onDatabaseChanged,
}: HeatmapScreenProps) {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [pages, setPages] = useState<PageHeatmapSummary[]>([]);
  const [selectedJuz, setSelectedJuz] = useState<number>(1);
  const [selectedPage, setSelectedPage] = useState<number | null>(null);
  const [logFilter, setLogFilter] = useState<LogFilter>('all');
  const [logs, setLogs] = useState<WordEventLogEntry[]>([]);
  const [compareSlip, setCompareSlip] = useState<MutashabihatSlip | null>(null);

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
      mastered: { bg: theme.accentSoft, border: theme.accent, text: theme.accent },
      review: {
        bg: theme.hesitationSoft,
        border: theme.errorResolved,
        text: theme.errorResolved,
      },
      fragile: {
        bg: theme.errorConfirmedSoft,
        border: theme.errorConfirmed,
        text: theme.errorConfirmed,
      },
      unseen: {
        bg: theme.surfaceElevated,
        border: theme.border,
        text: theme.textMuted,
      },
    }),
    [theme]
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
          { backgroundColor: theme.background, paddingTop: insets.top },
        ]}
      >
        <ActivityIndicator color={theme.accent} />
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: theme.background }]}
      contentContainerStyle={[
        styles.content,
        {
          paddingTop: embedded ? 12 : insets.top + 14,
          paddingBottom: Math.max(24, insets.bottom + 12),
        },
      ]}
    >
      {!embedded && (
        <View>
          <Text style={[styles.title, { color: theme.textPrimary }]}>
            Stability Heatmap & Mistakes
          </Text>
          <Text style={[styles.subtitle, { color: theme.textMuted }]}>
            604-page memorization health across all 30 Juz
          </Text>
        </View>
      )}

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
            <Text style={[styles.legendLabel, { color: theme.textMuted }]}>
              {tier[0]!.toUpperCase() + tier.slice(1)}
            </Text>
          </View>
        ))}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.juzStrip}
      >
        {Array.from({ length: 30 }, (_, idx) => idx + 1).map((juz) => {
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
                  backgroundColor: selected ? theme.accent : theme.surface,
                  borderColor: selected
                    ? theme.accent
                    : hasFragile
                      ? theme.errorConfirmed
                      : theme.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.juzPillText,
                  { color: selected ? theme.onAccent : theme.textPrimary },
                ]}
              >
                Juz {juz}
              </Text>
              {hasDue && !selected && (
                <View style={[styles.dueMini, { backgroundColor: theme.errorResolved }]} />
              )}
            </Pressable>
          );
        })}
      </ScrollView>

      <View
        style={[
          styles.gridCard,
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}
      >
        <View style={styles.gridHeader}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
            Juz {selectedJuz} Pages
          </Text>
          {selectedPage !== null && (
            <Pressable onPress={() => setSelectedPage(null)}>
              <Text style={[styles.clearPageFilter, { color: theme.accent }]}>
                Show all pages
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
                    borderColor: isSelected ? theme.textPrimary : palette.border,
                    borderWidth: isSelected ? 2 : 1,
                  },
                ]}
              >
                <Text style={[styles.pageTileNum, { color: palette.text }]}>
                  {item.page}
                </Text>
                {item.isDue && (
                  <View
                    style={[styles.dueCornerDot, { backgroundColor: theme.errorConfirmed }]}
                  />
                )}
              </Pressable>
            );
          })}
        </View>

        {inspectedPage && (
          <View style={[styles.inspectBar, { borderTopColor: theme.border }]}>
            <View style={styles.fill}>
              <Text style={[styles.inspectTitle, { color: theme.textPrimary }]}>
                Page {inspectedPage.page} ·{' '}
                {getSurahMeta(inspectedPage.surah)?.nameSimple ?? 'Mushaf'} · Stability{' '}
                {inspectedPage.stabilityScore}%
              </Text>
              <Text style={[styles.inspectMeta, { color: theme.textMuted }]}>
                {inspectedPage.confirmedCount} errors · {inspectedPage.resolvedCount}{' '}
                self-corrections · {inspectedPage.hesitationCount} hesitations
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
              style={[styles.drillBtn, { backgroundColor: theme.accent }]}
            >
              <Text style={[styles.drillBtnText, { color: theme.onAccent }]}>
                Drill Page
              </Text>
            </Pressable>
          </View>
        )}
      </View>

      <View style={styles.logSection}>
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
          Mistake & Mutashabihat Log {selectedPage ? `(Page ${selectedPage})` : ''}
        </Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {LOG_FILTERS.map((flt) => {
            const active = logFilter === flt.id;
            return (
              <Pressable
                key={flt.id}
                onPress={() => setLogFilter(flt.id)}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active ? theme.accentSoft : theme.surface,
                    borderColor: active ? theme.accent : theme.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.filterLabel,
                    { color: active ? theme.accent : theme.textMuted },
                  ]}
                >
                  {flt.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {logs.length === 0 ? (
          <View
            style={[
              styles.emptyCard,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <Text style={[styles.emptyText, { color: theme.textMuted }]}>
              No matching events recorded yet. Complete a recitation session or double-tap any word on the Mushaf to flag spots for review.
            </Text>
          </View>
        ) : (
          <View style={styles.logList}>
            {logs.map((entry) => {
              const wordLookup = getArabicTextForLocation({
                surah: entry.surah,
                ayah: entry.ayah,
                word: entry.word,
              });
              const accentColor =
                entry.eventType === 'confirmed'
                  ? theme.errorConfirmed
                  : entry.eventType === 'mutashabihat' ||
                      entry.eventType === 'resolved'
                    ? theme.errorResolved
                    : entry.eventType === 'hesitation'
                      ? theme.accentGold
                      : theme.manualMark;
              return (
                <View
                  key={entry.id}
                  style={[
                    styles.logCard,
                    { backgroundColor: theme.surface, borderColor: theme.border },
                  ]}
                >
                  <View style={styles.logTop}>
                    <View style={styles.fill}>
                      <Text style={[styles.logTag, { color: accentColor }]}>
                        {entry.eventType === 'mutashabihat'
                          ? 'Mutashabihat Slip'
                          : entry.eventType === 'hesitation'
                            ? `Hesitation (${((entry.latencyMs ?? 0) / 1000).toFixed(1)}s)`
                            : entry.eventType === 'resolved'
                              ? 'Self-Corrected'
                              : entry.eventType === 'manual_mark'
                                ? 'Manual Bookmark'
                                : entry.errorClass ?? 'Confirmed Mistake'}
                        {entry.occurrences > 1 ? ` · ×${entry.occurrences}` : ''}
                      </Text>
                      <Text style={[styles.logCoord, { color: theme.textMuted }]}>
                        {wordLookup?.surahName ?? `Surah ${entry.surah}`} {entry.ayah}:
                        {entry.word} · Page {entry.pageNumber}
                      </Text>
                    </View>
                    {wordLookup?.arabic ? (
                      <Text
                        style={[
                          styles.arabicWord,
                          {
                            fontFamily: BUNDLED_FONTS.UthmanicHafs,
                            color: theme.textPrimary,
                          },
                        ]}
                      >
                        {wordLookup.arabic}
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.logActions}>
                    {entry.mutashabihatPairId && (
                      <Pressable
                        onPress={() => handleOpenMutashabihatLog(entry)}
                        style={[
                          styles.logBtn,
                          { backgroundColor: theme.hesitationSoft },
                        ]}
                      >
                        <ArrowRightLeft
                          size={13}
                          strokeWidth={1.65}
                          color={theme.errorResolved}
                        />
                        <Text style={[styles.logBtnText, { color: theme.errorResolved }]}>
                          Compare Sibling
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
                      style={[styles.logBtn, { backgroundColor: theme.accentSoft }]}
                    >
                      <ExternalLink size={13} strokeWidth={1.65} color={theme.accent} />
                      <Text style={[styles.logBtnText, { color: theme.accent }]}>
                        Drill This Passage
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void handleClearEntry(entry)}
                      hitSlop={8}
                      style={[styles.logBtn, { backgroundColor: theme.surfaceElevated }]}
                    >
                      <RotateCcw size={13} strokeWidth={1.5} color={theme.textMuted} />
                      <Text style={[styles.logBtnText, { color: theme.textMuted }]}>
                        Clear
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
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 16, gap: 14, maxWidth: 680, alignSelf: 'center', width: '100%' },
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.4 },
  subtitle: { fontSize: 13, marginTop: 2 },
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 11, height: 11, borderRadius: 4, borderWidth: 1 },
  legendLabel: { fontSize: 11, fontWeight: '600' },
  juzStrip: { gap: 8, paddingVertical: 2 },
  juzPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  juzPillText: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  dueMini: { width: 6, height: 6, borderRadius: 3 },
  gridCard: { borderWidth: 1, borderRadius: 18, padding: 14, gap: 12 },
  gridHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 15, fontWeight: '700' },
  clearPageFilter: { fontSize: 12, fontWeight: '600' },
  pageGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  pageTile: {
    width: '18%',
    minWidth: 48,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  pageTileNum: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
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
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
  },
  fill: { flex: 1, gap: 2 },
  inspectTitle: { fontSize: 13, fontWeight: '700' },
  inspectMeta: { fontSize: 11 },
  drillBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  drillBtnText: { fontSize: 12, fontWeight: '700' },
  logSection: { gap: 10 },
  filterRow: { gap: 8 },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterLabel: { fontSize: 12, fontWeight: '600' },
  emptyCard: { borderWidth: 1, borderRadius: 16, padding: 16 },
  emptyText: { fontSize: 12, lineHeight: 18 },
  logList: { gap: 10 },
  logCard: { borderWidth: 1, borderRadius: 16, padding: 13, gap: 10 },
  logTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logTag: { fontSize: 12, fontWeight: '700' },
  logCoord: { fontSize: 11, fontVariant: ['tabular-nums'] },
  arabicWord: { fontSize: 22, lineHeight: 32 },
  logActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  logBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
  },
  logBtnText: { fontSize: 12, fontWeight: '600' },
});
