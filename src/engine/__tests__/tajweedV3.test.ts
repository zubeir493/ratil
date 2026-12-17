import { describe, expect, it } from 'vitest';
import type { CheckerEvent } from '@tilawa/core';
import {
  buildModelDescriptors,
  LEGACY_MODEL_CACHE_DIR_NAMES,
  ModelManager,
  type ModelFileSystem,
} from '@/engine/ModelManager';
import { resolveLiveSessionPolicy } from '@/engine/RecitationEngineAdapter';
import {
  buildSessionPronunciationPolicy,
  categorizeCheckerErrorClass,
  DEFAULT_PRONUNCIATION_CLASSES,
  expandUiPronunciationClassesToEngine,
  groupPronunciationErrorClass,
  normalizePronunciationClasses,
  toPronunciationNoteSummary,
  togglePronunciationRuleSelection,
} from '@/engine/pronunciation';
import {
  addBufferedPronunciationNote,
  applyScopedStopPronunciationCleanup,
  partitionPronunciationBuffer,
  resolvePronunciationBufferEntry,
} from '@/state/pronunciationReviewBuffer';
import { evaluateCheckerEventForUi } from '@/state/recitationErrorPolicy';
import {
  createDefaultUxState,
  validatePersistedUxState,
} from '@/state/uxPersistence';

function makeCheckerEvent(
  overrides: Partial<CheckerEvent> & Pick<CheckerEvent, 'id' | 'state' | 'errorClass'>
): CheckerEvent {
  return {
    type: 'checker',
    v: 1,
    timeMs: 1200,
    location: { surah: 2, ayah: 2, word: 3 },
    confidence: 0.9,
    ...overrides,
  };
}

describe('Tilawa v3-lite & Opt-In Tajweed / Pronunciation Checking', () => {
  it('validates v3-lite manifest dimensions (l256 cache + speech_state + articulatory heads)', () => {
    const { lite, full } = buildModelDescriptors();
    expect(lite.id).toBe('tilawa-v3-lite-c16-l256-int8');
    expect(full.id).toBe('tilawa-v3-full-c16-l256-int8');
    const rawManifest = lite.manifest as unknown as { leftContext?: number; vocab?: string };
    expect(rawManifest.leftContext).toBe(256);
    expect(rawManifest.vocab).toBe('tilawa-atomic-v3');
    expect(lite.manifest.inventory).toBe('tilawa-atomic-v3');
    expect(lite.manifest.auxFrameMs).toBe(20);

    const headNames = new Set(Object.keys(lite.manifest.heads ?? {}));
    expect(headNames.has('speech_state')).toBe(true);
    expect(headNames.has('tafkheem')).toBe(true);
    expect(headNames.has('ghunna')).toBe(true);
    expect(headNames.has('qalqalah')).toBe(true);
    expect(headNames.has('gem')).toBe(true);
    expect(headNames.has('boundary')).toBe(true);
    expect(headNames.has('conf')).toBe(true);

    // Encoder cache states match tilawa-v3-lite-c16-l256-int8 multi-stack Zipformer shapes
    const attnCacheStates = lite.manifest.states.filter((s) =>
      s.name.startsWith('cached_key_')
    );
    expect(attnCacheStates.length).toBeGreaterThan(0);
    // Lower Zipformer stacks carry full l256 (256-frame) left-context; deeper stacks downsample cleanly
    expect(attnCacheStates[0]!.shape).toEqual([256, 1, 128]);
    expect(attnCacheStates.some((s) => s.shape[0] === 256)).toBe(true);
    for (const s of attnCacheStates) {
      expect(s.shape.length).toBe(3);
      expect(s.shape[0]).toBeGreaterThanOrEqual(32);
    }
    const convCacheStates = lite.manifest.states.filter((s) =>
      s.name.startsWith('cached_conv1_')
    );
    expect(convCacheStates.length).toBeGreaterThan(0);
    for (const s of convCacheStates) {
      expect(s.shape.length).toBe(3);
      expect(s.shape[0]).toBe(1);
      expect(s.shape[1]).toBeGreaterThanOrEqual(192);
      expect([7, 15]).toContain(s.shape[2]);
    }
  });

  it('cleans up stale v1/v2 cached model directories on first v3 load', () => {
    const deletedFiles: string[] = [];
    const deletedDirs: string[] = [];
    const mockFs: ModelFileSystem = {
      getRootDirectoryUri: () => 'file:///documents/tilawa-models',
      ensureDirectory: () => {},
      exists: () => false,
      sizeOf: () => 0,
      readText: async () => '',
      writeText: async () => {},
      deleteIfExists: (uri) => {
        deletedFiles.push(uri);
      },
      deleteDirectoryIfExists: (uri) => {
        deletedDirs.push(uri);
      },
      moveOverwrite: async () => {},
      copyFile: async () => {},
      sha256File: async () => '',
      createDownloadTask: () => {
        throw new Error('not used');
      },
      resumeDownloadTask: () => {
        throw new Error('not used');
      },
    };

    const manager = new ModelManager({ fs: mockFs });
    manager.cleanupLegacyModels();

    for (const legacyId of LEGACY_MODEL_CACHE_DIR_NAMES) {
      expect(deletedDirs).toContain(`file:///documents/tilawa-models/${legacyId}`);
    }
    expect(deletedFiles.length).toBeGreaterThan(0);

    // Second call is a no-op once cleaned for this session.
    const prevCount = deletedDirs.length;
    manager.cleanupLegacyModels();
    expect(deletedDirs.length).toBe(prevCount);
  });

  it('maps persisted off/review/live feedback & 7 rule groups into Tilawa session policy', () => {
    const defaults = createDefaultUxState(1);
    expect(defaults.pronunciationFeedback).toBe('off');
    expect(defaults.pronunciationClasses).toEqual([...DEFAULT_PRONUNCIATION_CLASSES]);

    const validated = validatePersistedUxState({
      pronunciationFeedback: 'review',
      pronunciationClasses: ['qalqalah', 'invalid_rule', 'madd', 'qalqalah'],
    });
    expect(validated.pronunciationFeedback).toBe('review');
    expect(validated.pronunciationClasses).toEqual(['madd', 'qalqalah']);

    expect(buildSessionPronunciationPolicy('off', DEFAULT_PRONUNCIATION_CLASSES)).toBe(false);
    expect(buildSessionPronunciationPolicy('review', [])).toBe(false);

    const reviewPolicy = buildSessionPronunciationPolicy('review', ['madd', 'ghunna', 'qalqalah']);
    expect(reviewPolicy).toEqual({
      classes: ['madd_natural', 'ghunna', 'qalqalah'],
    });

    const livePolicy = buildSessionPronunciationPolicy('live', DEFAULT_PRONUNCIATION_CLASSES);
    expect(livePolicy).toEqual({
      classes: expandUiPronunciationClassesToEngine(DEFAULT_PRONUNCIATION_CLASSES),
    });

    const resolved = resolveLiveSessionPolicy({ pronunciation: livePolicy });
    expect(resolved.pronunciation).toEqual(livePolicy);
    expect(resolveLiveSessionPolicy().pronunciation).toBe(false);
  });

  it('categorizes memorization vs pronunciation events cleanly and never blocks recitation progress', () => {
    expect(categorizeCheckerErrorClass('wrong_word')).toBe('memorization');
    expect(categorizeCheckerErrorClass('omitted_word')).toBe('memorization');
    expect(categorizeCheckerErrorClass('added_word')).toBe('memorization');
    expect(categorizeCheckerErrorClass('skipped_passage')).toBe('memorization');

    expect(categorizeCheckerErrorClass('madd_natural')).toBe('pronunciation');
    expect(categorizeCheckerErrorClass('tafkheem')).toBe('pronunciation');
    expect(categorizeCheckerErrorClass('ghunna')).toBe('pronunciation');
    expect(categorizeCheckerErrorClass('qalqalah')).toBe('pronunciation');
    expect(categorizeCheckerErrorClass('short_vowel')).toBe('pronunciation');
    expect(categorizeCheckerErrorClass('missing_shadda')).toBe('pronunciation');
    expect(categorizeCheckerErrorClass('consonant_qaf_kaf')).toBe('pronunciation');
    expect(groupPronunciationErrorClass('consonant_sad_sin')).toBe('makharij');
    expect(groupPronunciationErrorClass('vowel_length')).toBe('harakat');

    const memConfirm = evaluateCheckerEventForUi({
      event: makeCheckerEvent({ id: 'm1', state: 'confirmed', errorClass: 'wrong_word' }),
      rawWords: [{ surah: 2, ayah: 2, word: 3 }],
      activeGate: null,
      approvedWord: { surah: 2, ayah: 2, word: 2 },
      activePage: 2,
      pauseOnMistake: true,
    });
    expect(memConfirm).toMatchObject({
      action: 'confirm',
      category: 'memorization',
      blocksProgress: true,
    });

    // Confirmed pronunciation slip MUST be passive & non-blocking even when pauseOnMistake is true.
    const pronConfirm = evaluateCheckerEventForUi({
      event: makeCheckerEvent({ id: 'p1', state: 'confirmed', errorClass: 'qalqalah' }),
      rawWords: [{ surah: 2, ayah: 2, word: 3 }],
      activeGate: null,
      approvedWord: { surah: 2, ayah: 2, word: 3 },
      activePage: 2,
      pauseOnMistake: true,
    });
    expect(pronConfirm).toEqual({
      action: 'confirm',
      category: 'pronunciation',
      words: [{ surah: 2, ayah: 2, word: 3 }],
      blocksProgress: false,
    });

    // Self-correction resolves and clears pronunciation flag; uncertain is ignored.
    const pronResolved = evaluateCheckerEventForUi({
      event: makeCheckerEvent({ id: 'p1', state: 'resolved', errorClass: 'qalqalah' }),
      rawWords: [],
      activeGate: null,
      approvedWord: { surah: 2, ayah: 2, word: 3 },
      activePage: 2,
      pauseOnMistake: true,
    });
    expect(pronResolved).toEqual({ action: 'resolve', category: 'pronunciation' });

    const pronUncertain = evaluateCheckerEventForUi({
      event: makeCheckerEvent({ id: 'p2', state: 'uncertain', errorClass: 'madd_natural' }),
      rawWords: [],
      activeGate: null,
      approvedWord: { surah: 2, ayah: 2, word: 3 },
      activePage: 2,
      pauseOnMistake: true,
    });
    expect(pronUncertain).toEqual({ action: 'uncertain', category: 'pronunciation' });
  });

  it('defers review-mode pronunciation flags until page completion or session end and clears resolved items', () => {
    const notePage2 = toPronunciationNoteSummary(
      makeCheckerEvent({
        id: 'pron-1',
        state: 'confirmed',
        errorClass: 'madd_natural',
        location: { surah: 2, ayah: 2, word: 3 },
        madd: { held: 2.1, expected: { min: 4, max: 5 }, direction: 'short', rule: 'muttasil' },
      })
    )!;
    const notePage2Resolved = toPronunciationNoteSummary(
      makeCheckerEvent({
        id: 'pron-2',
        state: 'confirmed',
        errorClass: 'ghunna',
        location: { surah: 2, ayah: 3, word: 1 },
      })
    )!;
    const notePage3 = toPronunciationNoteSummary(
      makeCheckerEvent({
        id: 'pron-3',
        state: 'confirmed',
        errorClass: 'tafkheem',
        location: { surah: 2, ayah: 8, word: 2 },
      })
    )!;

    let buffer = addBufferedPronunciationNote([], notePage2, 2);
    buffer = addBufferedPronunciationNote(buffer, notePage2Resolved, 2);
    buffer = addBufferedPronunciationNote(buffer, notePage3, 3);
    expect(buffer).toHaveLength(3);

    // Self-correction removes pron-2 before page/session reveal.
    const afterResolve = resolvePronunciationBufferEntry(buffer, 'pron-2');
    expect(afterResolve.removed).toBe(true);
    buffer = afterResolve.nextBuffer;
    expect(buffer.map((e) => e.note.eventId)).toEqual(['pron-1', 'pron-3']);

    // Completing page 2 (advancing to page 3) flushes page < 3 notes while retaining page 3 buffered.
    const onPage3 = partitionPronunciationBuffer(buffer, (entry) => entry.page < 3);
    expect(onPage3.flushed.map((e) => e.note.eventId)).toEqual(['pron-1']);
    expect(onPage3.flushed[0]!.note.ruleGroup).toBe('madd');
    expect(onPage3.remaining.map((e) => e.note.eventId)).toEqual(['pron-3']);

    // Ending session flushes remaining buffered notes.
    const onStop = partitionPronunciationBuffer(onPage3.remaining, () => true);
    expect(onStop.flushed.map((e) => e.note.eventId)).toEqual(['pron-3']);
    expect(onStop.remaining).toEqual([]);
  });

  it('normalizes rule class filters deterministically', () => {
    expect(normalizePronunciationClasses(['qalqalah', 'makharij', 'qalqalah'])).toEqual([
      'makharij',
      'qalqalah',
    ]);
    expect(normalizePronunciationClasses(null)).toEqual([...DEFAULT_PRONUNCIATION_CLASSES]);
  });

  it('prevents unchecking the last remaining Tajweed rule class', () => {
    let selected = togglePronunciationRuleSelection(['madd', 'ghunna'], 'ghunna');
    expect(selected).toEqual(['madd']);

    // Trying to deselect the sole remaining active rule must keep it enabled so policy stays active.
    selected = togglePronunciationRuleSelection(selected, 'madd');
    expect(selected).toEqual(['madd']);

    selected = togglePronunciationRuleSelection(selected, 'qalqalah');
    expect(selected).toEqual(['madd', 'qalqalah']);
  });

  it('does not flush buffered review notes or leak notice timers when scoped stop discards highlights', () => {
    let flushCount = 0;
    let clearCount = 0;

    const discardedOutcome = applyScopedStopPronunciationCleanup({
      keepHighlights: false,
      flushAllBufferedNotes: () => {
        flushCount += 1;
      },
      clearTransientHighlightsAndNotice: () => {
        clearCount += 1;
      },
    });
    expect(discardedOutcome).toBe('cleared');
    expect(flushCount).toBe(0);
    expect(clearCount).toBe(1);

    const preservedOutcome = applyScopedStopPronunciationCleanup({
      keepHighlights: true,
      flushAllBufferedNotes: () => {
        flushCount += 1;
      },
      clearTransientHighlightsAndNotice: () => {
        clearCount += 1;
      },
    });
    expect(preservedOutcome).toBe('flushed');
    expect(flushCount).toBe(1);
    expect(clearCount).toBe(1);
  });
});
