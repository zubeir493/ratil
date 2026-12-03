import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Circle,
  Flame,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react-native';
import { RatilButton, StatusPill } from '@/components/ui';
import {
  getRatilDatabase,
  type DashboardSummary,
  type HifdhRangeRecord,
} from '@/data/db';
import { getPageMeta, getSurahMeta, TOTAL_MUSHAF_PAGES } from '@/data/mushafRepository';
import { getCardRetrievability, type HifdhTier } from '@/hifdh/fsrsScheduler';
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

const TIER_META: Record<HifdhTier, { title: string; subtitle: string }> = {
  sabaq: { title: 'Sabaq (New)', subtitle: 'Daily new lines & memorization' },
  sabqi: { title: 'Sabqi (Recent)', subtitle: 'Last 7 days consolidation' },
  manzil: { title: 'Manzil (Revision)', subtitle: 'FSRS-scheduled older pages' },
};

function formatDueRelative(dueIso: string): string {
  const diffMs = new Date(dueIso).getTime() - Date.now();
  const diffHours = Math.round(diffMs / 3600000);
  if (diffHours <= 0) return 'Due now';
  if (diffHours < 24) return `In ${diffHours}h`;
  return `In ${Math.round(diffHours / 24)}d`;
}

export function DashboardScreen({
  theme,
  refreshSignal,
  embedded = false,
  onJumpToMushaf,
}: DashboardScreenProps) {
  const t = getRatilTokens(theme);
  const insets = useSafeAreaInsets();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [addingTier, setAddingTier] = useState<HifdhTier | null>(null);
  const [startPageInput, setStartPageInput] = useState('1');
  const [endPageInput, setEndPageInput] = useState('1');
  const [labelInput, setLabelInput] = useState('');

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

  const handleToggleCompleted = useCallback(
    async (range: HifdhRangeRecord) => {
      triggerRatilHaptic('selection');
      const db = await getRatilDatabase();
      await db.toggleHifdhRangeCompletedToday(range.id, !range.completedToday);
      await loadDashboard();
    },
    [loadDashboard]
  );

  const handleDeleteRange = useCallback(
    async (id: string) => {
      const db = await getRatilDatabase();
      await db.deleteHifdhRange(id);
      await loadDashboard();
    },
    [loadDashboard]
  );

  const handleSaveRange = useCallback(async () => {
    if (!addingTier) return;
    const rawStart = Number(startPageInput) || 1;
    const rawEnd = Number(endPageInput) || rawStart;
    const startPage = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, Math.trunc(rawStart)));
    const endPage = Math.max(
      startPage,
      Math.min(TOTAL_MUSHAF_PAGES, Math.trunc(rawEnd))
    );
    const meta = getPageMeta(startPage);
    const surahName = getSurahMeta(meta.surahs[0] ?? 1)?.nameSimple ?? `Surah`;
    const defaultLabel =
      startPage === endPage
        ? `${surahName} · Page ${startPage}`
        : `${surahName} · Pages ${startPage}–${endPage}`;

    const db = await getRatilDatabase();
    await db.upsertHifdhRange({
      tier: addingTier,
      startPage,
      endPage,
      label: labelInput.trim() || defaultLabel,
    });
    setAddingTier(null);
    setLabelInput('');
    await loadDashboard();
  }, [addingTier, endPageInput, labelInput, loadDashboard, startPageInput]);

  if (loading && !summary) {
    return (
      <View
        style={[
          styles.centered,
          { backgroundColor: t.surfaceChrome, paddingTop: insets.top },
        ]}
      >
        <ActivityIndicator color={t.brandPrimary} />
      </View>
    );
  }

  const dueCards = summary?.dueCards ?? [];
  const tiers: { tier: HifdhTier; items: HifdhRangeRecord[] }[] = [
    { tier: 'sabaq', items: summary?.sabaqRanges ?? [] },
    { tier: 'sabqi', items: summary?.sabqiRanges ?? [] },
    { tier: 'manzil', items: summary?.manzilRanges ?? [] },
  ];

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: t.surfaceChrome }]}
      contentContainerStyle={[
        styles.content,
        {
          paddingTop: embedded ? 12 : insets.top + 14,
          paddingBottom: Math.max(24, insets.bottom + 12),
        },
      ]}
    >
      {!embedded && (
        <View style={styles.topRow}>
          <View>
            <Text style={[styles.title, { color: t.mushafInk }]}>
              Hifdh &amp; Muraja&apos;ah
            </Text>
            <Text style={[styles.subtitle, { color: t.textMuted }]}>
              Offline spaced repetition &amp; daily checklist
            </Text>
          </View>
        </View>
      )}

      <View style={styles.metricsGrid}>
        <View
          style={[
            styles.metricCard,
            { backgroundColor: t.mushafPaper, borderColor: t.hairline },
          ]}
        >
          <BookOpen size={16} strokeWidth={1.75} color={t.brandPrimary} />
          <Text style={[styles.metricValue, { color: t.mushafInk }]}>
            {summary?.todayWordsRecited ?? 0}
          </Text>
          <Text style={[styles.metricLabel, { color: t.textMuted }]}>
            Words today
          </Text>
        </View>
        <View
          style={[
            styles.metricCard,
            { backgroundColor: t.mushafPaper, borderColor: t.hairline },
          ]}
        >
          <Flame size={16} strokeWidth={1.75} color={t.brandGold} />
          <Text style={[styles.metricValue, { color: t.mushafInk }]}>
            {summary?.todayTakrarClean ?? 0}
          </Text>
          <Text style={[styles.metricLabel, { color: t.textMuted }]}>
            Clean Takrar
          </Text>
        </View>
        <View
          style={[
            styles.metricCard,
            { backgroundColor: t.mushafPaper, borderColor: t.hairline },
          ]}
        >
          <CalendarClock
            size={16}
            strokeWidth={1.75}
            color={dueCards.length > 0 ? t.hesitation : t.brandPrimary}
          />
          <Text style={[styles.metricValue, { color: t.mushafInk }]}>
            {dueCards.length}
          </Text>
          <Text style={[styles.metricLabel, { color: t.textMuted }]}>
            Pages due
          </Text>
        </View>
      </View>

      {addingTier !== null && (
        <View
          style={[
            styles.addForm,
            { backgroundColor: t.mushafPaper, borderColor: t.brandPrimary },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: t.mushafInk }]}>
            Add {TIER_META[addingTier].title} range
          </Text>
          <View style={styles.formRow}>
            <View style={styles.formCol}>
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>
                Start page
              </Text>
              <TextInput
                keyboardType="number-pad"
                value={startPageInput}
                onChangeText={setStartPageInput}
                placeholder="1"
                placeholderTextColor={t.textMuted}
                style={[
                  styles.input,
                  {
                    color: t.mushafInk,
                    backgroundColor: t.surfaceChrome,
                    borderColor: t.borderStrong,
                  },
                ]}
              />
            </View>
            <View style={styles.formCol}>
              <Text style={[styles.fieldLabel, { color: t.textMuted }]}>
                End page
              </Text>
              <TextInput
                keyboardType="number-pad"
                value={endPageInput}
                onChangeText={setEndPageInput}
                placeholder="1"
                placeholderTextColor={t.textMuted}
                style={[
                  styles.input,
                  {
                    color: t.mushafInk,
                    backgroundColor: t.surfaceChrome,
                    borderColor: t.borderStrong,
                  },
                ]}
              />
            </View>
          </View>
          <TextInput
            value={labelInput}
            onChangeText={setLabelInput}
            placeholder="Optional label (auto-filled from page)"
            placeholderTextColor={t.textMuted}
            style={[
              styles.input,
              {
                color: t.mushafInk,
                backgroundColor: t.surfaceChrome,
                borderColor: t.borderStrong,
              },
            ]}
          />
          <View style={styles.formActions}>
            <View style={styles.fillBtn}>
              <RatilButton
                label="Cancel"
                theme={theme}
                variant="outline"
                onPress={() => setAddingTier(null)}
                fullWidth
              />
            </View>
            <View style={styles.fillBtn}>
              <RatilButton
                label="Save Range"
                theme={theme}
                variant="primary"
                onPress={() => void handleSaveRange()}
                fullWidth
              />
            </View>
          </View>
        </View>
      )}

      {tiers.map(({ tier, items }) => {
        const isSabaq = tier === 'sabaq';
        return (
          <View
            key={tier}
            style={[
              styles.sectionCard,
              {
                backgroundColor: isSabaq ? t.goldTintBg : t.surfaceChrome,
                borderColor: isSabaq ? t.goldTintBorder : t.hairline,
              },
            ]}
          >
            <View style={styles.sectionHead}>
              <View style={styles.fill}>
                <Text style={[styles.sectionTitle, { color: t.mushafInk }]}>
                  {TIER_META[tier].title}
                </Text>
                <Text style={[styles.sectionSub, { color: t.textMuted }]}>
                  {TIER_META[tier].subtitle}
                </Text>
              </View>
              <Pressable
                onPress={() => setAddingTier(tier)}
                style={[
                  styles.addPill,
                  { backgroundColor: t.roseVeil, borderColor: t.roseVeilBorder },
                ]}
              >
                <Plus size={14} strokeWidth={2} color={t.accentText} />
                <Text style={[styles.addPillText, { color: t.accentText }]}>Add</Text>
              </Pressable>
            </View>

            {items.length === 0 ? (
              <Text style={[styles.emptyText, { color: t.textMuted }]}>
                No {tier} portion set yet. Tap + Add to assign pages.
              </Text>
            ) : (
              <View style={styles.rangeList}>
                {items.map((item) => (
                  <View
                    key={item.id}
                    style={[styles.rangeRow, { borderTopColor: t.hairline }]}
                  >
                    <Pressable
                      hitSlop={8}
                      onPress={() => void handleToggleCompleted(item)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: item.completedToday }}
                    >
                      {item.completedToday ? (
                        <CheckCircle2 size={21} strokeWidth={1.8} color={t.correct} />
                      ) : (
                        <Circle size={21} strokeWidth={1.6} color={t.textMuted} />
                      )}
                    </Pressable>
                    <View style={styles.fill}>
                      <Text
                        style={[
                          styles.rangeLabel,
                          {
                            color: item.completedToday ? t.textMuted : t.mushafInk,
                            textDecorationLine: item.completedToday ? 'line-through' : 'none',
                          },
                        ]}
                      >
                        {item.label}
                      </Text>
                      <Text style={[styles.rangeMeta, { color: t.textMuted }]}>
                        Pages {item.startPage}–{item.endPage}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() =>
                        onJumpToMushaf({
                          page: item.startPage,
                          mode: tier === 'sabaq' ? 'takrar' : 'memorize',
                          blindMode: tier !== 'sabaq',
                        })
                      }
                      style={[
                        styles.drillBtn,
                        { backgroundColor: t.roseVeil, borderColor: t.roseVeilBorder },
                      ]}
                    >
                      <Text style={[styles.drillText, { color: t.accentText }]}>
                        {tier === 'sabaq' ? 'Takrar' : 'Drill'}
                      </Text>
                    </Pressable>
                    <Pressable
                      hitSlop={8}
                      onPress={() => void handleDeleteRange(item.id)}
                    >
                      <Trash2 size={15} strokeWidth={1.6} color={t.textMuted} />
                    </Pressable>
                  </View>
                ))}
              </View>
            )}
          </View>
        );
      })}

      <View
        style={[
          styles.sectionCard,
          { backgroundColor: t.surfaceChrome, borderColor: t.hairline },
        ]}
      >
        <View style={styles.sectionHead}>
          <View style={styles.fill}>
            <Text style={[styles.sectionTitle, { color: t.mushafInk }]}>
              FSRS Revision Queue
            </Text>
            <Text style={[styles.sectionSub, { color: t.textMuted }]}>
              {dueCards.length > 0
                ? `${dueCards.length} memorized page${dueCards.length === 1 ? '' : 's'} due today`
                : `${summary?.totalCards ?? 0} tracked cards · All caught up`}
            </Text>
          </View>
          {dueCards.length === 0 && (
            <StatusPill label="On Track" theme={theme} variant="sage" />
          )}
        </View>

        {dueCards.length === 0 ? (
          <Text style={[styles.emptyText, { color: t.textMuted }]}>
            Recite a page in Memorize or Follow mode, or assign Sabqi/Manzil pages above to build your FSRS queue.
          </Text>
        ) : (
          <View style={styles.rangeList}>
            {dueCards.slice(0, 12).map((card) => {
              const surahName = card.surah
                ? getSurahMeta(card.surah)?.nameSimple
                : getSurahMeta(getPageMeta(card.pageNumber).surahs[0] ?? 1)?.nameSimple;
              const retPct = Math.round(getCardRetrievability(card) * 100);
              return (
                <View
                  key={card.cardKey}
                  style={[styles.rangeRow, { borderTopColor: t.hairline }]}
                >
                  <View style={styles.fill}>
                    <Text style={[styles.rangeLabel, { color: t.mushafInk }]}>
                      Page {card.pageNumber} · {surahName ?? 'Mushaf'}
                    </Text>
                    <Text style={[styles.rangeMeta, { color: t.textMuted }]}>
                      {formatDueRelative(card.dueAt)} · Stability {card.stability.toFixed(1)}d ·{' '}
                      {retPct}% recall{card.lastGrade ? ` · Last: ${card.lastGrade}` : ''}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() =>
                      onJumpToMushaf({
                        page: card.pageNumber,
                        mode: 'memorize',
                        blindMode: true,
                      })
                    }
                    style={[styles.drillBtn, { backgroundColor: t.brandPrimary, borderColor: t.brandPrimary }]}
                  >
                    <Text style={[styles.drillText, { color: t.onBrand }]}>
                      Review
                    </Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
        )}
      </View>

      <View
        style={[
          styles.sectionCard,
          { backgroundColor: t.mushafPaper, borderColor: t.goldTintBorder },
        ]}
      >
        <View style={styles.sectionHead}>
          <Sparkles size={18} strokeWidth={1.75} color={t.brandGold} />
          <View style={styles.fill}>
            <Text style={[styles.sectionTitle, { color: t.mushafInk }]}>
              Oral Exam (Ikhtibar) &amp; Page-Bridge Sprints
            </Text>
            <Text style={[styles.sectionSub, { color: t.textMuted }]}>
              Weighted ayah jumps and Juz page transitions arrive in Phase 4.
            </Text>
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 16, gap: 14, maxWidth: 680, alignSelf: 'center', width: '100%' },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: FONT_FAMILIES.displayMedium, fontSize: 25, lineHeight: 29, letterSpacing: -0.4 },
  subtitle: { fontFamily: FONT_FAMILIES.uiRegular, fontSize: 13, marginTop: 2 },
  metricsGrid: { flexDirection: 'row', gap: 10 },
  metricCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: RADII.tile,
    padding: 12,
    gap: 4,
  },
  metricValue: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 20,
    fontVariant: ['tabular-nums'],
  },
  metricLabel: { fontFamily: FONT_FAMILIES.uiSemiBold, fontSize: 11 },
  sectionCard: {
    borderWidth: 1,
    borderRadius: RADII.card,
    padding: 14,
    gap: 10,
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fill: { flex: 1, gap: 2 },
  sectionTitle: { fontFamily: FONT_FAMILIES.uiSemiBold, fontSize: 15 },
  sectionSub: { fontFamily: FONT_FAMILIES.uiRegular, fontSize: 12 },
  addPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  addPillText: { fontFamily: FONT_FAMILIES.uiSemiBold, fontSize: 12 },
  emptyText: { fontFamily: FONT_FAMILIES.uiRegular, fontSize: 12, lineHeight: 17 },
  rangeList: { gap: 2 },
  rangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 10,
    marginTop: 6,
    borderTopWidth: 1,
  },
  rangeLabel: { fontFamily: FONT_FAMILIES.uiSemiBold, fontSize: 13 },
  rangeMeta: {
    fontFamily: FONT_FAMILIES.monoRegular,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  drillBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  drillText: { fontFamily: FONT_FAMILIES.uiSemiBold, fontSize: 12 },
  addForm: {
    borderWidth: 1,
    borderRadius: RADII.card,
    padding: 14,
    gap: 10,
  },
  formRow: { flexDirection: 'row', gap: 10 },
  formCol: { flex: 1, gap: 4 },
  fieldLabel: { fontFamily: FONT_FAMILIES.uiSemiBold, fontSize: 11 },
  input: {
    borderWidth: 1,
    borderRadius: RADII.segmented,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 13,
  },
  formActions: { flexDirection: 'row', gap: 10 },
  fillBtn: { flex: 1 },
});
