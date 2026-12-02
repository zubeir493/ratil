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
import {
  getRatilDatabase,
  type DashboardSummary,
  type HifdhRangeRecord,
} from '@/data/db';
import { getPageMeta, getSurahMeta, TOTAL_MUSHAF_PAGES } from '@/data/mushafRepository';
import { getCardRetrievability, type HifdhTier } from '@/hifdh/fsrsScheduler';
import type { RecitationMode } from '@/ui/components/OverlayBarTypes';
import type { ThemePalette } from '@/ui/theme';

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
          { backgroundColor: theme.background, paddingTop: insets.top },
        ]}
      >
        <ActivityIndicator color={theme.accent} />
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
        <View style={styles.topRow}>
          <View>
            <Text style={[styles.title, { color: theme.textPrimary }]}>
              Hifdh & Muraja&apos;ah
            </Text>
            <Text style={[styles.subtitle, { color: theme.textMuted }]}>
              Offline spaced repetition & daily checklist
            </Text>
          </View>
        </View>
      )}

      <View style={styles.metricsGrid}>
        <View
          style={[
            styles.metricCard,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <BookOpen size={16} strokeWidth={1.65} color={theme.accent} />
          <Text style={[styles.metricValue, { color: theme.textPrimary }]}>
            {summary?.todayWordsRecited ?? 0}
          </Text>
          <Text style={[styles.metricLabel, { color: theme.textMuted }]}>
            Words today
          </Text>
        </View>
        <View
          style={[
            styles.metricCard,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <Flame size={16} strokeWidth={1.65} color={theme.accentGold} />
          <Text style={[styles.metricValue, { color: theme.textPrimary }]}>
            {summary?.todayTakrarClean ?? 0}
          </Text>
          <Text style={[styles.metricLabel, { color: theme.textMuted }]}>
            Clean Takrar
          </Text>
        </View>
        <View
          style={[
            styles.metricCard,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <CalendarClock
            size={16}
            strokeWidth={1.65}
            color={dueCards.length > 0 ? theme.errorResolved : theme.accent}
          />
          <Text style={[styles.metricValue, { color: theme.textPrimary }]}>
            {dueCards.length}
          </Text>
          <Text style={[styles.metricLabel, { color: theme.textMuted }]}>
            Pages due
          </Text>
        </View>
      </View>

      {addingTier !== null && (
        <View
          style={[
            styles.addForm,
            { backgroundColor: theme.surface, borderColor: theme.accent },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
            Add {TIER_META[addingTier].title} range
          </Text>
          <View style={styles.formRow}>
            <View style={styles.formCol}>
              <Text style={[styles.fieldLabel, { color: theme.textMuted }]}>
                Start page
              </Text>
              <TextInput
                keyboardType="number-pad"
                value={startPageInput}
                onChangeText={setStartPageInput}
                placeholder="1"
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.input,
                  {
                    color: theme.textPrimary,
                    backgroundColor: theme.background,
                    borderColor: theme.border,
                  },
                ]}
              />
            </View>
            <View style={styles.formCol}>
              <Text style={[styles.fieldLabel, { color: theme.textMuted }]}>
                End page
              </Text>
              <TextInput
                keyboardType="number-pad"
                value={endPageInput}
                onChangeText={setEndPageInput}
                placeholder="1"
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.input,
                  {
                    color: theme.textPrimary,
                    backgroundColor: theme.background,
                    borderColor: theme.border,
                  },
                ]}
              />
            </View>
          </View>
          <TextInput
            value={labelInput}
            onChangeText={setLabelInput}
            placeholder="Optional label (auto-filled from page)"
            placeholderTextColor={theme.textMuted}
            style={[
              styles.input,
              {
                color: theme.textPrimary,
                backgroundColor: theme.background,
                borderColor: theme.border,
              },
            ]}
          />
          <View style={styles.formActions}>
            <Pressable
              onPress={() => setAddingTier(null)}
              style={[styles.secondaryBtn, { borderColor: theme.border }]}
            >
              <Text style={[styles.btnText, { color: theme.textMuted }]}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={() => void handleSaveRange()}
              style={[styles.primaryBtn, { backgroundColor: theme.accent }]}
            >
              <Text style={[styles.btnText, { color: theme.onAccent }]}>Save range</Text>
            </Pressable>
          </View>
        </View>
      )}

      {tiers.map(({ tier, items }) => (
        <View
          key={tier}
          style={[
            styles.sectionCard,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <View style={styles.sectionHead}>
            <View style={styles.fill}>
              <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
                {TIER_META[tier].title}
              </Text>
              <Text style={[styles.sectionSub, { color: theme.textMuted }]}>
                {TIER_META[tier].subtitle}
              </Text>
            </View>
            <Pressable
              onPress={() => setAddingTier(tier)}
              style={[styles.addPill, { backgroundColor: theme.accentSoft }]}
            >
              <Plus size={14} strokeWidth={2} color={theme.accent} />
              <Text style={[styles.addPillText, { color: theme.accent }]}>Add</Text>
            </Pressable>
          </View>

          {items.length === 0 ? (
            <Text style={[styles.emptyText, { color: theme.textMuted }]}>
              No {tier} portion set yet. Tap + Add to assign pages.
            </Text>
          ) : (
            <View style={styles.rangeList}>
              {items.map((item) => (
                <View
                  key={item.id}
                  style={[styles.rangeRow, { borderTopColor: theme.border }]}
                >
                  <Pressable
                    hitSlop={8}
                    onPress={() => void handleToggleCompleted(item)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: item.completedToday }}
                  >
                    {item.completedToday ? (
                      <CheckCircle2 size={21} strokeWidth={1.8} color={theme.accent} />
                    ) : (
                      <Circle size={21} strokeWidth={1.6} color={theme.textMuted} />
                    )}
                  </Pressable>
                  <View style={styles.fill}>
                    <Text
                      style={[
                        styles.rangeLabel,
                        {
                          color: item.completedToday ? theme.textMuted : theme.textPrimary,
                          textDecorationLine: item.completedToday ? 'line-through' : 'none',
                        },
                      ]}
                    >
                      {item.label}
                    </Text>
                    <Text style={[styles.rangeMeta, { color: theme.textMuted }]}>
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
                    style={[styles.drillBtn, { backgroundColor: theme.accentSoft }]}
                  >
                    <Text style={[styles.drillText, { color: theme.accent }]}>
                      {tier === 'sabaq' ? 'Takrar' : 'Drill'}
                    </Text>
                  </Pressable>
                  <Pressable
                    hitSlop={8}
                    onPress={() => void handleDeleteRange(item.id)}
                  >
                    <Trash2 size={15} strokeWidth={1.5} color={theme.textMuted} />
                  </Pressable>
                </View>
              ))}
            </View>
          )}
        </View>
      ))}

      <View
        style={[
          styles.sectionCard,
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}
      >
        <View style={styles.sectionHead}>
          <View style={styles.fill}>
            <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
              FSRS Revision Queue
            </Text>
            <Text style={[styles.sectionSub, { color: theme.textMuted }]}>
              {dueCards.length > 0
                ? `${dueCards.length} memorized page${dueCards.length === 1 ? '' : 's'} due today`
                : `${summary?.totalCards ?? 0} tracked cards · All caught up`}
            </Text>
          </View>
        </View>

        {dueCards.length === 0 ? (
          <Text style={[styles.emptyText, { color: theme.textMuted }]}>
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
                  style={[styles.rangeRow, { borderTopColor: theme.border }]}
                >
                  <View style={styles.fill}>
                    <Text style={[styles.rangeLabel, { color: theme.textPrimary }]}>
                      Page {card.pageNumber} · {surahName ?? 'Mushaf'}
                    </Text>
                    <Text style={[styles.rangeMeta, { color: theme.textMuted }]}>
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
                    style={[styles.drillBtn, { backgroundColor: theme.accent }]}
                  >
                    <Text style={[styles.drillText, { color: theme.onAccent }]}>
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
          { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
        ]}
      >
        <View style={styles.sectionHead}>
          <Sparkles size={18} strokeWidth={1.6} color={theme.accentGold} />
          <View style={styles.fill}>
            <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
              Oral Exam (Ikhtibar) & Page-Bridge Sprints
            </Text>
            <Text style={[styles.sectionSub, { color: theme.textMuted }]}>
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
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.4 },
  subtitle: { fontSize: 13, marginTop: 2 },
  metricsGrid: { flexDirection: 'row', gap: 10 },
  metricCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    gap: 4,
  },
  metricValue: { fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
  metricLabel: { fontSize: 11, fontWeight: '600' },
  sectionCard: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 14,
    gap: 10,
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fill: { flex: 1, gap: 2 },
  sectionTitle: { fontSize: 15, fontWeight: '700' },
  sectionSub: { fontSize: 12 },
  addPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  addPillText: { fontSize: 12, fontWeight: '700' },
  emptyText: { fontSize: 12, lineHeight: 17 },
  rangeList: { gap: 2 },
  rangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 10,
    marginTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  rangeLabel: { fontSize: 13, fontWeight: '600' },
  rangeMeta: { fontSize: 11, fontVariant: ['tabular-nums'] },
  drillBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10 },
  drillText: { fontSize: 12, fontWeight: '700' },
  addForm: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 14,
    gap: 10,
  },
  formRow: { flexDirection: 'row', gap: 10 },
  formCol: { flex: 1, gap: 4 },
  fieldLabel: { fontSize: 11, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
  },
  formActions: { flexDirection: 'row', gap: 10 },
  secondaryBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  primaryBtn: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  btnText: { fontSize: 13, fontWeight: '700' },
});
