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
  formatTurnUnitLabel,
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

const STARTER_OPTIONS = [
  { id: 'qari', label: 'Qari First' },
  { id: 'user', label: 'You First' },
] as const;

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
  requestedQari,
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
  const t = getRatilTokens(theme);
  const [pickerOpen, setPickerOpen] = useState(false);

  const qariCatalog = useMemo(() => getAlternateQariCatalog(), []);

  const turnUnitOptions = useMemo(() => {
    const base: { id: string; unit: AlternateTurnUnit; label: string }[] = [
      { id: '1', unit: 1, label: '1 Ayah' },
      { id: '2', unit: 2, label: '2 Ayahs' },
      { id: '3', unit: 3, label: '3 Ayahs' },
      { id: '5', unit: 5, label: '5 Ayahs' },
      { id: 'half-page', unit: 'half-page', label: 'Half Page' },
    ];
    if (allowPageUnit) {
      base.push({ id: 'page', unit: 'page', label: 'Full Page' });
    }
    return base;
  }, [allowPageUnit]);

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

  const previewSummary = useMemo(() => {
    if (previewTurns.length === 0) return 'No ayahs in selection.';
    const t0 = previewTurns[0]!;
    const t1 = previewTurns[1];
    const who0 = t0.speaker === 'qari' ? effectiveQari.shortName : 'You';
    if (!t1) {
      return `1 turn · ${who0} ${t0.label}`;
    }
    const who1 = t1.speaker === 'qari' ? effectiveQari.shortName : 'You';
    return `${previewTurns.length} turns (${formatTurnUnitLabel(turnUnit)}) · ${who0} ${t0.label} -> ${who1} ${t1.label}`;
  }, [effectiveQari.shortName, previewTurns, turnUnit]);

  return (
    <View style={styles.container}>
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
          { backgroundColor: t.mushafPaper, borderColor: t.hairline },
        ]}
      >
        <View style={styles.controlBlock}>
          <Text style={[styles.blockLabel, { color: t.textMuted }]}>Turn Size</Text>
          <View style={styles.turnChipRow}>
            {turnUnitOptions.map((opt) => {
              const selected = String(turnUnit) === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  disabled={disabled}
                  accessibilityRole="button"
                  accessibilityLabel={`Set turn size to ${opt.label}`}
                  onPress={() => onChangeTurnUnit(opt.unit)}
                  style={({ pressed }) => [
                    styles.turnChip,
                    {
                      backgroundColor: selected ? t.roseVeil : t.surfaceChrome,
                      borderColor: selected ? t.brandPrimary : t.hairline,
                    },
                    pressed && { opacity: 0.8 },
                  ]}
                >
                  <Text
                    style={[
                      styles.turnChipText,
                      { color: selected ? t.accentText : t.mushafInk },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.customStepperRow}>
            <Text style={[styles.customStepperLabel, { color: t.textMuted }]}>
              Custom Ayahs
            </Text>
            <View style={styles.customStepperControls}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Decrease custom ayahs per turn"
                disabled={
                  disabled ||
                  (typeof turnUnit === 'number' && turnUnit <= MIN_ALTERNATE_AYAH_UNIT)
                }
                onPress={() => nudgeCustomAyahUnit(-1)}
                style={[styles.stepperBtn, { borderColor: t.borderStrong }]}
              >
                <Minus size={13} strokeWidth={1.75} color={t.brandPrimary} />
              </Pressable>
              <View
                style={[
                  styles.stepperValueBox,
                  {
                    backgroundColor: isCustomNumericTurn ? t.roseVeil : t.surfaceChrome,
                    borderColor: isCustomNumericTurn ? t.brandPrimary : t.hairline,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.stepperValueText,
                    { color: isCustomNumericTurn ? t.accentText : t.mushafInk },
                  ]}
                >
                  {numericTurnValue}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Increase custom ayahs per turn"
                disabled={
                  disabled ||
                  (typeof turnUnit === 'number' && turnUnit >= MAX_ALTERNATE_AYAH_UNIT)
                }
                onPress={() => nudgeCustomAyahUnit(1)}
                style={[styles.stepperBtn, { borderColor: t.borderStrong }]}
              >
                <Plus size={13} strokeWidth={1.75} color={t.brandPrimary} />
              </Pressable>
            </View>
          </View>
        </View>

        <View style={styles.controlBlock}>
          <Text style={[styles.blockLabel, { color: t.textMuted }]}>Who Starts</Text>
          <SegmentedControl
            options={STARTER_OPTIONS}
            selectedId={starter}
            theme={theme}
            disabled={disabled}
            onSelect={(id) => onChangeStarter(id as AlternateStarter)}
          />
        </View>

        <View
          style={[
            styles.previewBanner,
            { backgroundColor: t.goldTintBg, borderColor: t.goldTintBorder },
          ]}
        >
          <Text style={[styles.previewText, { color: t.brandGoldText }]}>
            {previewSummary}
          </Text>
        </View>
      </View>

      <View
        style={[
          styles.card,
          { backgroundColor: t.mushafPaper, borderColor: t.hairline },
        ]}
      >
        <View style={styles.controlBlock}>
          <Text style={[styles.blockLabel, { color: t.textMuted }]}>Reciter</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Select alternate reciter, currently ${effectiveQari.shortName}`}
            accessibilityState={{ expanded: pickerOpen }}
            disabled={disabled}
            onPress={() => setPickerOpen((open) => !open)}
            style={({ pressed }) => [
              styles.selectTrigger,
              {
                backgroundColor: t.surfaceChrome,
                borderColor: pickerOpen ? t.brandPrimary : t.borderStrong,
              },
              pressed && { backgroundColor: t.roseVeil, borderColor: t.brandPrimary },
            ]}
          >
            <View style={styles.selectTextCol}>
              <View style={styles.qariNameRow}>
                <Text style={[styles.selectPrimary, { color: t.mushafInk }]}>
                  {effectiveQari.shortName}
                </Text>
                <Text style={[styles.qariAr, { color: t.textMuted }]}>
                  · {effectiveQari.nameAr}
                </Text>
              </View>
              <Text numberOfLines={1} style={[styles.selectSub, { color: t.textMuted }]}>
                {effectiveQari.style}
              </Text>
            </View>
            <ChevronDown
              size={18}
              strokeWidth={1.9}
              color={t.brandPrimary}
              style={{ transform: [{ rotate: pickerOpen ? '180deg' : '0deg' }] }}
            />
          </Pressable>

          {fellBackFromUnsupportedQari ? (
            <Text style={[styles.fallbackNote, { color: t.textMuted }]}>
              {requestedQari
                ? `${requestedQari.shortName} uses`
                : 'Full-surah reciters use'}{' '}
              continuous full-surah audio; Alternate uses {effectiveQari.shortName} for ayah-by-ayah turns.
            </Text>
          ) : null}

          {pickerOpen ? (
            <View style={styles.dropdownList}>
              {qariCatalog.map((reciter) => {
                const selected = reciter.id === effectiveQari.id;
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
                        backgroundColor: selected ? t.roseVeil : t.surfaceChrome,
                        borderColor: selected ? t.brandPrimary : t.hairline,
                      },
                      pressed && !selected && { opacity: 0.85 },
                    ]}
                  >
                    <View style={styles.qariTextCol}>
                      <View style={styles.qariNameRow}>
                        <Text
                          style={[
                            styles.qariEn,
                            { color: selected ? t.accentText : t.mushafInk },
                          ]}
                        >
                          {reciter.shortName}
                        </Text>
                        <Text
                          style={[
                            styles.qariAr,
                            { color: selected ? t.accentText : t.textMuted },
                          ]}
                        >
                          · {reciter.nameAr}
                        </Text>
                      </View>
                      <Text style={[styles.qariStyle, { color: t.textMuted }]}>
                        {reciter.style}
                      </Text>
                    </View>
                    {selected ? (
                      <Check size={17} strokeWidth={2.2} color={t.brandPrimary} />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>

        <View style={styles.controlBlock}>
          <Text style={[styles.blockLabel, { color: t.textMuted }]}>Qari Playback Speed</Text>
          <SegmentedControl
            options={SPEED_SEGMENTS}
            selectedId={String(playbackSpeed)}
            theme={theme}
            onSelect={(id) => onChangeSpeed(Number(id) as PlaybackSpeedOption)}
          />
        </View>

        <View style={[styles.toggleRow, { borderTopColor: t.hairline }]}>
          <View style={styles.toggleTextCol}>
            <Text style={[styles.toggleTitle, { color: t.mushafInk }]}>
              Hide My Turn Text
            </Text>
            <Text style={[styles.toggleSub, { color: t.textMuted }]}>
              Keep your ayahs masked until Tilawa locks each word; Qari ayahs stay readable.
            </Text>
          </View>
          <RatilSwitch
            value={blindMode}
            onValueChange={() => onToggleBlindMode()}
            theme={theme}
            accessibilityLabel="Hide my turn text in Alternate mode"
          />
        </View>

        <View style={[styles.toggleRow, { borderTopColor: t.hairline }]}>
          <View style={styles.toggleTextCol}>
            <Text style={[styles.toggleTitle, { color: t.mushafInk }]}>Loop Passage</Text>
            <Text style={[styles.toggleSub, { color: t.textMuted }]}>
              Repeat alternating turns continuously after reaching the end of the passage.
            </Text>
          </View>
          <RatilSwitch
            value={loopPassage}
            onValueChange={() => onToggleLoopPassage()}
            theme={theme}
            accessibilityLabel="Loop Alternate passage continuously"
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
  selectTextCol: {
    flex: 1,
    gap: 2,
  },
  selectPrimary: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 14,
  },
  selectSub: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11.5,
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
  qariTextCol: {
    flex: 1,
    gap: 2,
  },
  qariNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
  },
  qariEn: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13.5,
  },
  qariAr: {
    fontFamily: FONT_FAMILIES.arabicUiRegular,
    fontSize: 12.5,
  },
  qariStyle: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11.5,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  toggleTextCol: {
    flex: 1,
    gap: 2,
  },
  toggleTitle: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13.5,
  },
  toggleSub: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11.5,
    lineHeight: 16,
  },
});
