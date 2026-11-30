export type MushafThemeId = 'midnight' | 'parchment' | 'light';

export interface ThemePalette {
  id: MushafThemeId;
  background: string;
  surface: string;
  surfaceElevated: string;
  border: string;
  textPrimary: string;
  textMuted: string;
  accent: string;
  accentSoft: string;
  lockedHighlight: string;
  errorConfirmed: string;
  errorResolved: string;
  hesitation: string;
  manualMark: string;
}

export const THEMES: Record<MushafThemeId, ThemePalette> = {
  midnight: {
    id: 'midnight',
    background: '#0B0F14',
    surface: '#131A22',
    surfaceElevated: '#1A232E',
    border: '#253140',
    textPrimary: '#F1F5F9',
    textMuted: '#94A3B8',
    accent: '#10B981',
    accentSoft: 'rgba(16, 185, 129, 0.16)',
    lockedHighlight: 'rgba(16, 185, 129, 0.22)',
    errorConfirmed: '#EF4444',
    errorResolved: '#F59E0B',
    hesitation: '#EAB308',
    manualMark: '#3B82F6',
  },
  parchment: {
    id: 'parchment',
    background: '#FAF6EE',
    surface: '#F2EBD9',
    surfaceElevated: '#EAE0C8',
    border: '#DDD1B4',
    textPrimary: '#1C1917',
    textMuted: '#57534E',
    accent: '#0F766E',
    accentSoft: 'rgba(15, 118, 110, 0.14)',
    lockedHighlight: 'rgba(16, 185, 129, 0.22)',
    errorConfirmed: '#EF4444',
    errorResolved: '#F59E0B',
    hesitation: '#EAB308',
    manualMark: '#3B82F6',
  },
  light: {
    id: 'light',
    background: '#FFFFFF',
    surface: '#F4F6F8',
    surfaceElevated: '#EAECEF',
    border: '#D7DDE4',
    textPrimary: '#0F172A',
    textMuted: '#475569',
    accent: '#0F766E',
    accentSoft: 'rgba(15, 118, 110, 0.14)',
    lockedHighlight: 'rgba(16, 185, 129, 0.22)',
    errorConfirmed: '#EF4444',
    errorResolved: '#F59E0B',
    hesitation: '#EAB308',
    manualMark: '#3B82F6',
  },
};

export const DEFAULT_THEME = THEMES.midnight;
