import { describe, expect, it } from 'vitest';
import { loadReferenceIndex, type CheckerEvent } from '@tilawa/core';
import refV3 from '../../../node_modules/@tilawa/core/assets/ref-v3.json';
import {
  TOTAL_MUSHAF_PAGES,
  ayahCoordKey,
  getArabicTextForLocation,
  getHizbStarts,
  getJuzStarts,
  getMushafPage,
  getPageAyahRanges,
  getPageForAyah,
  getPageForWord,
  getSurahList,
  matchesWordRef,
  type MushafWordToken,
} from '@/data/mushafRepository';
import {
  DEFAULT_ACQUIRE_MS,
  DEFAULT_EVIDENCE_MS,
  getCheckerHighlightWords,
  LIVE_CONFIRM_POLICY,
  resolveLiveSessionPolicy,
} from '@/engine/RecitationEngineAdapter';
import { measureMushaf } from '@/ui/components/mushafGeometry';
import {
  AYAH_INTERVAL_MAX_MS,
  AYAH_INTERVAL_MIN_MS,
  WORD_INTERVAL_MAX_MS,
  WORD_INTERVAL_MIN_MS,
  advanceRecallFrontier,
  clampAyahIntervalMs,
  clampWordIntervalMs,
  createInitialAutoRevealState,
  getEffectiveMicRevealedCount,
  hideEntirePage,
  isWordVisibleInMask,
  revealEntirePage,
  setRecallFrontierForPage,
  stepHidePreviousAyah,
  stepRevealNextAyah,
  stepRevealTick,
  toggleAyahOverride,
} from '@/hifdh/autoRevealController';
import {
  activateErrorGate,
  clampFrontierForGate,
  clampMicProgressForGate,
  isBlockingSkipErrorClass,
  stepErrorGateOnPosition,
  tapErrorGateWord,
} from '@/hifdh/errorGate';

interface RefV2File {
  ayahs: { s: number; a: number; w: string[] }[];
}

it('highlights the exact skipped span across ayahs and keeps single-word mistakes local', () => {
  const reference = loadReferenceIndex(refV3);
  const affected = reference.words.slice(3, 7);
  const first = affected[0]!;
  const last = affected[affected.length - 1]!;
  const location = { surah: first.surah, ayah: first.ayah, word: first.word };
  const event: CheckerEvent = {
    type: 'checker',
    v: 1,
    id: 'skip',
    state: 'confirmed',
    timeMs: 1000,
    confidence: 0.9,
    errorClass: 'skipped_passage',
    location,
    expected: reference.phonemes.slice(first.start, last.end),
  };
  expect(getCheckerHighlightWords(event)).toEqual(affected);
  expect(getCheckerHighlightWords({ ...event, errorClass: 'wrong_word' })).toEqual([location]);
  expect(getCheckerHighlightWords({ ...event, expected: undefined })).toEqual([location]);
});

describe('Phase 2: 604-page Madani Mushaf repository & Tilawa coordinate parity', () => {
  it('loads all 604 pages with 8-line opening spreads and 15-line standard pages', () => {
    expect(TOTAL_MUSHAF_PAGES).toBe(604);
    expect(getSurahList()).toHaveLength(114);
    expect(getJuzStarts()).toHaveLength(30);
    expect(getHizbStarts()).toHaveLength(60);

    for (let p = 1; p <= TOTAL_MUSHAF_PAGES; p++) {
      const page = getMushafPage(p);
      expect(page.page).toBe(p);
      expect(page.lines.length).toBe(p <= 2 ? 8 : 15);
      expect(page.recitableTokens.length).toBeGreaterThan(0);
    }
  });

  it('maintains 1:1 coordinate parity across all 6,236 ayahs and 77,433 Tilawa words', () => {
    const tokensByAyah = new Map<string, MushafWordToken[]>();

    for (let p = 1; p <= TOTAL_MUSHAF_PAGES; p++) {
      const page = getMushafPage(p);
      for (const token of page.recitableTokens) {
        if (token.isMarkerOnly) throw new Error(`Verse marker in recitation sequence on page ${p}`);
        const key = ayahCoordKey(token.surah, token.ayah);
        let list = tokensByAyah.get(key);
        if (!list) {
          list = [];
          tokensByAyah.set(key, list);
        }
        list.push(token);
      }
    }

    const refAyahs = (refV3 as RefV2File).ayahs;
    expect(refAyahs).toHaveLength(6236);

    let totalRefWords = 0;
    for (const refAyah of refAyahs) {
      const key = ayahCoordKey(refAyah.s, refAyah.a);
      const mushafTokens = tokensByAyah.get(key);
      if (!mushafTokens) throw new Error(`Missing Mushaf tokens for ayah ${key}`);

      for (let w = 1; w <= refAyah.w.length; w++) {
        totalRefWords++;
        const matched = mushafTokens.some((tok) =>
          matchesWordRef(tok, { surah: refAyah.s, ayah: refAyah.a, word: w })
        );
        if (!matched) throw new Error(`Missing Tilawa word coordinate ${key}:${w}`);
      }
    }

    expect(totalRefWords).toBe(77433);
  });

  it('maps V4 split words separately and retains the remaining joined span', () => {
    const splitCases = [
      { surah: 2, ayah: 181, w1: 3, w2: 4 },
      { surah: 8, ayah: 6, w1: 4, w2: 5 },
      { surah: 13, ayah: 37, w1: 8, w2: 9 },
    ];

    for (const { surah, ayah, w1, w2 } of splitCases) {
      const first = { surah, ayah, word: w1 };
      const second = { surah, ayah, word: w2 };
      const tokens = getMushafPage(getPageForWord(first)).recitableTokens;
      expect(tokens.find((token) => matchesWordRef(token, first))?.word).toBe(w1);
      expect(tokens.find((token) => matchesWordRef(token, second))?.word).toBe(w2);
    }

    const lastWord = { surah: 37, ayah: 130, word: 4 };
    const joined = getMushafPage(getPageForWord(lastWord)).recitableTokens
      .find((token) => matchesWordRef(token, lastWord));
    expect(joined?.word).toBe(3);
    expect(joined?.wordEnd).toBe(4);
  });

  it('resolves Surah, Juz, and Ayah page jumps cleanly', () => {
    expect(getPageForAyah(1, 1)).toBe(1);
    expect(getPageForAyah(2, 1)).toBe(2);
    expect(getPageForAyah(2, 255)).toBe(42);
    expect(getPageForAyah(114, 1)).toBe(604);
    expect(getPageForAyah(80, 41)).toBe(586);
    expect(getSurahList().find((surah) => surah.id === 80)?.endPage).toBe(586);
  });

  it('fits every V4 word and verse marker into its row on phones and tablets', () => {
    const sizes = [{ width: 320, height: 430 }, { width: 390, height: 660 }, { width: 820, height: 980 }];
    for (let page = 1; page <= TOTAL_MUSHAF_PAGES; page++) {
      const data = getMushafPage(page);
      for (const { width, height } of sizes) {
        const layout = measureMushaf(data, width, height);
        const ids = new Set<string>();
        for (const word of layout.words) {
          if (
            ids.has(word.token.id) || !word.token.glyphs || word.width <= 0 ||
            word.left < layout.left - 0.01 ||
            word.left + word.width > layout.left + layout.lineWidth + 0.01 ||
            word.top < -0.01 || word.top + layout.rowHeight > height + 0.01
          ) throw new Error(`Invalid placement for ${word.token.id} on page ${page} at width ${width}`);
          ids.add(word.token.id);
        }
      }
    }
  });
});

describe('Phase 2: Muhaffidh Auto-Reveal controller & Blind Mode masking', () => {
  it('clamps word and ayah intervals within safe bounds', () => {
    expect(clampWordIntervalMs(100)).toBe(WORD_INTERVAL_MIN_MS);
    expect(clampWordIntervalMs(5000)).toBe(WORD_INTERVAL_MAX_MS);
    expect(clampWordIntervalMs(1250.4)).toBe(1250);

    expect(clampAyahIntervalMs(500)).toBe(AYAH_INTERVAL_MIN_MS);
    expect(clampAyahIntervalMs(30000)).toBe(AYAH_INTERVAL_MAX_MS);
    expect(clampAyahIntervalMs(4500)).toBe(4500);
  });

  it('steps word-by-word and stops playing when the page completes', () => {
    const page1 = getMushafPage(1);
    let state = createInitialAutoRevealState(page1, { unit: 'word', wordIntervalMs: 800 });
    state = { ...state, active: true, playing: true };

    for (let i = 0; i < page1.recitableTokens.length; i++) {
      state = stepRevealTick(state, page1);
    }

    expect(state.revealedWordCount).toBe(page1.recitableTokens.length);
    expect(state.playing).toBe(false);
  });

  it('steps ayah-by-ayah and rewinds manually with + / - steppers and long-press actions', () => {
    const page1 = getMushafPage(1);
    let state = createInitialAutoRevealState(page1, { unit: 'ayah' });
    state = { ...state, active: true, playing: true };

    // First ayah on page 1 (1:1) has 4 words
    state = stepRevealTick(state, page1);
    expect(state.revealedWordCount).toBe(page1.ayahWordBounds[0]!.endWordIdx + 1);

    // Step forward one more ayah manually (1:2)
    state = stepRevealNextAyah(state, page1);
    expect(state.revealedWordCount).toBe(page1.ayahWordBounds[1]!.endWordIdx + 1);

    // Step backward hides ayah 1:2 cleanly back to end of 1:1
    state = stepHidePreviousAyah(state, page1);
    expect(state.revealedWordCount).toBe(page1.ayahWordBounds[0]!.endWordIdx + 1);
    expect(state.playing).toBe(false);

    // Long-press Reveal Page & Hide Page
    state = revealEntirePage(state, page1);
    expect(state.revealedWordCount).toBe(page1.recitableTokens.length);

    state = toggleAyahOverride(state, page1.ayahKeys[0]!, page1, {
      blindMode: false, micRevealedWordCount: 0,
    });
    expect(state.ayahOverrides[page1.ayahKeys[0]!]).toBe(false);

    state = hideEntirePage(state);
    expect(state.revealedWordCount).toBe(0);
    expect(state.ayahOverrides).toEqual({});
    expect(state.peekingWordIds).toEqual({});
  });

  it('keeps ayah markers visible and respects peek, override, mic, and auto-reveal visibility', () => {
    const page1 = getMushafPage(1);
    const firstWord = page1.recitableTokens[0]!;
    const secondAyahWord = page1.recitableTokens[page1.ayahWordBounds[1]!.startWordIdx]!;
    const firstAyahKey = ayahCoordKey(firstWord.surah, firstWord.ayah);
    const secondAyahKey = ayahCoordKey(secondAyahWord.surah, secondAyahWord.ayah);

    let state = createInitialAutoRevealState(page1);

    // Unmasked by default
    expect(
      isWordVisibleInMask({
        pageWordIndex: firstWord.pageWordIndex,
        wordId: firstWord.id,
        ayahKey: firstAyahKey,
        blindMode: false,
        autoReveal: state,
        micRevealedWordCount: 0,
      })
    ).toBe(true);

    // Blind mode hides normal words, preserves standalone markers (pageWordIndex = -1)
    expect(
      isWordVisibleInMask({
        pageWordIndex: -1,
        wordId: 'marker',
        ayahKey: firstAyahKey,
        blindMode: true,
        autoReveal: state,
        micRevealedWordCount: 0,
      })
    ).toBe(true);

    expect(
      isWordVisibleInMask({
        pageWordIndex: firstWord.pageWordIndex,
        wordId: firstWord.id,
        ayahKey: firstAyahKey,
        blindMode: true,
        autoReveal: state,
        micRevealedWordCount: 0,
      })
    ).toBe(false);

    // Tap-to-peek exposes just that word
    state = { ...state, peekingWordIds: { [firstWord.id]: true } };
    expect(
      isWordVisibleInMask({
        pageWordIndex: firstWord.pageWordIndex,
        wordId: firstWord.id,
        ayahKey: firstAyahKey,
        blindMode: true,
        autoReveal: state,
        micRevealedWordCount: 0,
      })
    ).toBe(true);

    // Ayah override exposes words in that ayah
    state = toggleAyahOverride(state, secondAyahKey, page1, {
      blindMode: true, micRevealedWordCount: 0,
    });
    expect(
      isWordVisibleInMask({
        pageWordIndex: secondAyahWord.pageWordIndex,
        wordId: secondAyahWord.id,
        ayahKey: secondAyahKey,
        blindMode: true,
        autoReveal: state,
        micRevealedWordCount: 0,
      })
    ).toBe(true);

    // Mic live lock reveals recited words progressively in Blind Mode
    expect(
      isWordVisibleInMask({
        pageWordIndex: 1,
        wordId: page1.recitableTokens[1]!.id,
        ayahKey: firstAyahKey,
        blindMode: true,
        autoReveal: createInitialAutoRevealState(page1),
        micRevealedWordCount: 2,
      })
    ).toBe(true);
  });

  it('ignores ayah markers during reading and toggles only that ayah during recall', () => {
    const page = getMushafPage(1);
    const [first, second] = page.ayahWordBounds;
    const peeked = page.recitableTokens[first!.startWordIdx]!;
    const anotherPeek = page.recitableTokens[second!.startWordIdx]!;
    const initial = {
      ...createInitialAutoRevealState(page),
      peekingWordIds: { [peeked.id]: true as const, [anotherPeek.id]: true as const },
    };
    const micRevealedWordCount = first!.endWordIdx + 1;
    expect(toggleAyahOverride(initial, first!.ayahKey, page, {
      blindMode: false, micRevealedWordCount,
    })).toBe(initial);

    const recall = { blindMode: true, micRevealedWordCount };
    const hidden = toggleAyahOverride(initial, first!.ayahKey, page, recall);
    expect(hidden.ayahOverrides).toEqual({ [first!.ayahKey]: false });
    expect(hidden.peekingWordIds).toEqual({ [anotherPeek.id]: true });
    const shown = toggleAyahOverride(hidden, first!.ayahKey, page, recall);
    expect(shown.ayahOverrides).toEqual({ [first!.ayahKey]: true });
  });

  it('resolves Uthmanic Arabic words cleanly from WordRef locations and configures fast confirmation', () => {
    const fatihaWord = getArabicTextForLocation({ surah: 1, ayah: 1, word: 1 });
    expect(fatihaWord).toEqual({
      arabic: 'بِسْمِ',
      surahName: 'Al-Fatihah',
      page: 1,
    });

    const splitWord = getArabicTextForLocation({ surah: 2, ayah: 181, word: 4 });
    expect(splitWord?.arabic).toBe('مَا');
    expect(splitWord?.page).toBe(getPageForAyah(2, 181));

    // Leading Rub el Hizb symbol ۞ is stripped cleanly from the Arabic mistake word
    const kahfWord = getArabicTextForLocation({ surah: 18, ayah: 99, word: 1 });
    expect(kahfWord?.arabic).toBe('وَتَرَكْنَا');
    expect(kahfWord?.surahName).toBe('Al-Kahf');
    expect(kahfWord?.page).toBe(304);

    // Live confirmation policy uses immediate next-word confirmation + 320 ms batched evidence + surah lock
    expect(DEFAULT_EVIDENCE_MS).toBe(320);
    expect(DEFAULT_ACQUIRE_MS).toBe(320);
    expect(LIVE_CONFIRM_POLICY.confirm).toEqual({ after: 'next-word' });
    expect(LIVE_CONFIRM_POLICY.minConfidence).toBe(0.6);
    expect(LIVE_CONFIRM_POLICY.evidenceMs).toBe(320);
    expect(LIVE_CONFIRM_POLICY.lockSessionSurah).toBe(true);
    expect(LIVE_CONFIRM_POLICY.acquireMs).toBe(320);
    expect(resolveLiveSessionPolicy()).toEqual(LIVE_CONFIRM_POLICY);
    expect(resolveLiveSessionPolicy({ evidenceMs: 200 }).evidenceMs).toBe(200);

    // Page range helper extracts contiguous surah ranges even on multi-surah pages like 604
    const page604Ranges = getPageAyahRanges(getMushafPage(604));
    expect(page604Ranges.map((r) => r.surah)).toEqual([112, 113, 114]);

    // Recall frontier reveals all prior pages + prior words on the frontier page while hiding coming verses
    const page4 = getMushafPage(4);
    const page5 = getMushafPage(5);
    const page6 = getMushafPage(6);
    const frontier = advanceRecallFrontier(null, 5, 12);
    expect(frontier).toEqual({ page: 5, wordCount: 12 });
    expect(getEffectiveMicRevealedCount({
      page: 4, pageTotalWords: page4.recitableTokens.length, frontier, micProgress: {},
    })).toBe(page4.recitableTokens.length);
    expect(getEffectiveMicRevealedCount({
      page: 5, pageTotalWords: page5.recitableTokens.length, frontier, micProgress: {},
    })).toBe(12);
    expect(getEffectiveMicRevealedCount({
      page: 6, pageTotalWords: page6.recitableTokens.length, frontier, micProgress: {},
    })).toBe(0);
    expect(setRecallFrontierForPage(5, 0, page4.recitableTokens.length)).toEqual({
      page: 4,
      wordCount: page4.recitableTokens.length,
    });
  });

  it('halts progression on confirmed mistakes, hides skipped words, and unlocks only when recited or tapped', () => {
    const page2 = getMushafPage(2);
    // Words 1..3 of Surah 2 Ayah 2 are skipped/blocked
    const blocked = [
      { surah: 2, ayah: 2, word: 2 },
      { surah: 2, ayah: 2, word: 3 },
      { surah: 2, ayah: 2, word: 4 },
    ];
    let gate = activateErrorGate(null, 'err-skip-1', blocked);
    expect(gate).not.toBeNull();
    expect(gate?.gatePage).toBe(2);

    // Reveal frontier & mic progress are clamped strictly before the earliest blocked word
    const clampedProgress = clampMicProgressForGate(
      { 1: 29, 2: 12, 3: 5 },
      gate!.gatePage,
      gate!.preErrorRevealCount
    );
    expect(clampedProgress[1]).toBe(29);
    expect(clampedProgress[2]).toBe(gate!.preErrorRevealCount);
    expect(clampedProgress[3]).toBeUndefined();

    const clampedFrontier = clampFrontierForGate(
      { page: 3, wordCount: 5 },
      gate!.gatePage,
      gate!.preErrorRevealCount
    );
    expect(clampedFrontier).toEqual({
      page: 2,
      wordCount: gate!.preErrorRevealCount,
    });

    // Ignoring the buzz and continuing ahead to later words stays blocked
    const skipAhead = stepErrorGateOnPosition({
      gate: gate!,
      word: { surah: 2, ayah: 2, word: 6 },
      spanStart: { surah: 2, ayah: 2, word: 1 },
      prevRawWord: { surah: 2, ayah: 2, word: 5 },
      prevRawSpanStart: { surah: 2, ayah: 2, word: 1 },
    });
    expect(skipAhead.allowTrackingUpdate).toBe(false);
    expect(skipAhead.cleared).toBe(false);
    expect(skipAhead.gate?.blockedWords).toHaveLength(3);

    // Manually tapping the first skipped word reveals ONLY that word while keeping 2 & 3 blocked
    const firstSkippedTok = page2.recitableTokens[gate!.preErrorRevealCount]!;
    const tappedFirst = tapErrorGateWord(gate!, firstSkippedTok);
    expect(tappedFirst.cleared).toBe(false);
    expect(tappedFirst.gate?.blockedWords).toEqual([
      { surah: 2, ayah: 2, word: 3 },
      { surah: 2, ayah: 2, word: 4 },
    ]);
    gate = tappedFirst.gate;

    // Going back to recite the lead-in word (2:2:2) is permitted without clearing remaining blocked words
    const leadIn = stepErrorGateOnPosition({
      gate: gate!,
      word: { surah: 2, ayah: 2, word: 2 },
      spanStart: { surah: 2, ayah: 2, word: 2 },
      prevRawWord: { surah: 2, ayah: 2, word: 6 },
      prevRawSpanStart: { surah: 2, ayah: 2, word: 1 },
    });
    expect(leadIn.allowTrackingUpdate).toBe(true);
    expect(leadIn.cleared).toBe(false);

    // Reciting 2:2:3 and 2:2:4 step by step clears the gate cleanly
    const step1 = stepErrorGateOnPosition({
      gate: gate!,
      word: { surah: 2, ayah: 2, word: 3 },
      spanStart: { surah: 2, ayah: 2, word: 2 },
      prevRawWord: { surah: 2, ayah: 2, word: 2 },
      prevRawSpanStart: { surah: 2, ayah: 2, word: 2 },
    });
    expect(step1.allowTrackingUpdate).toBe(true);
    expect(step1.cleared).toBe(false);
    expect(step1.gate?.blockedWords).toEqual([{ surah: 2, ayah: 2, word: 4 }]);

    const step2 = stepErrorGateOnPosition({
      gate: step1.gate!,
      word: { surah: 2, ayah: 2, word: 4 },
      spanStart: { surah: 2, ayah: 2, word: 2 },
      prevRawWord: { surah: 2, ayah: 2, word: 3 },
      prevRawSpanStart: { surah: 2, ayah: 2, word: 2 },
    });
    expect(step2.allowTrackingUpdate).toBe(true);
    expect(step2.cleared).toBe(true);
    expect(step2.gate).toBeNull();
  });

  it('blocks only omitted/skipped errors and pins page boundary skips back to the error page', () => {
    expect(isBlockingSkipErrorClass('omitted_word')).toBe(true);
    expect(isBlockingSkipErrorClass('skipped_passage')).toBe(true);
    expect(isBlockingSkipErrorClass('wrong_word')).toBe(false);
    expect(isBlockingSkipErrorClass('added_word')).toBe(false);

    // Skipping the last word of page 2 while starting page 3 keeps frontier & progress on page 2
    const page2 = getMushafPage(2);
    const lastTok = page2.recitableTokens[page2.recitableTokens.length - 1]!;
    const lastWordRef = { surah: lastTok.surah, ayah: lastTok.ayah, word: lastTok.word };
    const gate = activateErrorGate(null, 'err-page2-last', [lastWordRef]);
    expect(gate).not.toBeNull();
    expect(gate?.gatePage).toBe(2);
    expect(gate?.preErrorRevealCount).toBe(page2.recitableTokens.length - 1);

    const clampedFrontier = clampFrontierForGate(
      { page: 3, wordCount: 2 },
      gate!.gatePage,
      gate!.preErrorRevealCount
    );
    expect(clampedFrontier).toEqual({
      page: 2,
      wordCount: page2.recitableTokens.length - 1,
    });
  });
});
