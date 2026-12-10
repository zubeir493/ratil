import { describe, expect, it } from 'vitest';
import type { CheckerEvent, PositionEvent } from '@tilawa/core';
import { RatilDatabase, wrapExpoDatabase } from '@/data/db';
import {
  getMushafPage,
  getPageForAyah,
  getSurahMeta,
  type MushafWordToken,
} from '@/data/mushafRepository';
import { MockSQLiteDatabase } from '@/engine/__tests__/mocks/expo-sqlite';
import { createSessionReducerState, reduceSessionEvent } from '@/hifdh/sessionReducer';
import {
  AUTO_NEXT_QUESTION_MS,
  applyHintTokenToAttempt,
  applyLockedWordToAttempt,
  buildContinuousQuestionPageData,
  buildCroppedQuestionPageData,
  buildTestPromptDeck,
  buildWeakSpotPool,
  createInitialPromptAttempts,
  finalizePromptAttempt,
  getJuzPageRange,
  getNextHintToken,
  getQuestionPageNumbers,
  isCoordVisibleBeforePrompt,
  isPromptContinuationCompleted,
  reflowContinuousQuestionPageForWidth,
  summarizeTestExam,
  toArabicIndicNumber,
  type TestQuizConfig,
  type WeakSpotDatabaseSnapshot,
} from '@/hifdh/testEngine';
import {
  TEST_MUSHAF_FONT_SCALE,
  computeTestFlowMetrics,
  measureMushaf,
  measureMushafVerticalHeight,
} from '@/ui/components/mushafGeometry';
import { createMushafHtml } from '@/ui/components/mushafHtml';
import {
  applyRangeSliderDrag,
  buildJuzWheelArcGeometry,
  computeScrubbedPageBounds,
  getJuzFromRingTouch,
  getJuzMetaSummary,
  getPageSpanMetaSummary,
  selectRangeSliderDragMode,
} from '@/ui/components/testRangeMath';

function createDeterministicRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const EMPTY_WEAK: WeakSpotDatabaseSnapshot = {
  dueCards: [],
  heatmaps: [],
  wordEvents: [],
  ranges: [],
  fallbackPage: 1,
};

function baseConfig(overrides: Partial<TestQuizConfig> = {}): TestQuizConfig {
  return {
    scope: 'surah',
    surahId: 2,
    juzNumber: 30,
    fromPage: 1,
    toPage: 5,
    questionCount: 5,
    continuationLength: 3,
    promptType: 'text',
    qariId: 'husary',
    ...overrides,
  };
}

describe('Phase D: Test Mode Planner, FSRS Weak-Spot Sampling & Grading', () => {
  it('samples valid non-crossing prompts across Surah, Juz, and Page Range scopes', () => {
    // 1. Surah scope (Al-Baqarah) with 10 prompts & 5-ayah continuations
    const baqarah = buildTestPromptDeck(
      baseConfig({ scope: 'surah', surahId: 2, questionCount: 10, continuationLength: 5 }),
      EMPTY_WEAK,
      createDeterministicRng(11)
    );
    expect(baqarah.prompts).toHaveLength(10);
    for (const p of baqarah.prompts) {
      expect(p.promptRef.surah).toBe(2);
      expect(p.promptRef.arabicText.length).toBeGreaterThan(0);
      expect(p.continuationRange.surah).toBe(2);
      expect(p.continuationRange.fromAyah).toBe(p.promptRef.ayah + 1);
      expect(p.continuationAyahs.length).toBeGreaterThanOrEqual(1);
      expect(p.continuationAyahs.length).toBeLessThanOrEqual(5);
      expect(p.totalContinuationWords).toBeGreaterThan(0);
    }

    // 2. Juz 30 scope (multi-surah pages 582-604): must never cross surah boundaries in continuation
    const juz30Pages = getJuzPageRange(30);
    expect(juz30Pages.fromPage).toBe(582);
    expect(juz30Pages.toPage).toBe(604);
    const juz30Deck = buildTestPromptDeck(
      baseConfig({ scope: 'juz', juzNumber: 30, questionCount: 20, continuationLength: 7 }),
      EMPTY_WEAK,
      createDeterministicRng(77)
    );
    expect(juz30Deck.prompts).toHaveLength(20);
    for (const p of juz30Deck.prompts) {
      const versesCount = getSurahMeta(p.promptRef.surah)!.versesCount;
      expect(p.promptRef.page).toBeGreaterThanOrEqual(582);
      expect(p.continuationRange.surah).toBe(p.promptRef.surah);
      expect(p.continuationRange.toAyah).toBeLessThanOrEqual(versesCount);
    }

    // 3. Page Range scope (Pages 2-4)
    const rangeDeck = buildTestPromptDeck(
      baseConfig({ scope: 'page-range', fromPage: 2, toPage: 4, questionCount: 5, continuationLength: 3 }),
      EMPTY_WEAK,
      createDeterministicRng(99)
    );
    expect(rangeDeck.prompts.length).toBeGreaterThan(0);
    for (const p of rangeDeck.prompts) {
      expect(p.promptRef.page).toBeGreaterThanOrEqual(2);
      expect(p.promptRef.page).toBeLessThanOrEqual(4);
    }
    expect(toArabicIndicNumber(255)).toBe('٢٥٥');
    expect(AUTO_NEXT_QUESTION_MS).toBe(5000);
  });

  it('tracks live blind reveal, sequential hints, final completion, and FSRS DB round-trip', async () => {
    const db = new RatilDatabase(wrapExpoDatabase(new MockSQLiteDatabase(':memory:') as never));
    await db.init();

    // Seed a real session telemetry with mistakes on Surah 2 (Page 4) & Page 1
    let reducer = createSessionReducerState({
      hesitationThresholdMs: 2500,
      activePassage: { surah: 2, fromAyah: 17, toAyah: 19 },
      startedAtMs: 1_000_000,
    });

    const lockPos = (surah: number, ayah: number, word: number, timeMs: number): PositionEvent => ({
      type: 'position',
      v: 1,
      timeMs,
      referenceVersion: 'v3',
      expected: { surah, ayah, word },
      state: 'locked',
      observed: [
        {
          word: { surah, ayah, word },
          span: { start: { surah, ayah, word: 1 }, end: { surah, ayah, word } },
          confidence: 0.92,
          cost: 0.06,
          per: 0.02,
        },
      ],
    });

    const err2_18: CheckerEvent = {
      type: 'checker',
      v: 1,
      id: 'chk-test-1',
      timeMs: 3200,
      state: 'confirmed',
      errorClass: 'wrong_word',
      location: { surah: 2, ayah: 18, word: 2 },
      confidence: 0.9,
      observed: 'بكم',
    };

    reducer = reduceSessionEvent(reducer, lockPos(2, 17, 1, 1200));
    reducer = reduceSessionEvent(reducer, lockPos(2, 18, 1, 2200));
    reducer = reduceSessionEvent(reducer, err2_18);
    reducer = reduceSessionEvent(reducer, lockPos(2, 19, 1, 4500));

    const saved = await db.saveSessionTelemetry({
      sessionId: 'test_seed_1',
      mode: 'test',
      primaryPage: getPageForAyah(2, 17),
      summary: reducer,
      startedAt: new Date('2026-12-04T10:00:00Z'),
      endedAt: new Date('2026-12-04T10:02:00Z'),
    });

    expect(saved.outcome).not.toBeNull();
    expect(saved.outcome?.label).toBe('Hard');
    expect(saved.updatedCards.length).toBeGreaterThanOrEqual(1);

    // Query weak spots snapshot back from SQLite and verify weak-spots sampler prioritizes 2:18 / Page 4
    const [dueCards, heatmaps, wordEvents, ranges] = await Promise.all([
      db.getDueFSRSCards(new Date('2026-12-10T00:00:00Z')),
      db.getAllPageHeatmaps(new Date('2026-12-10T00:00:00Z')),
      db.getWordEventLogs({ eventType: 'all', limit: 50 }),
      db.getHifdhRanges(new Date('2026-12-10T00:00:00Z')),
    ]);

    const weakSnapshot: WeakSpotDatabaseSnapshot = {
      dueCards,
      heatmaps,
      wordEvents,
      ranges,
      fallbackPage: 1,
    };
    const weakPool = buildWeakSpotPool(weakSnapshot);
    expect(weakPool.usedFallback).toBe(false);
    expect(weakPool.candidates.some((c) => c.surah === 2 && c.ayah === 18)).toBe(true);

    const weakDeck = buildTestPromptDeck(
      baseConfig({ scope: 'weak-spots', questionCount: 5, continuationLength: 3 }),
      weakSnapshot,
      createDeterministicRng(5)
    );
    expect(weakDeck.usedWeakFallback).toBe(false);
    expect(weakDeck.prompts.length).toBeGreaterThan(0);

    // Exercise prompt word reveal, hints, error-gate completion block, and summary grading
    const fatihahDeck = buildTestPromptDeck(
      baseConfig({ scope: 'surah', surahId: 1, questionCount: 5, continuationLength: 3 }),
      EMPTY_WEAK,
      createDeterministicRng(2)
    );
    const p0 = fatihahDeck.prompts[0]!;
    let attempts = createInitialPromptAttempts(fatihahDeck.prompts);
    let cur = attempts[0]!;

    // Hint reveals the first unrevealed word cleanly
    const hint1 = getNextHintToken(p0, cur);
    expect(hint1).not.toBeNull();
    cur = applyHintTokenToAttempt(cur, hint1!);
    expect(cur.hintsCount).toBe(1);
    expect(cur.revealedWordIds[hint1!.id]).toBe(true);

    // Live Tilawa word lock reveals tokens monotonically through final ayah
    const lastAyahBlock = p0.continuationAyahs[p0.continuationAyahs.length - 1]!;
    const lastTok = lastAyahBlock.tokens[lastAyahBlock.tokens.length - 1]!;
    const endWord = {
      surah: lastTok.surah,
      ayah: lastTok.ayah,
      word: lastTok.wordEnd ?? lastTok.word,
    };
    cur = applyLockedWordToAttempt(p0, cur, endWord);
    expect(cur.wordsCompletedCount).toBe(p0.totalContinuationWords);

    // Blocked error gate prevents auto-completing until resolved
    expect(
      isPromptContinuationCompleted({
        prompt: p0,
        word: endWord,
        errorGateActive: true,
      })
    ).toBe('not-done');
    expect(
      isPromptContinuationCompleted({
        prompt: p0,
        word: endWord,
        errorGateActive: false,
      })
    ).toBe('exact-final');

    attempts = attempts.map((a, idx) =>
      idx === 0
        ? finalizePromptAttempt(cur, 'completed')
        : idx === 1
          ? finalizePromptAttempt({ ...a, confirmedCount: 1 }, 'next')
          : a
    );
    const summary = summarizeTestExam(fatihahDeck.prompts, attempts, saved);
    expect(summary.completedCount).toBe(2);
    expect(summary.cleanCount).toBe(1);
    expect(summary.mistakesCount).toBe(1);
    expect(summary.accuracyPct).toBe(50);
    expect(summary.missedPrompts).toHaveLength(2); // p0 had 1 hint, p1 had 1 mistake
    expect(summary.saveResult?.outcome?.label).toBe('Hard');
  });

  it('reveals contiguous locked words immediately while rejecting non-contiguous jumps in live Test tracking', () => {
    const fatihahDeck = buildTestPromptDeck(
      baseConfig({ scope: 'surah', surahId: 1, questionCount: 5, continuationLength: 3 }),
      EMPTY_WEAK,
      createDeterministicRng(2)
    );
    const p0 = fatihahDeck.prompts[0]!;
    const flatTokens = p0.continuationAyahs.flatMap((block) => block.tokens);
    expect(flatTokens.length).toBeGreaterThanOrEqual(6);

    const toWordRef = (tok: (typeof flatTokens)[number]) => ({
      surah: tok.surah,
      ayah: tok.ayah,
      word: tok.wordEnd ?? tok.word,
    });

    let cur = createInitialPromptAttempts(fatihahDeck.prompts)[0]!;

    // Locking token 0 reveals token 0 immediately (never leaves highlighted word masked)
    cur = applyLockedWordToAttempt(p0, cur, toWordRef(flatTokens[0]!), { contiguousOnly: true });
    expect(cur.wordsCompletedCount).toBe(1);
    expect(cur.revealedWordIds[flatTokens[0]!.id]).toBe(true);

    // Stepping to token 1 reveals token 1 immediately
    cur = applyLockedWordToAttempt(p0, cur, toWordRef(flatTokens[1]!), { contiguousOnly: true });
    expect(cur.wordsCompletedCount).toBe(2);
    expect(cur.revealedWordIds[flatTokens[1]!.id]).toBe(true);

    // Sudden non-contiguous jump ahead to token 5 does NOT dump intervening tokens 2..5
    cur = applyLockedWordToAttempt(p0, cur, toWordRef(flatTokens[5]!), { contiguousOnly: true });
    expect(cur.wordsCompletedCount).toBe(2);
    expect(cur.revealedWordIds[flatTokens[2]!.id]).toBeFalsy();
    expect(cur.revealedWordIds[flatTokens[4]!.id]).toBeFalsy();
    expect(cur.revealedWordIds[flatTokens[5]!.id]).toBeFalsy();

    // Normal sequential step to token 2 reveals token 2 cleanly
    cur = applyLockedWordToAttempt(p0, cur, toWordRef(flatTokens[2]!), { contiguousOnly: true });
    expect(cur.wordsCompletedCount).toBe(3);
    expect(cur.revealedWordIds[flatTokens[2]!.id]).toBe(true);

    // Completing on endWord with default finalize reveals final continuation tokens
    const endTok = flatTokens[flatTokens.length - 1]!;
    cur = applyLockedWordToAttempt(p0, cur, toWordRef(endTok));
    expect(cur.wordsCompletedCount).toBe(p0.totalContinuationWords);
  });

  it('prevents repeating any prompt or recited continuation ayah across a 10-question exam when pool fits', () => {
    const baqarahDeck = buildTestPromptDeck(
      {
        scope: 'surah',
        surahId: 2,
        juzNumber: 1,
        fromPage: 2,
        toPage: 5,
        questionCount: 10,
        continuationLength: 7,
        promptType: 'text',
        qariId: 'maher_al_muaiqly',
      },
      EMPTY_WEAK,
      createDeterministicRng(101)
    );

    expect(baqarahDeck.prompts).toHaveLength(10);
    const seenRecitedOrPromptAyahs = new Set<string>();
    for (const p of baqarahDeck.prompts) {
      const promptKey = `${p.promptRef.surah}:${p.promptRef.ayah}`;
      expect(seenRecitedOrPromptAyahs.has(promptKey)).toBe(false);
      seenRecitedOrPromptAyahs.add(promptKey);
      for (const a of p.continuationAyahs) {
        const contKey = `${a.surah}:${a.ayah}`;
        expect(seenRecitedOrPromptAyahs.has(contKey)).toBe(false);
        seenRecitedOrPromptAyahs.add(contKey);
      }
    }
  });

  it('reveals the starting prompt ayah and all preceding ayahs across pages in Test mode', () => {
    const promptRef = { surah: 2, ayah: 10 };
    expect(isCoordVisibleBeforePrompt(1, 5, promptRef, true)).toBe(true);
    expect(isCoordVisibleBeforePrompt(2, 1, promptRef, true)).toBe(true);
    expect(isCoordVisibleBeforePrompt(2, 10, promptRef, true)).toBe(true);
    expect(isCoordVisibleBeforePrompt(2, 11, promptRef, true)).toBe(false);
    expect(isCoordVisibleBeforePrompt(3, 1, promptRef, true)).toBe(false);

    // In Audio Prompt prior to peeking, preceding ayahs remain visible while target ayah stays hidden
    expect(isCoordVisibleBeforePrompt(2, 9, promptRef, false)).toBe(true);
    expect(isCoordVisibleBeforePrompt(2, 10, promptRef, false)).toBe(false);
  });

  it('computes compact continuous vertical Mushaf geometry without stretched opening gaps', () => {
    const p1 = getMushafPage(1);
    const p2 = getMushafPage(2);
    const p3 = getMushafPage(3);
    const width = 390;

    const h1 = measureMushafVerticalHeight(p1, width);
    const h2 = measureMushafVerticalHeight(p2, width);
    const h3 = measureMushafVerticalHeight(p3, width);

    expect(h1).toBeGreaterThan(240);
    expect(h1).toBeLessThan(460);
    expect(h1 + h2).toBeLessThan(h3 * 1.45);

    const g1 = measureMushaf(p1, width, h1, true);
    expect(g1.top).toBeLessThan(20);
  });

  it('crops Test Mushaf page strictly to the starting prompt ayah through the end of the answer', () => {
    const p1 = getMushafPage(1);
    const p2 = getMushafPage(2);

    expect(buildCroppedQuestionPageData(p1, { surah: 2, fromAyah: 2, toAyah: 4 })).toBeNull();

    const midCrop = buildCroppedQuestionPageData(p2, { surah: 2, fromAyah: 2, toAyah: 4 });
    expect(midCrop).not.toBeNull();
    expect(midCrop!.ayahKeys).toEqual(['2:2', '2:3', '2:4']);
    expect(midCrop!.lines.some((l) => l.type === 'surah-header' || l.type === 'basmala')).toBe(false);
    expect(midCrop!.referenceWidestLineEm).toBeGreaterThan(1);
    expect(
      midCrop!.lines
        .flatMap((l) => (l.type === 'text' ? l.tokens : []))
        .every((tok) => tok.surah === 2 && tok.ayah >= 2 && tok.ayah <= 4)
    ).toBe(true);

    const startCrop = buildCroppedQuestionPageData(p2, { surah: 2, fromAyah: 1, toAyah: 3 });
    expect(startCrop).not.toBeNull();
    expect(startCrop!.ayahKeys).toEqual(['2:1', '2:2', '2:3']);
    expect(startCrop!.lines.some((l) => l.type === 'surah-header')).toBe(true);
    expect(startCrop!.lines.some((l) => l.type === 'basmala')).toBe(true);

    const baqarahDeck = buildTestPromptDeck(baseConfig({ surahId: 2, questionCount: 5 }), EMPTY_WEAK);
    for (const q of baqarahDeck.prompts) {
      const qPages = getQuestionPageNumbers(q);
      expect(qPages[0]).toBeLessThanOrEqual(qPages[qPages.length - 1]!);
    }
  });

  it('merges cross-page test questions into a single straight continuous layout with page fonts preserved', () => {
    // 2:4 is on Page 2 while 2:6-7 cross onto Page 3 -> builds 1 continuous flow without page breaks
    const deck = buildTestPromptDeck(
      baseConfig({ scope: 'page-range', fromPage: 2, toPage: 2, questionCount: 5, continuationLength: 5 }),
      EMPTY_WEAK,
      createDeterministicRng(7)
    );
    const crossPagePrompt = deck.prompts.find(
      (p) => p.continuationRange.endPage > p.promptRef.page
    );
    expect(crossPagePrompt).toBeDefined();

    const continuous = buildContinuousQuestionPageData(crossPagePrompt!);
    expect(continuous).not.toBeNull();
    const fontPages = new Set(
      continuous!.lines
        .flatMap((l) => (l.type === 'text' ? l.tokens : []))
        .map((t) => t.fontPage)
    );
    expect(fontPages.size).toBeGreaterThanOrEqual(2);
    expect(continuous!.ayahKeys[0]).toBe(`${crossPagePrompt!.promptRef.surah}:${crossPagePrompt!.promptRef.ayah}`);
    expect(continuous!.ayahKeys[continuous!.ayahKeys.length - 1]).toBe(
      `${crossPagePrompt!.continuationRange.surah}:${crossPagePrompt!.continuationRange.toAyah}`
    );

    const fontMap: Record<number, string> = {};
    for (const fp of fontPages) {
      if (fp) fontMap[fp] = `font-${fp}`;
    }
    const html = createMushafHtml(
      fontMap,
      continuous!.lines.flatMap((l) => (l.type === 'text' ? l.tokens : []))
    );
    for (const fp of fontPages) {
      expect(html).toContain(`font-family:Mushaf${fp}`);
      expect(html).toContain(`data-p="${fp}"`);
    }
  });

  it('reflows continuous Test passage top-right filled across ayahs at 1.25x font scale', () => {
    const deck = buildTestPromptDeck(
      baseConfig({ scope: 'page-range', fromPage: 2, toPage: 2, questionCount: 5, continuationLength: 3 }),
      EMPTY_WEAK,
      createDeterministicRng(11)
    );
    const crossPrompt = deck.prompts.find((p) => p.promptRef.ayah === 5 || p.continuationRange.endPage > 2);
    expect(crossPrompt).toBeDefined();

    const continuous = buildContinuousQuestionPageData(crossPrompt!);
    expect(continuous).not.toBeNull();
    const width = 390;
    const reflowed = reflowContinuousQuestionPageForWidth(continuous!, width);

    const textLines = reflowed.lines.filter((l) => l.type === 'text');
    expect(textLines.length).toBeGreaterThan(1);
    expect(textLines[0]!.centered).toBe(false);
    expect(textLines[textLines.length - 1]!.centered).toBe(true);

    const hBase = measureMushafVerticalHeight(continuous!, width, false, 1);
    const baseGeom = measureMushaf(continuous!, width, hBase, true, 1);

    const hFlow = measureMushafVerticalHeight(reflowed, width, false, TEST_MUSHAF_FONT_SCALE);
    const flowGeom = measureMushaf(reflowed, width, hFlow, true, TEST_MUSHAF_FONT_SCALE);

    expect(flowGeom.fontSize / baseGeom.fontSize).toBeGreaterThanOrEqual(1.22);
    expect(flowGeom.fontSize / baseGeom.fontSize).toBeLessThanOrEqual(1.3);
    expect(flowGeom.words.length).toBeGreaterThan(0);
    const firstWord = flowGeom.words[0]!;
    expect(firstWord.left + firstWord.width).toBeCloseTo(
      flowGeom.left + flowGeom.lineWidth - 1,
      2
    );
  });

  it('keeps an ayah final word on the upper line when only its trailing marker overflows', () => {
    const width = 390;
    const { maxLineEm } = computeTestFlowMetrics(width);
    const gapEm = 0.14;
    const w0: MushafWordToken = {
      id: 'w0',
      surah: 1,
      ayah: 2,
      word: 1,
      pageWordIndex: 0,
      text: 'word0',
      glyphs: '&#xFC41;',
      advance: Math.round((maxLineEm - gapEm) * 0.52 * 1000),
      fontPage: 1,
    };
    const finalWord: MushafWordToken = {
      ...w0,
      id: 'w1',
      word: 2,
      pageWordIndex: 1,
      advance: Math.round((maxLineEm - gapEm) * 0.44 * 1000),
    };
    const endMarker: MushafWordToken = {
      ...w0,
      id: 'm2',
      word: 3,
      pageWordIndex: -1,
      isMarkerOnly: true,
      advance: 950,
    };
    const nextWord: MushafWordToken = {
      ...w0,
      id: 'w2',
      ayah: 3,
      word: 1,
      pageWordIndex: 3,
      advance: 2100,
    };

    const customPage = {
      ...getMushafPage(1),
      lines: [
        {
          type: 'text' as const,
          lineNumber: 1,
          centered: false,
          tokens: [w0, finalWord, endMarker, nextWord],
        },
      ],
    };

    const reflowed = reflowContinuousQuestionPageForWidth(customPage, width);
    const textLines = reflowed.lines.filter((l) => l.type === 'text');
    expect(textLines).toHaveLength(2);
    expect(textLines[0]!.tokens.map((t) => t.id)).toEqual(['w0', 'w1']);
    expect(textLines[0]!.centered).toBe(false);
    expect(textLines[1]!.tokens.map((t) => t.id)).toEqual(['m2', 'w2']);
    expect(textLines[1]!.centered).toBe(true);

    const hFlow = measureMushafVerticalHeight(reflowed, width, false, TEST_MUSHAF_FONT_SCALE);
    const flowGeom = measureMushaf(reflowed, width, hFlow, true, TEST_MUSHAF_FONT_SCALE);
    const lastLineWords = flowGeom.words.slice(-2);
    const spanLeft = Math.min(...lastLineWords.map((w) => w.left));
    const spanRight = Math.max(...lastLineWords.map((w) => w.left + w.width));
    expect((spanLeft + spanRight) / 2).toBeCloseTo(flowGeom.left + flowGeom.lineWidth / 2, 1);
  });

  it('computes accurate Juz wheel geometry, hit-testing, and scrubbed 604-page spans', () => {
    // 12 o'clock clockwise mapping: top -> Juz 1, 3 o'clock -> Juz 8, 6 o'clock -> Juz 16
    expect(getJuzFromRingTouch(1, -100, 64, 142)).toBe(1);
    expect(getJuzFromRingTouch(100, 0, 64, 142)).toBe(8);
    expect(getJuzFromRingTouch(0, 100, 64, 142)).toBe(16);
    expect(getJuzFromRingTouch(-1, -100, 64, 142)).toBe(30);
    // Inside center medallion or outside ring returns null
    expect(getJuzFromRingTouch(10, 10, 64, 142)).toBeNull();
    expect(getJuzFromRingTouch(200, 0, 64, 142)).toBeNull();

    const juz30Arc = buildJuzWheelArcGeometry({
      juz: 30,
      cx: 138,
      cy: 138,
      innerRadius: 78,
      outerRadius: 130,
      labelRadius: 104,
    });
    expect(juz30Arc.path).toContain('M ');
    expect(juz30Arc.labelY).toBeLessThan(138);

    const juz30Meta = getJuzMetaSummary(30);
    expect(juz30Meta).toEqual({
      juz: 30,
      fromPage: 582,
      toPage: 604,
      pageCount: 23,
      firstSurahId: 78,
      lastSurahId: 114,
    });

    const pageSummary = getPageSpanMetaSummary(604, 582);
    expect(pageSummary).toEqual({
      fromPage: 582,
      toPage: 604,
      pageCount: 23,
      fromJuz: 30,
      toJuz: 30,
      firstSurahId: 78,
      lastSurahId: 114,
    });

    // Preserves 10-page span width when scrubbing along the 604-page Mushaf track
    expect(computeScrubbedPageBounds(0, 10, 19)).toEqual({ fromPage: 1, toPage: 10 });
    expect(computeScrubbedPageBounds(1, 10, 19)).toEqual({ fromPage: 595, toPage: 604 });
    expect(computeScrubbedPageBounds(0, 10, 19, true)).toEqual({ fromPage: 595, toPage: 604 });

    // Dual-thumb slider mode & drag clamping across 1..604
    expect(selectRangeSliderDragMode(0, 100, 300)).toBe('from');
    expect(selectRangeSliderDragMode(0.95, 100, 300)).toBe('to');
    expect(selectRangeSliderDragMode(200 / 603, 100, 300)).toBe('window');
    expect(applyRangeSliderDrag('from', 0.8, 100, 300)).toEqual({ fromPage: 300, toPage: 300 });
    expect(applyRangeSliderDrag('to', 0.05, 100, 300)).toEqual({ fromPage: 100, toPage: 100 });
  });
});
