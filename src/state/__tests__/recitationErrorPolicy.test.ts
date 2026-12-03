import { describe, expect, it } from 'vitest';
import { createEngine, loadReferenceIndex, type CheckerEvent } from '@tilawa/core';
import refV3 from '../../../node_modules/@tilawa/core/assets/ref-v3.json';
import { getMushafPage, getPageAyahRanges, getPageForAyah, getPageForWord } from '@/data/mushafRepository';
import { getCheckerHighlightWords } from '@/engine/RecitationEngineAdapter';
import { activateErrorGate } from '@/hifdh/errorGate';
import {
  MAX_SKIP_HIGHLIGHT_WORDS,
  evaluateCheckerEventForUi,
  shouldAcceptPositionLock,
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
  it('blocks premature mid-page teleports to the next page while allowing bottom-to-top page turns', () => {
    // Page 3 spans 2:6..2:16; Page 4 begins at 2:17
    expect(getPageForAyah(2, 8)).toBe(3);
    expect(getPageForAyah(2, 16)).toBe(3);
    expect(getPageForAyah(2, 17)).toBe(4);

    // Mid-page (2:8 -> 2:17 on Page 4): REJECT teleport!
    const midPageTeleport = shouldAcceptPositionLock({
      approvedWord: { surah: 2, ayah: 8, word: 4 },
      nextWord: { surah: 2, ayah: 17, word: 2 },
      spanStart: { surah: 2, ayah: 17, word: 1 },
      activePage: 3,
    });
    expect(midPageTeleport.accept).toBe(false);

    // Mid-page 6-ayah jump on the same page (2:7 -> 2:15): REJECT teleport!
    const samePageJump = shouldAcceptPositionLock({
      approvedWord: { surah: 2, ayah: 7, word: 4 },
      nextWord: { surah: 2, ayah: 15, word: 3 },
      spanStart: { surah: 2, ayah: 15, word: 1 },
      activePage: 3,
    });
    expect(samePageJump.accept).toBe(false);

    // Natural bottom-of-page continuation (2:16:11 -> 2:17:1 on Page 4): ACCEPT!
    const naturalPageTurn = shouldAcceptPositionLock({
      approvedWord: { surah: 2, ayah: 16, word: 11 },
      nextWord: { surah: 2, ayah: 17, word: 1 },
      spanStart: { surah: 2, ayah: 16, word: 10 },
      activePage: 3,
    });
    expect(naturalPageTurn.accept).toBe(true);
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

  it('ignores suspected flicker, post-gate future cascades, and unreached next-page errors', () => {
    const gate = activateErrorGate(null, 'skip-1', [
      { surah: 2, ayah: 8, word: 3 },
      { surah: 2, ayah: 8, word: 4 },
    ]);
    expect(gate).not.toBeNull();

    // 1. Unconfirmed suspected events never paint highlights or block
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

    // 2. Trailing confirmed events past an active gate are suppressed (no cascade!)
    const trailingDecision = evaluateCheckerEventForUi({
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
    });
    expect(trailingDecision.action).toBe('ignore');

    // 3. Confirmed event on unreached Page 4 while still mid-Page 3 is ignored!
    const nextPageDecision = evaluateCheckerEventForUi({
      event: {
        type: 'checker',
        v: 1,
        id: 'next-page-ghost',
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
    expect(nextPageDecision.action).toBe('ignore');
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

    // Once locked on Page 4 (2:18), mutashabih teleports onto Page 11 (2:71) are rejected
    expect(
      shouldAcceptPositionLock({
        approvedWord: { surah: 2, ayah: 18, word: 2 },
        nextWord: { surah: 2, ayah: 71, word: 1 },
        spanStart: { surah: 2, ayah: 71, word: 1 },
        activePage: 4,
      })
    ).toEqual({ accept: false, reason: 'multi_page_jump' });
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
