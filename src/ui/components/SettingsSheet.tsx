import React, { useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Check, ChevronDown, ChevronRight, Languages, Moon, Sun } from 'lucide-react-native';
import type { TilawaModelInfo } from '@tilawa/core';
import { DEFAULT_QARI_ID, QARI_CATALOG, getQariById } from '@/audio/qariAudio';
import {
  DEFAULT_PRONUNCIATION_CLASSES,
  PRONUNCIATION_FEEDBACK_MODES,
  type PronunciationFeedbackMode,
  type PronunciationRuleGroup,
} from '@/engine/pronunciation';
import { RatilSwitch } from '@/components/ui';
import { formatTajweedRuleLabel, useI18n, type AppLanguage } from '@/i18n/useI18n';
import { triggerRatilHaptic } from '@/theme/motion';
import {
  FONT_FAMILIES,
  MUSHAF_THEME_OPTIONS,
  RADII,
  RATIL_DARK_TOKENS,
  RATIL_LIGHT_TOKENS,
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
  pronunciationFeedback?: PronunciationFeedbackMode;
  pronunciationClasses?: readonly PronunciationRuleGroup[];
  defaultQariId?: string;
  planJuzCount?: number;
  planRevisionPages?: number;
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
  onChangePronunciationFeedback?: (mode: PronunciationFeedbackMode) => void;
  onTogglePronunciationClass?: (ruleGroup: PronunciationRuleGroup) => void;
  onSelectDefaultQari?: (id: string) => void;
  onResetStabilityHeatmap?: () => Promise<void> | void;
  onOpenOnboarding?: () => void;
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
  pronunciationFeedback = 'off',
  pronunciationClasses = DEFAULT_PRONUNCIATION_CLASSES,
  defaultQariId = DEFAULT_QARI_ID,
  planJuzCount,
  planRevisionPages,
  isPreparingModel,
  listening,
  engineError,
  onSelectTheme,
  onToggleBurgundyAyahMarks,
  onToggleVibrateOnMistake,
  onTogglePauseOnMistake,
  onToggleStabilityHeatmap,
  onChangePronunciationFeedback,
  onTogglePronunciationClass,
  onSelectDefaultQari,
  onResetStabilityHeatmap,
  onOpenOnboarding,
}: SettingsContentProps) {
  const tok = getRatilTokens(theme);
  const { language, isRTL, dirStyle, textAlign, t, setLanguage } = useI18n();
  const normalizedTheme = normalizeThemeId(themeId);
  const [confirmReset, setConfirmReset] = useState(false);
  const [reciterExpanded, setReciterExpanded] = useState(false);
  const [aboutExpanded, setAboutExpanded] = useState(false);

  const selectedQari = getQariById(defaultQariId);
  const selectedQariLabel = language === 'ar' ? selectedQari.nameAr : selectedQari.shortName;

  const languageChoices: { id: AppLanguage; label: string }[] = [
    { id: 'en', label: t('settings.langEn') },
    { id: 'ar', label: t('settings.langAr') },
  ];

  const showPlanSection = Boolean(onOpenOnboarding || onResetStabilityHeatmap);

  return (
    <ScrollView
      bounces={false}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.scrollContent}
    >
      <View style={[styles.content, dirStyle]}>
        {/* Section 1: Reading */}
        <View style={styles.sectionBlock}>
          <Text style={[styles.groupTitle, { color: tok.textMuted, textAlign }]}>
            {t('settings.groupAppearance')}
          </Text>
          <View
            style={[
              styles.insetGroupCard,
              { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
            ]}
          >
            {/* Theme */}
            <View style={styles.stackedBlock}>
              <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                {t('settings.theme')}
              </Text>
              <View style={styles.themeCardRow}>
                {MUSHAF_THEME_OPTIONS.map(({ id }) => {
                  const active = normalizedTheme === id;
                  const isNight = id === 'night';
                  const swatch = isNight ? RATIL_DARK_TOKENS : RATIL_LIGHT_TOKENS;
                  const label = isNight ? t('settings.themeNight') : t('settings.themeIvory');
                  const ThemeIcon = isNight ? Moon : Sun;
                  return (
                    <Pressable
                      key={id}
                      accessibilityRole="radio"
                      accessibilityLabel={label}
                      accessibilityState={{ checked: active }}
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        onSelectTheme(id);
                      }}
                      style={({ pressed }) => [
                        styles.themeCard,
                        {
                          backgroundColor: active ? tok.roseVeil : tok.surfaceChrome,
                          borderColor: active ? tok.brandPrimary : tok.hairline,
                          borderWidth: active ? 1.5 : 1,
                          opacity: pressed && !active ? 0.85 : 1,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.themeSwatch,
                          {
                            backgroundColor: swatch.mushafPaper,
                            borderColor: swatch.hairline,
                          },
                        ]}
                      >
                        <View style={styles.themeSwatchHeader}>
                          <View
                            style={[
                              styles.themeSwatchAccent,
                              { backgroundColor: swatch.brandPrimary },
                            ]}
                          />
                          <View
                            style={[
                              styles.themeSwatchGoldDot,
                              { backgroundColor: swatch.brandGold },
                            ]}
                          />
                        </View>
                        <View style={styles.themeSwatchLines}>
                          <View
                            style={[
                              styles.themeSwatchLineLong,
                              { backgroundColor: swatch.mushafInk },
                            ]}
                          />
                          <View
                            style={[
                              styles.themeSwatchLineShort,
                              { backgroundColor: swatch.textMuted },
                            ]}
                          />
                        </View>
                      </View>

                      <View style={styles.themeCardFooter}>
                        <View style={styles.themeCardLabelWrap}>
                          <ThemeIcon
                            size={14}
                            strokeWidth={1.9}
                            color={active ? tok.accentText : tok.textMuted}
                          />
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.themeCardLabel,
                              {
                                color: active ? tok.accentText : tok.textSecondary,
                                fontFamily: active
                                  ? FONT_FAMILIES.uiSemiBold
                                  : FONT_FAMILIES.uiMedium,
                              },
                            ]}
                          >
                            {label}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.themeRadioDot,
                            active
                              ? {
                                  backgroundColor: tok.brandPrimary,
                                  borderColor: tok.brandPrimary,
                                }
                              : {
                                  backgroundColor: 'transparent',
                                  borderColor: tok.borderStrong,
                                },
                          ]}
                        >
                          {active ? (
                            <Check size={11} strokeWidth={2.75} color={tok.onBrand} />
                          ) : null}
                        </View>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={[styles.alignedHairline, { backgroundColor: tok.hairline }]} />

            {/* Burgundy Ayah Marks */}
            <View style={styles.row}>
              <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                {t('settings.burgundyMarks')}
              </Text>
              <RatilSwitch
                value={burgundyAyahMarks}
                theme={theme}
                accessibilityLabel={t('settings.burgundyMarks')}
                onValueChange={(next) => onToggleBurgundyAyahMarks?.(next)}
              />
            </View>

            <View style={[styles.alignedHairline, { backgroundColor: tok.hairline }]} />

            {/* Language */}
            <View style={styles.stackedBlock}>
              <View style={styles.stackedHeaderRow}>
                <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                  {t('settings.language')}
                </Text>
                <Languages size={15} strokeWidth={1.75} color={tok.textMuted} />
              </View>
              <View
                style={[
                  styles.segmentTrack,
                  {
                    backgroundColor: tok.isDark ? tok.surfaceElevated : '#F4EFF1',
                    borderColor: tok.hairline,
                  },
                ]}
              >
                {languageChoices.map((opt) => {
                  const active = language === opt.id;
                  const isArabicOpt = opt.id === 'ar';
                  return (
                    <Pressable
                      key={opt.id}
                      accessibilityRole="radio"
                      accessibilityLabel={opt.label}
                      accessibilityState={{ checked: active }}
                      onPress={() => {
                        if (!active) {
                          triggerRatilHaptic('selection');
                        }
                        setLanguage(opt.id);
                      }}
                      style={[
                        styles.segmentOption,
                        active && [
                          styles.segmentOptionActive,
                          {
                            backgroundColor: tok.surfaceChrome,
                            borderColor: tok.hairline,
                          },
                          Platform.select({
                            ios: {
                              shadowColor: '#1A1718',
                              shadowOpacity: 0.08,
                              shadowRadius: 3,
                              shadowOffset: { width: 0, height: 1 },
                            },
                            android: {
                              elevation: 1,
                            },
                            default: {},
                          }),
                        ],
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.segmentOptionText,
                          {
                            color: active ? tok.accentText : tok.textMuted,
                            fontFamily: isArabicOpt
                              ? active
                                ? FONT_FAMILIES.arabicUiSemiBold
                                : FONT_FAMILIES.arabicUiMedium
                              : active
                                ? FONT_FAMILIES.uiSemiBold
                                : FONT_FAMILIES.uiMedium,
                          },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>
        </View>

        {/* Section 2: Recitation */}
        <View style={styles.sectionBlock}>
          <Text style={[styles.groupTitle, { color: tok.textMuted, textAlign }]}>
            {t('settings.groupRecitation')}
          </Text>
          <View
            style={[
              styles.insetGroupCard,
              { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
            ]}
          >
            <View style={styles.row}>
              <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                {t('settings.vibrateOnMistake')}
              </Text>
              <RatilSwitch
                value={vibrateOnMistake}
                theme={theme}
                accessibilityLabel={t('settings.vibrateOnMistake')}
                onValueChange={onToggleVibrateOnMistake}
              />
            </View>

            <View style={[styles.alignedHairline, { backgroundColor: tok.hairline }]} />

            <View style={styles.row}>
              <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                {t('settings.pauseOnMistake')}
              </Text>
              <RatilSwitch
                value={pauseOnMistake}
                theme={theme}
                accessibilityLabel={t('settings.pauseOnMistake')}
                onValueChange={onTogglePauseOnMistake}
              />
            </View>

            <View style={[styles.alignedHairline, { backgroundColor: tok.hairline }]} />

            <View style={styles.row}>
              <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                {t('settings.mistakeHighlights')}
              </Text>
              <RatilSwitch
                value={showStabilityHeatmap}
                theme={theme}
                accessibilityLabel={t('settings.mistakeHighlights')}
                onValueChange={onToggleStabilityHeatmap}
              />
            </View>

            <View style={[styles.alignedHairline, { backgroundColor: tok.hairline }]} />

            {/* Default Reciter (Qari) */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t('settings.defaultReciter')}: ${selectedQariLabel}`}
              accessibilityState={{ expanded: reciterExpanded }}
              onPress={() => {
                triggerRatilHaptic('selection');
                setReciterExpanded((prev) => !prev);
              }}
              style={({ pressed }) => [
                styles.row,
                pressed && { backgroundColor: tok.roseVeil },
              ]}
            >
              <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                {t('settings.defaultReciter')}
              </Text>
              <View style={styles.trailingValueWrap}>
                <Text numberOfLines={1} style={[styles.trailingValueText, { color: tok.textMuted }]}>
                  {selectedQariLabel}
                </Text>
                <ChevronDown
                  size={16}
                  strokeWidth={1.85}
                  color={tok.textMuted}
                  style={{ transform: [{ rotate: reciterExpanded ? '180deg' : '0deg' }] }}
                />
              </View>
            </Pressable>

            {reciterExpanded && (
              <View style={[styles.qariAccordion, { backgroundColor: tok.surfaceChrome }]}>
                {QARI_CATALOG.map((reciter, idx) => {
                  const selected = reciter.id === selectedQari.id;
                  const displayName = language === 'ar' ? reciter.nameAr : reciter.shortName;
                  return (
                    <React.Fragment key={reciter.id}>
                      <View
                        style={[
                          idx === 0 ? styles.fullHairline : styles.qariSubHairline,
                          { backgroundColor: tok.hairline },
                        ]}
                      />
                      <Pressable
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        onPress={() => {
                          triggerRatilHaptic('selection');
                          setReciterExpanded(false);
                          onSelectDefaultQari?.(reciter.id);
                        }}
                        style={({ pressed }) => [
                          styles.qariOptionRow,
                          selected && { backgroundColor: tok.roseVeil },
                          pressed && !selected && { opacity: 0.78 },
                        ]}
                      >
                        <Text
                          style={[
                            styles.qariOptionLabel,
                            {
                              color: selected ? tok.accentText : tok.mushafInk,
                              textAlign,
                            },
                          ]}
                        >
                          {displayName}
                        </Text>
                        {selected ? (
                          <Check size={16} strokeWidth={2.2} color={tok.brandPrimary} />
                        ) : null}
                      </Pressable>
                    </React.Fragment>
                  );
                })}
              </View>
            )}

            {(isPreparingModel || engineError) && (
              <>
                <View style={[styles.alignedHairline, { backgroundColor: tok.hairline }]} />
                <View style={styles.statusFooterRow}>
                  {isPreparingModel ? (
                    <View style={styles.busyRow}>
                      <ActivityIndicator size="small" color={tok.brandPrimary} />
                      <Text style={[styles.rowSub, { color: tok.textMuted, textAlign }]}>
                        {t('settings.preparingSpeech')}
                      </Text>
                    </View>
                  ) : (
                    <Text style={[styles.rowSub, { color: tok.mistake, textAlign }]}>
                      {t('settings.speechIssue')}
                    </Text>
                  )}
                </View>
              </>
            )}
          </View>
        </View>

        {/* Section 2b: Tajweed & Pronunciation */}
        <View style={styles.sectionBlock}>
          <Text style={[styles.groupTitle, { color: tok.textMuted, textAlign }]}>
            {t('tajweed.settingsTitle')}
          </Text>
          <View
            style={[
              styles.insetGroupCard,
              { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
            ]}
          >
            <View style={styles.row}>
              <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                {t('tajweed.modeLabel')}
              </Text>
              <View style={styles.pillGroup}>
                {PRONUNCIATION_FEEDBACK_MODES.map((modeOpt) => {
                  const active = pronunciationFeedback === modeOpt;
                  const labelKey =
                    modeOpt === 'off'
                      ? 'tajweed.modeOff'
                      : modeOpt === 'review'
                        ? 'tajweed.modeReview'
                        : 'tajweed.modeLive';
                  return (
                    <Pressable
                      key={modeOpt}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        onChangePronunciationFeedback?.(modeOpt);
                      }}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? tok.brandPrimary : tok.surfaceChrome,
                          borderColor: active ? tok.brandPrimary : tok.hairline,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          { color: active ? tok.onBrand : tok.textSecondary },
                        ]}
                      >
                        {t(labelKey)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {pronunciationFeedback !== 'off' ? (
              <>
                <View style={[styles.alignedHairline, { backgroundColor: tok.hairline }]} />
                <View style={styles.tajweedRulesBlock}>
                  <Text style={[styles.rowSub, { color: tok.textMuted, textAlign }]}>
                    {t('tajweed.rulesLabel')}
                  </Text>
                  <View style={[styles.tajweedChipWrap, dirStyle]}>
                    {DEFAULT_PRONUNCIATION_CLASSES.map((ruleGroup) => {
                      const active = pronunciationClasses.includes(ruleGroup);
                      const isLastActiveRule = active && pronunciationClasses.length <= 1;
                      return (
                        <Pressable
                          key={ruleGroup}
                          disabled={isLastActiveRule}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: active, disabled: isLastActiveRule }}
                          onPress={() => {
                            triggerRatilHaptic('selection');
                            onTogglePronunciationClass?.(ruleGroup);
                          }}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active ? tok.goldTintBg : tok.surfaceChrome,
                              borderColor: active ? tok.goldTintBorder : tok.hairline,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.chipText,
                              { color: active ? tok.brandGoldText : tok.textSecondary },
                            ]}
                          >
                            {formatTajweedRuleLabel(ruleGroup, language, 'chip')}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              </>
            ) : null}

            <View style={[styles.fullHairline, { backgroundColor: tok.hairline }]} />
            <View style={styles.statusFooterRow}>
              <Text style={[styles.rowSub, { color: tok.textMuted, textAlign }]}>
                {listening ? t('tajweed.appliesNextRecitation') : t('tajweed.murattalNote')}
              </Text>
            </View>
          </View>
        </View>

        {/* Section 3: My Plan */}
        {showPlanSection ? (
          <View style={styles.sectionBlock}>
            <Text style={[styles.groupTitle, { color: tok.textMuted, textAlign }]}>
              {t('settings.groupPlan')}
            </Text>
            <View
              style={[
                styles.insetGroupCard,
                { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
              ]}
            >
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
                    pressed && { backgroundColor: tok.roseVeil },
                  ]}
                >
                  <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                    {t('settings.editPlan')}
                  </Text>
                  <View style={styles.trailingValueWrap}>
                    {planJuzCount !== undefined && planRevisionPages !== undefined ? (
                      <Text numberOfLines={1} style={[styles.trailingValueText, { color: tok.textMuted }]}>
                        {t('settings.editPlanSummary', {
                          juz: planJuzCount,
                          rev: planRevisionPages,
                        })}
                      </Text>
                    ) : null}
                    <ChevronRight
                      size={16}
                      strokeWidth={1.85}
                      color={tok.textMuted}
                      style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined}
                    />
                  </View>
                </Pressable>
              ) : null}

              {onOpenOnboarding && onResetStabilityHeatmap ? (
                <View style={[styles.alignedHairline, { backgroundColor: tok.hairline }]} />
              ) : null}

              {onResetStabilityHeatmap ? (
                <View style={styles.row}>
                  <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                    {t('settings.resetProgress')}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      confirmReset ? t('common.tapToReset') : t('settings.resetProgress')
                    }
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
                      styles.chip,
                      {
                        backgroundColor: confirmReset ? tok.mistakeSoft : tok.surfaceChrome,
                        borderColor: confirmReset ? tok.mistake : tok.borderStrong,
                        opacity: listening ? 0.5 : pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        { color: confirmReset ? tok.mistakeText : tok.accentText },
                      ]}
                    >
                      {confirmReset ? t('common.tapToReset') : t('common.reset')}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          </View>
        ) : null}

        {/* Section 4: About & Credits */}
        <View style={styles.sectionBlock}>
          <Text style={[styles.groupTitle, { color: tok.textMuted, textAlign }]}>
            {t('settings.groupAbout')}
          </Text>
          <View
            style={[
              styles.insetGroupCard,
              { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t('settings.aboutCredits')} v1.0.0`}
              accessibilityState={{ expanded: aboutExpanded }}
              onPress={() => {
                triggerRatilHaptic('selection');
                setAboutExpanded((prev) => !prev);
              }}
              style={({ pressed }) => [
                styles.row,
                pressed && { backgroundColor: tok.roseVeil },
              ]}
            >
              <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                {t('settings.aboutCredits')}
              </Text>
              <View style={styles.trailingValueWrap}>
                <Text numberOfLines={1} style={[styles.trailingValueText, { color: tok.textMuted }]}>
                  v1.0.0
                </Text>
                <ChevronDown
                  size={16}
                  strokeWidth={1.85}
                  color={tok.textMuted}
                  style={{ transform: [{ rotate: aboutExpanded ? '180deg' : '0deg' }] }}
                />
              </View>
            </Pressable>

            {aboutExpanded ? (
              <View style={[styles.qariAccordion, { backgroundColor: tok.surfaceChrome }]}>
                <View style={[styles.fullHairline, { backgroundColor: tok.hairline }]} />
                <View style={styles.aboutCreditRow}>
                  <Text style={[styles.aboutCreditLabel, { color: tok.textMuted, textAlign }]}>
                    {t('settings.aboutVersionLabel')}
                  </Text>
                  <Text
                    selectable
                    style={[
                      styles.aboutCreditValue,
                      { color: tok.mushafInk, textAlign: isRTL ? 'left' : 'right' },
                    ]}
                  >
                    1.0.0
                  </Text>
                </View>

                {[
                  {
                    label: t('settings.aboutRecitationLabel'),
                    value: 'Tilawa',
                    url: 'https://tilawa.dev',
                  },
                  {
                    label: t('settings.aboutQuranDataLabel'),
                    value: 'Quran Universal Library',
                    url: 'https://qul.tarteel.ai',
                  },
                  {
                    label: t('settings.aboutAudioLabel'),
                    value: 'EveryAyah',
                    url: 'https://everyayah.com',
                  },
                  {
                    label: t('settings.aboutTimingsLabel'),
                    value: 'Quran.com',
                    url: 'https://quran.com',
                  },
                  {
                    label: t('settings.aboutDevelopedBy'),
                    value: 'ZubeyrPro',
                    url: 'https://zubeyr.pro',
                  },
                ].map((item) => (
                  <React.Fragment key={item.label}>
                    <View style={[styles.qariSubHairline, { backgroundColor: tok.hairline }]} />
                    <Pressable
                      accessibilityRole="link"
                      accessibilityLabel={`${item.label}: ${item.value}`}
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        void Linking.openURL(item.url);
                      }}
                      style={({ pressed }) => [
                        styles.aboutCreditRow,
                        pressed && { backgroundColor: tok.roseVeil },
                      ]}
                    >
                      <Text style={[styles.aboutCreditLabel, { color: tok.textMuted, textAlign }]}>
                        {item.label}
                      </Text>
                      <Text
                        numberOfLines={2}
                        style={[
                          styles.aboutLinkText,
                          { color: tok.accentText, textAlign: isRTL ? 'left' : 'right' },
                        ]}
                      >
                        {item.value}
                      </Text>
                    </Pressable>
                  </React.Fragment>
                ))}
              </View>
            ) : null}
          </View>
        </View>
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
    paddingBottom: 16,
  },
  content: {
    gap: 20,
  },
  sectionBlock: {
    gap: 8,
  },
  groupTitle: {
    fontFamily: FONT_FAMILIES.uiBold,
    fontSize: 12,
    lineHeight: 18,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    paddingHorizontal: 4,
  },
  insetGroupCard: {
    borderRadius: RADII.card,
    borderWidth: 1,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 13,
    gap: 12,
  },
  rowTitle: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 14.5,
    lineHeight: 21,
    flexShrink: 1,
  },
  rowSub: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12,
    lineHeight: 18,
  },
  alignedHairline: {
    height: StyleSheet.hairlineWidth,
    marginStart: 16,
  },
  fullHairline: {
    height: StyleSheet.hairlineWidth,
  },
  pillGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stackedBlock: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 10,
  },
  stackedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  themeCardRow: {
    flexDirection: 'row',
    gap: 10,
  },
  themeCard: {
    flex: 1,
    borderRadius: RADII.control,
    padding: 8,
    gap: 8,
  },
  themeSwatch: {
    height: 44,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 8,
    justifyContent: 'space-between',
  },
  themeSwatchHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  themeSwatchAccent: {
    width: '38%',
    height: 3,
    borderRadius: 2,
  },
  themeSwatchGoldDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  themeSwatchLines: {
    gap: 4,
  },
  themeSwatchLineLong: {
    width: '84%',
    height: 2.5,
    borderRadius: 2,
    opacity: 0.72,
  },
  themeSwatchLineShort: {
    width: '58%',
    height: 2.5,
    borderRadius: 2,
    opacity: 0.45,
  },
  themeCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    gap: 6,
  },
  themeCardLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  themeCardLabel: {
    fontSize: 13.5,
    lineHeight: 19,
  },
  themeRadioDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.25,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentTrack: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: RADII.segmented,
    padding: 3,
    gap: 3,
  },
  segmentOption: {
    flex: 1,
    minHeight: 38,
    borderRadius: RADII.segmentItem,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentOptionActive: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  segmentOptionText: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADII.chip,
    borderWidth: 1,
  },
  chipText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
    lineHeight: 18,
  },
  tajweedRulesBlock: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
  },
  tajweedChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  trailingValueWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '58%',
  },
  trailingValueText: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 13,
    lineHeight: 19,
  },
  qariAccordion: {
    paddingBottom: 2,
  },
  qariSubHairline: {
    height: StyleSheet.hairlineWidth,
    marginStart: 24,
  },
  qariOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 11,
    gap: 10,
  },
  qariOptionLabel: {
    flex: 1,
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 13.5,
    lineHeight: 20,
  },
  statusFooterRow: {
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  busyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  devActionWrap: {
    paddingTop: 2,
  },
  aboutCreditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 10.5,
    gap: 12,
  },
  aboutCreditLabel: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 12.5,
    lineHeight: 18,
    flexShrink: 0,
  },
  aboutCreditValue: {
    flex: 1,
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12.5,
    lineHeight: 18,
  },
  aboutLinkText: {
    flex: 1,
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
    lineHeight: 18,
    textDecorationLine: 'underline',
  },
});
