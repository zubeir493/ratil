import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { getRatilDatabase } from '@/data/db';
import { getSurahMeta } from '@/data/mushafRepository';
import { groupPronunciationErrorClass, type PronunciationRuleGroup } from '@/engine/pronunciation';
import type { FSRSGradeName } from '@/hifdh/fsrsScheduler';
import {
  DEFAULT_APP_LANGUAGE,
  loadUxStateSync,
  patchUxState,
  type AppLanguage,
} from '@/state/uxPersistence';
import ar from './ar.json';
import en from './en.json';

export type { AppLanguage };
export type TranslationKey = keyof typeof en;
export type TranslationParams = Record<string, string | number>;

const DICTIONARIES: Record<AppLanguage, Record<string, string>> = {
  en,
  ar,
};

type LanguageListener = (lang: AppLanguage) => void;

const listeners = new Set<LanguageListener>();
let activeLanguageCache: AppLanguage | null = null;

function ensureLoadedLanguage(): AppLanguage {
  if (activeLanguageCache !== null) return activeLanguageCache;
  activeLanguageCache = loadUxStateSync().language ?? DEFAULT_APP_LANGUAGE;
  return activeLanguageCache;
}

/** Synchronously reads the persisted UI language (`'en' | 'ar'`). */
export function getLanguage(): AppLanguage {
  return ensureLoadedLanguage();
}

/**
 * Updates the active UI language immediately, persists to `ratil-ux-state.json`,
 * mirrors the choice in SQLite `app_settings`, and notifies all mounted subscribers.
 */
export function setLanguage(next: AppLanguage): void {
  const normalized: AppLanguage = next === 'ar' ? 'ar' : 'en';
  const prev = ensureLoadedLanguage();
  activeLanguageCache = normalized;
  patchUxState({ language: normalized });
  void getRatilDatabase()
    .then((db) => db.setSetting('app_language', normalized))
    .catch(() => {});
  if (prev !== normalized) {
    for (const listener of listeners) {
      listener(normalized);
    }
  }
}

/** Interpolates `{{param}}` placeholders in a localized string template. */
export function interpolateTemplate(
  template: string,
  params?: TranslationParams
): string {
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    const val = params[key];
    return val === undefined ? match : String(val);
  });
}

/** Pure synchronous translation helper usable outside React hooks/components. */
export function translate(
  lang: AppLanguage,
  key: TranslationKey,
  params?: TranslationParams
): string {
  const dict = DICTIONARIES[lang] ?? DICTIONARIES.en;
  const fallback = DICTIONARIES.en[key] ?? String(key);
  const template = dict[key] ?? fallback;
  return interpolateTemplate(template, params);
}

/** Translates using the currently active language without subscribing to React renders. */
export function tCurrent(key: TranslationKey, params?: TranslationParams): string {
  return translate(getLanguage(), key, params);
}

/** Formats a Surah display name in the active UI language (`Al-Baqarah` vs `البقرة`). */
export function formatSurahName(
  surahId: number,
  lang: AppLanguage = getLanguage()
): string {
  const meta = getSurahMeta(surahId);
  if (!meta) return translate(lang, 'common.surahNum', { surah: surahId });
  return lang === 'ar' ? meta.nameArabic : meta.nameSimple;
}

/** Maps internal FSRS grade labels to plain consumer-facing phrasing without FSRS jargon. */
export function formatGradeLabel(
  grade: FSRSGradeName | string | null | undefined,
  lang: AppLanguage = getLanguage()
): string {
  switch (grade) {
    case 'Again':
      return translate(lang, 'grade.again');
    case 'Hard':
      return translate(lang, 'grade.hard');
    case 'Easy':
      return translate(lang, 'grade.easy');
    case 'Good':
    default:
      return translate(lang, 'grade.good');
  }
}

/** Translates Tajweed/pronunciation rule group names cleanly into EN/AR. */
export function formatTajweedRuleLabel(
  ruleGroup: PronunciationRuleGroup,
  lang: AppLanguage = getLanguage(),
  variant: 'full' | 'chip' = 'full'
): string {
  switch (ruleGroup) {
    case 'makharij':
      return translate(lang, 'tajweed.ruleMakharij');
    case 'harakat':
      return translate(lang, 'tajweed.ruleHarakat');
    case 'shadda':
      return translate(lang, 'tajweed.ruleShadda');
    case 'madd':
      return translate(lang, variant === 'chip' ? 'tajweed.ruleMaddChip' : 'tajweed.ruleMadd');
    case 'tafkheem':
      return translate(lang, 'tajweed.ruleTafkheem');
    case 'ghunna':
      return translate(lang, 'tajweed.ruleGhunna');
    case 'qalqalah':
      return translate(lang, 'tajweed.ruleQalqalah');
  }
}

/** Translates checker error classes cleanly into EN/AR. */
export function formatErrorClassLabel(
  errorClass: string | null | undefined,
  lang: AppLanguage = getLanguage()
): string {
  switch (errorClass) {
    case 'wrong_word':
      return translate(lang, 'mistakes.wrongWord');
    case 'omitted_word':
      return translate(lang, 'mistakes.missedWord');
    case 'added_word':
      return translate(lang, 'mistakes.extraWord');
    case 'skipped_passage':
      return translate(lang, 'mistakes.skippedAyah');
    default: {
      const ruleGroup = errorClass ? groupPronunciationErrorClass(errorClass) : null;
      if (ruleGroup) {
        return formatTajweedRuleLabel(ruleGroup, lang);
      }
      return translate(lang, 'mistakes.correction');
    }
  }
}

export interface UseI18nResult {
  language: AppLanguage;
  isRTL: boolean;
  dirStyle: { direction: 'rtl' | 'ltr' };
  writingDirection: 'rtl' | 'ltr';
  textAlign: 'right' | 'left';
  t: (key: TranslationKey, params?: TranslationParams) => string;
  setLanguage: (next: AppLanguage) => void;
  formatSurahName: (surahId: number) => string;
  formatGradeLabel: (grade: FSRSGradeName | string | null | undefined) => string;
  formatErrorClassLabel: (errorClass: string | null | undefined) => string;
}

/** Reactive localization hook providing `t(key)`, persisted `'en' | 'ar'`, and RTL helpers. */
export function useI18n(): UseI18nResult {
  const [language, setLocalLanguage] = useState<AppLanguage>(() => ensureLoadedLanguage());

  useEffect(() => {
    const onChange: LanguageListener = (next) => {
      setLocalLanguage(next);
    };
    listeners.add(onChange);
    // Sync once in case `setLanguage` ran between render and effect mount
    const current = ensureLoadedLanguage();
    if (current !== language) {
      setLocalLanguage(current);
    }
    return () => {
      listeners.delete(onChange);
    };
  }, [language]);

  const t = useCallback(
    (key: TranslationKey, params?: TranslationParams) => translate(language, key, params),
    [language]
  );

  const surahName = useCallback(
    (surahId: number) => formatSurahName(surahId, language),
    [language]
  );

  const gradeLabel = useCallback(
    (grade: FSRSGradeName | string | null | undefined) => formatGradeLabel(grade, language),
    [language]
  );

  const errorClassLabel = useCallback(
    (errorClass: string | null | undefined) => formatErrorClassLabel(errorClass, language),
    [language]
  );

  const isRTL = language === 'ar';

  return {
    language,
    isRTL,
    dirStyle: { direction: isRTL ? 'rtl' : 'ltr' },
    writingDirection: isRTL ? 'rtl' : 'ltr',
    // React Native Android's TextLayoutManager & TextAttributeProps mirror 'right' into LEFT
    // when parent Yoga `direction: 'rtl'` is active without native `I18nManager.forceRTL`.
    textAlign: isRTL ? (Platform.OS === 'android' ? 'left' : 'right') : 'left',
    t,
    setLanguage,
    formatSurahName: surahName,
    formatGradeLabel: gradeLabel,
    formatErrorClassLabel: errorClassLabel,
  };
}

/** Exposes both translation dictionaries for key-parity validation in tests. */
export const I18N_DICTIONARIES = DICTIONARIES;
