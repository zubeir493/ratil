import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import type { TilawaModelInfo } from '@tilawa/core';
import { RatilButton, RatilSwitch, StatusPill } from '@/components/ui';
import { triggerRatilHaptic } from '@/theme/motion';
import {
  FONT_FAMILIES,
  MUSHAF_THEME_OPTIONS,
  RADII,
  getRatilTokens,
  normalizeThemeId,
  type MushafThemeId,
  type ThemePalette,
} from '@/theme/tokens';
import { ReaderSheet } from './ReaderSheet';

export interface SettingsContentProps {
  theme: ThemePalette;
  themeId: MushafThemeId;
  burgundyAyahMarks?: boolean;
  vibrateOnMistake: boolean;
  pauseOnMistake: boolean;
  showStabilityHeatmap: boolean;
  isPreparingModel: boolean;
  listening: boolean;
  engineInfo: TilawaModelInfo | null;
  engineError: string | null;
  expandEngineInitially?: boolean;
  onSelectTheme: (id: MushafThemeId) => void;
  onToggleBurgundyAyahMarks?: (enabled: boolean) => void;
  onToggleVibrateOnMistake: (enabled: boolean) => void;
  onTogglePauseOnMistake: (enabled: boolean) => void;
  onToggleStabilityHeatmap: (enabled: boolean) => void;
  onResetStabilityHeatmap?: () => Promise<void> | void;
  onOpenPhase1Diagnostics?: () => void;
}

interface SettingsSheetProps extends SettingsContentProps {
  visible: boolean;
  onClose: () => void;
}

export function SettingsContent({
  theme,
  themeId,
  burgundyAyahMarks = true,
  vibrateOnMistake,
  pauseOnMistake,
  showStabilityHeatmap,
  isPreparingModel,
  listening,
  engineInfo,
  engineError,
  onSelectTheme,
  onToggleBurgundyAyahMarks,
  onToggleVibrateOnMistake,
  onTogglePauseOnMistake,
  onToggleStabilityHeatmap,
  onResetStabilityHeatmap,
  onOpenPhase1Diagnostics,
}: SettingsContentProps) {
  const t = getRatilTokens(theme);
  const normalizedTheme = normalizeThemeId(themeId);
  const [confirmHeatmapReset, setConfirmHeatmapReset] = useState(false);

  const tilawaPill = isPreparingModel
    ? { label: 'Loading', variant: 'amber' as const }
    : engineError
      ? { label: 'Error', variant: 'crimson' as const }
      : engineInfo
        ? { label: 'Ready', variant: 'sage' as const }
        : { label: 'Bundled', variant: 'sage' as const };

  return (
    <ScrollView
      bounces={false}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.content}
    >
      {/* Group 1: Mushaf & Appearance */}
      <View style={styles.sectionBlock}>
        <Text style={[styles.groupTitle, { color: t.accentText }]}>Mushaf &amp; Appearance</Text>
        <View style={[styles.list, { borderTopColor: t.hairline }]}>
          <View style={[styles.row, { borderBottomColor: t.hairline }]}>
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: t.mushafInk }]}>Mushaf Layout</Text>
              <Text style={[styles.rowSub, { color: t.textMuted }]}>Madani 15-line Uthmani</Text>
            </View>
            <View style={styles.valueRow}>
              <Text style={[styles.monoVal, { color: t.accentText }]}>KFGQPC V4</Text>
              <ChevronRight size={14} strokeWidth={1.75} color={t.textMuted} />
            </View>
          </View>

          <View style={[styles.row, { borderBottomColor: t.hairline }]}>
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: t.mushafInk }]}>Burgundy Ayah Marks</Text>
              <Text style={[styles.rowSub, { color: t.textMuted }]}>
                Recolor medallions to {t.isDark ? '#C96A7E' : '#6B1D2F'}
              </Text>
            </View>
            <RatilSwitch
              value={burgundyAyahMarks}
              theme={theme}
              accessibilityLabel="Toggle burgundy ayah marks"
              onValueChange={(next) => onToggleBurgundyAyahMarks?.(next)}
            />
          </View>

          <View style={[styles.row, { borderBottomColor: t.hairline }]}>
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: t.mushafInk }]}>Reading Surface</Text>
            </View>
            <View style={styles.themePills}>
              {MUSHAF_THEME_OPTIONS.map(({ id, label }) => {
                const active = normalizedTheme === id;
                return (
                  <Pressable
                    key={id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      triggerRatilHaptic('selection');
                      onSelectTheme(id);
                    }}
                    style={[
                      styles.themeChip,
                      {
                        backgroundColor: active ? t.brandPrimary : t.surfaceChrome,
                        borderColor: active ? t.brandPrimary : t.borderStrong,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.themeChipText,
                        { color: active ? t.onBrand : t.textMuted },
                      ]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      </View>

      {/* Group 2: Recitation & Hifdh */}
      <View style={styles.sectionBlock}>
        <Text style={[styles.groupTitle, { color: t.accentText }]}>Recitation &amp; Hifdh</Text>
        <View style={[styles.list, { borderTopColor: t.hairline }]}>
          <View style={[styles.row, { borderBottomColor: t.hairline }]}>
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: t.mushafInk }]}>Vibrate on Mistake</Text>
            </View>
            <RatilSwitch
              value={vibrateOnMistake}
              theme={theme}
              accessibilityLabel="Toggle vibrate on mistake"
              onValueChange={onToggleVibrateOnMistake}
            />
          </View>

          <View style={[styles.row, { borderBottomColor: t.hairline }]}>
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: t.mushafInk }]}>Pause on Mistake</Text>
            </View>
            <RatilSwitch
              value={pauseOnMistake}
              theme={theme}
              accessibilityLabel="Toggle pause on mistake"
              onValueChange={onTogglePauseOnMistake}
            />
          </View>

          <View style={[styles.row, { borderBottomColor: t.hairline }]}>
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: t.mushafInk }]}>Stability Heatmap</Text>
              <Text style={[styles.rowSub, { color: t.textMuted }]}>
                Past mistakes, hesitations &amp; marks on Mushaf
              </Text>
            </View>
            <RatilSwitch
              value={showStabilityHeatmap}
              theme={theme}
              accessibilityLabel="Toggle stability heatmap overlay"
              onValueChange={onToggleStabilityHeatmap}
            />
          </View>

          {onResetStabilityHeatmap ? (
            <View style={[styles.row, { borderBottomColor: t.hairline }]}>
              <View style={styles.rowText}>
                <Text style={[styles.rowTitle, { color: t.mushafInk }]}>
                  Reset Stability Heatmap
                </Text>
                <Text style={[styles.rowSub, { color: t.textMuted }]}>
                  Clear recorded heatmap scores, mistakes &amp; FSRS history
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  confirmHeatmapReset ? 'Confirm reset stability heatmap' : 'Reset stability heatmap'
                }
                disabled={listening}
                onPress={() => {
                  triggerRatilHaptic('selection');
                  if (!confirmHeatmapReset) {
                    setConfirmHeatmapReset(true);
                    return;
                  }
                  setConfirmHeatmapReset(false);
                  void onResetStabilityHeatmap();
                }}
                style={({ pressed }) => [
                  styles.themeChip,
                  {
                    backgroundColor: confirmHeatmapReset ? t.mistakeSoft : t.surfaceChrome,
                    borderColor: confirmHeatmapReset ? t.mistake : t.borderStrong,
                    opacity: listening ? 0.5 : pressed ? 0.75 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.themeChipText,
                    { color: confirmHeatmapReset ? t.mistakeText : t.accentText },
                  ]}
                >
                  {confirmHeatmapReset ? 'Tap to reset' : 'Reset'}
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      </View>

      {/* Group 3: Offline Recognition */}
      <View style={styles.sectionBlock}>
        <Text style={[styles.groupTitle, { color: t.accentText }]}>Offline Recognition</Text>
        <View style={[styles.list, { borderTopColor: t.hairline }]}>
          <View style={[styles.row, { borderBottomColor: t.hairline }]}>
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: t.mushafInk }]}>Tilawa Lite v2</Text>
              <Text style={[styles.rowSub, { color: t.textMuted }]}>
                {engineInfo
                  ? `${engineInfo.id}@${engineInfo.version} · ${engineInfo.backend}`
                  : 'Bundled on-device speech engine'}
              </Text>
            </View>
            <View style={styles.valueRow}>
              <StatusPill label={tilawaPill.label} theme={theme} variant={tilawaPill.variant} />
            </View>
          </View>

          {engineError ? (
            <View style={[styles.expandedPanel, { borderBottomColor: t.hairline }]}>
              <Text style={[styles.rowSub, { color: t.mistake }]}>{engineError}</Text>
            </View>
          ) : null}

          {isPreparingModel ? (
            <View style={[styles.expandedPanel, { borderBottomColor: t.hairline }]}>
              <View style={styles.busyRow}>
                <ActivityIndicator size="small" color={t.brandPrimary} />
                <Text style={[styles.rowSub, { color: t.textMuted }]}>
                  Preparing on-device ONNX runtime…
                </Text>
              </View>
            </View>
          ) : null}

          {__DEV__ && onOpenPhase1Diagnostics ? (
            <View style={[styles.expandedPanel, { borderBottomColor: t.hairline }]}>
              <RatilButton
                label="Engine Diagnostics"
                theme={theme}
                variant="outline"
                onPress={onOpenPhase1Diagnostics}
                fullWidth
              />
            </View>
          ) : null}
        </View>
      </View>
    </ScrollView>
  );
}

export function SettingsSheet({ visible, onClose, ...rest }: SettingsSheetProps) {
  return (
    <ReaderSheet visible={visible} title="Settings" theme={rest.theme} onClose={onClose}>
      <SettingsContent {...rest} />
    </ReaderSheet>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 20,
    paddingBottom: 14,
  },
  sectionBlock: {
    gap: 8,
  },
  groupTitle: {
    fontFamily: FONT_FAMILIES.uiBold,
    fontSize: 12.5,
    lineHeight: 16,
    letterSpacing: 0.2,
  },
  list: {
    borderTopWidth: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: 12,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 14,
    lineHeight: 18,
  },
  rowSub: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12,
    lineHeight: 16,
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  monoVal: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 12.5,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  themePills: {
    flexDirection: 'row',
    gap: 6,
  },
  themeChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADII.chip,
    borderWidth: 1,
  },
  themeChipText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
    lineHeight: 15,
  },
  expandedPanel: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 10,
  },
  busyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
