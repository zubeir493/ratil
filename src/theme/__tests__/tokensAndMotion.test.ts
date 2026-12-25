import { describe, expect, it, vi } from 'vitest';
import * as Haptics from 'expo-haptics';
import {
  FONT_FAMILIES,
  RATIL_DARK_TOKENS,
  RATIL_LIGHT_TOKENS,
  THEMES,
  getRatilTokens,
  normalizeThemeId,
  normalizeThemePreference,
  resolveThemeMode,
} from '@/theme/tokens';
import { MOTION_SPRINGS, MOTION_TIMINGS, triggerRatilHaptic } from '@/theme/motion';

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const bright = Math.max(lumA, lumB);
  const dark = Math.min(lumA, lumB);
  return (bright + 0.05) / (dark + 0.05);
}

const LEGACY_TARTEEL_HEXES = new Set([
  '#285E48',
  '#B4DFC9',
  '#10B981',
  '#0F766E',
  '#3869A2',
  '#AACFFF',
  '#DFEFFF',
  '#0B0F14',
  '#343A40',
  '#000000',
]);

describe('Ratil design tokens and typography', () => {
  it('defines canonical Archival Ivory and Night Parchment brand hexes', () => {
    expect(RATIL_LIGHT_TOKENS.brandPrimary).toBe('#6B1D2F');
    expect(RATIL_LIGHT_TOKENS.brandPressed).toBe('#4A1120');
    expect(RATIL_LIGHT_TOKENS.accentText).toBe('#561423');
    expect(RATIL_LIGHT_TOKENS.brandGold).toBe('#B88E49');
    expect(RATIL_LIGHT_TOKENS.mushafPaper).toBe('#FAF8F4');
    expect(RATIL_LIGHT_TOKENS.surfaceChrome).toBe('#FFFFFF');
    expect(RATIL_LIGHT_TOKENS.surfaceElevated).toBe('#F1EAE6');
    expect(RATIL_LIGHT_TOKENS.roseVeil).toBe('#F7EFF1');
    expect(RATIL_LIGHT_TOKENS.roseVeilStrong).toBe('#F3E6EA');
    expect(RATIL_LIGHT_TOKENS.mushafInk).toBe('#1A1718');
    expect(RATIL_LIGHT_TOKENS.correct).toBe('#2E6F56');
    expect(RATIL_LIGHT_TOKENS.hesitation).toBe('#9A6418');
    expect(RATIL_LIGHT_TOKENS.mistake).toBe('#B83232');

    expect(RATIL_DARK_TOKENS.mushafPaper).toBe('#121011');
    expect(RATIL_DARK_TOKENS.surfaceChrome).toBe('#1E191B');
    expect(RATIL_DARK_TOKENS.brandPrimary).toBe('#932942');
    expect(RATIL_DARK_TOKENS.brandPressed).toBe('#6B1D2F');
    expect(RATIL_DARK_TOKENS.onBrand).toBe('#FFFFFF');
    expect(RATIL_DARK_TOKENS.brandGold).toBe('#D8B16A');
    expect(RATIL_DARK_TOKENS.mushafInk).toBe('#EDE8E6');
    expect(RATIL_DARK_TOKENS.correct).toBe('#58A887');
    expect(RATIL_DARK_TOKENS.hesitation).toBe('#DDA452');
    expect(RATIL_DARK_TOKENS.mistake).toBe('#E56B6B');
  });

  it('contains zero legacy Tarteel hex defaults in any theme token or palette', () => {
    for (const tokens of [RATIL_LIGHT_TOKENS, RATIL_DARK_TOKENS]) {
      for (const value of Object.values(tokens)) {
        if (typeof value === 'string' && value.startsWith('#')) {
          expect(LEGACY_TARTEEL_HEXES.has(value.toUpperCase())).toBe(false);
        }
      }
    }
    for (const palette of Object.values(THEMES)) {
      for (const value of Object.values(palette)) {
        if (typeof value === 'string' && value.startsWith('#')) {
          expect(LEGACY_TARTEEL_HEXES.has(value.toUpperCase())).toBe(false);
        }
      }
    }
  });

  it('satisfies WCAG contrast thresholds across Archival Ivory and Night Parchment pairs', () => {
    expect(contrastRatio(RATIL_LIGHT_TOKENS.mushafInk, RATIL_LIGHT_TOKENS.mushafPaper)).toBeGreaterThanOrEqual(14);
    expect(contrastRatio(RATIL_LIGHT_TOKENS.brandPrimary, RATIL_LIGHT_TOKENS.mushafPaper)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(RATIL_LIGHT_TOKENS.accentText, RATIL_LIGHT_TOKENS.roseVeil)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(RATIL_LIGHT_TOKENS.onBrand, RATIL_LIGHT_TOKENS.brandPrimary)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(RATIL_LIGHT_TOKENS.textSecondary, RATIL_LIGHT_TOKENS.surfaceChrome)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(RATIL_LIGHT_TOKENS.textMuted, RATIL_LIGHT_TOKENS.mushafPaper)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(RATIL_LIGHT_TOKENS.correctText, RATIL_LIGHT_TOKENS.correctSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(RATIL_LIGHT_TOKENS.hesitationText, RATIL_LIGHT_TOKENS.hesitationSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(RATIL_LIGHT_TOKENS.mistakeText, RATIL_LIGHT_TOKENS.mistakeSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(RATIL_LIGHT_TOKENS.dangerText, RATIL_LIGHT_TOKENS.dangerBg)).toBeGreaterThanOrEqual(4.5);

    expect(contrastRatio(RATIL_DARK_TOKENS.mushafInk, RATIL_DARK_TOKENS.mushafPaper)).toBeGreaterThanOrEqual(14);
    expect(contrastRatio(RATIL_DARK_TOKENS.accentText, RATIL_DARK_TOKENS.roseVeil)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(RATIL_DARK_TOKENS.accentText, RATIL_DARK_TOKENS.surfaceChrome)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(RATIL_DARK_TOKENS.onBrand, RATIL_DARK_TOKENS.brandPrimary)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(RATIL_DARK_TOKENS.textMuted, RATIL_DARK_TOKENS.surfaceChrome)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(RATIL_DARK_TOKENS.correctText, RATIL_DARK_TOKENS.correctSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(RATIL_DARK_TOKENS.hesitationText, RATIL_DARK_TOKENS.hesitationSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(RATIL_DARK_TOKENS.mistakeText, RATIL_DARK_TOKENS.mistakeSoft)).toBeGreaterThanOrEqual(4.5);
  });

  it('normalizes legacy theme IDs and exposes bilingual font families', () => {
    expect(normalizeThemeId('ivory')).toBe('ivory');
    expect(normalizeThemeId('night')).toBe('night');
    expect(normalizeThemeId('black')).toBe('night');
    expect(normalizeThemeId('p3')).toBe('ivory');
    expect(normalizeThemeId('sepia')).toBe('ivory');
    expect(normalizeThemeId(undefined)).toBe('ivory');
    expect(normalizeThemePreference('auto')).toBe('auto');
    expect(normalizeThemePreference('night')).toBe('night');
    expect(normalizeThemePreference('black')).toBe('night');
    expect(normalizeThemePreference('sepia')).toBe('ivory');
    expect(normalizeThemePreference(undefined)).toBe('ivory');
    expect(resolveThemeMode('auto', 'dark')).toBe('night');
    expect(resolveThemeMode('auto', 'light')).toBe('ivory');
    expect(resolveThemeMode('auto', null)).toBe('ivory');
    expect(resolveThemeMode('night', 'light')).toBe('night');
    expect(resolveThemeMode('ivory', 'dark')).toBe('ivory');
    expect(getRatilTokens('night')).toBe(RATIL_DARK_TOKENS);
    expect(getRatilTokens(THEMES.p3)).toBe(RATIL_LIGHT_TOKENS);

    expect(FONT_FAMILIES.displayRegular).toBe('Newsreader_400Regular');
    expect(FONT_FAMILIES.uiSemiBold).toBe('PlusJakartaSans_600SemiBold');
    expect(FONT_FAMILIES.arabicDisplayBold).toBe('Amiri_700Bold');
    expect(FONT_FAMILIES.arabicUiMedium).toBe('IBMPlexSansArabic_500Medium');
    expect(FONT_FAMILIES.monoMedium).toBe('JetBrainsMono_500Medium');
  });
});

describe('Ratil motion physics and haptics', () => {
  it('defines critically damped springs without bouncy overshoot on reading elements', () => {
    expect(MOTION_SPRINGS.wordReveal).toEqual({
      stiffness: 280,
      damping: 26,
      mass: 1,
      overshootClamping: true,
    });
    expect(MOTION_SPRINGS.fabPress).toEqual({
      stiffness: 220,
      damping: 22,
      mass: 1,
      overshootClamping: true,
    });
    expect(MOTION_TIMINGS.wordRevealRisePx).toBe(3);
    expect(MOTION_TIMINGS.fabPressedScale).toBe(0.94);
    expect(MOTION_TIMINGS.ayahCompletePeakScale).toBe(1.14);
    expect(MOTION_TIMINGS.ayahCompleteDurationMs).toBe(260);
    expect(MOTION_TIMINGS.hesitationUnderlineDurationMs).toBe(320);
    expect(MOTION_TIMINGS.mistakeNudgePx).toBe(4);
    expect(MOTION_TIMINGS.mistakeNudgeDurationMs).toBe(220);
    expect(MOTION_TIMINGS.bannerStrokeDurationMs).toBe(420);
    expect(MOTION_TIMINGS.bannerTitleDelayMs).toBe(80);
  });

  it('dispatches expected haptic channels per interaction kind', () => {
    const impactSpy = vi.spyOn(Haptics, 'impactAsync');
    const selectSpy = vi.spyOn(Haptics, 'selectionAsync');
    const notifySpy = vi.spyOn(Haptics, 'notificationAsync');

    triggerRatilHaptic('fabPress');
    triggerRatilHaptic('ayahComplete');
    triggerRatilHaptic('hesitation');
    triggerRatilHaptic('mistake');

    expect(impactSpy).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Medium);
    expect(selectSpy).toHaveBeenCalledTimes(1);
    expect(notifySpy).toHaveBeenNthCalledWith(1, Haptics.NotificationFeedbackType.Warning);
    expect(notifySpy).toHaveBeenNthCalledWith(2, Haptics.NotificationFeedbackType.Error);

    vi.restoreAllMocks();
  });
});
