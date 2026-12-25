export type RatilThemeMode = 'ivory' | 'night';

export type RatilThemePreference = RatilThemeMode | 'auto';

/**
 * Legacy palette IDs (`p3`, `sepia`, `black`) remain accepted at boundaries and
 * map cleanly onto Ratil's Archival Ivory and Night Parchment palettes with zero
 * legacy utility-green or harsh #000/#FFF defaults. `'auto'` follows the OS
 * light/dark color scheme at runtime.
 */
export type MushafThemeId = RatilThemePreference | 'p3' | 'sepia' | 'black';

export const FONT_FAMILIES = {
  displayRegular: 'Newsreader_400Regular',
  displayMedium: 'Newsreader_500Medium',
  displaySemiBold: 'Newsreader_600SemiBold',
  uiRegular: 'PlusJakartaSans_400Regular',
  uiMedium: 'PlusJakartaSans_500Medium',
  uiSemiBold: 'PlusJakartaSans_600SemiBold',
  uiBold: 'PlusJakartaSans_700Bold',
  arabicDisplayRegular: 'Amiri_400Regular',
  arabicDisplayBold: 'Amiri_700Bold',
  arabicUiRegular: 'IBMPlexSansArabic_400Regular',
  arabicUiMedium: 'IBMPlexSansArabic_500Medium',
  arabicUiSemiBold: 'IBMPlexSansArabic_600SemiBold',
  monoRegular: 'JetBrainsMono_400Regular',
  monoMedium: 'JetBrainsMono_500Medium',
  uthmanicHafs: 'UthmanicHafs',
} as const;

export const TYPOGRAPHY = {
  screenTitle: {
    fontFamily: FONT_FAMILIES.displayMedium,
    fontSize: 26,
    lineHeight: 30,
    letterSpacing: -0.5,
  },
  sectionHeading: {
    fontFamily: FONT_FAMILIES.displayMedium,
    fontSize: 22,
    lineHeight: 26,
    letterSpacing: -0.4,
  },
  wordmark: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 19,
    lineHeight: 24,
    letterSpacing: 2.8,
  },
  surahPillTitle: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 15,
    lineHeight: 19,
    letterSpacing: -0.15,
  },
  surahBannerTitle: {
    fontFamily: FONT_FAMILIES.arabicDisplayBold,
    fontSize: 21,
    lineHeight: 30,
  },
  arabicUiTitle: {
    fontFamily: FONT_FAMILIES.arabicUiSemiBold,
    fontSize: 16,
    lineHeight: 24,
  },
  arabicUiBody: {
    fontFamily: FONT_FAMILIES.arabicUiRegular,
    fontSize: 14,
    lineHeight: 22,
  },
  uiTitle: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 15,
    lineHeight: 20,
  },
  uiBody: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 14,
    lineHeight: 20,
  },
  uiLabel: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13,
    lineHeight: 18,
  },
  uiCaption: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 12,
    lineHeight: 16,
  },
  monoValue: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 12.5,
    lineHeight: 17,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
  monoCaption: {
    fontFamily: FONT_FAMILIES.monoRegular,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
} as const;

export const RADII = {
  pill: 999,
  card: 16,
  tile: 14,
  control: 12,
  segmented: 10,
  segmentItem: 7,
  chip: 6,
} as const;

export interface RatilDesignTokens {
  mode: RatilThemeMode;
  isDark: boolean;

  // Brand & Accents
  brandPrimary: string;
  brandPressed: string;
  accentText: string;
  brandGold: string;
  brandGoldText: string;
  onBrand: string;

  // Surfaces & Paper
  mushafPaper: string;
  surfaceChrome: string;
  surfaceElevated: string;
  roseVeil: string;
  roseVeilStrong: string;
  roseVeilBorder: string;
  goldTintBg: string;
  goldTintBorder: string;
  rangePillBg: string;

  // Ink & Hairlines
  mushafInk: string;
  textSecondary: string;
  textMuted: string;
  hairline: string;
  borderStrong: string;
  pillBorder: string;
  toggleOff: string;
  disabledBg: string;
  disabledText: string;

  // Semantic Hifdh Feedback
  correct: string;
  correctSoft: string;
  correctBorder: string;
  correctText: string;
  hesitation: string;
  hesitationSoft: string;
  hesitationBorder: string;
  hesitationText: string;
  mistake: string;
  mistakeSoft: string;
  mistakeBorder: string;
  mistakeText: string;
  dangerBg: string;
  dangerText: string;
  dangerBorder: string;

  // Gradients, Glows & Scrim
  fabGradient: readonly [string, string, string];
  fabListeningGradient: readonly [string, string, string];
  fabAura: string;
  fabAuraOuter: string;
  fabShadow: string;
  fabIconColor: string;
  warmupGradient: readonly [string, string, string];
  warmupBorder: string;
  weakGradient: readonly [string, string, string];
  weakBorder: string;
  scrim: string;
  scrimLight: string;
}

export const RATIL_LIGHT_TOKENS: RatilDesignTokens = {
  mode: 'ivory',
  isDark: false,

  brandPrimary: '#6B1D2F',
  brandPressed: '#4A1120',
  accentText: '#561423',
  brandGold: '#B88E49',
  brandGoldText: '#6E4F16',
  onBrand: '#FFFFFF',

  mushafPaper: '#FAF8F4',
  surfaceChrome: '#FFFFFF',
  surfaceElevated: '#F1EAE6',
  roseVeil: '#F7EFF1',
  roseVeilStrong: '#F3E6EA',
  roseVeilBorder: '#E5CFD5',
  goldTintBg: '#F8F2E4',
  goldTintBorder: '#E8DAC0',
  rangePillBg: '#F9F1F3',

  mushafInk: '#1A1718',
  textSecondary: '#3A3336',
  textMuted: '#595054',
  hairline: '#E4DDE0',
  borderStrong: '#D3C8CC',
  pillBorder: '#E2D7D3',
  toggleOff: '#D7CFD2',
  disabledBg: '#F3EFF1',
  disabledText: '#7D7377',

  correct: '#2E6F56',
  correctSoft: '#EAF3EF',
  correctBorder: '#C6DFD4',
  correctText: '#215440',
  hesitation: '#9A6418',
  hesitationSoft: '#FAF3E6',
  hesitationBorder: '#EAD7B7',
  hesitationText: '#7C4F10',
  mistake: '#B83232',
  mistakeSoft: '#FCEEEE',
  mistakeBorder: '#ECC8C8',
  mistakeText: '#8F2222',
  dangerBg: '#FDF2F2',
  dangerText: '#9E2424',
  dangerBorder: '#ECCACA',

  fabGradient: ['#87263D', '#6B1D2F', '#4A1120'],
  fabListeningGradient: ['#7E2238', '#6B1D2F', '#561423'],
  fabAura: 'rgba(107, 29, 47, 0.14)',
  fabAuraOuter: 'rgba(107, 29, 47, 0.08)',
  fabShadow: '#6B1D2F',
  fabIconColor: '#FFFFFF',
  warmupGradient: ['#27161B', '#150C0F', '#3B1A24'],
  warmupBorder: '#4A222E',
  weakGradient: ['#6B1D2F', '#3A0D18', '#1F070D'],
  weakBorder: '#7D263A',
  scrim: 'rgba(26, 23, 24, 0.46)',
  scrimLight: 'rgba(26, 23, 24, 0.28)',
};

export const RATIL_DARK_TOKENS: RatilDesignTokens = {
  mode: 'night',
  isDark: true,

  brandPrimary: '#932942',
  brandPressed: '#6B1D2F',
  accentText: '#F0DCE0',
  brandGold: '#D8B16A',
  brandGoldText: '#E0B569',
  onBrand: '#FFFFFF',

  mushafPaper: '#121011',
  surfaceChrome: '#1E191B',
  surfaceElevated: '#272023',
  roseVeil: '#241419',
  roseVeilStrong: '#331A22',
  roseVeilBorder: '#5A2735',
  goldTintBg: '#241D13',
  goldTintBorder: '#4A3B22',
  rangePillBg: '#241419',

  mushafInk: '#EDE8E6',
  textSecondary: '#D9D0D3',
  textMuted: '#C7BCBF',
  hairline: '#2E2629',
  borderStrong: '#44383D',
  pillBorder: '#3A2F33',
  toggleOff: '#43373B',
  disabledBg: '#251F22',
  disabledText: '#8E8387',

  correct: '#58A887',
  correctSoft: '#182A23',
  correctBorder: '#2A4B3E',
  correctText: '#7BC8A8',
  hesitation: '#DDA452',
  hesitationSoft: '#2B2214',
  hesitationBorder: '#4B3A20',
  hesitationText: '#E7BA73',
  mistake: '#E56B6B',
  mistakeSoft: '#331B1C',
  mistakeBorder: '#5A2C2E',
  mistakeText: '#F08E8E',
  dangerBg: '#331B1C',
  dangerText: '#F08E8E',
  dangerBorder: '#5A2C2E',

  fabGradient: ['#87263D', '#6B1D2F', '#4A1120'],
  fabListeningGradient: ['#932942', '#6B1D2F', '#4A1120'],
  fabAura: 'rgba(135, 38, 61, 0.30)',
  fabAuraOuter: 'rgba(135, 38, 61, 0.14)',
  fabShadow: '#87263D',
  fabIconColor: '#FFFFFF',
  warmupGradient: ['#27161B', '#150C0F', '#3B1A24'],
  warmupBorder: '#542835',
  weakGradient: ['#6B1D2F', '#3A0D18', '#1F070D'],
  weakBorder: '#8A2E44',
  scrim: 'rgba(12, 9, 10, 0.66)',
  scrimLight: 'rgba(12, 9, 10, 0.44)',
};

export interface ThemePalette {
  id: MushafThemeId;
  background: string;
  surface: string;
  surfaceElevated: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentPressed: string;
  accentText: string;
  accentGold: string;
  accentSoft: string;
  lockedHighlight: string;
  correct: string;
  correctSoft: string;
  hesitation: string;
  hesitationSoft: string;
  errorConfirmed: string;
  errorConfirmedSoft: string;
  errorResolved: string;
  errorResolvedSoft: string;
  manualMark: string;
  onAccent: string;
  tokens: RatilDesignTokens;
}

function buildPalette(id: MushafThemeId, tokens: RatilDesignTokens): ThemePalette {
  return {
    id,
    background: tokens.mushafPaper,
    surface: tokens.surfaceChrome,
    surfaceElevated: tokens.surfaceElevated,
    border: tokens.hairline,
    textPrimary: tokens.mushafInk,
    textSecondary: tokens.textSecondary,
    textMuted: tokens.textMuted,
    accent: tokens.brandPrimary,
    accentPressed: tokens.brandPressed,
    accentText: tokens.accentText,
    accentGold: tokens.brandGold,
    accentSoft: tokens.roseVeil,
    lockedHighlight: tokens.roseVeilStrong,
    correct: tokens.correct,
    correctSoft: tokens.correctSoft,
    hesitation: tokens.hesitation,
    hesitationSoft: tokens.hesitationSoft,
    errorConfirmed: tokens.mistake,
    errorConfirmedSoft: tokens.mistakeSoft,
    errorResolved: tokens.hesitation,
    errorResolvedSoft: tokens.correctSoft,
    manualMark: tokens.brandGold,
    onAccent: tokens.onBrand,
    tokens,
  };
}

export const THEMES: Record<MushafThemeId, ThemePalette> = {
  ivory: buildPalette('ivory', RATIL_LIGHT_TOKENS),
  night: buildPalette('night', RATIL_DARK_TOKENS),
  auto: buildPalette('ivory', RATIL_LIGHT_TOKENS),
  p3: buildPalette('p3', RATIL_LIGHT_TOKENS),
  sepia: buildPalette('sepia', RATIL_LIGHT_TOKENS),
  black: buildPalette('black', RATIL_DARK_TOKENS),
};

export const DEFAULT_THEME = THEMES.ivory;

export const MUSHAF_THEME_OPTIONS = [
  { id: 'ivory', label: 'Light' },
  { id: 'night', label: 'Dark' },
  { id: 'auto', label: 'Auto' },
] as const;

export function normalizeThemePreference(
  raw: string | null | undefined
): RatilThemePreference {
  if (raw === 'auto') {
    return 'auto';
  }
  if (raw === 'night' || raw === 'black') {
    return 'night';
  }
  return 'ivory';
}

export function normalizeThemeId(raw: string | null | undefined): RatilThemeMode {
  if (raw === 'night' || raw === 'black') {
    return 'night';
  }
  return 'ivory';
}

export function resolveThemeMode(
  preference: MushafThemeId | null | undefined,
  systemColorScheme?: 'light' | 'dark' | null
): RatilThemeMode {
  if (normalizeThemePreference(preference) === 'auto') {
    return systemColorScheme === 'dark' ? 'night' : 'ivory';
  }
  return normalizeThemeId(preference);
}

export function getRatilTokens(themeOrMode: ThemePalette | RatilThemeMode | MushafThemeId): RatilDesignTokens {
  if (typeof themeOrMode === 'string') {
    return normalizeThemeId(themeOrMode) === 'night' ? RATIL_DARK_TOKENS : RATIL_LIGHT_TOKENS;
  }
  return themeOrMode.tokens;
}
