export type MushafThemeId = 'parchment' | 'midnight' | 'light';

export interface ThemePalette {
  id: MushafThemeId;
  background: string;
  surface: string;
  surfaceElevated: string;
  border: string;
  textPrimary: string;
  textMuted: string;
  /** Muted warm bronze accent (Surah title, Juz/Part label, medallions, chrome icons). */
  accent: string;
  /** Secondary lighter warm gold highlight. */
  accentGold: string;
  accentSoft: string;
  lockedHighlight: string;
  /** Subtle crimson for confirmed mistakes (#C83E3B). */
  errorConfirmed: string;
  errorConfirmedSoft: string;
  errorResolved: string;
  hesitation: string;
  manualMark: string;
  /** Floating mic FAB icon tint when sitting on accent fill. */
  onAccent: string;
}

export const THEMES: Record<MushafThemeId, ThemePalette> = {
  parchment: {
    id: 'parchment',
    background: '#FCF9F2',
    surface: '#F6F0E3',
    surfaceElevated: '#EDE4D1',
    border: '#DFD2B8',
    textPrimary: '#1E1B18',
    textMuted: '#6D6255',
    accent: '#9E7B4F',
    accentGold: '#B58E5A',
    accentSoft: 'rgba(158, 123, 79, 0.13)',
    lockedHighlight: 'rgba(181, 142, 90, 0.18)',
    errorConfirmed: '#C83E3B',
    errorConfirmedSoft: 'rgba(200, 62, 59, 0.12)',
    errorResolved: '#B58E5A',
    hesitation: '#B58E5A',
    manualMark: '#4A6FA5',
    onAccent: '#FCF9F2',
  },
  midnight: {
    id: 'midnight',
    background: '#0B0F14',
    surface: '#141920',
    surfaceElevated: '#1C222B',
    border: '#2B323D',
    textPrimary: '#F1EFEA',
    textMuted: '#9B9488',
    accent: '#B58E5A',
    accentGold: '#C8A572',
    accentSoft: 'rgba(181, 142, 90, 0.16)',
    lockedHighlight: 'rgba(181, 142, 90, 0.22)',
    errorConfirmed: '#C83E3B',
    errorConfirmedSoft: 'rgba(200, 62, 59, 0.18)',
    errorResolved: '#C8A572',
    hesitation: '#B58E5A',
    manualMark: '#6B8EC2',
    onAccent: '#0B0F14',
  },
  light: {
    id: 'light',
    background: '#FFFFFF',
    surface: '#F7F5F0',
    surfaceElevated: '#EDE9E0',
    border: '#DFD8C8',
    textPrimary: '#1E1B18',
    textMuted: '#6D6255',
    accent: '#9E7B4F',
    accentGold: '#B58E5A',
    accentSoft: 'rgba(158, 123, 79, 0.12)',
    lockedHighlight: 'rgba(181, 142, 90, 0.18)',
    errorConfirmed: '#C83E3B',
    errorConfirmedSoft: 'rgba(200, 62, 59, 0.12)',
    errorResolved: '#B58E5A',
    hesitation: '#B58E5A',
    manualMark: '#4A6FA5',
    onAccent: '#FFFFFF',
  },
};

export const DEFAULT_THEME = THEMES.parchment;
