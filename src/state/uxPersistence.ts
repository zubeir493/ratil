import { File, Paths } from 'expo-file-system';
import { DEFAULT_QARI_ID, getQariById } from '@/audio/qariAudio';
import type { AyahRepeatOption, PlaybackSpeedOption } from '@/audio/qariPlaybackEngine';
import {
  TOTAL_MUSHAF_PAGES,
  getMushafPage,
} from '@/data/mushafRepository';
import {
  clampCustomAyahTurnUnit,
  type AlternateStarter,
  type AlternateTurnUnit,
} from '@/hifdh/alternateEngine';
import {
  clampAyahIntervalMs,
  clampWordIntervalMs,
  type RevealUnit,
} from '@/hifdh/autoRevealController';
import {
  defaultAyahRangeForPage,
  normalizeAyahRange,
  type AyahRangeSelection,
  type ReciteTargetScope,
} from '@/hifdh/reciteTarget';
import type {
  ContinuationAyahsOption,
  TestLengthOption,
  TestPromptType,
  TestScopeType,
} from '@/hifdh/testEngine';
import {
  DEFAULT_APP_MODE,
  parsePersistedAppMode,
  type AppMode,
  type ReciteSubMode,
} from '@/state/appMode';
import {
  DEFAULT_PRONUNCIATION_CLASSES,
  normalizePronunciationClasses,
  type PronunciationFeedbackMode,
  type PronunciationRuleGroup,
} from '@/engine/pronunciation';
import { normalizeThemePreference, type MushafThemeId } from '@/theme/tokens';

export const UX_STATE_VERSION = 1 as const;
export type AppLanguage = 'en' | 'ar';
export const DEFAULT_APP_LANGUAGE: AppLanguage = 'en';
export const UX_STATE_FILENAME = 'ratil-ux-state.json';
export const UX_STATE_DEBOUNCE_MS = 300;
export const MAX_RECENT_SEARCHES = 5;

export const LEGACY_PALETTE_FILE = 'mushaf-palette.txt';
export const LEGACY_BURGUNDY_MARKS_FILE = 'mushaf-burgundy-marks.txt';
export const LEGACY_MODE_HINT_FILE = 'ratil-mode-hint-seen.txt';
export const LEGACY_LAST_APP_MODE_FILE = 'ratil-last-app-mode.txt';
export const LEGACY_QARI_PREF_FILE = 'ratil-qari-id.txt';
export const LEGACY_SPEED_PREF_FILE = 'ratil-listen-speed.txt';

export interface PersistedUxState {
  version: number;
  language: AppLanguage;
  hasCompletedOnboarding: boolean;
  activePage: number;
  activeMode: AppMode;
  blindMode: boolean;
  showStabilityHeatmap: boolean;
  burgundyAyahMarks: boolean;
  themeId: MushafThemeId;
  hasSeenModeHint: boolean;

  reciteSubMode: ReciteSubMode;
  takrarGoal: number;
  targetScope: ReciteTargetScope;
  reciteAyahRange: AyahRangeSelection | null;
  reciteSurahId: number | null;
  vibrateOnMistake: boolean;
  pauseOnMistake: boolean;
  pronunciationFeedback: PronunciationFeedbackMode;
  pronunciationClasses: PronunciationRuleGroup[];

  reciterId: string;
  playbackSpeed: PlaybackSpeedOption;
  repeatCount: AyahRepeatOption;
  echoPause: boolean;
  listenLoopRange: boolean;
  listenScope: ReciteTargetScope;
  listenAyahRange: AyahRangeSelection | null;
  listenSurahId: number | null;

  revealUnit: RevealUnit;
  wordIntervalMs: number;
  ayahIntervalMs: number;
  revealAutoNextPage: boolean;

  turnSize: AlternateTurnUnit;
  starter: AlternateStarter;
  altScope: ReciteTargetScope;
  altAyahRange: AyahRangeSelection | null;
  altSurahId: number | null;
  altLoopPassage: boolean;

  testScope: TestScopeType;
  testSurahId: number;
  testJuzNumber: number;
  testFromPage: number;
  testToPage: number;
  testQuestionCount: TestLengthOption;
  testContinuationLength: ContinuationAyahsOption;
  testPromptType: TestPromptType;

  recentSearches: string[];
}

export interface UxStorageAdapter {
  exists: (filename: string) => boolean;
  readText: (filename: string) => string | null;
  writeText: (filename: string, contents: string) => boolean;
}

function createDocumentStorageAdapter(): UxStorageAdapter {
  return {
    exists(filename) {
      try {
        return new File(Paths.document, filename).exists;
      } catch {
        return false;
      }
    },
    readText(filename) {
      try {
        const file = new File(Paths.document, filename);
        if (!file.exists) return null;
        return typeof file.textSync === 'function' ? file.textSync() : null;
      } catch {
        return null;
      }
    },
    writeText(filename, contents) {
      try {
        const file = new File(Paths.document, filename);
        if (!file.exists) {
          file.create({ intermediates: true, overwrite: true });
        }
        file.write(contents);
        return true;
      } catch {
        return false;
      }
    },
  };
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(val)));
}

function asBool(val: unknown, fallback: boolean): boolean {
  return typeof val === 'boolean' ? val : fallback;
}

function validateScope(val: unknown, fallback: ReciteTargetScope): ReciteTargetScope {
  return val === 'ayah-range' || val === 'page' || val === 'surah' ? val : fallback;
}

function validateReciteSubMode(val: unknown, fallback: ReciteSubMode): ReciteSubMode {
  return val === 'free' || val === 'takrar' ? val : fallback;
}

export function validateAppLanguage(val: unknown, fallback: AppLanguage = DEFAULT_APP_LANGUAGE): AppLanguage {
  return val === 'ar' || val === 'en' ? val : fallback;
}

export function validatePronunciationFeedback(
  val: unknown,
  fallback: PronunciationFeedbackMode = 'off'
): PronunciationFeedbackMode {
  return val === 'off' || val === 'review' || val === 'live' ? val : fallback;
}

function validateAyahRange(val: unknown): AyahRangeSelection | null {
  if (!isPlainRecord(val)) return null;
  if (
    typeof val.surah !== 'number' ||
    !Number.isFinite(val.surah) ||
    typeof val.fromAyah !== 'number' ||
    !Number.isFinite(val.fromAyah) ||
    typeof val.toAyah !== 'number' ||
    !Number.isFinite(val.toAyah)
  ) {
    return null;
  }
  return normalizeAyahRange({
    surah: val.surah,
    fromAyah: val.fromAyah,
    toAyah: val.toAyah,
  });
}

function validateOptionalSurahId(val: unknown): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  return clampInt(val, 1, 114, 1);
}

function validatePlaybackSpeed(val: unknown, fallback: PlaybackSpeedOption): PlaybackSpeedOption {
  return val === 0.75 || val === 1 || val === 1.25 || val === 1.5 ? val : fallback;
}

function validateRepeatCount(val: unknown, fallback: AyahRepeatOption): AyahRepeatOption {
  return val === 1 || val === 3 || val === 5 || val === 0 ? val : fallback;
}

function validateRevealUnit(_val: unknown, _fallback: RevealUnit): RevealUnit {
  return 'word';
}

function validateTurnSize(val: unknown, fallback: AlternateTurnUnit): AlternateTurnUnit {
  if (val === 'half-page' || val === 'page') return val;
  if (typeof val === 'number' && Number.isFinite(val)) {
    return clampCustomAyahTurnUnit(val);
  }
  return fallback;
}

function validateStarter(val: unknown, fallback: AlternateStarter): AlternateStarter {
  return val === 'qari' || val === 'user' ? val : fallback;
}

function validateTestScope(val: unknown, fallback: TestScopeType): TestScopeType {
  return val === 'surah' || val === 'juz' || val === 'page-range' || val === 'weak-spots'
    ? val
    : fallback;
}

function validateTestCount(val: unknown, fallback: TestLengthOption): TestLengthOption {
  return val === 5 || val === 10 || val === 20 ? val : fallback;
}

function validateContinuationLength(
  val: unknown,
  fallback: ContinuationAyahsOption
): ContinuationAyahsOption {
  return val === 3 || val === 5 || val === 7 ? val : fallback;
}

function validateTestPromptType(val: unknown, fallback: TestPromptType): TestPromptType {
  return val === 'text' || val === 'audio' ? val : fallback;
}

export function normalizeRecentSearches(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of val) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= MAX_RECENT_SEARCHES) break;
  }
  return out;
}

/** Builds clean default UX preferences seeded for `activePage`. */
export function createDefaultUxState(activePage = 1): PersistedUxState {
  const page = clampInt(activePage, 1, TOTAL_MUSHAF_PAGES, 1);
  const pageData = getMushafPage(page);
  const seedSurah = pageData.primaryPassage?.surah ?? pageData.surahs[0] ?? 1;

  return {
    version: UX_STATE_VERSION,
    language: DEFAULT_APP_LANGUAGE,
    hasCompletedOnboarding: false,
    activePage: page,
    activeMode: DEFAULT_APP_MODE,
    blindMode: false,
    showStabilityHeatmap: false,
    burgundyAyahMarks: true,
    themeId: normalizeThemePreference(null),
    hasSeenModeHint: false,

    reciteSubMode: 'free',
    takrarGoal: 10,
    targetScope: 'page',
    reciteAyahRange: null,
    reciteSurahId: null,
    vibrateOnMistake: true,
    pauseOnMistake: true,
    pronunciationFeedback: 'off',
    pronunciationClasses: [...DEFAULT_PRONUNCIATION_CLASSES],

    reciterId: DEFAULT_QARI_ID,
    playbackSpeed: 1,
    repeatCount: 1,
    echoPause: false,
    listenLoopRange: false,
    listenScope: 'page',
    listenAyahRange: null,
    listenSurahId: null,

    revealUnit: 'word',
    wordIntervalMs: 1000,
    ayahIntervalMs: 4500,
    revealAutoNextPage: false,

    turnSize: 1,
    starter: 'qari',
    altScope: 'page',
    altAyahRange: null,
    altSurahId: null,
    altLoopPassage: false,

    testScope: 'surah',
    testSurahId: seedSurah,
    testJuzNumber: pageData.juz,
    testFromPage: page,
    testToPage: Math.min(TOTAL_MUSHAF_PAGES, page + 2),
    testQuestionCount: 5,
    testContinuationLength: 3,
    testPromptType: 'text',

    recentSearches: [],
  };
}

/** Validates untrusted JSON/partial data into a safe, bounded `PersistedUxState`. */
export function validatePersistedUxState(raw: unknown): PersistedUxState {
  const input = isPlainRecord(raw) ? raw : {};
  const activePage = clampInt(input.activePage, 1, TOTAL_MUSHAF_PAGES, 1);
  const defaults = createDefaultUxState(activePage);
  const rawTheme = typeof input.themeId === 'string' ? input.themeId : null;
  const rawMode = typeof input.activeMode === 'string' ? input.activeMode : null;
  const rawReciter = typeof input.reciterId === 'string' ? input.reciterId.trim() : '';

  const testFromPage = clampInt(
    input.testFromPage,
    1,
    TOTAL_MUSHAF_PAGES,
    defaults.testFromPage
  );
  const testToPage = clampInt(
    input.testToPage,
    testFromPage,
    TOTAL_MUSHAF_PAGES,
    Math.max(testFromPage, defaults.testToPage)
  );

  return {
    version: UX_STATE_VERSION,
    language: validateAppLanguage(input.language, defaults.language),
    hasCompletedOnboarding: asBool(input.hasCompletedOnboarding, defaults.hasCompletedOnboarding),
    activePage,
    activeMode: rawMode ? parsePersistedAppMode(rawMode) : defaults.activeMode,
    blindMode: asBool(input.blindMode, defaults.blindMode),
    showStabilityHeatmap: asBool(input.showStabilityHeatmap, defaults.showStabilityHeatmap),
    burgundyAyahMarks: asBool(input.burgundyAyahMarks, defaults.burgundyAyahMarks),
    themeId: rawTheme ? normalizeThemePreference(rawTheme) : defaults.themeId,
    hasSeenModeHint: asBool(input.hasSeenModeHint, defaults.hasSeenModeHint),

    reciteSubMode: validateReciteSubMode(input.reciteSubMode, defaults.reciteSubMode),
    takrarGoal: clampInt(input.takrarGoal, 1, 99, defaults.takrarGoal),
    targetScope: validateScope(input.targetScope, defaults.targetScope),
    reciteAyahRange: validateAyahRange(input.reciteAyahRange),
    reciteSurahId: validateOptionalSurahId(input.reciteSurahId),
    vibrateOnMistake: asBool(input.vibrateOnMistake, defaults.vibrateOnMistake),
    pauseOnMistake: asBool(input.pauseOnMistake, defaults.pauseOnMistake),
    pronunciationFeedback: validatePronunciationFeedback(
      input.pronunciationFeedback,
      defaults.pronunciationFeedback
    ),
    pronunciationClasses: normalizePronunciationClasses(
      input.pronunciationClasses,
      defaults.pronunciationClasses
    ),

    reciterId: rawReciter ? getQariById(rawReciter).id : defaults.reciterId,
    playbackSpeed: validatePlaybackSpeed(input.playbackSpeed, defaults.playbackSpeed),
    repeatCount: validateRepeatCount(input.repeatCount, defaults.repeatCount),
    echoPause: asBool(input.echoPause, defaults.echoPause),
    listenLoopRange: asBool(input.listenLoopRange, defaults.listenLoopRange),
    listenScope: validateScope(input.listenScope, defaults.listenScope),
    listenAyahRange: validateAyahRange(input.listenAyahRange),
    listenSurahId: validateOptionalSurahId(input.listenSurahId),

    revealUnit: validateRevealUnit(input.revealUnit, defaults.revealUnit),
    wordIntervalMs: clampWordIntervalMs(
      typeof input.wordIntervalMs === 'number' && Number.isFinite(input.wordIntervalMs)
        ? input.wordIntervalMs
        : defaults.wordIntervalMs
    ),
    ayahIntervalMs: clampAyahIntervalMs(
      typeof input.ayahIntervalMs === 'number' && Number.isFinite(input.ayahIntervalMs)
        ? input.ayahIntervalMs
        : defaults.ayahIntervalMs
    ),
    revealAutoNextPage: asBool(input.revealAutoNextPage, defaults.revealAutoNextPage),

    turnSize: validateTurnSize(input.turnSize, defaults.turnSize),
    starter: validateStarter(input.starter, defaults.starter),
    altScope: validateScope(input.altScope, defaults.altScope),
    altAyahRange: validateAyahRange(input.altAyahRange),
    altSurahId: validateOptionalSurahId(input.altSurahId),
    altLoopPassage: asBool(input.altLoopPassage, defaults.altLoopPassage),

    testScope: validateTestScope(input.testScope, defaults.testScope),
    testSurahId: clampInt(input.testSurahId, 1, 114, defaults.testSurahId),
    testJuzNumber: clampInt(input.testJuzNumber, 1, 30, defaults.testJuzNumber),
    testFromPage,
    testToPage,
    testQuestionCount: validateTestCount(input.testQuestionCount, defaults.testQuestionCount),
    testContinuationLength: validateContinuationLength(
      input.testContinuationLength,
      defaults.testContinuationLength
    ),
    testPromptType: validateTestPromptType(input.testPromptType, defaults.testPromptType),

    recentSearches: normalizeRecentSearches(input.recentSearches),
  };
}

/** Resolves a persisted optional ayah range/surah pair safely for any idle mode target. */
export function resolveRestoredPassageSelection(
  activePage: number,
  savedRange: AyahRangeSelection | null,
  savedSurahId: number | null
): { ayahRange: AyahRangeSelection; surahId: number } {
  const pageData = getMushafPage(clampInt(activePage, 1, TOTAL_MUSHAF_PAGES, 1));
  return {
    ayahRange: savedRange ? normalizeAyahRange(savedRange) : defaultAyahRangeForPage(pageData),
    surahId:
      savedSurahId !== null
        ? clampInt(savedSurahId, 1, 114, 1)
        : (pageData.primaryPassage?.surah ?? pageData.surahs[0] ?? 1),
  };
}

function readLegacyOverrides(storage: UxStorageAdapter): {
  partial: Partial<PersistedUxState>;
  foundAny: boolean;
} {
  const partial: Partial<PersistedUxState> = {};
  let foundAny = false;

  const palette = storage.readText(LEGACY_PALETTE_FILE);
  if (palette !== null) {
    partial.themeId = normalizeThemePreference(palette);
    foundAny = true;
  }

  const burgundy = storage.readText(LEGACY_BURGUNDY_MARKS_FILE);
  if (burgundy !== null) {
    partial.burgundyAyahMarks = burgundy.trim() !== '0';
    foundAny = true;
  }

  const modeHint = storage.readText(LEGACY_MODE_HINT_FILE);
  if (modeHint !== null) {
    partial.hasSeenModeHint = modeHint.trim() === '1';
    foundAny = true;
  }

  const lastMode = storage.readText(LEGACY_LAST_APP_MODE_FILE);
  if (lastMode !== null) {
    partial.activeMode = parsePersistedAppMode(lastMode);
    foundAny = true;
  }

  const reciter = storage.readText(LEGACY_QARI_PREF_FILE);
  if (reciter !== null && reciter.trim().length > 0) {
    partial.reciterId = getQariById(reciter.trim()).id;
    foundAny = true;
  }

  const speedRaw = storage.readText(LEGACY_SPEED_PREF_FILE);
  if (speedRaw !== null) {
    const n = Number(speedRaw.trim());
    partial.playbackSpeed = validatePlaybackSpeed(n, 1);
    foundAny = true;
  }

  return { partial, foundAny };
}

export interface UxPersistenceStore {
  loadUxStateSync: () => PersistedUxState;
  patchUxState: (partial: Partial<PersistedUxState>) => void;
  flushUxStateSync: () => void;
  hasPersistedFile: () => boolean;
  recordRecentSearch: (query: string) => string[];
}

/** Creates an isolated UX state store with synchronous load, 300ms debounced writes, and flush. */
export function createUxPersistenceStore(
  storage: UxStorageAdapter = createDocumentStorageAdapter()
): UxPersistenceStore {
  let cachedState: PersistedUxState | null = null;
  let lastWrittenJson: string | null = null;
  let dirty = false;
  let fileExistedAtInitialLoad = false;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  const clearDebounce = () => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  };

  const loadUxStateSync = (): PersistedUxState => {
    if (cachedState) return cachedState;

    const rawText = storage.readText(UX_STATE_FILENAME);
    if (rawText !== null) {
      fileExistedAtInitialLoad = true;
      try {
        const parsed = JSON.parse(rawText) as unknown;
        cachedState = validatePersistedUxState(parsed);
      } catch {
        // Corrupt JSON never crashes frame 1; fall back cleanly while preserving palette if readable.
        const legacy = readLegacyOverrides(storage);
        cachedState = validatePersistedUxState(legacy.partial);
      }
      return cachedState;
    }

    const legacy = readLegacyOverrides(storage);
    cachedState = validatePersistedUxState(legacy.partial);
    if (legacy.foundAny) {
      const serialized = JSON.stringify(cachedState);
      if (storage.writeText(UX_STATE_FILENAME, serialized)) {
        lastWrittenJson = serialized;
      }
    }
    return cachedState;
  };

  const flushUxStateSync = (): void => {
    clearDebounce();
    if (!dirty || !cachedState) return;
    const serialized = JSON.stringify(cachedState);
    if (serialized === lastWrittenJson) {
      dirty = false;
      return;
    }
    if (storage.writeText(UX_STATE_FILENAME, serialized)) {
      lastWrittenJson = serialized;
      dirty = false;
    }
  };

  const patchUxState = (partial: Partial<PersistedUxState>): void => {
    const current = loadUxStateSync();
    const nextState = validatePersistedUxState({
      ...current,
      ...partial,
      version: UX_STATE_VERSION,
    });
    const prevSerialized = JSON.stringify(current);
    const nextSerialized = JSON.stringify(nextState);
    cachedState = nextState;
    if (prevSerialized === nextSerialized) return;

    dirty = true;
    clearDebounce();
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      flushUxStateSync();
    }, UX_STATE_DEBOUNCE_MS);
  };

  const hasPersistedFile = (): boolean => {
    if (!cachedState) loadUxStateSync();
    return fileExistedAtInitialLoad;
  };

  const recordRecentSearch = (query: string): string[] => {
    const trimmed = query.trim();
    const current = loadUxStateSync();
    if (!trimmed) return current.recentSearches;
    const next = normalizeRecentSearches([trimmed, ...current.recentSearches]);
    patchUxState({ recentSearches: next });
    return next;
  };

  return {
    loadUxStateSync,
    patchUxState,
    flushUxStateSync,
    hasPersistedFile,
    recordRecentSearch,
  };
}

const defaultUxStore = createUxPersistenceStore();

export function loadUxStateSync(): PersistedUxState {
  return defaultUxStore.loadUxStateSync();
}

export function patchUxState(partial: Partial<PersistedUxState>): void {
  defaultUxStore.patchUxState(partial);
}

export function flushUxStateSync(): void {
  defaultUxStore.flushUxStateSync();
}

export function hasPersistedUxStateFile(): boolean {
  return defaultUxStore.hasPersistedFile();
}

export function recordRecentSearch(query: string): string[] {
  return defaultUxStore.recordRecentSearch(query);
}
