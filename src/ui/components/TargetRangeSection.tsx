import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Minus, Plus } from 'lucide-react-native';
import { SegmentedControl } from '@/components/ui';
import { getSurahMeta } from '@/data/mushafRepository';
import type {
  AyahRangeSelection,
  ReciteTargetScope,
  ResolvedReciteTarget,
} from '@/hifdh/reciteTarget';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';

const SCOPE_OPTIONS = [
  { id: 'ayah-range' as const, label: 'Ayah Range' },
  { id: 'page' as const, label: 'Full Page' },
  { id: 'surah' as const, label: 'Full Surah' },
];

export interface TargetRangeSectionProps {
  theme: ThemePalette;
  scope: ReciteTargetScope;
  ayahRange: AyahRangeSelection;
  targetSurahId: number;
  pageSurahs: readonly number[];
  target: ResolvedReciteTarget;
  disabled?: boolean;
  onChangeScope: (scope: ReciteTargetScope) => void;
  onChangeAyahRange: (range: AyahRangeSelection) => void;
  onChangeTargetSurah: (surahId: number) => void;
}

export function TargetRangeSection({
  theme,
  scope,
  ayahRange,
  targetSurahId,
  pageSurahs,
  target,
  disabled = false,
  onChangeScope,
  onChangeAyahRange,
  onChangeTargetSurah,
}: TargetRangeSectionProps) {
  const t = getRatilTokens(theme);
  const rangeSurahMax = getSurahMeta(ayahRange.surah)?.versesCount ?? 286;

  const nudgeFromAyah = (delta: number) => {
    const nextFrom = Math.max(1, Math.min(rangeSurahMax, ayahRange.fromAyah + delta));
    const nextTo = Math.max(nextFrom, ayahRange.toAyah);
    onChangeAyahRange({ surah: ayahRange.surah, fromAyah: nextFrom, toAyah: nextTo });
  };

  const nudgeToAyah = (delta: number) => {
    const nextTo = Math.max(1, Math.min(rangeSurahMax, ayahRange.toAyah + delta));
    const nextFrom = Math.min(ayahRange.fromAyah, nextTo);
    onChangeAyahRange({ surah: ayahRange.surah, fromAyah: nextFrom, toAyah: nextTo });
  };

  const selectRangeSurah = (surahId: number) => {
    const meta = getSurahMeta(surahId);
    const maxA = meta?.versesCount ?? 1;
    onChangeAyahRange({
      surah: surahId,
      fromAyah: 1,
      toAyah: Math.min(maxA, 3),
    });
  };

  return (
    <View style={styles.section}>
      <SegmentedControl
        options={SCOPE_OPTIONS}
        selectedId={scope}
        theme={theme}
        disabled={disabled}
        onSelect={onChangeScope}
      />

      {pageSurahs.length > 1 && (scope === 'ayah-range' || scope === 'surah') && (
        <View style={styles.chipRow}>
          {pageSurahs.map((sId) => {
            const activeId = scope === 'ayah-range' ? ayahRange.surah : targetSurahId;
            const selected = activeId === sId;
            const sName = getSurahMeta(sId)?.nameSimple ?? `Surah ${sId}`;
            return (
              <Pressable
                key={sId}
                disabled={disabled}
                onPress={() =>
                  scope === 'ayah-range' ? selectRangeSurah(sId) : onChangeTargetSurah(sId)
                }
                style={[
                  styles.miniChip,
                  {
                    backgroundColor: selected ? t.roseVeil : t.surfaceChrome,
                    borderColor: selected ? t.brandPrimary : t.hairline,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.miniChipText,
                    { color: selected ? t.accentText : t.mushafInk },
                  ]}
                >
                  {sId}. {sName}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {scope === 'ayah-range' && (
        <View
          style={[
            styles.rangeCard,
            { backgroundColor: t.mushafPaper, borderColor: t.hairline },
          ]}
        >
          <View style={styles.rangeRow}>
            <View style={styles.rangeGroup}>
              <Text style={[styles.rangeLabel, { color: t.textMuted }]}>From</Text>
              <Pressable
                accessibilityLabel="Decrease start ayah"
                disabled={disabled}
                onPress={() => nudgeFromAyah(-1)}
                style={[styles.nudgeBtn, { borderColor: t.borderStrong }]}
              >
                <Minus size={13} strokeWidth={1.75} color={t.brandPrimary} />
              </Pressable>
              <Text style={[styles.rangeNum, { color: t.mushafInk }]}>
                {ayahRange.fromAyah}
              </Text>
              <Pressable
                accessibilityLabel="Increase start ayah"
                disabled={disabled}
                onPress={() => nudgeFromAyah(1)}
                style={[styles.nudgeBtn, { borderColor: t.borderStrong }]}
              >
                <Plus size={13} strokeWidth={1.75} color={t.brandPrimary} />
              </Pressable>
            </View>

            <View style={styles.rangeGroup}>
              <Text style={[styles.rangeLabel, { color: t.textMuted }]}>To</Text>
              <Pressable
                accessibilityLabel="Decrease end ayah"
                disabled={disabled}
                onPress={() => nudgeToAyah(-1)}
                style={[styles.nudgeBtn, { borderColor: t.borderStrong }]}
              >
                <Minus size={13} strokeWidth={1.75} color={t.brandPrimary} />
              </Pressable>
              <Text style={[styles.rangeNum, { color: t.mushafInk }]}>
                {ayahRange.toAyah}
              </Text>
              <Pressable
                accessibilityLabel="Increase end ayah"
                disabled={disabled}
                onPress={() => nudgeToAyah(1)}
                style={[styles.nudgeBtn, { borderColor: t.borderStrong }]}
              >
                <Plus size={13} strokeWidth={1.75} color={t.brandPrimary} />
              </Pressable>
            </View>
          </View>
        </View>
      )}

      <Text style={[styles.targetSummary, { color: t.accentText }]}>
        Target: {target.description}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 12,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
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
  rangeCard: {
    borderWidth: 1,
    borderRadius: RADII.card,
    padding: 14,
    gap: 10,
  },
  rangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  rangeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rangeLabel: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 12,
    marginRight: 2,
  },
  rangeNum: {
    minWidth: 28,
    textAlign: 'center',
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  nudgeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  targetSummary: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
  },
});
