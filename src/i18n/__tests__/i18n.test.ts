import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import ar from '@/i18n/ar.json';
import en from '@/i18n/en.json';
import {
  formatErrorClassLabel,
  formatGradeLabel,
  formatSurahName,
  getLanguage,
  interpolateTemplate,
  setLanguage,
  translate,
} from '@/i18n/useI18n';
import {
  createUxPersistenceStore,
  validateAppLanguage,
  type UxStorageAdapter,
} from '@/state/uxPersistence';

function extractPlaceholders(str: string): string[] {
  const matches = str.match(/\{\{(\w+)\}\}/g) ?? [];
  return [...new Set(matches)].sort();
}

function createMemoryStorage(initial: Record<string, string> = {}): UxStorageAdapter {
  const files = new Map<string, string>(Object.entries(initial));
  return {
    exists: (name) => files.has(name),
    readText: (name) => files.get(name) ?? null,
    writeText: (name, contents) => {
      files.set(name, contents);
      return true;
    },
  };
}

describe('Phase 2 i18n: EN / AR dictionaries, RTL helpers & copy purge', () => {
  afterEach(() => {
    setLanguage('en');
  });

  it('maintains 1:1 non-empty key and placeholder parity between en.json and ar.json', () => {
    const enKeys = Object.keys(en).sort();
    const arKeys = Object.keys(ar).sort();
    expect(arKeys).toEqual(enKeys);

    const typedEn = en as Record<string, string>;
    const typedAr = ar as Record<string, string>;

    for (const key of enKeys) {
      expect(typedEn[key]?.trim().length, `empty en key: ${key}`).toBeGreaterThan(0);
      expect(typedAr[key]?.trim().length, `empty ar key: ${key}`).toBeGreaterThan(0);
      expect(
        extractPlaceholders(typedAr[key]!),
        `placeholder mismatch for ${key}`
      ).toEqual(extractPlaceholders(typedEn[key]!));
    }
  });

  it('switches language cleanly across EN and AR and formats surahs, grades & mistakes', () => {
    expect(getLanguage()).toBe('en');
    expect(translate('en', 'modes.recite')).toBe('Recite');
    expect(translate('ar', 'modes.recite')).toBe('التسميع');
    expect(translate('en', 'modes.alternate')).toBe('Alternate');
    expect(translate('ar', 'modes.alternate')).toBe('التناوب');

    expect(formatSurahName(2, 'en')).toBe('Al-Baqarah');
    expect(formatSurahName(2, 'ar')).toBe('البقرة');
    expect(formatGradeLabel('Easy', 'ar')).toBe('متقن');
    expect(formatErrorClassLabel('wrong_word', 'ar')).toBe('كلمة خاطئة');
    expect(interpolateTemplate('Page {{page}}', { page: 42 })).toBe('Page 42');

    setLanguage('ar');
    expect(getLanguage()).toBe('ar');
    setLanguage('en');
    expect(getLanguage()).toBe('en');
  });

  it('persists language and hasCompletedOnboarding in uxPersistence with safe validation', () => {
    expect(validateAppLanguage('ar')).toBe('ar');
    expect(validateAppLanguage('fr')).toBe('en');

    const storage = createMemoryStorage();
    const store = createUxPersistenceStore(storage);
    expect(store.loadUxStateSync().language).toBe('en');
    expect(store.loadUxStateSync().hasCompletedOnboarding).toBe(false);

    store.patchUxState({ language: 'ar', hasCompletedOnboarding: true });
    store.flushUxStateSync();

    const restarted = createUxPersistenceStore(storage).loadUxStateSync();
    expect(restarted.language).toBe('ar');
    expect(restarted.hasCompletedOnboarding).toBe(true);
  });

  it('purges developer/jargon strings across i18n dictionaries and consumer UI screens', () => {
    const bannedPattern =
      /\b(KFGQPC\s*V4|Phase\s*1\s*Diagnostics|Sabaq|Sabqi|Manzil|FSRS|ONNX|Tilawa\s*Lite\s*v2)\b|#6B1D2F|#C96A7E/i;

    for (const [key, val] of [...Object.entries(en), ...Object.entries(ar)]) {
      expect(val, `banned jargon found in i18n key "${key}"`).not.toMatch(bannedPattern);
    }

    const uiFilesToAudit = [
      'src/ui/components/AyahActionSheet.tsx',
      'src/ui/components/AyahShareCard.tsx',
      'src/ui/components/JumpSheet.tsx',
      'src/ui/components/ModeActionBar.tsx',
      'src/ui/components/ModePickerPopover.tsx',
      'src/ui/components/SearchSheet.tsx',
      'src/ui/components/SettingsSheet.tsx',
      'src/ui/screens/DashboardScreen.tsx',
      'src/ui/screens/HeatmapScreen.tsx',
      'src/ui/screens/OnboardingScreen.tsx',
      'src/ui/screens/TestScreen.tsx',
    ];

    for (const relPath of uiFilesToAudit) {
      const fullPath = path.resolve(process.cwd(), relPath);
      const source = fs.readFileSync(fullPath, 'utf8');
      const jsxTextNodes = [...source.matchAll(/>([^<>{}]+)</g)].map((m) => m[1]!.trim());
      const stringLiterals = [...source.matchAll(/(['"`])((?:\\.|(?!\1).)*)\1/g)]
        .map((m) => m[2]!)
        .filter((s) => s !== 'sabaq' && s !== 'sabqi' && s !== 'manzil');

      for (const fragment of [...jsxTextNodes, ...stringLiterals]) {
        if (!fragment) continue;
        expect(fragment, `banned jargon "${fragment}" in ${relPath}`).not.toMatch(bannedPattern);
      }
    }
  });
});
