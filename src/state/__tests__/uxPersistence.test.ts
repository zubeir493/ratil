import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LEGACY_BURGUNDY_MARKS_FILE,
  LEGACY_LAST_APP_MODE_FILE,
  LEGACY_MODE_HINT_FILE,
  LEGACY_PALETTE_FILE,
  LEGACY_QARI_PREF_FILE,
  LEGACY_SPEED_PREF_FILE,
  UX_STATE_DEBOUNCE_MS,
  UX_STATE_FILENAME,
  UX_STATE_VERSION,
  createDefaultUxState,
  createUxPersistenceStore,
  validatePersistedUxState,
  type UxStorageAdapter,
} from '@/state/uxPersistence';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const files = new Map<string, string>(Object.entries(initial));
  const writes: Array<{ filename: string; contents: string }> = [];

  const adapter: UxStorageAdapter = {
    exists: (filename) => files.has(filename),
    readText: (filename) => files.get(filename) ?? null,
    writeText: (filename, contents) => {
      files.set(filename, contents);
      writes.push({ filename, contents });
      return true;
    },
  };

  return { adapter, files, writes };
}

describe('uxPersistence synchronous store', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('round-trips complete UX state cleanly across store restarts', () => {
    vi.useFakeTimers();
    const mem = createMemoryStorage();
    const storeA = createUxPersistenceStore(mem.adapter);

    storeA.patchUxState({
      language: 'ar',
      hasCompletedOnboarding: true,
      activePage: 282,
      activeMode: 'alternate',
      blindMode: true,
      showStabilityHeatmap: true,
      burgundyAyahMarks: false,
      themeId: 'night',
      hasSeenModeHint: true,
      reciteSubMode: 'takrar',
      takrarGoal: 20,
      targetScope: 'ayah-range',
      reciteAyahRange: { surah: 17, fromAyah: 1, toAyah: 5 },
      reciteSurahId: 17,
      vibrateOnMistake: false,
      pauseOnMistake: false,
      pronunciationFeedback: 'off',
      pronunciationClasses: [
        'makharij',
        'harakat',
        'shadda',
        'madd',
        'tafkheem',
        'ghunna',
        'qalqalah',
      ],
      reciterId: 'husary',
      playbackSpeed: 1.25,
      repeatCount: 3,
      echoPause: true,
      listenLoopRange: true,
      listenScope: 'surah',
      listenAyahRange: { surah: 17, fromAyah: 1, toAyah: 10 },
      listenSurahId: 17,
      revealUnit: 'word',
      wordIntervalMs: 1400,
      ayahIntervalMs: 7000,
      revealAutoNextPage: true,
      turnSize: 'half-page',
      starter: 'user',
      altScope: 'ayah-range',
      altAyahRange: { surah: 17, fromAyah: 1, toAyah: 8 },
      altSurahId: 17,
      altLoopPassage: true,
      testScope: 'page-range',
      testSurahId: 17,
      testJuzNumber: 15,
      testFromPage: 280,
      testToPage: 285,
      testQuestionCount: 10,
      testContinuationLength: 5,
      testPromptType: 'audio',
      recentSearches: ['2:255', 'سبحان الذي'],
    });
    storeA.flushUxStateSync();

    expect(mem.files.has(UX_STATE_FILENAME)).toBe(true);

    // Fresh store instance simulates cold app launch from disk
    const storeB = createUxPersistenceStore(mem.adapter);
    const loaded = storeB.loadUxStateSync();

    expect(loaded).toEqual({
      version: UX_STATE_VERSION,
      language: 'ar',
      hasCompletedOnboarding: true,
      activePage: 282,
      activeMode: 'alternate',
      blindMode: true,
      showStabilityHeatmap: true,
      burgundyAyahMarks: false,
      themeId: 'night',
      hasSeenModeHint: true,
      reciteSubMode: 'takrar',
      takrarGoal: 20,
      targetScope: 'ayah-range',
      reciteAyahRange: { surah: 17, fromAyah: 1, toAyah: 5 },
      reciteSurahId: 17,
      vibrateOnMistake: false,
      pauseOnMistake: false,
      pronunciationFeedback: 'off',
      pronunciationClasses: [
        'makharij',
        'harakat',
        'shadda',
        'madd',
        'tafkheem',
        'ghunna',
        'qalqalah',
      ],
      reciterId: 'husary',
      playbackSpeed: 1.25,
      repeatCount: 3,
      echoPause: true,
      listenLoopRange: true,
      listenScope: 'surah',
      listenAyahRange: { surah: 17, fromAyah: 1, toAyah: 10 },
      listenSurahId: 17,
      revealUnit: 'word',
      wordIntervalMs: 1400,
      ayahIntervalMs: 7000,
      revealAutoNextPage: true,
      turnSize: 'half-page',
      starter: 'user',
      altScope: 'ayah-range',
      altAyahRange: { surah: 17, fromAyah: 1, toAyah: 8 },
      altSurahId: 17,
      altLoopPassage: true,
      testScope: 'page-range',
      testSurahId: 17,
      testJuzNumber: 15,
      testFromPage: 280,
      testToPage: 285,
      testQuestionCount: 10,
      testContinuationLength: 5,
      testPromptType: 'audio',
      recentSearches: ['2:255', 'سبحان الذي'],
    });
  });

  it('loads the retired Memorize setting with Repeat off and keeps the repeat configuration', () => {
    const mem = createMemoryStorage({
      [UX_STATE_FILENAME]: JSON.stringify({
        version: UX_STATE_VERSION,
        reciteSubMode: 'memorize',
        takrarGoal: 7,
        targetScope: 'ayah-range',
        reciteAyahRange: { surah: 17, fromAyah: 1, toAyah: 5 },
      }),
    });

    expect(createUxPersistenceStore(mem.adapter).loadUxStateSync()).toMatchObject({
      reciteSubMode: 'free',
      takrarGoal: 7,
      targetScope: 'ayah-range',
      reciteAyahRange: { surah: 17, fromAyah: 1, toAyah: 5 },
    });
  });

  it('clamps out-of-range page numbers and mode configuration values safely', () => {
    expect(validatePersistedUxState({ activePage: 0 }).activePage).toBe(1);
    expect(validatePersistedUxState({ activePage: -42 }).activePage).toBe(1);
    expect(validatePersistedUxState({ activePage: 9999 }).activePage).toBe(604);
    expect(validatePersistedUxState({ activePage: 47.9 }).activePage).toBe(47);
    expect(validatePersistedUxState({ activePage: Number.NaN }).activePage).toBe(1);

    const validated = validatePersistedUxState({
      activePage: 700,
      takrarGoal: 500,
      wordIntervalMs: 50,
      ayahIntervalMs: 99999,
      revealUnit: 'ayah',
      revealAutoNextPage: 'yes',
      turnSize: 99,
      playbackSpeed: 9,
      repeatCount: 99,
      testFromPage: 500,
      testToPage: 100, // reversed bounds get normalized to >= fromPage
      testQuestionCount: 999,
      testContinuationLength: 99,
      themeId: 'sepia', // legacy alias normalizes safely onto 'ivory'
    });

    expect(validated.activePage).toBe(604);
    expect(validated.takrarGoal).toBe(99);
    expect(validated.wordIntervalMs).toBe(300);
    expect(validated.ayahIntervalMs).toBe(15000);
    expect(validated.revealUnit).toBe('word');
    expect(validated.revealAutoNextPage).toBe(false);
    expect(validated.turnSize).toBe(30);
    expect(validated.playbackSpeed).toBe(1);
    expect(validated.repeatCount).toBe(1);
    expect(validated.testFromPage).toBe(500);
    expect(validated.testToPage).toBe(500);
    expect(validated.testQuestionCount).toBe(5);
    expect(validated.testContinuationLength).toBe(3);
    expect(validated.themeId).toBe('ivory');
  });

  it('falls back to Al-Husary for retired reciters and preserves the verified QDC selections', () => {
    for (const reciterId of ['ahmad_taleb', 'ayyub', 'luhaidan', 'basfar', 'muaiqly', 'alafasy']) {
      expect(validatePersistedUxState({ reciterId }).reciterId).toBe('husary');
    }
    for (const reciterId of [
      'husary',
      'husary-muallim',
      'minshawy',
      'minshawy-kids',
      'abdulbasit',
      'abdulbasit-mujawwad',
      'shuraim',
      'shatri',
      'dussary',
      'tunaiji',
      'sudais',
      'rifai',
    ]) {
      expect(validatePersistedUxState({ reciterId }).reciterId).toBe(reciterId);
    }
  });

  it('falls back safely when JSON is corrupt, truncated, or structurally invalid', () => {
    const corruptMem = createMemoryStorage({
      [UX_STATE_FILENAME]: '{ "activePage": 52, "themeId": ',
    });
    const corruptStore = createUxPersistenceStore(corruptMem.adapter);
    expect(corruptStore.loadUxStateSync()).toEqual(createDefaultUxState(1));

    const wrongTypeMem = createMemoryStorage({
      [UX_STATE_FILENAME]: JSON.stringify(['not', 'an', 'object']),
    });
    expect(createUxPersistenceStore(wrongTypeMem.adapter).loadUxStateSync()).toEqual(
      createDefaultUxState(1)
    );

    const partialWrongFields = validatePersistedUxState({
      activePage: 'abc',
      activeMode: 'nonexistent',
      blindMode: 'yes',
      recentSearches: ['  ', 123, '2:255', '2:255', '18:10'],
    });
    expect(partialWrongFields.activePage).toBe(1);
    expect(partialWrongFields.activeMode).toBe('recite');
    expect(partialWrongFields.blindMode).toBe(false);
    expect(partialWrongFields.recentSearches).toEqual(['2:255', '18:10']);
  });

  it('debounces rapid partial patches to 300ms and flushes immediately on flushUxStateSync()', () => {
    vi.useFakeTimers();
    const mem = createMemoryStorage();
    const store = createUxPersistenceStore(mem.adapter);

    // Rapid page swipes stay in memory without hitting disk synchronously per swipe
    store.patchUxState({ activePage: 2 });
    store.patchUxState({ activePage: 3 });
    store.patchUxState({ activePage: 4, blindMode: true });
    expect(mem.writes).toHaveLength(0);
    expect(store.loadUxStateSync().activePage).toBe(4);
    expect(store.loadUxStateSync().blindMode).toBe(true);

    // After 300ms debounce, only a single consolidated write hits storage
    vi.advanceTimersByTime(UX_STATE_DEBOUNCE_MS);
    expect(mem.writes).toHaveLength(1);
    expect(JSON.parse(mem.writes[0]!.contents)).toMatchObject({
      activePage: 4,
      blindMode: true,
    });

    // Subsequent partial patch can be flushed immediately before 300ms (e.g. AppState background)
    store.patchUxState({ activePage: 19, themeId: 'night' });
    expect(mem.writes).toHaveLength(1);
    store.flushUxStateSync();
    expect(mem.writes).toHaveLength(2);
    expect(JSON.parse(mem.writes[1]!.contents)).toMatchObject({
      activePage: 19,
      themeId: 'night',
      blindMode: true,
    });

    // Redundant flush with no dirty changes does not issue extra writes
    store.flushUxStateSync();
    expect(mem.writes).toHaveLength(2);
  });

  it('migrates legacy mushaf-palette.txt and preference files cleanly when ratil-ux-state.json does not exist yet', () => {
    const mem = createMemoryStorage({
      [LEGACY_PALETTE_FILE]: 'black', // legacy dark palette -> 'night'
      [LEGACY_BURGUNDY_MARKS_FILE]: '0',
      [LEGACY_MODE_HINT_FILE]: '1',
      [LEGACY_LAST_APP_MODE_FILE]: 'listen',
      [LEGACY_QARI_PREF_FILE]: 'husary',
      [LEGACY_SPEED_PREF_FILE]: '1.5',
    });

    const store = createUxPersistenceStore(mem.adapter);
    const loaded = store.loadUxStateSync();

    expect(loaded.themeId).toBe('night');
    expect(loaded.burgundyAyahMarks).toBe(false);
    expect(loaded.hasSeenModeHint).toBe(true);
    expect(loaded.activeMode).toBe('listen');
    expect(loaded.reciterId).toBe('husary');
    expect(loaded.playbackSpeed).toBe(1.5);
    expect(mem.files.has(UX_STATE_FILENAME)).toBe(true);
  });

  it('deduplicates and caps recentSearches to the latest 5 queries', () => {
    vi.useFakeTimers();
    const mem = createMemoryStorage();
    const store = createUxPersistenceStore(mem.adapter);

    expect(store.recordRecentSearch('   ')).toEqual([]);
    store.recordRecentSearch('1:1');
    store.recordRecentSearch('2:255');
    store.recordRecentSearch('18:10');
    store.recordRecentSearch('36:1');
    store.recordRecentSearch('67:1');
    store.recordRecentSearch('112:1');
    store.recordRecentSearch(' 2:255 ');

    expect(store.loadUxStateSync().recentSearches).toEqual([
      '2:255',
      '112:1',
      '67:1',
      '36:1',
      '18:10',
    ]);
  });
});
