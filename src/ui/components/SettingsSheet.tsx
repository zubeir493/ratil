import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { X } from 'lucide-react-native';
import type { TilawaModelInfo } from '@tilawa/core';
import type {
  LocalModelState,
  ModelDownloadProgress,
  ModelTierId,
} from '@/engine/ModelManager';
import type { MushafThemeId, ThemePalette } from '@/ui/theme';

export interface SettingsSheetProps {
  visible: boolean;
  theme: ThemePalette;
  themeId: MushafThemeId;
  qcfFontsEnabled: boolean;
  cachedQcfPages: number;
  selectedTier: ModelTierId;
  recommendedTier: ModelTierId;
  modelState: LocalModelState | null;
  downloadProgress: ModelDownloadProgress | null;
  isPreparingModel: boolean;
  engineInfo: TilawaModelInfo | null;
  engineError: string | null;
  onClose: () => void;
  onSelectTheme: (id: MushafThemeId) => void;
  onToggleQcfFonts: (enabled: boolean) => void;
  onClearQcfFonts: () => void;
  onSelectTier: (tier: ModelTierId) => void;
  onDownloadAndInit: () => void;
  onDeleteModel: () => void;
  onOpenPhase1Diagnostics: () => void;
}

const THEME_OPTIONS: { id: MushafThemeId; label: string; swatch: string }[] = [
  { id: 'parchment', label: 'Ivory', swatch: '#FCF9F2' },
  { id: 'midnight', label: 'Midnight', swatch: '#0B0F14' },
  { id: 'light', label: 'White', swatch: '#FFFFFF' },
];

export function SettingsSheet({
  visible,
  theme,
  themeId,
  qcfFontsEnabled,
  cachedQcfPages,
  selectedTier,
  recommendedTier,
  modelState,
  downloadProgress,
  isPreparingModel,
  engineInfo,
  engineError,
  onClose,
  onSelectTheme,
  onToggleQcfFonts,
  onClearQcfFonts,
  onSelectTier,
  onDownloadAndInit,
  onDeleteModel,
  onOpenPhase1Diagnostics,
}: SettingsSheetProps) {
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: theme.textPrimary }]}>
              Reader & Offline Engine
            </Text>
            <Pressable onPress={onClose} hitSlop={8}>
              <X size={20} strokeWidth={1.5} color={theme.textMuted} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.scrollContent}>
            <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
              MUSHAF THEME
            </Text>
            <View style={styles.themeRow}>
              {THEME_OPTIONS.map((opt) => {
                const active = opt.id === themeId;
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() => onSelectTheme(opt.id)}
                    style={[
                      styles.themeChip,
                      {
                        backgroundColor: theme.surfaceElevated,
                        borderColor: active ? theme.accent : theme.border,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.swatch,
                        { backgroundColor: opt.swatch, borderColor: theme.border },
                      ]}
                    />
                    <Text
                      style={[
                        styles.themeLabel,
                        { color: active ? theme.accent : theme.textPrimary },
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
              MADANI QCF V2 SCRIPT FONTS
            </Text>
            <View
              style={[
                styles.card,
                { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
              ]}
            >
              <View style={styles.rowBetween}>
                <View style={styles.flexText}>
                  <Text style={[styles.cardHeading, { color: theme.textPrimary }]}>
                    KFGQPC QCF V2 Per-Page Glyphs
                  </Text>
                  <Text style={[styles.cardSub, { color: theme.textMuted }]}>
                    Caches exact page fonts ({cachedQcfPages}/604 cached). Falls back cleanly to
                    bundled Uthmanic Hafs offline.
                  </Text>
                </View>
                <Switch
                  value={qcfFontsEnabled}
                  onValueChange={onToggleQcfFonts}
                  trackColor={{ false: theme.border, true: theme.accent }}
                />
              </View>
              {cachedQcfPages > 0 && (
                <Pressable
                  onPress={onClearQcfFonts}
                  style={[styles.secondaryBtn, { borderColor: theme.border }]}
                >
                  <Text style={[styles.secondaryText, { color: theme.textMuted }]}>
                    Clear Cached Page Fonts
                  </Text>
                </Pressable>
              )}
            </View>

            <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
              TILAWA ON-DEVICE AI MODEL
            </Text>
            <View
              style={[
                styles.card,
                { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
              ]}
            >
              <View style={styles.tierRow}>
                {(['lite', 'full'] as ModelTierId[]).map((tier) => {
                  const active = selectedTier === tier;
                  return (
                    <Pressable
                      key={tier}
                      disabled={isPreparingModel}
                      onPress={() => onSelectTier(tier)}
                      style={[
                        styles.tierBtn,
                        {
                          borderColor: active ? theme.accent : theme.border,
                          backgroundColor: active ? theme.accentSoft : theme.surface,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.tierTitle,
                          { color: active ? theme.accent : theme.textPrimary },
                        ]}
                      >
                        {tier === 'lite' ? 'Lite · 25 MB' : 'Full · 68 MB'}
                      </Text>
                      <Text style={[styles.cardSub, { color: theme.textMuted }]}>
                        {tier === recommendedTier ? 'Recommended' : 'Optional'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={[styles.cardSub, { color: theme.textMuted }]}>
                Status: {modelState?.status ?? 'checking'} ·{' '}
                {engineInfo ? `Active (${engineInfo.backend})` : 'Engine idle'}
              </Text>

              {downloadProgress?.phase === 'downloading' && (
                <View style={[styles.progressTrack, { backgroundColor: theme.surface }]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        backgroundColor: theme.accent,
                        width: `${Math.round(downloadProgress.fraction * 100)}%`,
                      },
                    ]}
                  />
                </View>
              )}

              {engineError && (
                <Text style={[styles.cardSub, { color: theme.errorConfirmed }]}>
                  {engineError}
                </Text>
              )}

              <View style={styles.btnRow}>
                <Pressable
                  disabled={isPreparingModel}
                  onPress={onDownloadAndInit}
                  style={[styles.primaryBtn, { backgroundColor: theme.accent }]}
                >
                  {isPreparingModel ? (
                    <ActivityIndicator color={theme.onAccent} size="small" />
                  ) : (
                    <Text style={[styles.primaryBtnText, { color: theme.onAccent }]}>
                      {modelState?.status === 'verified'
                        ? engineInfo
                          ? 'Reload Engine'
                          : 'Load Engine'
                        : 'Download & Initialize'}
                    </Text>
                  )}
                </Pressable>

                {modelState && modelState.status !== 'missing' && (
                  <Pressable
                    disabled={isPreparingModel}
                    onPress={onDeleteModel}
                    style={[styles.secondaryBtn, { borderColor: theme.border }]}
                  >
                    <Text style={[styles.secondaryText, { color: theme.errorConfirmed }]}>
                      Delete
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>

            <Pressable
              onPress={onOpenPhase1Diagnostics}
              style={[
                styles.secondaryBtn,
                { borderColor: theme.border, backgroundColor: theme.surfaceElevated },
              ]}
            >
              <Text style={[styles.secondaryText, { color: theme.textPrimary }]}>
                Open Phase 1 Engine & RTF Diagnostics
              </Text>
            </Pressable>

            <Text style={[styles.disclaimer, { color: theme.textMuted }]}>
              100% on-device recognition. Tilawa V1 checks wrong, omitted, added words,
              and skipped passages; tajweed/makharij grading and fast hadr/children&apos;s
              voices are not supported in V1.
            </Text>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '84%',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  scrollContent: {
    gap: 12,
    paddingBottom: 24,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginTop: 4,
  },
  themeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  themeChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1.5,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  swatch: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
  },
  themeLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  card: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  flexText: {
    flex: 1,
    gap: 2,
  },
  cardHeading: {
    fontSize: 13,
    fontWeight: '700',
  },
  cardSub: {
    fontSize: 11,
    lineHeight: 16,
  },
  tierRow: {
    flexDirection: 'row',
    gap: 8,
  },
  tierBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    padding: 8,
    gap: 2,
  },
  tierTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  progressTrack: {
    height: 5,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  primaryBtn: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: '#0B0F14',
    fontSize: 12,
    fontWeight: '700',
  },
  secondaryBtn: {
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: {
    fontSize: 12,
    fontWeight: '600',
  },
  disclaimer: {
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
    paddingHorizontal: 8,
  },
});
