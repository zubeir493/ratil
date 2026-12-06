import { describe, expect, it } from 'vitest';
import { createEngine, loadReferenceIndex, type CheckerEvent } from '@tilawa/core';
import refV3 from '../../../node_modules/@tilawa/core/assets/ref-v3.json';
import { getMushafPage, getPageAyahRanges, getPageForAyah, getPageForWord } from '@/data/mushafRepository';
import { getCheckerHighlightWords } from '@/engine/RecitationEngineAdapter';
import { activateErrorGate } from '@/hifdh/errorGate';
import {
  computePageStartFrontier,
  getEffectiveMicRevealedCount,
  resolvePassageStartWordIndex,
} from '@/hifdh/autoRevealController';
import {
  MAX_SKIP_HIGHLIGHT_WORDS,
  SUSPECTED_SILENCE_FALLBACK_MS,
  clampBlindRevealProgress,
  computeContiguousBlindRevealUpdate,
  createBlindRevealAnchorState,
  evaluateCheckerEventForUi,
  flushRecitationSessionOnStop,
  shouldAcceptPositionLock,
  shouldPromoteSuspectedEventOnSilence,
} from '@/state/recitationErrorPolicy';

function makeEvidenceFromPhones(ref: ReturnType<typeof loadReferenceIndex>, chars: string[], startFrame = 0) {
  const phonemes = [];
  let f = startFrame;
  for (const ch of chars) {
    phonemes.push({ p: ch, start: f, end: f + 1, conf: 0.92 });
    f += 3;
  }
  const nFrames = Math.max(4, f - startFrame + 2);
  const k = 5;
  const ids = new Array(nFrames * k).fill(0);
  const probs = new Array(nFrames * k).fill(-0.1);
  return {
    inventory: ref.inventoryId,
    frameMs: 40,
    phonemes,
    posteriors: { k, startFrame, nFrames, ids, probs },
    nextFrame: startFrame + nFrames,
  };
}

let cachedRef: ReturnType<typeof loadReferenceIndex> | null = null;
function getRef() {
  cachedRef ??= loadReferenceIndex(refV3);
  return cachedRef;
}

describe('Tarteel-Style Anti-Cascade & Anti-Teleport Error Policy', () => {
  it('allows fast within-surah recitation & 2-4 ayah skips while blocking cross-surah teleports', () => {
    // Page 3 spans 2:6..2:16; Page 4 begins at 2:17
    expect(getPageForAyah(2, 8)).toBe(3);
    expect(getPageForAyah(2, 16)).toBe(3);
    expect(getPageForAyah(2, 17)).toBe(4);

    // Fast within-surah cross-page flow (2:8 -> 2:17 on Page 4): ACCEPT so approvedWord never freezes!
    const fastCrossPage = shouldAcceptPositionLock({
      approvedWord: { surah: 2, ayah: 8, word: 4 },
      nextWord: { surah: 2, ayah: 17, word: 2 },
      spanStart: { surah: 2, ayah: 17, word: 1 },
      activePage: 3,
    });
    expect(fastCrossPage.accept).toBe(true);

    // 3-4 ayah skip within active surah: ACCEPT!
    const shortSkipInSurah = shouldAcceptPositionLock({
      approvedWord: { surah: 2, ayah: 7, word: 4 },
      nextWord: { surah: 2, ayah: 11, word: 3 },
      spanStart: { surah: 2, ayah: 11, word: 1 },
      activePage: 3,
    });
    expect(shortSkipInSurah.accept).toBe(true);

    // Cross-surah mutashabih teleport without continuation: REJECT!
    const crossSurahTeleport = shouldAcceptPositionLock({
      approvedWord: { surah: 2, ayah: 16, word: 11 },
      nextWord: { surah: 18, ayah: 1, word: 1 },
      spanStart: { surah: 18, ayah: 1, word: 1 },
      activePage: 3,
    });
    expect(crossSurahTeleport).toEqual({ accept: false, reason: 'cross_surah_teleport' });

    // Natural surah-end continuation when explicitly allowed: ACCEPT!
    const validContinuation = shouldAcceptPositionLock({
      approvedWord: { surah: 1, ayah: 7, word: 9 },
      nextWord: { surah: 2, ayah: 1, word: 1 },
      spanStart: { surah: 2, ayah: 1, word: 1 },
      activePage: 2,
      allowSurahContinuation: true,
    });
    expect(validContinuation.accept).toBe(true);
  });

  it('caps multi-ayah skipped_passage events locally so 6+ ayahs and the next page never turn red', () => {
    const reference = loadReferenceIndex(refV3);
    // Simulate a runaway Tilawa skip spanning 2:8:3 (Page 3) all the way through 2:17:5 (Page 4)!
    const firstIdx = reference.words.findIndex(
      (w) => w.surah === 2 && w.ayah === 8 && w.word === 3
    );
    const lastIdx = reference.words.findIndex(
      (w) => w.surah === 2 && w.ayah === 17 && w.word === 5
    );
    const rawSpanWords = reference.words.slice(firstIdx, lastIdx + 1);
    expect(rawSpanWords.length).toBeGreaterThan(30);

    const runawayEvent: CheckerEvent = {
      type: 'checker',
      v: 1,
      id: 'runaway-skip',
      timeMs: 4200,
      state: 'confirmed',
      errorClass: 'skipped_passage',
      location: { surah: 2, ayah: 8, word: 3 },
      expected: reference.phonemes.slice(
        rawSpanWords[0]!.start,
        rawSpanWords[rawSpanWords.length - 1]!.end
      ),
      confidence: 0.9,
    };

    const rawHighlight = getCheckerHighlightWords(runawayEvent);
    expect(rawHighlight.length).toBeGreaterThan(30);

    const decision = evaluateCheckerEventForUi({
      event: runawayEvent,
      rawWords: rawHighlight,
      activeGate: null,
      approvedWord: { surah: 2, ayah: 8, word: 2 },
      activePage: 3,
      pauseOnMistake: true,
    });

    expect(decision.action).toBe('confirm');
    if (decision.action === 'confirm') {
      expect(decision.blocksProgress).toBe(true);
      expect(decision.words.length).toBeLessThanOrEqual(MAX_SKIP_HIGHLIGHT_WORDS);
      // Every highlighted word stays strictly within 2:8 on Page 3 — ZERO future ayahs, ZERO Page 4!
      expect(decision.words.every((w) => w.surah === 2 && w.ayah === 8)).toBe(true);
      expect(decision.words.every((w) => getPageForAyah(w.surah, w.ayah) === 3)).toBe(true);
    }
  });

  it('never drops ahead confirmed mistakes within active surah and respects Pause on Mistake toggle', () => {
    const gate = activateErrorGate(null, 'skip-1', [
      { surah: 2, ayah: 8, word: 3 },
      { surah: 2, ayah: 8, word: 4 },
    ]);
    expect(gate).not.toBeNull();

    // 1. Raw unconfirmed suspected events do not directly paint highlights before silence fallback
    const suspectedDecision = evaluateCheckerEventForUi({
      event: {
        type: 'checker',
        v: 1,
        id: 'susp-1',
        timeMs: 1200,
        state: 'suspected',
        errorClass: 'skipped_passage',
        location: { surah: 2, ayah: 9, word: 1 },
        confidence: 0.7,
      },
      rawWords: [],
      activeGate: null,
      approvedWord: { surah: 2, ayah: 8, word: 2 },
      activePage: 3,
    });
    expect(suspectedDecision.action).toBe('ignore');

    // 2. When Pause on Mistake is ON, trailing events behind an active gate are suppressed
    const trailingPaused = evaluateCheckerEventForUi({
      event: {
        type: 'checker',
        v: 1,
        id: 'trail-1',
        timeMs: 2500,
        state: 'confirmed',
        errorClass: 'wrong_word',
        location: { surah: 2, ayah: 12, word: 2 },
        confidence: 0.9,
      },
      rawWords: [{ surah: 2, ayah: 12, word: 2 }],
      activeGate: gate,
      approvedWord: { surah: 2, ayah: 8, word: 2 },
      activePage: 3,
      pauseOnMistake: true,
    });
    expect(trailingPaused.action).toBe('ignore');

    // 3. When Pause on Mistake is OFF (default), future mistakes keep confirming cleanly
    const trailingUnpaused = evaluateCheckerEventForUi({
      event: {
        type: 'checker',
        v: 1,
        id: 'trail-2',
        timeMs: 2600,
        state: 'confirmed',
        errorClass: 'wrong_word',
        location: { surah: 2, ayah: 12, word: 2 },
        confidence: 0.9,
      },
      rawWords: [{ surah: 2, ayah: 12, word: 2 }],
      activeGate: gate,
      approvedWord: { surah: 2, ayah: 8, word: 2 },
      activePage: 3,
      pauseOnMistake: false,
    });
    expect(trailingUnpaused).toEqual({
      action: 'confirm',
      words: [{ surah: 2, ayah: 12, word: 2 }],
      blocksProgress: false,
    });

    // 4. Confirmed mistake ahead on next page within active surah is NOT discarded when approvedWord lags
    const aheadNextPageDecision = evaluateCheckerEventForUi({
      event: {
        type: 'checker',
        v: 1,
        id: 'ahead-next-page',
        timeMs: 3000,
        state: 'confirmed',
        errorClass: 'wrong_word',
        location: { surah: 2, ayah: 17, word: 1 },
        confidence: 0.9,
      },
      rawWords: [{ surah: 2, ayah: 17, word: 1 }],
      activeGate: null,
      approvedWord: { surah: 2, ayah: 9, word: 4 },
      activePage: 3,
    });
    expect(aheadNextPageDecision).toEqual({
      action: 'confirm',
      words: [{ surah: 2, ayah: 17, word: 1 }],
      blocksProgress: false,
    });
  });

  it('promotes open suspected mistakes after 1.8s silence fallback when confident and in scope', () => {
    expect(SUSPECTED_SILENCE_FALLBACK_MS).toBe(1800);

    const suspected: CheckerEvent = {
      type: 'checker',
      v: 1,
      id: 'susp-pause-1',
      timeMs: 2100,
      state: 'suspected',
      errorClass: 'wrong_word',
      location: { surah: 2, ayah: 8, word: 4 },
      confidence: 0.56,
    };

    const promoted = shouldPromoteSuspectedEventOnSilence(suspected, {
      approvedWord: { surah: 2, ayah: 8, word: 3 },
      minConfidence: 0.54,
    });
    expect(promoted?.state).toBe('confirmed');

    const lowConf = shouldPromoteSuspectedEventOnSilence(
      { ...suspected, confidence: 0.42 },
      { approvedWord: { surah: 2, ayah: 8, word: 3 }, minConfidence: 0.54 }
    );
    expect(lowConf).toBeNull();

    const crossSurah = shouldPromoteSuspectedEventOnSilence(
      { ...suspected, location: { surah: 3, ayah: 1, word: 1 } },
      { approvedWord: { surah: 2, ayah: 8, word: 3 }, minConfidence: 0.54 }
    );
    expect(crossSurah).toBeNull();
  });

  it('flushes trailing end() events before disposing on stop', async () => {
    const order: string[] = [];
    const seenIds: string[] = [];
    const trailingConfirmed: CheckerEvent = {
      type: 'checker',
      v: 1,
      id: 'final-word-mistake',
      timeMs: 4900,
      state: 'confirmed',
      errorClass: 'omitted_word',
      location: { surah: 2, ayah: 10, word: 5 },
      confidence: 0.88,
    };

    const mockSession = {
      state: 'active',
      async end() {
        order.push('end');
        return [trailingConfirmed];
      },
      dispose() {
        order.push('dispose');
      },
    };

    await flushRecitationSessionOnStop(mockSession, (ev) => {
      order.push(`event:${ev.type}`);
      if (ev.type === 'checker') seenIds.push(ev.id);
    });

    expect(order).toEqual(['end', 'event:checker', 'dispose']);
    expect(seenIds).toEqual(['final-word-mistake']);
  });

  it('isolates real Tilawa slip+jump on Al-Baqarah without highlighting 6+ ayahs or Page 4', () => {
    const ref = getRef();
    const words = ref.words.filter((w) => w.surah === 2 && w.ayah >= 6 && w.ayah <= 16 && w.end > w.start);
    const model = {
      manifest: {
        id: 'mock',
        version: '1',
        inventory: ref.inventoryId,
        sampleRate: 16000,
        frameMs: 40,
        window: 1,
        shift: 1,
        fbank: { mels: 80 },
        tokens: [...ref.tokens],
        states: [],
      },
      supported: ['wrong_word', 'omitted_word', 'added_word', 'skipped_passage'] as const,
      backend: { run: async () => ({}), release: async () => {} },
    };
    const engine = createEngine({ reference: ref, model: model as never });
    const session = engine.startFreeRecitation({
      confirm: { after: 'next-word' },
      minConfidence: 0.6,
      lockSessionSurah: true,
      evidenceMs: 320,
    });

    let approved = { surah: 2, ayah: 6, word: 1 };
    let gate = null as ReturnType<typeof activateErrorGate>;
    const highlightedPages = new Set<number>();
    const highlightedAyahs = new Set<number>();

    session.subscribe((ev) => {
      if (ev.type === 'position' && ev.state === 'locked' && ev.observed[0]) {
        const w = ev.observed[0].word;
        if (!gate && shouldAcceptPositionLock({ approvedWord: approved, nextWord: w, spanStart: ev.observed[0].span.start, activePage: 3 }).accept) {
          approved = w;
        }
      } else if (ev.type === 'checker') {
        const res = evaluateCheckerEventForUi({
          event: ev,
          rawWords: getCheckerHighlightWords(ev),
          activeGate: gate,
          approvedWord: approved,
          activePage: 3,
        });
        if (res.action === 'confirm') {
          for (const w of res.words) {
            highlightedAyahs.add(w.ayah);
            highlightedPages.add(getMushafPage(getPageForAyah(w.surah, w.ayah)).page);
          }
          if (res.blocksProgress) {
            gate = activateErrorGate(gate, ev.id, res.words);
          }
        }
      }
    });

    let sf = 0;
    for (const w of words.filter((x) => x.ayah === 6 || (x.ayah === 7 && x.word <= 4))) {
      const ev = makeEvidenceFromPhones(ref, [...ref.phonemes.slice(w.start, w.end)], sf);
      sf = ev.nextFrame;
      session.pushEvidence(ev as never);
    }
    // Sudden jump ahead to 2:14
    for (const w of words.filter((x) => x.ayah === 14 && x.word <= 8)) {
      const ev = makeEvidenceFromPhones(ref, [...ref.phonemes.slice(w.start, w.end)], sf);
      sf = ev.nextFrame;
      session.pushEvidence(ev as never);
    }
    session.endEvidence();

    // Never spills onto Page 4 and never lights up 6+ ayahs!
    expect(highlightedPages.has(4)).toBe(false);
    expect(highlightedAyahs.size).toBeLessThanOrEqual(2);
  });

  it('allows Follow mode initial pre-lock discovery anywhere in the Quran then locks locally once anchored', () => {
    // Initial lock in Follow mode (no approvedWord, no targetSegments) finds ayahs across any page
    expect(
      shouldAcceptPositionLock({
        approvedWord: null,
        nextWord: { surah: 67, ayah: 1, word: 1 },
        spanStart: { surah: 67, ayah: 1, word: 1 },
        activePage: 4,
      })
    ).toEqual({ accept: true });

    expect(
      shouldAcceptPositionLock({
        approvedWord: null,
        nextWord: { surah: 2, ayah: 71, word: 1 },
        spanStart: { surah: 2, ayah: 71, word: 1 },
        activePage: 4,
      })
    ).toEqual({ accept: true });

    // Once locked on Page 4 (2:18), cross-surah mutashabih teleports onto Surah 18 are rejected,
    // while same-surah skips remain allowed so approvedWord never freezes mid-surah.
    expect(
      shouldAcceptPositionLock({
        approvedWord: { surah: 2, ayah: 18, word: 2 },
        nextWord: { surah: 2, ayah: 21, word: 1 },
        spanStart: { surah: 2, ayah: 21, word: 1 },
        activePage: 4,
      })
    ).toEqual({ accept: true });

    expect(
      shouldAcceptPositionLock({
        approvedWord: { surah: 2, ayah: 18, word: 2 },
        nextWord: { surah: 18, ayah: 1, word: 1 },
        spanStart: { surah: 18, ayah: 1, word: 1 },
        activePage: 4,
      })
    ).toEqual({ accept: false, reason: 'cross_surah_teleport' });
  });

  it('locks locally on Page 4 during same-surah mutashabih confusion (2:17-18 -> 2:71 on Page 11 -> 2:19)', () => {
    const ref = getRef();
    const model = {
      manifest: {
        id: 'mock',
        version: '1',
        inventory: ref.inventoryId,
        sampleRate: 16000,
        frameMs: 40,
        window: 1,
        shift: 1,
        fbank: { mels: 80 },
        tokens: [...ref.tokens],
        states: [],
      },
      supported: ['wrong_word', 'omitted_word', 'added_word', 'skipped_passage'] as const,
      backend: { run: async () => ({}), release: async () => {} },
    };
    const engine = createEngine({ reference: ref, model: model as never });
    const session = engine.startFreeRecitation({
      confirm: { after: 'next-word' },
      minConfidence: 0.6,
      lockSessionSurah: true,
      maxAyahJump: 6,
      pageRanges: getPageAyahRanges(getMushafPage(4)),
      evidenceMs: 320,
    });

    const lockedAyahs: number[] = [];
    const lockedPages = new Set<number>();

    session.subscribe((ev) => {
      if (ev.type === 'position' && ev.state === 'locked' && ev.observed[0]) {
        const w = ev.observed[0].word;
        lockedAyahs.push(w.ayah);
        lockedPages.add(getPageForWord(w));
      }
    });

    const pushWords = (ayahFrom: number, ayahTo: number, startFrame: number) => {
      let sf = startFrame;
      const words = ref.words.filter(
        (w) => w.surah === 2 && w.ayah >= ayahFrom && w.ayah <= ayahTo && w.end > w.start
      );
      for (const w of words) {
        const ev = makeEvidenceFromPhones(ref, [...ref.phonemes.slice(w.start, w.end)], sf);
        sf = ev.nextFrame;
        session.pushEvidence(ev as never);
      }
      return sf;
    };

    let sf = 0;
    sf = pushWords(17, 18, sf);
    // Confused by a mutashabih ayah on Page 11 (2:71)
    sf = pushWords(71, 71, sf);
    // Resumes on Page 4 (2:19..2:20)
    sf = pushWords(19, 20, sf);
    session.endEvidence();

    expect(lockedAyahs.some((a) => a === 17 || a === 18)).toBe(true);
    expect(lockedAyahs.some((a) => a === 19 || a === 20)).toBe(true);
    expect(lockedAyahs).not.toContain(71);
    expect(lockedPages.has(11)).toBe(false);
    expect(lockedPages.has(4)).toBe(true);
  });

  it('preserves natural surah-end continuation (Al-Fatihah 1:1-7 -> Al-Baqarah 2:1-5) with maxAyahJump', () => {
    const ref = getRef();
    const model = {
      manifest: {
        id: 'mock',
        version: '1',
        inventory: ref.inventoryId,
        sampleRate: 16000,
        frameMs: 40,
        window: 1,
        shift: 1,
        fbank: { mels: 80 },
        tokens: [...ref.tokens],
        states: [],
      },
      supported: ['wrong_word', 'omitted_word', 'added_word', 'skipped_passage'] as const,
      backend: { run: async () => ({}), release: async () => {} },
    };
    const engine = createEngine({ reference: ref, model: model as never });
    const session = engine.startFreeRecitation({
      confirm: { after: 'next-word' },
      minConfidence: 0.6,
      lockSessionSurah: true,
      maxAyahJump: 6,
      pageRanges: getPageAyahRanges(getMushafPage(1)),
      evidenceMs: 320,
    });

    const lockedSurahAyahs: Array<{ surah: number; ayah: number }> = [];
    session.subscribe((ev) => {
      if (ev.type === 'position' && ev.state === 'locked' && ev.observed[0]) {
        const w = ev.observed[0].word;
        lockedSurahAyahs.push({ surah: w.surah, ayah: w.ayah });
      }
    });

    let sf = 0;
    const fatihah = ref.words.filter((w) => w.surah === 1 && w.end > w.start);
    for (const w of fatihah) {
      const ev = makeEvidenceFromPhones(ref, [...ref.phonemes.slice(w.start, w.end)], sf);
      sf = ev.nextFrame;
      session.pushEvidence(ev as never);
    }
    const baqarahStart = ref.words.filter(
      (w) => w.surah === 2 && w.ayah >= 1 && w.ayah <= 5 && w.end > w.start
    );
    for (const w of baqarahStart) {
      const ev = makeEvidenceFromPhones(ref, [...ref.phonemes.slice(w.start, w.end)], sf);
      sf = ev.nextFrame;
      session.pushEvidence(ev as never);
    }
    session.endEvidence();

    expect(lockedSurahAyahs.some((x) => x.surah === 1 && x.ayah >= 1)).toBe(true);
    expect(lockedSurahAyahs.some((x) => x.surah === 2 && x.ayah >= 1)).toBe(true);
  });

  it('locks onto Surah Al-Israa (17) in Follow mode and resists mutashabih drift into Surah Taha (20)', () => {
    const ref = getRef();
    const model = {
      manifest: {
        id: 'mock',
        version: '1',
        inventory: ref.inventoryId,
        sampleRate: 16000,
        frameMs: 40,
        window: 1,
        shift: 1,
        fbank: { mels: 80 },
        tokens: [...ref.tokens],
        states: [],
      },
      supported: ['wrong_word', 'omitted_word', 'added_word', 'skipped_passage'] as const,
      backend: { run: async () => ({}), release: async () => {} },
    };
    const engine = createEngine({ reference: ref, model: model as never });

    // Start Follow mode on Page 1 with page-1 prior, yet start reciting Surah 17 (Al-Israa, Page 282)
    const followSession = engine.startFreeRecitation({
      confirm: { after: 'next-word' },
      minConfidence: 0.6,
      lockSessionSurah: true,
      maxAyahJump: 6,
      priorRange: { ranges: [{ from: { surah: 1, ayah: 1 }, to: { surah: 1, ayah: 7 } }], weight: 1 },
      evidenceMs: 320,
    });

    const lockedFollowSurahs: number[] = [];
    followSession.subscribe((ev) => {
      if (ev.type === 'position' && ev.state === 'locked' && ev.observed[0]) {
        lockedFollowSurahs.push(ev.observed[0].word.surah);
      }
    });

    const pushSlice = (session: typeof followSession, surah: number, fromAyah: number, toAyah: number, sfStart: number) => {
      let sf = sfStart;
      const words = ref.words.filter(
        (w) => w.surah === surah && w.ayah >= fromAyah && w.ayah <= toAyah && w.end > w.start
      );
      for (const w of words) {
        const ev = makeEvidenceFromPhones(ref, [...ref.phonemes.slice(w.start, w.end)], sf);
        sf = ev.nextFrame;
        session.pushEvidence(ev as never);
      }
      return sf;
    };

    let sf = 0;
    sf = pushSlice(followSession, 17, 1, 3, sf);
    // Simulate a mutashabih slip / recitation from Surah 20 (Taha) mid-session
    sf = pushSlice(followSession, 20, 50, 52, sf);
    // Continue back in Surah 17 (Al-Israa)
    sf = pushSlice(followSession, 17, 4, 6, sf);
    followSession.endEvidence();

    expect(lockedFollowSurahs).toContain(17);
    expect(lockedFollowSurahs).not.toContain(20);

    // Non-Follow mode (strictPageRanges: true) NEVER locks outside its page even on initial acquisition
    const strictPageSession = engine.startFreeRecitation({
      confirm: { after: 'next-word' },
      minConfidence: 0.6,
      lockSessionSurah: true,
      maxAyahJump: 6,
      strictPageRanges: true,
      pageRanges: getPageAyahRanges(getMushafPage(282)),
      evidenceMs: 320,
    });
    const strictSurahs: number[] = [];
    strictPageSession.subscribe((ev) => {
      if (ev.type === 'position' && ev.state === 'locked' && ev.observed[0]) {
        strictSurahs.push(ev.observed[0].word.surah);
      }
    });
    pushSlice(strictPageSession, 20, 1, 5, 0);
    strictPageSession.endEvidence();

    expect(strictSurahs).not.toContain(20);
  });
});

describe('Contiguous Blind Reveal Policy', () => {
  it('reveals and moves cursor together on contiguous locks while blocking unconfirmed skips and dumps', () => {
    // Locking word 0 moves cursor AND reveals word 0 (no empty-placeholder highlight)
    const w0 = computeContiguousBlindRevealUpdate({
      prevProgress: null,
      lockedPage: 4,
      lockedPageWordIndex: 0,
      targetStartPage: 4,
      targetStartWordIndex: 0,
    });
    expect(w0.cursorAccepted).toBe(true);
    expect(w0.revealUpToPage).toBe(4);
    expect(w0.revealCount).toBe(1);
    expect(w0.nextProgress).toEqual({
      prefix: { page: 4, maxLockedIndex: 0 },
      segment: null,
      pendingJump: null,
    });

    // Sequential step to word 1 moves cursor and reveals words 0..1 immediately
    const w1 = computeContiguousBlindRevealUpdate({
      prevProgress: w0.nextProgress,
      lockedPage: 4,
      lockedPageWordIndex: 1,
      targetStartPage: 4,
      targetStartWordIndex: 0,
    });
    expect(w1.cursorAccepted).toBe(true);
    expect(w1.revealUpToPage).toBe(4);
    expect(w1.revealCount).toBe(2);
    expect(w1.nextProgress.prefix).toEqual({ page: 4, maxLockedIndex: 1 });

    // Lone initial jump (word 12 when target starts at 0) holds cursor and reveals nothing yet
    const farInitial = computeContiguousBlindRevealUpdate({
      prevProgress: null,
      lockedPage: 4,
      lockedPageWordIndex: 12,
      targetStartPage: 4,
      targetStartWordIndex: 0,
    });
    expect(farInitial.cursorAccepted).toBe(false);
    expect(farInitial.revealCount).toBeNull();
    expect(farInitial.manualRevealTokens).toEqual([]);
    expect(farInitial.nextProgress.prefix).toBeNull();
    expect(farInitial.nextProgress.pendingJump).toEqual({ page: 4, maxLockedIndex: 12 });

    // Sequential confirmation step at word 13 moves cursor AND reveals words 12..13 without dumping 0..11
    const farSeq = computeContiguousBlindRevealUpdate({
      prevProgress: farInitial.nextProgress,
      lockedPage: 4,
      lockedPageWordIndex: 13,
      targetStartPage: 4,
      targetStartWordIndex: 0,
    });
    expect(farSeq.cursorAccepted).toBe(true);
    expect(farSeq.revealCount).toBeNull();
    expect(farSeq.manualRevealTokens).toEqual([
      { page: 4, index: 12 },
      { page: 4, index: 13 },
    ]);
    expect(farSeq.nextProgress.segment).toEqual({ page: 4, maxLockedIndex: 13 });

    // Mid-session skip (prefix 1 -> lone word 9) does NOT move cursor onto unrecited placeholder or dump 2..8
    const skipAhead = computeContiguousBlindRevealUpdate({
      prevProgress: w1.nextProgress,
      lockedPage: 4,
      lockedPageWordIndex: 9,
      targetStartPage: 4,
      targetStartWordIndex: 0,
    });
    expect(skipAhead.cursorAccepted).toBe(false);
    expect(skipAhead.revealCount).toBeNull();
    expect(skipAhead.manualRevealTokens).toEqual([]);
    expect(skipAhead.nextProgress.prefix).toEqual({ page: 4, maxLockedIndex: 1 });

    const resume10 = computeContiguousBlindRevealUpdate({
      prevProgress: skipAhead.nextProgress,
      lockedPage: 4,
      lockedPageWordIndex: 10,
      targetStartPage: 4,
      targetStartWordIndex: 0,
    });
    expect(resume10.cursorAccepted).toBe(true);
    expect(resume10.revealCount).toBeNull();
    expect(resume10.manualRevealTokens).toEqual([
      { page: 4, index: 9 },
      { page: 4, index: 10 },
    ]);

    const resume11 = computeContiguousBlindRevealUpdate({
      prevProgress: resume10.nextProgress,
      lockedPage: 4,
      lockedPageWordIndex: 11,
      targetStartPage: 4,
      targetStartWordIndex: 0,
    });
    expect(resume11.cursorAccepted).toBe(true);
    expect(resume11.manualRevealTokens).toEqual([
      { page: 4, index: 10 },
      { page: 4, index: 11 },
    ]);
  });

  it('keeps prior ayahs, prior surahs, and prior pages visible when anchoring Hide at cursor or target', () => {
    const page604 = getMushafPage(604);
    const page1 = getMushafPage(1);
    const surah113Idx = resolvePassageStartWordIndex(604, { surah: 113, fromAyah: 1 });
    expect(surah113Idx).toBeGreaterThan(0);

    // Selecting Surah 113 on Page 604 preserves Pages 1..603 AND Surah 112 above Surah 113
    const surah113Floor = computePageStartFrontier(604, surah113Idx);
    expect(surah113Floor).toEqual({ page: 604, wordCount: surah113Idx });
    expect(
      getEffectiveMicRevealedCount({
        page: 1,
        pageTotalWords: page1.recitableTokens.length,
        frontier: surah113Floor,
        micProgress: {},
      })
    ).toBe(page1.recitableTokens.length);
    expect(
      getEffectiveMicRevealedCount({
        page: 604,
        pageTotalWords: page604.recitableTokens.length,
        frontier: surah113Floor,
        micProgress: {},
      })
    ).toBe(surah113Idx);

    // Anchoring Hide mid-page at cursor token 22 keeps pages < 4 and tokens 0..22 visible,
    // and locking word 23 reveals and highlights word 23 immediately without lag
    const cursorAnchor = createBlindRevealAnchorState(4, 22);
    const cursorFloor = computePageStartFrontier(4, 23);
    expect(cursorFloor).toEqual({ page: 4, wordCount: 23 });

    const lock23 = computeContiguousBlindRevealUpdate({
      prevProgress: cursorAnchor,
      lockedPage: 4,
      lockedPageWordIndex: 23,
    });
    expect(lock23.cursorAccepted).toBe(true);
    expect(lock23.revealCount).toBe(24);

    const lock24 = computeContiguousBlindRevealUpdate({
      prevProgress: lock23.nextProgress,
      lockedPage: 4,
      lockedPageWordIndex: 24,
    });
    expect(lock24.cursorAccepted).toBe(true);
    expect(lock24.revealCount).toBe(25);

    // Clamping on error gate rewinds anchor before blocked word
    expect(clampBlindRevealProgress(lock24.nextProgress, 4, 21)).toEqual({
      prefix: { page: 4, maxLockedIndex: 20 },
      segment: null,
      pendingJump: null,
    });
  });

  it('completes previous page on sequential page turn cleanly', () => {
    const pageTurn = computeContiguousBlindRevealUpdate({
      prevProgress: createBlindRevealAnchorState(4, 48),
      lockedPage: 5,
      lockedPageWordIndex: 1,
      prevPageTotalWords: 50,
    });
    expect(pageTurn.cursorAccepted).toBe(true);
    expect(pageTurn.completedPreviousPage).toEqual({ page: 4, count: 50 });
    expect(pageTurn.revealUpToPage).toBe(5);
    expect(pageTurn.revealCount).toBe(2);
  });
});
