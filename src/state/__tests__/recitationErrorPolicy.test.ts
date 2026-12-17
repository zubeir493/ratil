import { describe, expect, it } from 'vitest';
import { createEngine, loadReferenceIndex, type CheckerEvent } from '@tilawa/core';
import refV3 from '../../../node_modules/@tilawa/core/assets/ref-v3.json';
import { getMushafPage, getPageAyahRanges, getPageForAyah, getPageForWord } from '@/data/mushafRepository';
import { getCheckerHighlightWords } from '@/engine/RecitationEngineAdapter';
import {
  activateErrorGate,
  clampFrontierForGate,
  clampMicProgressForGate,
  stepErrorGateOnPosition,
} from '@/hifdh/errorGate';
import {
  computePageStartFrontier,
  getEffectiveMicRevealedCount,
  resolvePassageStartWordIndex,
} from '@/hifdh/autoRevealController';
import {
  ERROR_GATE_REPEAT_HAPTIC_MS,
  INITIAL_ACQUIRE_WATCHDOG_MS,
  MAX_SKIP_HIGHLIGHT_WORDS,
  OFF_TRACK_WATCHDOG_MS,
  SUSPECTED_SILENCE_FALLBACK_MS,
  clampBlindRevealProgress,
  computeContiguousBlindRevealUpdate,
  createBlindRevealAnchorState,
  evaluateCheckerEventForUi,
  findNextExpectedWordForWatchdog,
  flushRecitationSessionOnStop,
  shouldAcceptPositionLock,
  shouldPromoteSuspectedEventOnSilence,
  shouldResetSessionForManualPageSwipe,
  stepOffTrackWatchdog,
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
  it('blocks >1-ayah forward skips & cross-surah teleports while allowing sequential flow', () => {
    // Page 3 spans 2:6..2:16; Page 4 begins at 2:17
    expect(getPageForAyah(2, 8)).toBe(3);
    expect(getPageForAyah(2, 16)).toBe(3);
    expect(getPageForAyah(2, 17)).toBe(4);

    // Normal sequential ayah transition across page boundary (2:16 -> 2:17 on Page 4): ACCEPT
    const sequentialCrossPage = shouldAcceptPositionLock({
      approvedWord: { surah: 2, ayah: 16, word: 11 },
      nextWord: { surah: 2, ayah: 17, word: 1 },
      spanStart: { surah: 2, ayah: 17, word: 1 },
      activePage: 3,
    });
    expect(sequentialCrossPage.accept).toBe(true);

    // >1-ayah forward skip (2:8 -> 2:17): REJECT under strict Tarteel guardrails
    const skippedCrossPage = shouldAcceptPositionLock({
      approvedWord: { surah: 2, ayah: 8, word: 4 },
      nextWord: { surah: 2, ayah: 17, word: 2 },
      spanStart: { surah: 2, ayah: 17, word: 1 },
      activePage: 3,
    });
    expect(skippedCrossPage).toEqual({ accept: false, reason: 'forward_ayah_skip' });

    // >1-ayah forward skip within active surah (2:7 -> 2:11): REJECT!
    const shortSkipInSurah = shouldAcceptPositionLock({
      approvedWord: { surah: 2, ayah: 7, word: 4 },
      nextWord: { surah: 2, ayah: 11, word: 3 },
      spanStart: { surah: 2, ayah: 11, word: 1 },
      activePage: 3,
    });
    expect(shortSkipInSurah).toEqual({ accept: false, reason: 'forward_ayah_skip' });

    // Cross-surah mutashabih teleport without continuation: REJECT!
    const crossSurahTeleport = shouldAcceptPositionLock({
      approvedWord: { surah: 2, ayah: 16, word: 11 },
      nextWord: { surah: 18, ayah: 1, word: 1 },
      spanStart: { surah: 18, ayah: 1, word: 1 },
      activePage: 3,
    });
    expect(crossSurahTeleport).toEqual({ accept: false, reason: 'cross_surah_teleport' });

    // Same-surah Mutashabih backward teleport (e.g. Taha 20:71 -> 20:61): REJECT!
    expect(getPageForAyah(20, 71)).toBe(316);
    expect(getPageForAyah(20, 61)).toBe(315);
    const backwardMutashabihTeleport = shouldAcceptPositionLock({
      approvedWord: { surah: 20, ayah: 71, word: 1 },
      nextWord: { surah: 20, ayah: 61, word: 1 },
      spanStart: { surah: 20, ayah: 61, word: 1 },
      activePage: 316,
    });
    expect(backwardMutashabihTeleport).toEqual({
      accept: false,
      reason: 'backward_ayah_jump',
    });

    // Immediate 1-ayah backward reconnect stays accepted, and explicit allowBackwardJump bypasses guard:
    expect(
      shouldAcceptPositionLock({
        approvedWord: { surah: 20, ayah: 71, word: 1 },
        nextWord: { surah: 20, ayah: 70, word: 4 },
        spanStart: { surah: 20, ayah: 70, word: 1 },
        activePage: 316,
      })
    ).toEqual({ accept: true });

    expect(
      shouldAcceptPositionLock({
        approvedWord: { surah: 20, ayah: 71, word: 1 },
        nextWord: { surah: 20, ayah: 61, word: 1 },
        spanStart: { surah: 20, ayah: 61, word: 1 },
        activePage: 316,
        allowBackwardJump: true,
      })
    ).toEqual({ accept: true });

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
      category: 'memorization',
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
      category: 'memorization',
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

    // Once locked on Page 4 (2:18), cross-surah mutashabih teleports onto Surah 18 and >1-ayah skips
    // are both rejected under strict Tarteel guardrails, while consecutive ayah advance succeeds.
    expect(
      shouldAcceptPositionLock({
        approvedWord: { surah: 2, ayah: 18, word: 2 },
        nextWord: { surah: 2, ayah: 19, word: 1 },
        spanStart: { surah: 2, ayah: 19, word: 1 },
        activePage: 4,
      })
    ).toEqual({ accept: true });

    expect(
      shouldAcceptPositionLock({
        approvedWord: { surah: 2, ayah: 18, word: 2 },
        nextWord: { surah: 2, ayah: 21, word: 1 },
        spanStart: { surah: 2, ayah: 21, word: 1 },
        activePage: 4,
      })
    ).toEqual({ accept: false, reason: 'forward_ayah_skip' });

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
  it.each([
    { step: 2 },
    { step: 3 },
    { step: 6, lockedSpanStartIndex: 11 },
  ])('reveals a continuous prefix across a +$step lock', ({ step, lockedSpanStartIndex }) => {
    const update = computeContiguousBlindRevealUpdate({
      prevProgress: createBlindRevealAnchorState(4, 10),
      lockedPage: 4,
      lockedPageWordIndex: 10 + step,
      lockedSpanStartIndex,
    });

    expect(update).toMatchObject({
      cursorAccepted: true,
      revealUpToPage: 4,
      revealCount: 11 + step,
      manualRevealTokens: [],
      nextProgress: createBlindRevealAnchorState(4, 10 + step),
    });
  });

  it('reveals the first word of the next ayah when a lock advances by two words', () => {
    const tokens = getMushafPage(1).recitableTokens;
    const ayahStart = tokens.findIndex((token) => token.surah === 1 && token.ayah === 3);
    expect(ayahStart).toBeGreaterThan(0);
    expect(tokens[ayahStart - 1]?.ayah).toBe(2);
    expect(tokens[ayahStart + 1]?.ayah).toBe(3);

    const update = computeContiguousBlindRevealUpdate({
      prevProgress: createBlindRevealAnchorState(1, tokens[ayahStart - 1]!.pageWordIndex),
      lockedPage: 1,
      lockedPageWordIndex: tokens[ayahStart + 1]!.pageWordIndex,
    });

    expect(update.cursorAccepted).toBe(true);
    expect(update.revealUpToPage).toBe(1);
    expect(update.revealCount).toBe(tokens[ayahStart]!.pageWordIndex + 2);
    expect(update.nextProgress.segment).toBeNull();
    expect(update.nextProgress.pendingJump).toBeNull();
  });

  it.each([
    { offset: 4 },
    { offset: 5 },
    { offset: 6, lockedSpanStartIndex: 10 },
  ])('reveals the opening words when the initial lock is +$offset from the target', ({ offset, lockedSpanStartIndex }) => {
    const update = computeContiguousBlindRevealUpdate({
      prevProgress: null,
      lockedPage: 4,
      lockedPageWordIndex: 10 + offset,
      lockedSpanStartIndex,
      targetStartPage: 4,
      targetStartWordIndex: 10,
    });

    expect(update).toMatchObject({
      cursorAccepted: true,
      revealUpToPage: 4,
      revealCount: 11 + offset,
      nextProgress: createBlindRevealAnchorState(4, 10 + offset),
    });
  });

  it.each([2, 3])('fills inclusive ranges on +%i pending and segment locks', (step) => {
    const prefix = createBlindRevealAnchorState(4, 1);
    const jump = computeContiguousBlindRevealUpdate({
      prevProgress: prefix,
      lockedPage: 4,
      lockedPageWordIndex: 9,
    });
    expect(jump.cursorAccepted).toBe(false);

    const segmentStart = 9 + step;
    const confirmation = computeContiguousBlindRevealUpdate({
      prevProgress: jump.nextProgress,
      lockedPage: 4,
      lockedPageWordIndex: segmentStart,
    });
    expect(confirmation).toMatchObject({
      cursorAccepted: true,
      revealCount: null,
      manualRevealTokens: Array.from({ length: step + 1 }, (_, i) => ({ page: 4, index: 9 + i })),
      nextProgress: {
        prefix: prefix.prefix,
        segment: { page: 4, maxLockedIndex: segmentStart },
        pendingJump: null,
      },
    });

    const continued = computeContiguousBlindRevealUpdate({
      prevProgress: confirmation.nextProgress,
      lockedPage: 4,
      lockedPageWordIndex: segmentStart + step,
    });
    expect(continued).toMatchObject({
      cursorAccepted: true,
      revealCount: null,
      manualRevealTokens: Array.from({ length: step + 1 }, (_, i) => ({ page: 4, index: segmentStart + i })),
      nextProgress: {
        prefix: prefix.prefix,
        segment: { page: 4, maxLockedIndex: segmentStart + step },
        pendingJump: null,
      },
    });
  });

  it('requires a bridging span to reveal a +4 step inside an active segment', () => {
    const prevProgress = {
      ...createBlindRevealAnchorState(4, 1),
      segment: { page: 4, maxLockedIndex: 12 },
    };
    const options = { prevProgress, lockedPage: 4, lockedPageWordIndex: 16 };
    const unbridged = computeContiguousBlindRevealUpdate({ ...options, lockedSpanStartIndex: 14 });
    expect(unbridged.cursorAccepted).toBe(false);
    expect(unbridged.manualRevealTokens).toEqual([]);
    expect(unbridged.nextProgress.pendingJump).toEqual({ page: 4, maxLockedIndex: 16 });

    const bridged = computeContiguousBlindRevealUpdate({ ...options, lockedSpanStartIndex: 13 });
    expect(bridged.cursorAccepted).toBe(true);
    expect(bridged.revealCount).toBeNull();
    expect(bridged.manualRevealTokens.map(({ index }) => index)).toEqual([12, 13, 14, 15, 16]);
    expect(bridged.nextProgress.pendingJump).toBeNull();
  });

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

describe('Strict Tarteel Guardrails (Mutashabihat, Watchdog, Ayah Restart, Blind Gate)', () => {
  it('(a) keeps Mutashabihat drift to another surah locked and triggers repeat error haptic', () => {
    const blockedWord = { surah: 2, ayah: 19, word: 2 };
    const gate = activateErrorGate(null, 'err-drift-1', [blockedWord]);
    if (!gate) throw new Error('Expected active gate');

    // Cross-surah mutashabih drift (Surah 2 -> Surah 18) is blocked at policy level & by error gate
    expect(
      shouldAcceptPositionLock({
        approvedWord: { surah: 2, ayah: 19, word: 1 },
        nextWord: { surah: 18, ayah: 1, word: 1 },
        spanStart: { surah: 18, ayah: 1, word: 1 },
        activePage: 4,
      })
    ).toEqual({ accept: false, reason: 'cross_surah_teleport' });

    const gatedCrossSurah = stepErrorGateOnPosition({
      gate,
      word: { surah: 18, ayah: 1, word: 1 },
      spanStart: { surah: 18, ayah: 1, word: 1 },
      prevRawWord: { surah: 2, ayah: 19, word: 1 },
      prevRawSpanStart: null,
    });
    expect(gatedCrossSurah.allowTrackingUpdate).toBe(false);
    expect(gatedCrossSurah.cleared).toBe(false);
    expect(gatedCrossSurah.gate?.eventId).toBe('err-drift-1');

    // While locked and speaking off-track, haptic repeats at most once every 2000ms
    const state0 = { continuousSpeechMs: 0, lastErrorHapticAtMs: 1000 };
    const s1 = stepOffTrackWatchdog({
      state: state0,
      deltaMs: 240,
      isListening: true,
      isSpeaking: true,
      hasActiveGate: true,
      nowMs: 1500,
    });
    expect(s1.repeatErrorHaptic).toBe(false);
    expect(s1.triggerWatchdogGate).toBe(false);

    const s2 = stepOffTrackWatchdog({
      state: s1.nextState,
      deltaMs: 240,
      isListening: true,
      isSpeaking: true,
      hasActiveGate: true,
      nowMs: 1000 + ERROR_GATE_REPEAT_HAPTIC_MS,
    });
    expect(s2.repeatErrorHaptic).toBe(true);
    expect(s2.nextState.lastErrorHapticAtMs).toBe(3000);
  });

  it('(b) triggers the Off-Track Speech Watchdog gate after > 1800ms continuous off-track speech', () => {
    expect(OFF_TRACK_WATCHDOG_MS).toBe(1800);

    // Silence resets continuous speech timer and never triggers the watchdog
    let state = { continuousSpeechMs: 1200, lastErrorHapticAtMs: null as number | null };
    const silenceStep = stepOffTrackWatchdog({
      state,
      deltaMs: 240,
      isListening: true,
      isSpeaking: false,
      hasActiveGate: false,
      nowMs: 2000,
    });
    expect(silenceStep.triggerWatchdogGate).toBe(false);
    expect(silenceStep.nextState.continuousSpeechMs).toBe(0);

    // Continuous speech accumulates across 240ms chunks until > 1800ms
    state = silenceStep.nextState;
    let triggered = false;
    for (let chunkIdx = 1; chunkIdx <= 8; chunkIdx += 1) {
      const step = stepOffTrackWatchdog({
        state,
        deltaMs: 240,
        isListening: true,
        isSpeaking: true,
        hasActiveGate: false,
        nowMs: 2000 + chunkIdx * 240,
      });
      state = step.nextState;
      if (chunkIdx <= 7) {
        // 7 * 240 = 1680ms <= 1800ms
        expect(step.triggerWatchdogGate).toBe(false);
      } else {
        // 8 * 240 = 1920ms > 1800ms
        triggered = step.triggerWatchdogGate;
      }
    }
    expect(triggered).toBe(true);
    expect(state.continuousSpeechMs).toBe(0);

    // Watchdog locks onto the next expected word immediately after approvedWord
    const expectedNext = findNextExpectedWordForWatchdog({
      approvedWord: { surah: 2, ayah: 19, word: 1 },
      fallbackPage: 4,
    });
    expect(expectedNext).toEqual({ surah: 2, ayah: 19, word: 2 });

    // Confirmed checker wrong_word blocks progress when pauseOnMistake is enabled
    const blocked = evaluateCheckerEventForUi({
      event: {
        type: 'checker',
        v: 1,
        id: 'watchdog-1',
        timeMs: 3920,
        state: 'confirmed',
        errorClass: 'wrong_word',
        location: expectedNext!,
        confidence: 1,
      },
      rawWords: [expectedNext!],
      activeGate: null,
      approvedWord: { surah: 2, ayah: 19, word: 1 },
      activePage: 4,
      pauseOnMistake: true,
    });
    expect(blocked.action).toBe('confirm');
    if (blocked.action === 'confirm') {
      expect(blocked.blocksProgress).toBe(true);
    }
  });

  it('(c) allows restarting current ayah from word 1 and unlocks naturally on the corrected word', () => {
    const blockedWord = { surah: 2, ayah: 19, word: 4 };
    const gate = activateErrorGate(null, 'err-ayah-19', [blockedWord]);
    if (!gate) throw new Error('Expected active gate');

    // Unrelated earlier ayah (2:17) remains blocked while gated on 2:19:4
    const earlierAyah = stepErrorGateOnPosition({
      gate,
      word: { surah: 2, ayah: 17, word: 1 },
      spanStart: { surah: 2, ayah: 17, word: 1 },
      prevRawWord: { surah: 2, ayah: 19, word: 3 },
      prevRawSpanStart: null,
    });
    expect(earlierAyah.allowTrackingUpdate).toBe(false);
    expect(earlierAyah.cleared).toBe(false);

    // Restarting current ayah (2:19:1) is permitted so cursor/tracking follows retry
    const restartW1 = stepErrorGateOnPosition({
      gate,
      word: { surah: 2, ayah: 19, word: 1 },
      spanStart: { surah: 2, ayah: 19, word: 1 },
      prevRawWord: { surah: 2, ayah: 19, word: 3 },
      prevRawSpanStart: null,
    });
    expect(restartW1.allowTrackingUpdate).toBe(true);
    expect(restartW1.cleared).toBe(false);
    expect(restartW1.gate?.eventId).toBe('err-ayah-19');

    // Advancing cleanly through 2:19:2 and 2:19:3 stays gated until blocked word 2:19:4
    const restartW2 = stepErrorGateOnPosition({
      gate: restartW1.gate!,
      word: { surah: 2, ayah: 19, word: 2 },
      spanStart: null,
      prevRawWord: { surah: 2, ayah: 19, word: 1 },
      prevRawSpanStart: null,
    });
    expect(restartW2.allowTrackingUpdate).toBe(true);
    expect(restartW2.cleared).toBe(false);

    // Reciting the blocked word (2:19:4) cleanly unlocks the gate
    const corrected = stepErrorGateOnPosition({
      gate: restartW2.gate!,
      word: blockedWord,
      spanStart: null,
      prevRawWord: { surah: 2, ayah: 19, word: 3 },
      prevRawSpanStart: null,
    });
    expect(corrected.allowTrackingUpdate).toBe(true);
    expect(corrected.cleared).toBe(true);
    expect(corrected.gate).toBeNull();
  });

  it('(d) Blind Mode never reveals past a blocked word even across ayah restarts', () => {
    const blockedWord = { surah: 2, ayah: 19, word: 3 };
    const gate = activateErrorGate(null, 'blind-lock-1', [blockedWord]);
    expect(gate).not.toBeNull();

    const blockedPage = gate!.gatePage;
    const blockedCount = gate!.preErrorRevealCount;

    // Clamping reveal progress truncates any pre-gate reveal ahead of blockedWord
    const clampedPrefix = clampBlindRevealProgress(
      createBlindRevealAnchorState(blockedPage, blockedCount + 4),
      blockedPage,
      blockedCount
    );
    expect(clampedPrefix?.prefix?.maxLockedIndex).toBe(blockedCount - 1);

    // Even if user restarts earlier in the same ayah, frontier & micProgress clamp strictly below blockedCount
    const uncappedFrontier = computePageStartFrontier(blockedPage, blockedCount + 6);
    const cappedFrontier = clampFrontierForGate(uncappedFrontier, blockedPage, blockedCount);
    expect(cappedFrontier).toEqual({ page: blockedPage, wordCount: blockedCount });

    const cappedMic = clampMicProgressForGate(
      { [blockedPage]: blockedCount + 6, [blockedPage + 1]: 10 },
      blockedPage,
      blockedCount
    );
    expect(cappedMic[blockedPage]).toBe(blockedCount);
    expect(cappedMic[blockedPage + 1]).toBeUndefined();

    // Effective hidden word count on blockedPage never reaches or crosses blockedCount
    const pageTotal = getMushafPage(blockedPage).recitableTokens.length;
    expect(
      getEffectiveMicRevealedCount({
        page: blockedPage,
        pageTotalWords: pageTotal,
        frontier: cappedFrontier,
        micProgress: cappedMic,
      })
    ).toBe(blockedCount);
  });

  it('(e) allows starting from the middle of the active page without false skipped-verse errors', () => {
    const startWord = { surah: 2, ayah: 20, word: 1 };
    const preStartSkip: CheckerEvent = {
      type: 'checker',
      v: 1,
      id: 'pre-start-skip',
      timeMs: 1200,
      state: 'confirmed',
      errorClass: 'skipped_passage',
      location: { surah: 2, ayah: 17, word: 1 },
      confidence: 0.95,
    };
    const preStartRaw = [
      { surah: 2, ayah: 17, word: 1 },
      { surah: 2, ayah: 19, word: 12 },
    ];

    expect(
      evaluateCheckerEventForUi({
        event: preStartSkip,
        rawWords: preStartRaw,
        activeGate: null,
        approvedWord: startWord,
        activePage: 4,
        pauseOnMistake: true,
        sessionStartWord: startWord,
        allowMidPassageStart: true,
      })
    ).toEqual({ action: 'ignore', category: 'memorization' });

    expect(
      shouldPromoteSuspectedEventOnSilence(
        { ...preStartSkip, state: 'suspected' },
        {
          approvedWord: startWord,
          minConfidence: 0.54,
          sessionStartWord: startWord,
          allowMidPassageStart: true,
          lastEventWord: preStartRaw[1],
        }
      )
    ).toBeNull();

    // Actual skips at or after sessionStartWord still trigger and block normally
    const realSkipAfterStart: CheckerEvent = {
      type: 'checker',
      v: 1,
      id: 'post-start-skip',
      timeMs: 3200,
      state: 'confirmed',
      errorClass: 'omitted_word',
      location: { surah: 2, ayah: 20, word: 5 },
      confidence: 0.92,
    };
    const decision = evaluateCheckerEventForUi({
      event: realSkipAfterStart,
      rawWords: [{ surah: 2, ayah: 20, word: 5 }],
      activeGate: null,
      approvedWord: { surah: 2, ayah: 20, word: 4 },
      activePage: 4,
      pauseOnMistake: true,
      sessionStartWord: startWord,
      allowMidPassageStart: true,
    });
    expect(decision.action).toBe('confirm');
    if (decision.action === 'confirm') {
      expect(decision.blocksProgress).toBe(true);
    }
  });

  it('(f) clears 2+ consecutive blocked words smoothly when recited back cleanly in sequence or span', () => {
    const blocked = [
      { surah: 2, ayah: 19, word: 2 },
      { surah: 2, ayah: 19, word: 3 },
      { surah: 2, ayah: 19, word: 4 },
    ];
    const gate = activateErrorGate(null, 'multi-err-1', blocked);
    if (!gate) throw new Error('Expected active gate');

    // Reciting blocked word 1 (2:19:2) advances gate to remaining [2:19:3, 2:19:4]
    const fixFirst = stepErrorGateOnPosition({
      gate,
      word: { surah: 2, ayah: 19, word: 2 },
      spanStart: { surah: 2, ayah: 19, word: 2 },
      prevRawWord: { surah: 2, ayah: 19, word: 1 },
      prevRawSpanStart: null,
    });
    expect(fixFirst.allowTrackingUpdate).toBe(true);
    expect(fixFirst.cleared).toBe(false);
    expect(fixFirst.gate?.blockedWords).toEqual([
      { surah: 2, ayah: 19, word: 3 },
      { surah: 2, ayah: 19, word: 4 },
    ]);

    // Reciting 2:19:3 + 2:19:4 in one engine step (spanStart=2:19:2, word=2:19:4) clears ALL remaining words
    const fixRest = stepErrorGateOnPosition({
      gate: fixFirst.gate!,
      word: { surah: 2, ayah: 19, word: 4 },
      spanStart: { surah: 2, ayah: 19, word: 2 },
      prevRawWord: { surah: 2, ayah: 19, word: 2 },
      prevRawSpanStart: { surah: 2, ayah: 19, word: 2 },
    });
    expect(fixRest.allowTrackingUpdate).toBe(true);
    expect(fixRest.cleared).toBe(true);
    expect(fixRest.gate).toBeNull();
  });

  it('(g) grants pre-lock initial acquisition grace so Istiadha/Tajweed openings or other-page acquire never trigger 1.8s false error', () => {
    expect(INITIAL_ACQUIRE_WATCHDOG_MS).toBeGreaterThan(OFF_TRACK_WATCHDOG_MS);

    // During initial 3.6s of Isti'adha + Basmala + slow opening (15 * 240ms = 3600ms),
    // using INITIAL_ACQUIRE_WATCHDOG_MS keeps the session unlocked before first lock.
    let state = { continuousSpeechMs: 0, lastErrorHapticAtMs: null as number | null };
    let triggeredEarly = false;
    for (let i = 1; i <= 15; i += 1) {
      const res = stepOffTrackWatchdog({
        state,
        deltaMs: 240,
        isListening: true,
        isSpeaking: true,
        hasActiveGate: false,
        nowMs: 1000 + i * 240,
        watchdogThresholdMs: INITIAL_ACQUIRE_WATCHDOG_MS,
      });
      state = res.nextState;
      if (res.triggerWatchdogGate) triggeredEarly = true;
    }
    expect(triggeredEarly).toBe(false);
    expect(state.continuousSpeechMs).toBe(3600);

    // Still triggers if speech drags > 4500ms continuously with zero recognition (20 * 240 = 4800ms)
    let triggeredTimeout = false;
    for (let i = 16; i <= 20; i += 1) {
      const res = stepOffTrackWatchdog({
        state,
        deltaMs: 240,
        isListening: true,
        isSpeaking: true,
        hasActiveGate: false,
        nowMs: 1000 + i * 240,
        watchdogThresholdMs: INITIAL_ACQUIRE_WATCHDOG_MS,
      });
      state = res.nextState;
      if (res.triggerWatchdogGate) triggeredTimeout = true;
    }
    expect(triggeredTimeout).toBe(true);
  });

  it('(h) resets Follow mode on manual swipe once locked to another page, while preserving pre-lock global listening and active gates', () => {
    // Before first lock, Follow mode is already globally unbiased across all 604 pages
    expect(
      shouldResetSessionForManualPageSwipe({
        isListening: true,
        isFreeFollowMode: true,
        isScopedTurn: false,
        hasActiveGate: false,
        activePage: 50,
        engineRequestedPage: null,
        lockedWordPage: null,
        lastManagedPage: 4,
      })
    ).toBe(false);

    // Manual swipe from locked page 4 to page 50 in ungated Follow mode re-scopes session
    expect(
      shouldResetSessionForManualPageSwipe({
        isListening: true,
        isFreeFollowMode: true,
        isScopedTurn: false,
        hasActiveGate: false,
        activePage: 50,
        engineRequestedPage: null,
        lockedWordPage: 4,
        lastManagedPage: 4,
      })
    ).toBe(true);

    // Engine-initiated page turns do not reset the session
    expect(
      shouldResetSessionForManualPageSwipe({
        isListening: true,
        isFreeFollowMode: true,
        isScopedTurn: false,
        hasActiveGate: false,
        activePage: 5,
        engineRequestedPage: 5,
        lockedWordPage: 5,
        lastManagedPage: 4,
      })
    ).toBe(false);

    // Swiping while blocked on an active Error Gate never clears or bypasses the gate
    expect(
      shouldResetSessionForManualPageSwipe({
        isListening: true,
        isFreeFollowMode: true,
        isScopedTurn: false,
        hasActiveGate: true,
        activePage: 5,
        engineRequestedPage: null,
        lockedWordPage: 4,
        lastManagedPage: 4,
      })
    ).toBe(false);

    // Memorize / Takrar and scoped turns stay locked to their target passages
    expect(
      shouldResetSessionForManualPageSwipe({
        isListening: true,
        isFreeFollowMode: false,
        isScopedTurn: false,
        hasActiveGate: false,
        activePage: 5,
        engineRequestedPage: null,
        lockedWordPage: 4,
        lastManagedPage: 4,
      })
    ).toBe(false);
    expect(
      shouldResetSessionForManualPageSwipe({
        isListening: true,
        isFreeFollowMode: true,
        isScopedTurn: true,
        hasActiveGate: false,
        activePage: 5,
        engineRequestedPage: null,
        lockedWordPage: 4,
        lastManagedPage: 4,
      })
    ).toBe(false);
  });

  it('(i) Tarteel-style unbiased Follow mode ignores active-page similarity ("إِنَّ الَّذِينَ") until certain, then locks to the recited surah cleanly', () => {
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

    // Even when viewing Page 3 (Al-Baqarah 2:6 "إِنَّ الَّذِينَ كَفَرُوا سَوَاءٌ..."),
    // unbiased Follow mode (priorRange: undefined) waits until sure and locks onto Al-Bayyinah 98:6 cleanly.
    const unbiased = engine.startFreeRecitation({
      confirm: { after: 'next-word' },
      minConfidence: 0.54,
      lockSessionSurah: true,
      maxAyahJump: 4,
      evidenceMs: 320,
      acquireMs: 640,
    });

    const lockedWords: Array<{ surah: number; ayah: number; word: number }> = [];
    const confirmedErrors: CheckerEvent[] = [];
    unbiased.subscribe((ev) => {
      if (ev.type === 'position' && ev.state === 'locked' && ev.observed[0]) {
        lockedWords.push(ev.observed[0].word);
      } else if (ev.type === 'checker' && ev.state === 'confirmed') {
        confirmedErrors.push(ev);
      }
    });

    const pushSurahAyahs = (surah: number, fromAyah: number, toAyah: number, sfStart: number) => {
      let sf = sfStart;
      const words = ref.words.filter(
        (w) => w.surah === surah && w.ayah >= fromAyah && w.ayah <= toAyah && w.end > w.start
      );
      for (const w of words) {
        const ev = makeEvidenceFromPhones(ref, [...ref.phonemes.slice(w.start, w.end)], sf);
        sf = ev.nextFrame;
        unbiased.pushEvidence(ev as never);
      }
      return sf;
    };

    let sf = 0;
    // Al-Bayyinah 98:6-7 (shares first 3 words "إِنَّ الَّذِينَ كَفَرُوا" with Page 3's Al-Baqarah 2:6!)
    sf = pushSurahAyahs(98, 6, 7, sf);
    // Mid-session mutashabih/drift back into Surah 2 (Al-Baqarah 2:6) stays blocked once locked to Surah 98
    pushSurahAyahs(2, 6, 6, sf);
    unbiased.endEvidence();

    expect(lockedWords.some((w) => w.surah === 98 && w.ayah === 6)).toBe(true);
    expect(lockedWords.some((w) => w.surah === 2)).toBe(false);
    expect(confirmedErrors.filter((e) => e.location.surah === 2)).toHaveLength(0);
    expect(confirmedErrors.filter((e) => e.location.surah === 98)).toHaveLength(0);
  });
});
