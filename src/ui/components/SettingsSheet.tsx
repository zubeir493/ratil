import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Check, ChevronDown, Cpu } from 'lucide-react-native';
import Svg, { Path } from 'react-native-svg';
import type { TilawaModelInfo } from '@tilawa/core';
import type { LocalModelState, ModelDownloadProgress, ModelTierId } from '@/engine/ModelManager';
import decorations from '@/data/mushafDecoration.json';
import { MUSHAF_THEME_OPTIONS, THEMES, type MushafThemeId, type ThemePalette } from '@/ui/theme';
import { ReaderSheet } from './ReaderSheet';

export interface SettingsContentProps {
  theme: ThemePalette;
  themeId: MushafThemeId;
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
  onToggleStabilityHeatmap: (enabled: boolean) => void;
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
  theme, themeId, showStabilityHeatmap, hesitationThresholdMs, confirmAfter, minConfidence,
  selectedTier, recommendedTier, modelState, downloadProgress,
  isPreparingModel, listening, engineInfo, engineError, expandEngineInitially = false,
  onSelectTheme, onToggleStabilityHeatmap, onChangeHesitationThresholdMs, onChangeConfirmAfter,
  onChangeMinConfidence, onSelectTier, onDownloadAndInit, onDeleteModel, onOpenPhase1Diagnostics,
}: SettingsContentProps) {
  const [showEngine, setShowEngine] = useState(expandEngineInitially || Boolean(engineError));
  useEffect(() => {
    if (expandEngineInitially || engineError) setShowEngine(true);
  }, [engineError, expandEngineInitially]);

  const [basmalaPath, basmalaViewBox] = decorations.basmala;
  const status = engineInfo ? 'Ready to recite' :
    modelState?.status === 'verified' ? 'Downloaded' : 'Download required';
  const modelActionsDisabled = isPreparingModel || listening;

  return (
      <ScrollView bounces={false} contentContainerStyle={styles.content}>
        <Text style={[styles.section, { color: theme.textPrimary }]}>Mushaf palette</Text>
        <View style={styles.options}>
          {MUSHAF_THEME_OPTIONS.map(({ id, label }) => {
            const palette = THEMES[id];
            const selected = id === themeId;
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => onSelectTheme(id)}
                style={[styles.palette, {
                  borderColor: selected ? theme.accent : theme.border,
                  backgroundColor: selected ? theme.accentSoft : theme.surface,
                }]}
              >
                <View style={[styles.paper, { backgroundColor: palette.background, borderColor: palette.border }]}>
                  <Svg width="82%" height={28} viewBox={basmalaViewBox}>
                    <Path d={basmalaPath} fill={palette.textPrimary} />
                  </Svg>
                </View>
                <View style={styles.paletteFoot}>
                  <Text style={[styles.label, { color: selected ? theme.accent : theme.textPrimary }]}>{label}</Text>
                  {selected && <Check size={15} strokeWidth={2.3} color={theme.accent} />}
                </View>
              </Pressable>
            );
          })}
        </View>

        <View style={[styles.hifdhBlock, { borderTopColor: theme.border }]}>
          <View style={styles.hifdhRow}>
            <View style={styles.fill}>
              <Text style={[styles.section, { color: theme.textPrimary }]}>Stability heatmap</Text>
              <Text style={[styles.detail, { color: theme.textMuted }]}>
                Show past mistakes, self-corrections & hesitations on Mushaf
              </Text>
            </View>
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: showStabilityHeatmap }}
              onPress={() => onToggleStabilityHeatmap(!showStabilityHeatmap)}
              style={[
                styles.chip,
                {
                  backgroundColor: showStabilityHeatmap ? theme.accentSoft : theme.background,
                  borderColor: showStabilityHeatmap ? theme.accent : theme.border,
                },
              ]}
            >
              <Text style={[styles.label, { color: showStabilityHeatmap ? theme.accent : theme.textMuted }]}>
                {showStabilityHeatmap ? 'Shown' : 'Hidden'}
              </Text>
            </Pressable>
          </View>

          <View style={styles.hifdhSub}>
            <Text style={[styles.detail, { color: theme.textMuted }]}>Mid-ayah hesitation pause threshold</Text>
            <View style={styles.options}>
              {HESITATION_OPTIONS.map((ms) => {
                const selected = hesitationThresholdMs === ms;
                return (
                  <Pressable
                    key={ms}
                    disabled={listening}
                    onPress={() => onChangeHesitationThresholdMs(ms)}
                    style={[
                      styles.chip,
                      styles.chipFlex,
                      {
                        backgroundColor: selected ? theme.accentSoft : theme.background,
                        borderColor: selected ? theme.accent : theme.border,
                      },
                    ]}
                  >
                    <Text style={[styles.label, { color: selected ? theme.accent : theme.textPrimary }]}>
                      {(ms / 1000).toFixed(1)}s
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.hifdhSub}>
            <Text style={[styles.detail, { color: theme.textMuted }]}>Error confirmation & confidence</Text>
            <View style={styles.options}>
              {([
                { id: 'next-word', label: 'Next word' },
                { id: 'delay', label: '2.5s delay' },
              ] as const).map((opt) => {
                const selected = confirmAfter === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    disabled={listening}
                    onPress={() => onChangeConfirmAfter(opt.id)}
                    style={[
                      styles.chip,
                      styles.chipFlex,
                      {
                        backgroundColor: selected ? theme.accentSoft : theme.background,
                        borderColor: selected ? theme.accent : theme.border,
                      },
                    ]}
                  >
                    <Text style={[styles.label, { color: selected ? theme.accent : theme.textPrimary }]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.options}>
              {CONFIDENCE_OPTIONS.map((conf) => {
                const selected = Math.abs(minConfidence - conf) < 0.02;
                return (
                  <Pressable
                    key={conf}
                    disabled={listening}
                    onPress={() => onChangeMinConfidence(conf)}
                    style={[
                      styles.chip,
                      styles.chipFlex,
                      {
                        backgroundColor: selected ? theme.accentSoft : theme.background,
                        borderColor: selected ? theme.accent : theme.border,
                      },
                    ]}
                  >
                    <Text style={[styles.label, { color: selected ? theme.accent : theme.textPrimary }]}>
                      {Math.round(conf * 100)}%
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: showEngine }}
          onPress={() => setShowEngine((open) => !open)}
          style={[styles.engineRow, { borderTopColor: theme.border }]}
        >
          <View style={[styles.engineIcon, { backgroundColor: theme.accentSoft }]}>
            <Cpu size={21} strokeWidth={1.65} color={theme.accent} />
          </View>
          <View style={styles.fill}>
            <Text style={[styles.section, { color: theme.textPrimary }]}>Offline recitation</Text>
            <Text style={[styles.detail, { color: theme.textMuted }]}>
              {engineInfo
                ? `${status} · ${engineInfo.id}@${engineInfo.version} · ${engineInfo.backend}`
                : status}
            </Text>
          </View>
          <ChevronDown
            size={19}
            color={theme.textMuted}
            style={{ transform: [{ rotate: showEngine ? '180deg' : '0deg' }] }}
          />
        </Pressable>

        {showEngine && (
          <View style={styles.engine}>
            <View style={styles.options}>
              {(['lite', 'full'] as const).map((tier) => {
                const selected = tier === selectedTier;
                return (
                  <Pressable
                    key={tier}
                    accessibilityRole="button"
                    accessibilityState={{ selected, disabled: modelActionsDisabled }}
                    disabled={modelActionsDisabled}
                    onPress={() => onSelectTier(tier)}
                    style={[styles.tier, {
                      backgroundColor: selected ? theme.accentSoft : theme.background,
                      borderColor: selected ? theme.accent : theme.border,
                    }]}
                  >
                    <Text style={[styles.label, { color: theme.textPrimary }]}>
                      {tier === 'lite' ? 'Lite v2 · 23.5 MB' : 'Full v2 · 64.7 MB'}
                    </Text>
                    {tier === recommendedTier && <Text style={[styles.detail, { color: theme.textMuted }]}>Recommended (93.3%)</Text>}
                  </Pressable>
                );
              })}
            </View>
            {downloadProgress?.phase === 'downloading' && isPreparingModel && (
              <View style={[styles.track, { backgroundColor: theme.surfaceElevated }]}>
                <View style={{ backgroundColor: theme.accent, height: 4, width: `${downloadProgress.fraction * 100}%` }} />
              </View>
            )}
            {engineError && <Text style={[styles.detail, { color: theme.errorConfirmed }]}>{engineError}</Text>}
            <View style={styles.options}>
              <Pressable
                accessibilityRole="button"
                disabled={modelActionsDisabled}
                onPress={onDownloadAndInit}
                style={[styles.primary, { backgroundColor: theme.accent }]}
              >
                {isPreparingModel ? <ActivityIndicator color={theme.onAccent} /> : (
                  <Text style={[styles.label, { color: theme.onAccent }]}>
                    {modelState?.status === 'verified' ? (engineInfo ? 'Reload model' : 'Load model') : 'Download model'}
                  </Text>
                )}
              </Pressable>
              {modelState && modelState.status !== 'missing' && (
                <Pressable accessibilityRole="button" disabled={modelActionsDisabled} onPress={onDeleteModel} style={styles.secondary}>
                  <Text style={[styles.label, { color: theme.errorConfirmed }]}>Delete</Text>
                </Pressable>
              )}
            </View>
            <Pressable accessibilityRole="button" onPress={onOpenPhase1Diagnostics} style={styles.secondary}>
              <Text style={[styles.label, { color: theme.textMuted }]}>Engine diagnostics</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
  );
}

export function SettingsSheet({
  visible,
  onClose,
  ...rest
}: SettingsSheetProps) {
  return (
    <ReaderSheet visible={visible} title="Reader settings" theme={rest.theme} onClose={onClose}>
      <SettingsContent {...rest} expandEngineInitially={Boolean(rest.engineError)} />
    </ReaderSheet>
  );
}

const styles = StyleSheet.create({
  content: { gap: 10, paddingBottom: 3 },
  section: { fontSize: 15, fontWeight: '700' },
  options: { flexDirection: 'row', gap: 8 },
  palette: { flex: 1, minWidth: 0, borderWidth: 1, borderRadius: 15, padding: 5, gap: 5 },
  paper: { height: 55, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  paletteFoot: { minHeight: 24, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { fontSize: 13, fontWeight: '700' },
  engineRow: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 7, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 11 },
  engineIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 13 },
  fill: { flex: 1, gap: 3 },
  detail: { fontSize: 12, lineHeight: 17 },
  engine: { gap: 10 },
  tier: { flex: 1, padding: 10, borderRadius: 13, borderWidth: 1, minHeight: 52, justifyContent: 'center', gap: 3 },
  track: { height: 4, borderRadius: 4, overflow: 'hidden' },
  primary: { flex: 1, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  secondary: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', alignItems: 'center' },
  hifdhBlock: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 6, paddingTop: 10, gap: 10 },
  hifdhRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  hifdhSub: { gap: 6 },
  chip: { paddingHorizontal: 12, minHeight: 38, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chipFlex: { flex: 1 },
});
