import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ChevronRight, Globe } from 'lucide-react-native';
import type { TilawaModelInfo } from '@tilawa/core';
import { RatilButton, RatilSwitch, SegmentedControl } from '@/components/ui';
import { useI18n, type AppLanguage } from '@/i18n/useI18n';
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
  onOpenOnboarding?: () => void;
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
  engineError,
  onSelectTheme,
  onToggleBurgundyAyahMarks,
  onToggleVibrateOnMistake,
  onTogglePauseOnMistake,
  onToggleStabilityHeatmap,
  onResetStabilityHeatmap,
  onOpenOnboarding,
  onOpenPhase1Diagnostics,
}: SettingsContentProps) {
  const tok = getRatilTokens(theme);
  const { language, isRTL, dirStyle, textAlign, t, setLanguage } = useI18n();
  const normalizedTheme = normalizeThemeId(themeId);
  const [confirmReset, setConfirmReset] = useState(false);

  const languageOptions: {
    id: AppLanguage;
    label: string;
    icon: (color: string) => React.ReactNode;
  }[] = [
    {
      id: 'en',
      label: t('settings.langEn'),
      icon: (color) => <Globe size={14} strokeWidth={1.85} color={color} />,
    },
    {
      id: 'ar',
      label: t('settings.langAr'),
      icon: (color) => <Globe size={14} strokeWidth={1.85} color={color} />,
    },
  ];

  return (
    <ScrollView
      bounces={false}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.scrollContent}
    >
      <View style={[styles.content, dirStyle]}>
        {/* Group 0: Language (prominent switcher) */}
        <View style={styles.sectionBlock}>
          <Text style={[styles.groupTitle, { color: tok.accentText, textAlign }]}>
            {t('settings.language')}
          </Text>
          <SegmentedControl<AppLanguage>
            options={languageOptions}
            selectedId={language}
            theme={theme}
            onSelect={setLanguage}
          />
        </View>

        {/* Group 1: Reading & Appearance */}
        <View style={styles.sectionBlock}>
          <Text style={[styles.groupTitle, { color: tok.accentText, textAlign }]}>
            {t('settings.groupAppearance')}
          </Text>
          <View style={[styles.list, { borderTopColor: tok.hairline }]}>
            <View style={[styles.row, { borderBottomColor: tok.hairline }]}>
              <View style={styles.rowText}>
                <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                  {t('settings.theme')}
                </Text>
              </View>
              <View style={styles.themePills}>
                {MUSHAF_THEME_OPTIONS.map(({ id }) => {
                  const active = normalizedTheme === id;
                  const label = id === 'night' ? t('settings.themeNight') : t('settings.themeIvory');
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
                          backgroundColor: active ? tok.brandPrimary : tok.surfaceChrome,
                          borderColor: active ? tok.brandPrimary : tok.borderStrong,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.themeChipText,
                          { color: active ? tok.onBrand : tok.textMuted },
                        ]}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={[styles.row, { borderBottomColor: tok.hairline }]}>
              <View style={styles.rowText}>
                <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                  {t('settings.burgundyMarks')}
                </Text>
              </View>
              <RatilSwitch
                value={burgundyAyahMarks}
                theme={theme}
                accessibilityLabel={t('settings.burgundyMarks')}
                onValueChange={(next) => onToggleBurgundyAyahMarks?.(next)}
              />
            </View>
          </View>
        </View>

      {/* Group 2: Recitation */}
      <View style={styles.sectionBlock}>
        <Text style={[styles.groupTitle, { color: tok.accentText, textAlign }]}>
          {t('settings.groupRecitation')}
        </Text>
        <View style={[styles.list, { borderTopColor: tok.hairline }]}>
          <View style={[styles.row, { borderBottomColor: tok.hairline }]}>
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                {t('settings.vibrateOnMistake')}
              </Text>
            </View>
            <RatilSwitch
              value={vibrateOnMistake}
              theme={theme}
              accessibilityLabel={t('settings.vibrateOnMistake')}
              onValueChange={onToggleVibrateOnMistake}
            />
          </View>

          <View style={[styles.row, { borderBottomColor: tok.hairline }]}>
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                {t('settings.pauseOnMistake')}
              </Text>
            </View>
            <RatilSwitch
              value={pauseOnMistake}
              theme={theme}
              accessibilityLabel={t('settings.pauseOnMistake')}
              onValueChange={onTogglePauseOnMistake}
            />
          </View>

          <View style={[styles.row, { borderBottomColor: tok.hairline }]}>
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                {t('settings.mistakeHighlights')}
              </Text>
            </View>
            <RatilSwitch
              value={showStabilityHeatmap}
              theme={theme}
              accessibilityLabel={t('settings.mistakeHighlights')}
              onValueChange={onToggleStabilityHeatmap}
            />
          </View>

          {isPreparingModel ? (
            <View style={[styles.expandedPanel, { borderBottomColor: tok.hairline }]}>
              <View style={styles.busyRow}>
                <ActivityIndicator size="small" color={tok.brandPrimary} />
                <Text style={[styles.rowSub, { color: tok.textMuted, textAlign }]}>
                  {t('settings.preparingSpeech')}
                </Text>
              </View>
            </View>
          ) : engineError ? (
            <View style={[styles.expandedPanel, { borderBottomColor: tok.hairline }]}>
              <Text style={[styles.rowSub, { color: tok.mistake, textAlign }]}>
                {t('settings.speechIssue')}
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      {/* Group 3: My Plan */}
      {(onOpenOnboarding || onResetStabilityHeatmap || (__DEV__ && onOpenPhase1Diagnostics)) ? (
        <View style={styles.sectionBlock}>
          <Text style={[styles.groupTitle, { color: tok.accentText, textAlign }]}>
            {t('settings.groupPlan')}
          </Text>
          <View style={[styles.list, { borderTopColor: tok.hairline }]}>
            {onOpenOnboarding ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('settings.editPlan')}
                onPress={() => {
                  triggerRatilHaptic('selection');
                  onOpenOnboarding();
                }}
                style={({ pressed }) => [
                  styles.row,
                  { borderBottomColor: tok.hairline },
                  pressed && { opacity: 0.75 },
                ]}
              >
                <View style={styles.rowText}>
                  <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                    {t('settings.editPlan')}
                  </Text>
                </View>
                <ChevronRight
                  size={16}
                  strokeWidth={1.85}
                  color={tok.textMuted}
                  style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined}
                />
              </Pressable>
            ) : null}

            {onResetStabilityHeatmap ? (
              <View style={[styles.row, { borderBottomColor: tok.hairline }]}>
                <View style={styles.rowText}>
                  <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                    {t('settings.resetProgress')}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={confirmReset ? t('common.tapToReset') : t('settings.resetProgress')}
                  disabled={listening}
                  onPress={() => {
                    triggerRatilHaptic('selection');
                    if (!confirmReset) {
                      setConfirmReset(true);
                      return;
                    }
                    setConfirmReset(false);
                    void onResetStabilityHeatmap();
                  }}
                  style={({ pressed }) => [
                    styles.themeChip,
                    {
                      backgroundColor: confirmReset ? tok.mistakeSoft : tok.surfaceChrome,
                      borderColor: confirmReset ? tok.mistake : tok.borderStrong,
                      opacity: listening ? 0.5 : pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.themeChipText,
                      { color: confirmReset ? tok.mistakeText : tok.accentText },
                    ]}
                  >
                    {confirmReset ? t('common.tapToReset') : t('common.reset')}
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {__DEV__ && onOpenPhase1Diagnostics ? (
              <View style={[styles.expandedPanel, { borderBottomColor: tok.hairline }]}>
                <RatilButton
                  label={t('settings.devCheck')}
                  theme={theme}
                  variant="outline"
                  onPress={onOpenPhase1Diagnostics}
                  fullWidth
                />
              </View>
            ) : null}
          </View>
        </View>
      ) : null}
      </View>
    </ScrollView>
  );
}

export function SettingsSheet({ visible, onClose, ...rest }: SettingsSheetProps) {
  const { t } = useI18n();
  return (
    <ReaderSheet visible={visible} title={t('menuHub.titleSettings')} theme={rest.theme} onClose={onClose}>
      <SettingsContent {...rest} />
    </ReaderSheet>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: 14,
  },
  content: {
    gap: 20,
  },
  sectionBlock: {
    gap: 8,
  },
  groupTitle: {
    fontFamily: FONT_FAMILIES.uiBold,
    fontSize: 12.5,
    lineHeight: 19,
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
    minWidth: 0,
    gap: 2,
  },
  rowTitle: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 14,
    lineHeight: 22,
  },
  rowSub: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12,
    lineHeight: 18,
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
    lineHeight: 18,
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
