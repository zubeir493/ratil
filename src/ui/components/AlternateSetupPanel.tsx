import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Check, ChevronDown, Minus, Plus } from 'lucide-react-native';
import type { QariProfile } from '@/audio/qariAudio';
import {
  PLAYBACK_SPEED_OPTIONS,
  formatSpeedLabel,
  type PlaybackSpeedOption,
} from '@/audio/qariPlaybackEngine';
import { RatilSwitch, SegmentedControl } from '@/components/ui';
import {
  clampCustomAyahTurnUnit,
  getAlternateQariCatalog,
  MAX_ALTERNATE_AYAH_UNIT,
  MIN_ALTERNATE_AYAH_UNIT,
  type AlternateStarter,
  type AlternateTurn,
  type AlternateTurnUnit,
} from '@/hifdh/alternateEngine';
import type {
  AyahRangeSelection,
  ReciteTargetScope,
  ResolvedReciteTarget,
} from '@/hifdh/reciteTarget';
import { useI18n } from '@/i18n/useI18n';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';
import { TargetRangeSection } from './TargetRangeSection';

export interface AlternateSetupPanelProps {
  theme: ThemePalette;
  scope: ReciteTargetScope;
  ayahRange: AyahRangeSelection;
  targetSurahId: number;
  pageSurahs: readonly number[];
  target: ResolvedReciteTarget;
  allowPageUnit: boolean;
  turnUnit: AlternateTurnUnit;
  starter: AlternateStarter;
  loopPassage: boolean;
  blindMode: boolean;
  previewTurns: readonly AlternateTurn[];
  effectiveQari: QariProfile;
  requestedQari?: QariProfile;
  fellBackFromUnsupportedQari: boolean;
  playbackSpeed: PlaybackSpeedOption;
  disabled?: boolean;
  onChangeScope: (scope: ReciteTargetScope) => void;
  onChangeAyahRange: (range: AyahRangeSelection) => void;
  onChangeTargetSurah: (surahId: number) => void;
  onChangeTurnUnit: (unit: AlternateTurnUnit) => void;
  onChangeStarter: (starter: AlternateStarter) => void;
  onToggleLoopPassage: () => void;
  onToggleBlindMode: () => void;
  onSelectQari: (id: string) => void;
  onChangeSpeed: (speed: PlaybackSpeedOption) => void;
}

const SPEED_SEGMENTS = PLAYBACK_SPEED_OPTIONS.map((s) => ({
  id: String(s),
  label: formatSpeedLabel(s),
}));

export function AlternateSetupPanel({
  theme,
  scope,
  ayahRange,
  targetSurahId,
  pageSurahs,
  target,
  allowPageUnit,
  turnUnit,
  starter,
  loopPassage,
  blindMode,
  previewTurns,
  effectiveQari,
  fellBackFromUnsupportedQari,
  playbackSpeed,
  disabled = false,
  onChangeScope,
  onChangeAyahRange,
  onChangeTargetSurah,
  onChangeTurnUnit,
  onChangeStarter,
  onToggleLoopPassage,
  onToggleBlindMode,
  onSelectQari,
  onChangeSpeed,
}: AlternateSetupPanelProps) {
  const tok = getRatilTokens(theme);
  const { language, dirStyle, textAlign, t } = useI18n();
  const [pickerOpen, setPickerOpen] = useState(false);

  const qariCatalog = useMemo(() => getAlternateQariCatalog(), []);
  const effectiveQariName =
    language === 'ar' ? effectiveQari.nameAr : effectiveQari.shortName;

  const starterOptions = useMemo(
    () =>
      [
        { id: 'qari', label: t('alternateSetup.qariFirst') },
        { id: 'user', label: t('alternateSetup.youFirst') },
      ] as const,
    [t]
  );

  const turnUnitOptions = useMemo(() => {
    const base: { id: string; unit: AlternateTurnUnit; label: string }[] = [
      { id: '1', unit: 1, label: t('alternateSetup.oneAyah') },
      { id: '2', unit: 2, label: t('alternateSetup.nAyahs', { count: 2 }) },
      { id: '3', unit: 3, label: t('alternateSetup.nAyahs', { count: 3 }) },
      { id: '5', unit: 5, label: t('alternateSetup.nAyahs', { count: 5 }) },
      { id: 'half-page', unit: 'half-page', label: t('alternateSetup.halfPage') },
    ];
    if (allowPageUnit) {
      base.push({ id: 'page', unit: 'page', label: t('alternateSetup.fullPage') });
    }
    return base;
  }, [allowPageUnit, t]);

  const numericTurnValue = typeof turnUnit === 'number' ? turnUnit : 4;
  const isCustomNumericTurn =
    typeof turnUnit === 'number' &&
    turnUnit !== 1 &&
    turnUnit !== 2 &&
    turnUnit !== 3 &&
    turnUnit !== 5;

  const nudgeCustomAyahUnit = (delta: number) => {
    const base = typeof turnUnit === 'number' ? turnUnit : 4;
    const next = typeof turnUnit === 'number' ? base + delta : base;
    onChangeTurnUnit(clampCustomAyahTurnUnit(next));
  };

  const formatLocalizedTurnUnit = (u: AlternateTurnUnit): string => {
    if (u === 'half-page') return t('alternateSetup.halfPage');
    if (u === 'page') return t('alternateSetup.fullPage');
    const c = clampCustomAyahTurnUnit(u);
    return c === 1 ? t('alternateSetup.oneAyah') : t('alternateSetup.nAyahs', { count: c });
  };

  const previewSummary = useMemo(() => {
    if (previewTurns.length === 0) return t('alternateSetup.noAyahsSelected');
    const t0 = previewTurns[0]!;
    const t1 = previewTurns[1];
    const who0 = t0.speaker === 'qari' ? effectiveQariName : t('alternateSetup.you');
    if (!t1) {
      return t('alternateSetup.turnSummarySingle', { speaker: who0, label: t0.label });
    }
    const who1 = t1.speaker === 'qari' ? effectiveQariName : t('alternateSetup.you');
    const unitText =
      turnUnit === 'half-page'
        ? t('alternateSetup.halfPage')
        : turnUnit === 'page'
          ? t('alternateSetup.fullPage')
          : clampCustomAyahTurnUnit(turnUnit) === 1
            ? t('alternateSetup.oneAyah')
            : t('alternateSetup.nAyahs', { count: clampCustomAyahTurnUnit(turnUnit) });
    return t('alternateSetup.turnSummaryMulti', {
      count: previewTurns.length,
      unit: unitText,
      first: `${who0} ${t0.label}`,
      second: `${who1} ${t1.label}`,
    });
  }, [effectiveQariName, previewTurns, t, turnUnit]);

  return (
    <View style={[styles.container, dirStyle]}>
      <TargetRangeSection
        theme={theme}
        scope={scope}
        ayahRange={ayahRange}
        targetSurahId={targetSurahId}
        pageSurahs={pageSurahs}
        target={target}
        disabled={disabled}
        onChangeScope={onChangeScope}
        onChangeAyahRange={onChangeAyahRange}
        onChangeTargetSurah={onChangeTargetSurah}
      />

      <View
        style={[
          styles.card,
          { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
        ]}
      >
        <View style={styles.controlBlock}>
          <Text style={[styles.blockLabel, { color: tok.textMuted, textAlign }]}>
            {t('alternateSetup.turnSize')}
          </Text>
          <View style={styles.turnChipRow}>
            {turnUnitOptions.map((opt) => {
              const selected = String(turnUnit) === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  disabled={disabled}
                  accessibilityRole="button"
                  accessibilityLabel={opt.label}
                  onPress={() => onChangeTurnUnit(opt.unit)}
                  style={({ pressed }) => [
                    styles.turnChip,
                    {
                      backgroundColor: selected ? tok.roseVeil : tok.surfaceChrome,
                      borderColor: selected ? tok.brandPrimary : tok.hairline,
                    },
                    pressed && { opacity: 0.8 },
                  ]}
                >
                  <Text
                    style={[
                      styles.turnChipText,
                      { color: selected ? tok.accentText : tok.mushafInk },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.customStepperRow}>
            <Text style={[styles.customStepperLabel, { color: tok.textMuted }]}>
              {t('alternateSetup.customAyahs')}
            </Text>
            <View style={styles.customStepperControls}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('alternateSetup.customAyahs')}
                disabled={
                  disabled ||
                  (typeof turnUnit === 'number' && turnUnit <= MIN_ALTERNATE_AYAH_UNIT)
                }
                onPress={() => nudgeCustomAyahUnit(-1)}
                style={[styles.stepperBtn, { borderColor: tok.borderStrong }]}
              >
                <Minus size={13} strokeWidth={1.75} color={tok.brandPrimary} />
              </Pressable>
              <View
                style={[
                  styles.stepperValueBox,
                  {
                    backgroundColor: isCustomNumericTurn ? tok.roseVeil : tok.surfaceChrome,
                    borderColor: isCustomNumericTurn ? tok.brandPrimary : tok.hairline,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.stepperValueText,
                    { color: isCustomNumericTurn ? tok.accentText : tok.mushafInk },
                  ]}
                >
                  {numericTurnValue}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('alternateSetup.customAyahs')}
                disabled={
                  disabled ||
                  (typeof turnUnit === 'number' && turnUnit >= MAX_ALTERNATE_AYAH_UNIT)
                }
                onPress={() => nudgeCustomAyahUnit(1)}
                style={[styles.stepperBtn, { borderColor: tok.borderStrong }]}
              >
                <Plus size={13} strokeWidth={1.75} color={tok.brandPrimary} />
              </Pressable>
            </View>
          </View>
        </View>

        <View style={styles.controlBlock}>
          <Text style={[styles.blockLabel, { color: tok.textMuted, textAlign }]}>
            {t('alternateSetup.whoStarts')}
          </Text>
          <SegmentedControl
            options={starterOptions}
            selectedId={starter}
            theme={theme}
            disabled={disabled}
            onSelect={(id) => onChangeStarter(id as AlternateStarter)}
          />
        </View>

        <View
          style={[
            styles.previewBanner,
            { backgroundColor: tok.goldTintBg, borderColor: tok.goldTintBorder },
          ]}
        >
          <Text style={[styles.previewText, { color: tok.brandGoldText, textAlign }]}>
            {previewSummary}
          </Text>
        </View>
      </View>

      <View
        style={[
          styles.card,
          { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
        ]}
      >
        <View style={styles.controlBlock}>
          <Text style={[styles.blockLabel, { color: tok.textMuted, textAlign }]}>
            {t('alternateSetup.reciter')}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={effectiveQariName}
            accessibilityState={{ expanded: pickerOpen }}
            disabled={disabled}
            onPress={() => setPickerOpen((open) => !open)}
            style={({ pressed }) => [
              styles.selectTrigger,
              {
                backgroundColor: tok.surfaceChrome,
                borderColor: pickerOpen ? tok.brandPrimary : tok.borderStrong,
              },
              pressed && { backgroundColor: tok.roseVeil, borderColor: tok.brandPrimary },
            ]}
          >
            <Text style={[styles.selectPrimary, { color: tok.mushafInk, textAlign }]}>
              {effectiveQariName}
            </Text>
            <ChevronDown
              size={18}
              strokeWidth={1.9}
              color={tok.brandPrimary}
              style={{ transform: [{ rotate: pickerOpen ? '180deg' : '0deg' }] }}
            />
          </Pressable>

          {fellBackFromUnsupportedQari ? (
            <Text style={[styles.fallbackNote, { color: tok.textMuted, textAlign }]}>
              {t('alternateSetup.fallbackNote', { fallback: effectiveQariName })}
            </Text>
          ) : null}

          {pickerOpen ? (
            <View style={styles.dropdownList}>
              {qariCatalog.map((reciter) => {
                const selected = reciter.id === effectiveQari.id;
                const displayName = language === 'ar' ? reciter.nameAr : reciter.shortName;
                return (
                  <Pressable
                    key={reciter.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    onPress={() => {
                      setPickerOpen(false);
                      onSelectQari(reciter.id);
                    }}
                    style={({ pressed }) => [
                      styles.qariRow,
                      {
                        backgroundColor: selected ? tok.roseVeil : tok.surfaceChrome,
                        borderColor: selected ? tok.brandPrimary : tok.hairline,
                      },
                      pressed && !selected && { opacity: 0.85 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.qariEn,
                        { color: selected ? tok.accentText : tok.mushafInk, textAlign },
                      ]}
                    >
                      {displayName}
                    </Text>
                    {selected ? (
                      <Check size={17} strokeWidth={2.2} color={tok.brandPrimary} />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>

        <View style={styles.controlBlock}>
          <Text style={[styles.blockLabel, { color: tok.textMuted, textAlign }]}>
            {t('alternateSetup.qariSpeed')}
          </Text>
          <SegmentedControl
            options={SPEED_SEGMENTS}
            selectedId={String(playbackSpeed)}
            theme={theme}
            onSelect={(id) => onChangeSpeed(Number(id) as PlaybackSpeedOption)}
          />
        </View>

        <View style={[styles.toggleRow, { borderTopColor: tok.hairline }]}>
          <Text style={[styles.toggleTitle, { color: tok.mushafInk, textAlign }]}>
            {t('alternateSetup.hideMyTurnText')}
          </Text>
          <RatilSwitch
            value={blindMode}
            onValueChange={() => onToggleBlindMode()}
            theme={theme}
            accessibilityLabel={t('alternateSetup.hideMyTurnText')}
          />
        </View>

        <View style={[styles.toggleRow, { borderTopColor: tok.hairline }]}>
          <Text style={[styles.toggleTitle, { color: tok.mushafInk, textAlign }]}>
            {t('alternateSetup.loopPassage')}
          </Text>
          <RatilSwitch
            value={loopPassage}
            onValueChange={() => onToggleLoopPassage()}
            theme={theme}
            accessibilityLabel={t('alternateSetup.loopPassage')}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 14,
  },
  card: {
    borderWidth: 1,
    borderRadius: RADII.card,
    padding: 14,
    gap: 14,
  },
  controlBlock: {
    gap: 7,
  },
  blockLabel: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11.5,
  },
  turnChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  turnChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  turnChipText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  customStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  customStepperLabel: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 12.5,
  },
  customStepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepperBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperValueBox: {
    minWidth: 34,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperValueText: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  previewBanner: {
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  previewText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
    lineHeight: 17,
    fontVariant: ['tabular-nums'],
  },
  selectTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: RADII.control,
    borderWidth: 1,
  },
  selectPrimary: {
    flex: 1,
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 14,
  },
  fallbackNote: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11.5,
    lineHeight: 16,
  },
  dropdownList: {
    gap: 6,
    marginTop: 4,
  },
  qariRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: RADII.control,
    borderWidth: 1,
    gap: 10,
  },
  qariEn: {
    flex: 1,
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13.5,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  toggleTitle: {
    flex: 1,
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13.5,
  },
});
