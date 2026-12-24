import { describe, expect, it } from 'vitest';
import { MODEL_REGISTRY, createEngine, loadReferenceIndex, type ReferenceAssetV6 } from '@tilawa/core';
import refV6Json from '../../../node_modules/@tilawa/core/assets/ref-v6-45.json';
const refV6 = refV6Json as unknown as ReferenceAssetV6;
import { getMushafPage } from '@/data/mushafRepository';
import { getCheckerHighlightWords } from '@/engine/RecitationEngineAdapter';
import {
  defaultAyahRangeForPage,
  resolveReciteTarget,
} from '@/hifdh/reciteTarget';
import {
  createSessionReducerState,
  finalizeCurrentTakrarPass,
  reduceSessionEvent,
} from '@/hifdh/sessionReducer';
import {
  evaluateCheckerEventForUi,
  shouldAcceptPositionLock,
} from '@/state/recitationErrorPolicy';

function makeEvidenceFromWords(
  ref: ReturnType<typeof loadReferenceIndex>,
  words: ReturnType<typeof loadReferenceIndex>['words'],
  startFrame = 0
) {
  const phonemes = [];
  let f = startFrame;
  for (const w of words) {
    for (const ch of ref.phonemes.slice(w.start, w.end)) {
      phonemes.push({ p: ch, start: f, end: f + 1, conf: 0.92 });
      f += 3;
    }
    f += 6;
  }
  const nFrames = Math.max(4, f - startFrame + 2);
  const k = 5;
  return {
    inventory: ref.inventoryId,
    frameMs: 40,
    phonemes,
    posteriors: {
      k,
      startFrame,
      nFrames,
      ids: new Array(nFrames * k).fill(0),
      probs: new Array(nFrames * k).fill(-0.1),
    },
    nextFrame: startFrame + nFrames,
  };
}

let cachedRef: ReturnType<typeof loadReferenceIndex> | null = null;
function getRef() {
  cachedRef ??= loadReferenceIndex(refV6);
  return cachedRef;
}

function createMockTilawaEngine(ref: ReturnType<typeof loadReferenceIndex>) {
  const model = {
    manifest: {
      ...MODEL_REGISTRY.tiers[0]!.manifest,
      id: 'mock',
      inventory: ref.inventoryId,
      tokens: [...ref.tokens].join(''),
      vocabSize: ref.tokens.size + 1,
    },
    supported: ['wrong_word', 'omitted_word', 'added_word', 'skipped_passage'] as const,
    backend: { run: async () => ({}), release: async () => {} },
  };
  return createEngine({ reference: ref, model: model as never });
}

describe('Recite Target Scopes & Real Tilawa Takrar Counting', () => {
  it('resolves ayah-range, full page (including multi-surah pages), and full surah targets accurately', () => {
    const page4 = getMushafPage(4);
    const range4 = resolveReciteTarget({
      scope: 'ayah-range',
      pageData: page4,
      ayahRange: defaultAyahRangeForPage(page4),
    });
    expect(range4.segments).toEqual([{ surah: 2, fromAyah: 17, toAyah: 19 }]);
    expect(range4.shortLabel).toBe('2:17–19');
    expect(range4.totalAyahs).toBe(3);

    const singleAyah = resolveReciteTarget({
      scope: 'ayah-range',
      pageData: page4,
      ayahRange: { surah: 2, fromAyah: 17, toAyah: 17 },
    });
    expect(singleAyah.shortLabel).toBe('2:17');
    expect(singleAyah.totalAyahs).toBe(1);

    // Multi-surah Page 604 includes 112, 113, and 114
    const page604 = getMushafPage(604);
    const fullPage604 = resolveReciteTarget({
      scope: 'page',
      pageData: page604,
      ayahRange: defaultAyahRangeForPage(page604),
    });
    expect(fullPage604.segments).toEqual([
      { surah: 112, fromAyah: 1, toAyah: 4 },
      { surah: 113, fromAyah: 1, toAyah: 5 },
      { surah: 114, fromAyah: 1, toAyah: 6 },
    ]);
    expect(fullPage604.totalAyahs).toBe(15);

    const mulkPage = getMushafPage(562);
    const fullMulk = resolveReciteTarget({
      scope: 'surah',
      pageData: mulkPage,
      ayahRange: defaultAyahRangeForPage(mulkPage),
      surahId: 67,
    });
    expect(fullMulk.segments).toEqual([{ surah: 67, fromAyah: 1, toAyah: 30 }]);
    expect(fullMulk.startPage).toBe(562);
    expect(fullMulk.endPage).toBe(564);
    expect(fullMulk.totalAyahs).toBe(30);
  });

  it('allows multi-page backward wrap inside full-surah target while blocking outside targets', () => {
    const mulkSegments = [{ surah: 67, fromAyah: 1, toAyah: 30 }];
    expect(
      shouldAcceptPositionLock({
        approvedWord: { surah: 67, ayah: 30, word: 8 },
        nextWord: { surah: 67, ayah: 1, word: 2 },
        spanStart: { surah: 67, ayah: 1, word: 1 },
        activePage: 564,
        targetSegments: mulkSegments,
        allowBackwardJump: true,
      })
    ).toEqual({ accept: true });

    expect(
      shouldAcceptPositionLock({
        approvedWord: { surah: 67, ayah: 30, word: 8 },
        nextWord: { surah: 68, ayah: 1, word: 1 },
        spanStart: { surah: 68, ayah: 1, word: 1 },
        activePage: 564,
        targetSegments: mulkSegments,
      })
    ).toEqual({ accept: false, reason: 'outside_target_scope' });
  });

  it('counts 3 real Tilawa repetitions on an ayah range (2:17-19) without ghost-checker interference', () => {
    const ref = getRef();
    const engine = createMockTilawaEngine(ref);
    const target = resolveReciteTarget({
      scope: 'ayah-range',
      pageData: getMushafPage(4),
      ayahRange: { surah: 2, fromAyah: 17, toAyah: 19 },
    });
    const session = engine.startMemorization(target.primaryPassage, {
      confirm: { after: 'next-word' },
      minConfidence: 0.6,
      lockSessionSurah: true,
      maxAyahJump: 6,
      allowLoopRanges: true,
      pageRanges: target.segments,
      evidenceMs: 320,
      acquireMs: 320,
    });

    let reducer = createSessionReducerState({
      activePassage: target.primaryPassage,
      takrarTarget: {
        ...target.primaryPassage,
        goalCount: 3,
        segments: target.segments,
      },
    });
    let approved = null as { surah: number; ayah: number; word: number } | null;
    const leakedMistakes: unknown[] = [];

    session.subscribe((ev) => {
      if (ev.type === 'position' && ev.state === 'locked' && ev.observed[0]) {
        const w = ev.observed[0].word;
        const ok = shouldAcceptPositionLock({
          approvedWord: approved,
          nextWord: w,
          spanStart: ev.observed[0].span.start,
          activePage: 4,
          targetSegments: target.segments,
          allowBackwardJump: true,
        });
        if (!ok.accept) return;
        approved = w;
        reducer = reduceSessionEvent(reducer, ev);
      } else if (ev.type === 'checker') {
        const uiDecision = evaluateCheckerEventForUi({
          event: ev,
          rawWords: getCheckerHighlightWords(ev),
          activeGate: null,
          approvedWord: approved,
          activePage: 4,
          targetSegments: target.segments,
        });
        if (uiDecision.action === 'confirm') {
          leakedMistakes.push(ev);
        }
        reducer = reduceSessionEvent(reducer, ev);
      }
    });

    let sf = 0;
    const passWords = ref.words.filter(
      (w) => w.surah === 2 && w.ayah >= 17 && w.ayah <= 19 && w.end > w.start
    );
    for (let rep = 0; rep < 3; rep++) {
      for (const w of passWords) {
        const ev = makeEvidenceFromWords(ref, [w], sf);
        sf = ev.nextFrame;
        session.pushEvidence(ev as never);
      }
      const pauseFrames = 30;
      session.pushEvidence({
        inventory: ref.inventoryId,
        frameMs: 40,
        phonemes: [],
        posteriors: {
          k: 5,
          startFrame: sf,
          nFrames: pauseFrames,
          ids: new Array(pauseFrames * 5).fill(0),
          probs: new Array(pauseFrames * 5).fill(-0.1),
        },
      } as never);
      sf += pauseFrames;
    }
    session.endEvidence();

    const finalPass = finalizeCurrentTakrarPass(reducer);
    reducer = finalPass.state;

    expect(leakedMistakes).toHaveLength(0);
    expect(reducer.takrarCleanCount).toBe(3);
    expect(reducer.takrarStumbleCount).toBe(0);
  }, 25_000);

  it('counts multi-surah Full Page Takrar repetitions (Page 604: Surahs 112-114)', () => {
    const ref = getRef();
    const engine = createMockTilawaEngine(ref);
    const page604 = getMushafPage(604);
    const target = resolveReciteTarget({
      scope: 'page',
      pageData: page604,
      ayahRange: defaultAyahRangeForPage(page604),
    });

    const session = engine.startFreeRecitation({
      confirm: { after: 'next-word' },
      minConfidence: 0.6,
      lockSessionSurah: true,
      maxAyahJump: 6,
      allowLoopRanges: true,
      pageRanges: target.segments,
      evidenceMs: 320,
      acquireMs: 320,
    });

    let reducer = createSessionReducerState({
      activePassage: target.primaryPassage,
      takrarTarget: {
        ...target.primaryPassage,
        toAyah: target.segments[target.segments.length - 1]!.toAyah,
        goalCount: 2,
        segments: target.segments,
      },
    });
    let approved = null as { surah: number; ayah: number; word: number } | null;

    session.subscribe((ev) => {
      if (ev.type === 'position' && ev.state === 'locked' && ev.observed[0]) {
        const w = ev.observed[0].word;
        const ok = shouldAcceptPositionLock({
          approvedWord: approved,
          nextWord: w,
          spanStart: ev.observed[0].span.start,
          activePage: 604,
          targetSegments: target.segments,
          allowBackwardJump: true,
        });
        if (!ok.accept) return;
        approved = w;
        reducer = reduceSessionEvent(reducer, ev);
      } else if (ev.type === 'checker') {
        reducer = reduceSessionEvent(reducer, ev);
      }
    });

    let sf = 0;
    const pageWords = ref.words.filter(
      (w) => w.surah >= 112 && w.surah <= 114 && w.end > w.start
    );
    for (let rep = 0; rep < 2; rep++) {
      for (const w of pageWords) {
        const ev = makeEvidenceFromWords(ref, [w], sf);
        sf = ev.nextFrame;
        session.pushEvidence(ev as never);
      }
      const pauseFrames = 30;
      session.pushEvidence({
        inventory: ref.inventoryId,
        frameMs: 40,
        phonemes: [],
        posteriors: {
          k: 5,
          startFrame: sf,
          nFrames: pauseFrames,
          ids: new Array(pauseFrames * 5).fill(0),
          probs: new Array(pauseFrames * 5).fill(-0.1),
        },
      } as never);
      sf += pauseFrames;
    }
    session.endEvidence();

    const finalPass = finalizeCurrentTakrarPass(reducer);
    reducer = finalPass.state;

    expect(reducer.takrarCleanCount).toBe(2);
    expect(reducer.takrarStumbleCount).toBe(0);
  }, 25_000);

  it('rejects a pass with an in-range confirmed mistake as stumble_restart while ignoring out-of-range noise', () => {
    const targetSeg = { surah: 2, fromAyah: 17, toAyah: 19 };
    const getWc = () => 6;
    let state = createSessionReducerState({
      takrarTarget: { ...targetSeg, goalCount: 3, segments: [targetSeg] },
    });

    // Out-of-range suspected noise on 2:20 must not invalidate Pass 1
    for (let w = 1; w <= 6; w++) {
      state = reduceSessionEvent(
        state,
        {
          type: 'position',
          v: 1,
          timeMs: w * 400,
          referenceVersion: 'v3',
          expected: { surah: 2, ayah: 19, word: w },
          state: 'locked',
          observed: [
            {
              word: { surah: 2, ayah: w === 1 ? 17 : w === 2 ? 18 : 19, word: w === 1 ? 1 : w === 2 ? 1 : 6 },
              span: { start: { surah: 2, ayah: 17, word: 1 }, end: { surah: 2, ayah: 19, word: 6 } },
              confidence: 0.9,
              cost: 0.05,
              per: 0.02,
            },
          ],
        },
        { getAyahWordCount: getWc }
      );
    }
    state = reduceSessionEvent(
      state,
      {
        type: 'checker',
        v: 1,
        id: 'ghost_2_20',
        timeMs: 3000,
        state: 'confirmed',
        errorClass: 'wrong_word',
        location: { surah: 2, ayah: 20, word: 1 },
        confidence: 0.9,
      },
      { getAyahWordCount: getWc }
    );

    const cleanRes = finalizeCurrentTakrarPass(state, 4200, { getAyahWordCount: getWc });
    expect(cleanRes.kind).toBe('clean');
    expect(cleanRes.state.takrarCleanCount).toBe(1);

    // Pass 2 has an in-range confirmed mistake -> logged as stumble_restart (count stays 1)
    state = cleanRes.state;
    state = reduceSessionEvent(
      state,
      {
        type: 'position',
        v: 1,
        timeMs: 5000,
        referenceVersion: 'v3',
        expected: { surah: 2, ayah: 17, word: 1 },
        state: 'locked',
        observed: [
          {
            word: { surah: 2, ayah: 17, word: 1 },
            span: { start: { surah: 2, ayah: 17, word: 1 }, end: { surah: 2, ayah: 17, word: 1 } },
            confidence: 0.9,
            cost: 0.05,
            per: 0.02,
          },
        ],
      },
      { getAyahWordCount: getWc }
    );
    state = reduceSessionEvent(
      state,
      {
        type: 'checker',
        v: 1,
        id: 'err_in_range',
        timeMs: 5500,
        state: 'confirmed',
        errorClass: 'wrong_word',
        location: { surah: 2, ayah: 18, word: 2 },
        confidence: 0.9,
      },
      { getAyahWordCount: getWc }
    );
    state = reduceSessionEvent(
      state,
      {
        type: 'position',
        v: 1,
        timeMs: 6200,
        referenceVersion: 'v3',
        expected: { surah: 2, ayah: 19, word: 6 },
        state: 'locked',
        observed: [
          {
            word: { surah: 2, ayah: 19, word: 6 },
            span: { start: { surah: 2, ayah: 19, word: 1 }, end: { surah: 2, ayah: 19, word: 6 } },
            confidence: 0.9,
            cost: 0.05,
            per: 0.02,
          },
        ],
      },
      { getAyahWordCount: getWc }
    );
    const stumbleRes = finalizeCurrentTakrarPass(state, 7400, { getAyahWordCount: getWc });
    expect(stumbleRes.kind).toBe('stumble_restart');
    expect(stumbleRes.state.takrarCleanCount).toBe(1);
    expect(stumbleRes.state.takrarStumbleCount).toBe(1);
  });
});
