import React, { useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Check, ChevronDown, ChevronRight } from 'lucide-react-native';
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
  getRatilTokens,
  normalizeThemePreference,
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

type SettingsPickerKind = 'theme' | 'language' | 'reciter';

interface SettingsPickerOption {
  id: string;
  label: string;
  fontFamily?: string;
  selected: boolean;
  onSelect: () => void;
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
  const normalizedTheme = normalizeThemePreference(themeId);
  const [confirmReset, setConfirmReset] = useState(false);
  const [activePicker, setActivePicker] = useState<SettingsPickerKind>('theme');
  const [pickerVisible, setPickerVisible] = useState(false);
  const [aboutExpanded, setAboutExpanded] = useState(false);

  const openPicker = (kind: SettingsPickerKind) => {
    triggerRatilHaptic('selection');
    setActivePicker(kind);
    setPickerVisible(true);
  };
  const closePicker = () => setPickerVisible(false);

  const selectedQari = getQariById(defaultQariId);
  const selectedQariLabel = language === 'ar' ? selectedQari.nameAr : selectedQari.shortName;

  const getThemeLabel = (id: MushafThemeId) => {
    if (id === 'night' || id === 'black') return t('settings.themeNight');
    if (id === 'auto') return t('settings.themeAuto');
    return t('settings.themeIvory');
  };
  const activeThemeLabel = getThemeLabel(normalizedTheme);

  const languageChoices: { id: AppLanguage; label: string }[] = [
    { id: 'en', label: t('settings.langEn') },
    { id: 'ar', label: t('settings.langAr') },
  ];
  const activeLanguageChoice =
    languageChoices.find((opt) => opt.id === language) ?? languageChoices[0]!;

  const pickerConfig: {
    title: string;
    options: SettingsPickerOption[];
  } =
    activePicker === 'theme'
      ? {
          title: t('settings.theme'),
          options: MUSHAF_THEME_OPTIONS.map(({ id }) => {
            const active = normalizedTheme === id;
            return {
              id,
              label: getThemeLabel(id),
              selected: active,
              onSelect: () => {
                triggerRatilHaptic('selection');
                closePicker();
                onSelectTheme(id);
              },
            };
          }),
        }
      : activePicker === 'language'
        ? {
            title: t('settings.language'),
            options: languageChoices.map((opt) => {
              const active = language === opt.id;
              const isArabicOpt = opt.id === 'ar';
              return {
                id: opt.id,
                label: opt.label,
                fontFamily: isArabicOpt
                  ? active
                    ? FONT_FAMILIES.arabicUiSemiBold
                    : FONT_FAMILIES.arabicUiMedium
                  : active
                    ? FONT_FAMILIES.uiSemiBold
                    : FONT_FAMILIES.uiMedium,
                selected: active,
                onSelect: () => {
                  if (!active) {
                    triggerRatilHaptic('selection');
                  }
                  closePicker();
                  setLanguage(opt.id);
                },
              };
            }),
          }
        : {
            title: t('settings.defaultReciter'),
            options: QARI_CATALOG.map((reciter) => {
              const active = reciter.id === selectedQari.id;
              return {
                id: reciter.id,
                label: language === 'ar' ? reciter.nameAr : reciter.shortName,
                fontFamily:
                  language === 'ar'
                    ? active
                      ? FONT_FAMILIES.arabicUiSemiBold
                      : FONT_FAMILIES.arabicUiMedium
                    : active
                      ? FONT_FAMILIES.uiSemiBold
                      : FONT_FAMILIES.uiMedium,
                selected: active,
                onSelect: () => {
                  triggerRatilHaptic('selection');
                  closePicker();
                  onSelectDefaultQari?.(reciter.id);
                },
              };
            }),
          };

  const chevronFlip = isRTL ? { transform: [{ scaleX: -1 }] } : undefined;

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
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t('settings.theme')}: ${activeThemeLabel}`}
              onPress={() => openPicker('theme')}
              style={({ pressed }) => [
                styles.row,
                pressed && { backgroundColor: tok.roseVeil },
              ]}
            >
              <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                {t('settings.theme')}
              </Text>
              <View style={styles.trailingValueWrap}>
                <Text numberOfLines={1} style={[styles.trailingValueText, { color: tok.textMuted }]}>
                  {activeThemeLabel}
                </Text>
                <ChevronRight
                  size={16}
                  strokeWidth={1.85}
                  color={tok.textMuted}
                  style={chevronFlip}
                />
              </View>
            </Pressable>

            <View style={[styles.alignedHairline, { backgroundColor: tok.hairline }]} />

            {/* Language */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t('settings.language')}: ${activeLanguageChoice.label}`}
              onPress={() => openPicker('language')}
              style={({ pressed }) => [
                styles.row,
                pressed && { backgroundColor: tok.roseVeil },
              ]}
            >
              <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                {t('settings.language')}
              </Text>
              <View style={styles.trailingValueWrap}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.trailingValueText,
                    {
                      color: tok.textMuted,
                      fontFamily:
                        activeLanguageChoice.id === 'ar'
                          ? FONT_FAMILIES.arabicUiRegular
                          : FONT_FAMILIES.uiRegular,
                    },
                  ]}
                >
                  {activeLanguageChoice.label}
                </Text>
                <ChevronRight
                  size={16}
                  strokeWidth={1.85}
                  color={tok.textMuted}
                  style={chevronFlip}
                />
              </View>
            </Pressable>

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
            {/* Default Reciter (Qari) */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t('settings.defaultReciter')}: ${selectedQariLabel}`}
              onPress={() => openPicker('reciter')}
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
                <ChevronRight
                  size={16}
                  strokeWidth={1.85}
                  color={tok.textMuted}
                  style={chevronFlip}
                />
              </View>
            </Pressable>

            <View style={[styles.alignedHairline, { backgroundColor: tok.hairline }]} />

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
                    <View style={{ gap: 2 }}>
                      <Text style={[styles.rowSub, { color: tok.mistake, textAlign }]}>
                        {t('settings.speechIssue')}
                      </Text>
                      {engineError ? (
                        <Text
                          numberOfLines={3}
                          style={[styles.rowSub, { color: tok.textMuted, textAlign, fontSize: 11 }]}
                        >
                          {engineError}
                        </Text>
                      ) : null}
                    </View>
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
              accessibilityLabel={`${t('settings.aboutCredits')} v1.0.1`}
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
                  v1.0.1
                </Text>
                <ChevronDown
                  size={16}
                  strokeWidth={1.85}
                  color={tok.textMuted}
                  style={{
                    transform: [{ rotate: aboutExpanded ? '180deg' : '0deg' }],
                  }}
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
                    1.0.1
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

      <ReaderSheet
        visible={pickerVisible}
        title={pickerConfig.title}
        theme={theme}
        onClose={closePicker}
      >
        <ScrollView
          bounces={false}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.pickerScrollContent}
        >
          <View
            style={[
              styles.insetGroupCard,
              dirStyle,
              { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
            ]}
          >
            {pickerConfig.options.map((opt, idx) => (
              <React.Fragment key={opt.id}>
                {idx > 0 ? (
                  <View style={[styles.alignedHairline, { backgroundColor: tok.hairline }]} />
                ) : null}
                <Pressable
                  accessibilityRole="radio"
                  accessibilityLabel={opt.label}
                  accessibilityState={{ checked: opt.selected }}
                  onPress={opt.onSelect}
                  style={({ pressed }) => [
                    styles.pickerOptionRow,
                    opt.selected && { backgroundColor: tok.roseVeil },
                    pressed && !opt.selected && { backgroundColor: tok.surfaceElevated },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.pickerOptionLabel,
                      {
                        color: opt.selected ? tok.accentText : tok.mushafInk,
                        fontFamily:
                          opt.fontFamily ??
                          (opt.selected ? FONT_FAMILIES.uiSemiBold : FONT_FAMILIES.uiMedium),
                        textAlign,
                      },
                    ]}
                  >
                    {opt.label}
                  </Text>
                  {opt.selected ? (
                    <Check size={16} strokeWidth={2.2} color={tok.brandPrimary} />
                  ) : null}
                </Pressable>
              </React.Fragment>
            ))}
          </View>
        </ScrollView>
      </ReaderSheet>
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
  pickerScrollContent: {
    paddingBottom: 6,
  },
  pickerOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  pickerOptionLabel: {
    flex: 1,
    fontSize: 15,
    lineHeight: 21,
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
