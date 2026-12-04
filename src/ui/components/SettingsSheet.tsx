import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ChevronDown, ChevronRight } from 'lucide-react-native';
import type { TilawaModelInfo } from '@tilawa/core';
import { RatilButton, RatilSwitch, StatusPill } from '@/components/ui';
import type { LocalModelState, ModelDownloadProgress, ModelTierId } from '@/engine/ModelManager';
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
  showStabilityHeatmap: boolean;
  hesitationThresholdMs: number;
  confirmAfter: 'next-word' | 'delay';
  minConfidence: number;
  selectedTier: ModelTierId;
  recommendedTier: ModelTierId;
  modelState: LocalModelState | null;
  downloadProgress: ModelDownloadProgress | null;
  isPreparingModel: boolean;
  listening: boolean;
  engineInfo: TilawaModelInfo | null;
  engineError: string | null;
  expandEngineInitially?: boolean;
  onSelectTheme: (id: MushafThemeId) => void;
  onToggleBurgundyAyahMarks?: (enabled: boolean) => void;
  onToggleStabilityHeatmap: (enabled: boolean) => void;
  onResetStabilityHeatmap?: () => Promise<void> | void;
  onChangeHesitationThresholdMs: (ms: number) => void;
  onChangeConfirmAfter: (mode: 'next-word' | 'delay') => void;
  onChangeMinConfidence: (conf: number) => void;
  onSelectTier: (tier: ModelTierId) => void;
  onDownloadAndInit: () => void;
  onDeleteModel: () => void;
  onOpenPhase1Diagnostics: () => void;
}

interface SettingsSheetProps extends SettingsContentProps {
  visible: boolean;
  onClose: () => void;
}

const HESITATION_OPTIONS = [1500, 2500, 3500, 4500] as const;
const CONFIDENCE_OPTIONS = [0.5, 0.6, 0.75] as const;

export function SettingsContent({
  theme,
  themeId,
  burgundyAyahMarks = true,
  showStabilityHeatmap,
  hesitationThresholdMs,
  confirmAfter,
  minConfidence,
  selectedTier,
  recommendedTier,
  modelState,
  downloadProgress,
  isPreparingModel,
  listening,
  engineInfo,
  engineError,
  expandEngineInitially = false,
  onSelectTheme,
  onToggleBurgundyAyahMarks,
  onToggleStabilityHeatmap,
  onResetStabilityHeatmap,
  onChangeHesitationThresholdMs,
  onChangeConfirmAfter,
  onChangeMinConfidence,
  onSelectTier,
  onDownloadAndInit,
  onDeleteModel,
  onOpenPhase1Diagnostics,
}: SettingsContentProps) {
  const t = getRatilTokens(theme);
  const normalizedTheme = normalizeThemeId(themeId);
  const [showHesitationOptions, setShowHesitationOptions] = useState(false);
  const [showErrorOptions, setShowErrorOptions] = useState(false);
  const [showEngine, setShowEngine] = useState(expandEngineInitially || Boolean(engineError));
  const [confirmHeatmapReset, setConfirmHeatmapReset] = useState(false);

  useEffect(() => {
    if (expandEngineInitially || engineError) setShowEngine(true);
  }, [engineError, expandEngineInitially]);

  const modelActionsDisabled = isPreparingModel || listening;
  const tilawaPill = engineInfo
    ? { label: 'Ready', variant: 'sage' as const }
    : modelState?.status === 'verified'
      ? { label: 'Cached', variant: 'amber' as const }
      : { label: 'Setup', variant: 'crimson' as const };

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

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showHesitationOptions }}
            onPress={() => setShowHesitationOptions((open) => !open)}
            style={[styles.row, { borderBottomColor: t.hairline }]}
          >
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: t.mushafInk }]}>Hesitation Threshold</Text>
              <Text style={[styles.rowSub, { color: t.textMuted }]}>
                Mid-ayah pause detection cadence
              </Text>
            </View>
            <View style={styles.valueRow}>
              <Text style={[styles.monoVal, { color: t.accentText }]}>
                {(hesitationThresholdMs / 1000).toFixed(1)}s
              </Text>
              <ChevronDown
                size={15}
                strokeWidth={1.75}
                color={t.textMuted}
                style={{ transform: [{ rotate: showHesitationOptions ? '180deg' : '0deg' }] }}
              />
            </View>
          </Pressable>

          {showHesitationOptions && (
            <View style={[styles.expandedPanel, { borderBottomColor: t.hairline }]}>
              <View style={styles.chipRow}>
                {HESITATION_OPTIONS.map((ms) => {
                  const selected = hesitationThresholdMs === ms;
                  return (
                    <Pressable
                      key={ms}
                      disabled={listening}
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        onChangeHesitationThresholdMs(ms);
                      }}
                      style={[
                        styles.optionChip,
                        {
                          backgroundColor: selected ? t.roseVeil : t.surfaceChrome,
                          borderColor: selected ? t.brandPrimary : t.borderStrong,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.optionChipMono,
                          { color: selected ? t.accentText : t.mushafInk },
                        ]}
                      >
                        {(ms / 1000).toFixed(1)}s
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showErrorOptions }}
            onPress={() => setShowErrorOptions((open) => !open)}
            style={[styles.row, { borderBottomColor: t.hairline }]}
          >
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: t.mushafInk }]}>Error Gate &amp; Confidence</Text>
              <Text style={[styles.rowSub, { color: t.textMuted }]}>
                Confirmation timing &amp; threshold
              </Text>
            </View>
            <View style={styles.valueRow}>
              <Text style={[styles.monoVal, { color: t.accentText }]}>
                {confirmAfter === 'next-word' ? 'Next' : '2.5s'} · {Math.round(minConfidence * 100)}%
              </Text>
              <ChevronDown
                size={15}
                strokeWidth={1.75}
                color={t.textMuted}
                style={{ transform: [{ rotate: showErrorOptions ? '180deg' : '0deg' }] }}
              />
            </View>
          </Pressable>

          {showErrorOptions && (
            <View style={[styles.expandedPanel, { borderBottomColor: t.hairline }]}>
              <View style={styles.chipRow}>
                {([
                  { id: 'next-word', label: 'Next word' },
                  { id: 'delay', label: '2.5s delay' },
                ] as const).map((opt) => {
                  const selected = confirmAfter === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      disabled={listening}
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        onChangeConfirmAfter(opt.id);
                      }}
                      style={[
                        styles.optionChip,
                        {
                          backgroundColor: selected ? t.roseVeil : t.surfaceChrome,
                          borderColor: selected ? t.brandPrimary : t.borderStrong,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.optionChipText,
                          { color: selected ? t.accentText : t.mushafInk },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={styles.chipRow}>
                {CONFIDENCE_OPTIONS.map((conf) => {
                  const selected = Math.abs(minConfidence - conf) < 0.02;
                  return (
                    <Pressable
                      key={conf}
                      disabled={listening}
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        onChangeMinConfidence(conf);
                      }}
                      style={[
                        styles.optionChip,
                        {
                          backgroundColor: selected ? t.roseVeil : t.surfaceChrome,
                          borderColor: selected ? t.brandPrimary : t.borderStrong,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.optionChipMono,
                          { color: selected ? t.accentText : t.mushafInk },
                        ]}
                      >
                        {Math.round(conf * 100)}%
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}
        </View>
      </View>

      {/* Group 3: Offline Recognition */}
      <View style={styles.sectionBlock}>
        <Text style={[styles.groupTitle, { color: t.accentText }]}>Offline Recognition</Text>
        <View style={[styles.list, { borderTopColor: t.hairline }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showEngine }}
            onPress={() => setShowEngine((open) => !open)}
            style={[styles.row, { borderBottomColor: t.hairline }]}
          >
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: t.mushafInk }]}>Tilawa 1.0 ONNX</Text>
              <Text style={[styles.rowSub, { color: t.textMuted }]}>
                {engineInfo
                  ? `${engineInfo.id}@${engineInfo.version} · ${engineInfo.backend}`
                  : 'On-device speech engine'}
              </Text>
            </View>
            <View style={styles.valueRow}>
              <StatusPill label={tilawaPill.label} theme={theme} variant={tilawaPill.variant} />
              <ChevronDown
                size={15}
                strokeWidth={1.75}
                color={t.textMuted}
                style={{ transform: [{ rotate: showEngine ? '180deg' : '0deg' }] }}
              />
            </View>
          </Pressable>

          {showEngine && (
            <View style={[styles.expandedPanel, { borderBottomColor: t.hairline }]}>
              <View style={styles.chipRow}>
                {(['lite', 'full'] as const).map((tier) => {
                  const selected = tier === selectedTier;
                  return (
                    <Pressable
                      key={tier}
                      accessibilityRole="button"
                      accessibilityState={{ selected, disabled: modelActionsDisabled }}
                      disabled={modelActionsDisabled}
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        onSelectTier(tier);
                      }}
                      style={[
                        styles.tierCard,
                        {
                          backgroundColor: selected ? t.roseVeil : t.surfaceChrome,
                          borderColor: selected ? t.brandPrimary : t.hairline,
                        },
                      ]}
                    >
                      <Text style={[styles.rowTitle, { color: selected ? t.accentText : t.mushafInk }]}>
                        {tier === 'lite' ? 'Lite v2 · 23.5 MB' : 'Full v2 · 64.7 MB'}
                      </Text>
                      {tier === recommendedTier && (
                        <Text style={[styles.rowSub, { color: t.textMuted }]}>
                          Recommended (93.3%)
                        </Text>
                      )}
                    </Pressable>
                  );
                })}
              </View>

              {downloadProgress?.phase === 'downloading' && isPreparingModel && (
                <View style={[styles.track, { backgroundColor: t.surfaceElevated }]}>
                  <View
                    style={{
                      backgroundColor: t.brandPrimary,
                      height: 4,
                      width: `${Math.round(downloadProgress.fraction * 100)}%`,
                    }}
                  />
                </View>
              )}

              {engineError ? (
                <Text style={[styles.rowSub, { color: t.mistake }]}>{engineError}</Text>
              ) : null}

              <View style={styles.actionRow}>
                <View style={styles.actionMain}>
                  <RatilButton
                    label={
                      isPreparingModel
                        ? 'Preparing…'
                        : modelState?.status === 'verified'
                          ? engineInfo
                            ? 'Reload Model'
                            : 'Load Model'
                          : 'Download Model'
                    }
                    theme={theme}
                    variant="primary"
                    loading={isPreparingModel}
                    disabled={modelActionsDisabled}
                    onPress={onDownloadAndInit}
                    fullWidth
                  />
                </View>

                {modelState && modelState.status !== 'missing' && (
                  <RatilButton
                    label="Delete"
                    theme={theme}
                    variant="danger"
                    disabled={modelActionsDisabled}
                    onPress={onDeleteModel}
                  />
                )}
              </View>

              <RatilButton
                label="Engine Diagnostics"
                theme={theme}
                variant="outline"
                onPress={onOpenPhase1Diagnostics}
                fullWidth
              />

              {isPreparingModel && (
                <View style={styles.busyRow}>
                  <ActivityIndicator size="small" color={t.brandPrimary} />
                  <Text style={[styles.rowSub, { color: t.textMuted }]}>
                    Preparing on-device ONNX runtime…
                  </Text>
                </View>
              )}
            </View>
          )}
        </View>
      </View>
    </ScrollView>
  );
}

export function SettingsSheet({ visible, onClose, ...rest }: SettingsSheetProps) {
  return (
    <ReaderSheet visible={visible} title="Settings" theme={rest.theme} onClose={onClose}>
      <SettingsContent {...rest} expandEngineInitially={Boolean(rest.engineError)} />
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
  chipRow: {
    flexDirection: 'row',
    gap: 8,
  },
  optionChip: {
    flex: 1,
    minHeight: 38,
    borderRadius: RADII.segmented,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  optionChipText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
  },
  optionChipMono: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
  },
  tierCard: {
    flex: 1,
    minHeight: 54,
    borderRadius: RADII.control,
    borderWidth: 1,
    padding: 10,
    justifyContent: 'center',
    gap: 2,
  },
  track: {
    height: 4,
    borderRadius: 4,
    overflow: 'hidden',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  actionMain: {
    flex: 1,
  },
  busyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
