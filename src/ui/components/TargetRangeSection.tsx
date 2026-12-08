import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Minus, Plus } from 'lucide-react-native';
import { SegmentedControl } from '@/components/ui';
import {
  getMushafPage,
  getPageAyahRanges,
  getPageForAyah,
  getSurahMeta,
} from '@/data/mushafRepository';
import type {
  AyahRangeSelection,
  ReciteTargetScope,
  ResolvedReciteTarget,
} from '@/hifdh/reciteTarget';
import { useI18n } from '@/i18n/useI18n';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';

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
  const tok = getRatilTokens(theme);
  const { dirStyle, textAlign, t, formatSurahName } = useI18n();

  const scopeOptions = [
    { id: 'ayah-range' as const, label: t('targetRange.ayahRange') },
    { id: 'page' as const, label: t('targetRange.fullPage') },
    { id: 'surah' as const, label: t('targetRange.fullSurah') },
  ];

  const rangeSurahMeta = getSurahMeta(ayahRange.surah);
  const rangeSurahMax = rangeSurahMeta?.versesCount ?? 286;
  const rangeSurahEndPage = rangeSurahMeta?.endPage ?? 604;
  const fromPage = getPageForAyah(ayahRange.surah, ayahRange.fromAyah);
  const restOfPageTo = Math.min(
    rangeSurahMax,
    getPageAyahRanges(getMushafPage(fromPage)).find((r) => r.surah === ayahRange.surah)
      ?.toAyah ?? ayahRange.toAyah
  );
  const twoPagesTo =
    fromPage < rangeSurahEndPage
      ? Math.min(
          rangeSurahMax,
          getPageAyahRanges(getMushafPage(Math.min(rangeSurahEndPage, fromPage + 1))).find(
            (r) => r.surah === ayahRange.surah
          )?.toAyah ?? restOfPageTo
        )
      : restOfPageTo;

  const quickSpans: { key: string; label: string; toAyah: number }[] = [
    {
      key: '3',
      label: t('targetRange.threeAyahs'),
      toAyah: Math.min(rangeSurahMax, ayahRange.fromAyah + 2),
    },
  ];
  if (rangeSurahMax - ayahRange.fromAyah + 1 >= 5) {
    quickSpans.push({
      key: '5',
      label: t('targetRange.fiveAyahs'),
      toAyah: Math.min(rangeSurahMax, ayahRange.fromAyah + 4),
    });
  }
  if (rangeSurahMax - ayahRange.fromAyah + 1 >= 10) {
    quickSpans.push({
      key: '10',
      label: t('targetRange.tenAyahs'),
      toAyah: Math.min(rangeSurahMax, ayahRange.fromAyah + 9),
    });
  }
  if (restOfPageTo > ayahRange.fromAyah) {
    quickSpans.push({
      key: 'page-end',
      label: t('targetRange.endOfPage'),
      toAyah: restOfPageTo,
    });
  }
  if (twoPagesTo > restOfPageTo) {
    quickSpans.push({
      key: 'two-pages',
      label: t('targetRange.twoPages'),
      toAyah: twoPagesTo,
    });
  }
  if (rangeSurahMax > restOfPageTo) {
    quickSpans.push({
      key: 'surah-end',
      label: t('targetRange.surahEnd'),
      toAyah: rangeSurahMax,
    });
  }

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

  const unitLabel = target.totalAyahs === 1 ? t('common.ayahSingular') : t('common.ayahPlural');
  const localizedTargetDesc = (() => {
    const primary = target.primaryPassage;
    const surahTitle = formatSurahName(primary.surah);
    const refSpan =
      primary.fromAyah === primary.toAyah
        ? `${primary.surah}:${primary.fromAyah}`
        : `${primary.surah}:${primary.fromAyah}–${primary.toAyah}`;

    if (target.scope === 'ayah-range') {
      return `${surahTitle} ${refSpan} · ${target.totalAyahs} ${unitLabel}`;
    }
    if (target.scope === 'surah') {
      const pageSpan =
        target.startPage === target.endPage
          ? t('common.pageNum', { page: target.startPage })
          : t('common.pagesRange', { from: target.startPage, to: target.endPage });
      return t('targetRange.surahDesc', {
        surah: surahTitle,
        count: target.totalAyahs,
        pages: pageSpan,
      });
    }
    if (target.segments.length <= 1) {
      return t('targetRange.pageSurahDesc', {
        page: target.startPage,
        surah: surahTitle,
        range: refSpan,
        count: target.totalAyahs,
        unit: unitLabel,
      });
    }
    const first = target.segments[0]!;
    const last = target.segments[target.segments.length - 1]!;
    return t('targetRange.pageMultiSurahDesc', {
      page: target.startPage,
      from: first.surah,
      to: last.surah,
      count: target.totalAyahs,
      unit: unitLabel,
    });
  })();

  return (
    <View style={[styles.section, dirStyle]}>
      <SegmentedControl
        options={scopeOptions}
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
                    backgroundColor: selected ? tok.roseVeil : tok.surfaceChrome,
                    borderColor: selected ? tok.brandPrimary : tok.hairline,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.miniChipText,
                    { color: selected ? tok.accentText : tok.mushafInk },
                  ]}
                >
                  {sId}. {formatSurahName(sId)}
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
            { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
          ]}
        >
          <View style={styles.rangeRow}>
            <View style={styles.rangeGroup}>
              <Text style={[styles.rangeLabel, { color: tok.textMuted }]}>
                {t('targetRange.from')}
              </Text>
              <Pressable
                accessibilityLabel={t('targetRange.from')}
                disabled={disabled}
                onPress={() => nudgeFromAyah(-1)}
                style={[styles.nudgeBtn, { borderColor: tok.borderStrong }]}
              >
                <Minus size={13} strokeWidth={1.75} color={tok.brandPrimary} />
              </Pressable>
              <Text style={[styles.rangeNum, { color: tok.mushafInk }]}>
                {ayahRange.fromAyah}
              </Text>
              <Pressable
                accessibilityLabel={t('targetRange.from')}
                disabled={disabled}
                onPress={() => nudgeFromAyah(1)}
                style={[styles.nudgeBtn, { borderColor: tok.borderStrong }]}
              >
                <Plus size={13} strokeWidth={1.75} color={tok.brandPrimary} />
              </Pressable>
            </View>

            <View style={styles.rangeGroup}>
              <Text style={[styles.rangeLabel, { color: tok.textMuted }]}>
                {t('targetRange.to')}
              </Text>
              <Pressable
                accessibilityLabel={t('targetRange.to')}
                disabled={disabled}
                onPress={() => nudgeToAyah(-1)}
                style={[styles.nudgeBtn, { borderColor: tok.borderStrong }]}
              >
                <Minus size={13} strokeWidth={1.75} color={tok.brandPrimary} />
              </Pressable>
              <Text style={[styles.rangeNum, { color: tok.mushafInk }]}>
                {ayahRange.toAyah}
              </Text>
              <Pressable
                accessibilityLabel={t('targetRange.to')}
                disabled={disabled}
                onPress={() => nudgeToAyah(1)}
                style={[styles.nudgeBtn, { borderColor: tok.borderStrong }]}
              >
                <Plus size={13} strokeWidth={1.75} color={tok.brandPrimary} />
              </Pressable>
            </View>
          </View>

          <View style={styles.chipRow}>
            {quickSpans.map((preset) => {
              const selected = ayahRange.toAyah === preset.toAyah;
              return (
                <Pressable
                  key={preset.key}
                  disabled={disabled}
                  accessibilityRole="button"
                  accessibilityLabel={preset.label}
                  onPress={() =>
                    onChangeAyahRange({
                      surah: ayahRange.surah,
                      fromAyah: ayahRange.fromAyah,
                      toAyah: preset.toAyah,
                    })
                  }
                  style={({ pressed }) => [
                    styles.miniChip,
                    {
                      backgroundColor: selected ? tok.roseVeil : tok.surfaceChrome,
                      borderColor: selected ? tok.brandPrimary : tok.hairline,
                    },
                    pressed && { opacity: 0.8 },
                  ]}
                >
                  <Text
                    style={[
                      styles.miniChipText,
                      { color: selected ? tok.accentText : tok.textMuted },
                    ]}
                  >
                    {preset.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      <View
        style={[
          styles.targetSummaryBox,
          { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
        ]}
      >
        <Text style={[styles.targetSummary, { color: tok.accentText, textAlign }]}>
          {t('targetRange.targetPrefix', { desc: localizedTargetDesc })}
        </Text>
      </View>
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
    marginEnd: 2,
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
  targetSummaryBox: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  targetSummary: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
    lineHeight: 18,
  },
});
