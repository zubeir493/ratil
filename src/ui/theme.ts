export type MushafThemeId = 'p3' | 'sepia' | 'black';

export interface ThemePalette {
  id: MushafThemeId;
  background: string;
  surface: string;
  surfaceElevated: string;
  border: string;
  textPrimary: string;
  textMuted: string;
  accent: string;
  accentGold: string;
  accentSoft: string;
  lockedHighlight: string;
  errorConfirmed: string;
  errorConfirmedSoft: string;
  errorResolved: string;
  errorResolvedSoft: string;
  hesitationSoft: string;
  manualMark: string;
  onAccent: string;
}

const p3: ThemePalette = {
  id: 'p3',
  background: '#FFFFFF',
  surface: '#FAFAF7',
  surfaceElevated: '#F2F3ED',
  border: '#DFE3D9',
  textPrimary: '#1B251F',
  textMuted: '#546258',
  accent: '#285E48',
  accentGold: '#8E7646',
  accentSoft: '#E7F0E8',
  lockedHighlight: '#D9EEE3',
  errorConfirmed: '#AD302C',
  errorConfirmedSoft: '#F9E0DD',
  errorResolved: '#8C622E',
  errorResolvedSoft: '#DFEFFF',
  hesitationSoft: '#F8EDD6',
  manualMark: '#3869A2',
  onAccent: '#FFFFFF',
};

export const THEMES: Record<MushafThemeId, ThemePalette> = {
  p3,
  sepia: {
    ...p3,
    id: 'sepia',
    background: '#FFF7EA',
    surface: '#FBF0E0',
    surfaceElevated: '#F4E7D4',
    border: '#E6D4BA',
    textPrimary: '#3D2914',
    textMuted: '#6E5540',
    accent: '#7B512B',
    accentSoft: '#F1E2CB',
    lockedHighlight: '#EEDBBA',
  },
  black: {
    id: 'black',
    background: '#343A40',
    surface: '#292F34',
    surfaceElevated: '#394147',
    border: '#535C63',
    textPrimary: '#F6F6F1',
    textMuted: '#C1C9C5',
    accent: '#B4DFC9',
    accentGold: '#BFAB7D',
    accentSoft: '#42584E',
    lockedHighlight: '#4D6458',
    errorConfirmed: '#FFACA6',
    errorConfirmedSoft: '#593B3C',
    errorResolved: '#E6C18B',
    errorResolvedSoft: '#3C5268',
    hesitationSoft: '#524932',
    manualMark: '#AACFFF',
    onAccent: '#1B3026',
  },
};

export const DEFAULT_THEME = THEMES.p3;
export const MUSHAF_THEME_OPTIONS = [
  { id: 'p3', label: 'P3' },
  { id: 'sepia', label: 'Sepia' },
  { id: 'black', label: 'Black' },
] as const;
