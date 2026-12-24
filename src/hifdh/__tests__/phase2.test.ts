import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MODEL_REGISTRY, loadReferenceIndex, type CheckerEvent, type ReferenceAssetV6 } from '@tilawa/core';
import refV6Json from '../../../node_modules/@tilawa/core/assets/ref-v6-45.json';
const refV6 = refV6Json as unknown as ReferenceAssetV6;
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
  WORD_INTERVAL_STEP_MS,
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
  const reference = loadReferenceIndex(refV6);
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

    const reference = loadReferenceIndex(refV6);
    const ayahWords = new Map<string, Set<number>>();
    for (const rw of reference.words) {
      if (rw.word <= 0) continue;
      const key = ayahCoordKey(rw.surah, rw.ayah);
      let set = ayahWords.get(key);
      if (!set) {
        set = new Set();
        ayahWords.set(key, set);
      }
      set.add(rw.word);
    }
    expect(ayahWords.size).toBe(6236);

    let totalRefWords = 0;
    for (const [key, wordNums] of ayahWords) {
      const mushafTokens = tokensByAyah.get(key);
      if (!mushafTokens) throw new Error(`Missing Mushaf tokens for ayah ${key}`);
      const [surahStr, ayahStr] = key.split(':');
      const surah = Number(surahStr);
      const ayah = Number(ayahStr);

      for (const w of wordNums) {
        totalRefWords++;
        const matched = mushafTokens.some((tok) =>
          matchesWordRef(tok, { surah, ayah, word: w })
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
  it('clamps word and ayah intervals within safe bounds and uses 100ms Reveal pace steps', () => {
    expect(WORD_INTERVAL_MIN_MS).toBe(300);
    expect(WORD_INTERVAL_MAX_MS).toBe(3000);
    expect(WORD_INTERVAL_STEP_MS).toBe(100);
    expect(clampWordIntervalMs(100)).toBe(WORD_INTERVAL_MIN_MS);
    expect(clampWordIntervalMs(5000)).toBe(WORD_INTERVAL_MAX_MS);
    expect(clampWordIntervalMs(1250.4)).toBe(1250);

    expect(clampAyahIntervalMs(500)).toBe(AYAH_INTERVAL_MIN_MS);
    expect(clampAyahIntervalMs(30000)).toBe(AYAH_INTERVAL_MAX_MS);
    expect(clampAyahIntervalMs(4500)).toBe(4500);
  });

  it('locks timed stepping to word-by-word and stops playing when the page completes unless auto-next-page keeps beat alive', () => {
    const page1 = getMushafPage(1);
    let state = createInitialAutoRevealState(page1, { wordIntervalMs: 800 });
    expect(state.unit).toBe('word');
    state = { ...state, active: true, playing: true };

    for (let i = 0; i < page1.recitableTokens.length; i++) {
      state = stepRevealTick(state, page1);
    }

    expect(state.revealedWordCount).toBe(page1.recitableTokens.length);
    expect(state.playing).toBe(false);

    let keepAlive = { ...createInitialAutoRevealState(page1), active: true, playing: true };
    for (let i = 0; i < page1.recitableTokens.length; i++) {
      keepAlive = stepRevealTick(keepAlive, page1, { keepPlayingAtEnd: true });
    }
    expect(keepAlive.revealedWordCount).toBe(page1.recitableTokens.length);
    expect(keepAlive.playing).toBe(true);
    // An extra beat with keepPlayingAtEnd stays ready for useAutoReveal page turn, while turning it off stops cleanly
    expect(stepRevealTick(keepAlive, page1, { keepPlayingAtEnd: true }).playing).toBe(true);
    expect(stepRevealTick(keepAlive, page1, { keepPlayingAtEnd: false }).playing).toBe(false);
  });

  it('enforces strict 2-state Start/Stop FAB, word-only stepping, and auto-next-page wiring in Reveal UI', () => {
    const fabSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ui/ReciteFab.tsx'),
      'utf8'
    );
    const barSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/ui/components/ModeActionBar.tsx'),
      'utf8'
    );
    // Active FAB never renders a Mic icon when running
    const listeningBranch = fabSrc.match(/if \(state === 'listening'\) \{[\s\S]*?\}/)?.[0] ?? '';
    expect(listeningBranch).toContain('<Square');
    expect(listeningBranch).not.toContain('<Mic');

    // Reveal mode never uses 'paused' outline state and never renders the Word/Ayah unit switcher
    const fabStateBlock = barSrc.match(/const fabState =[\s\S]*?;/)?.[0] ?? '';
    expect(fabStateBlock).toContain("'listening'");
    expect(fabStateBlock).toContain("'idle'");
    expect(fabStateBlock).not.toContain("'paused'");
    expect(barSrc).not.toContain('onChangeRevealUnit');
    expect(barSrc).not.toContain('modeBar.reveal.unitLabel');
    expect(barSrc).toContain('WORD_INTERVAL_STEP_MS');
    expect(barSrc).toContain('modeBar.reveal.autoNextPageLabel');
  });

  it('steps manually with + / - ayah steppers and long-press actions while timed ticks remain word-by-word', () => {
    const page1 = getMushafPage(1);
    let state = createInitialAutoRevealState(page1);
    state = { ...state, active: true, playing: true };

    // Timed tick reveals 1 word even when reveal is locked to word mode
    state = stepRevealTick(state, page1);
    expect(state.revealedWordCount).toBe(1);

    // Manual + Ayah completes the first ayah (1:1 -> 4 words), then 1:2
    state = stepRevealNextAyah(state, page1);
    expect(state.revealedWordCount).toBe(page1.ayahWordBounds[0]!.endWordIdx + 1);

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

    // Live confirmation policy matches next-word confirmation + 0.54 confidence + 320ms evidence + surah lock
    expect(DEFAULT_EVIDENCE_MS).toBe(320);
    expect(DEFAULT_ACQUIRE_MS).toBe(640);
    expect(LIVE_CONFIRM_POLICY.confirm).toEqual({ after: 'next-word' });
    expect(LIVE_CONFIRM_POLICY.minConfidence).toBe(0.54);
    expect(LIVE_CONFIRM_POLICY.evidenceMs).toBe(320);
    expect(LIVE_CONFIRM_POLICY.lockSessionSurah).toBe(true);
    expect(LIVE_CONFIRM_POLICY.acquireMs).toBe(640);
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

  it('keeps clean recitation error-free and isolates a single mid-page mistake without cascading', async () => {
    const { createEngine } = await import('@tilawa/core');
    const reference = loadReferenceIndex(refV6);
    const words = reference.words.filter(
      (w) => w.surah === 2 && w.ayah >= 6 && w.ayah <= 16 && w.end > w.start
    );
    const wrongWord = reference.words.find((w) => w.surah === 2 && w.ayah === 19 && w.end - w.start >= 5)!;
    const wrongPhones = reference.phonemes.slice(wrongWord.start, wrongWord.end);
    const tokenId = new Map([...reference.tokens].map((t, i) => [t, i + 1]));

    const mockModel = {
      manifest: {
        ...MODEL_REGISTRY.tiers[0]!.manifest,
        id: 'mock',
        inventory: reference.inventoryId,
        tokens: [...reference.tokens].join(''),
        vocabSize: reference.tokens.size + 1,
      },
      supported: ['wrong_word', 'omitted_word', 'added_word', 'skipped_passage'] as const,
      backend: { name: 'cpu', async run() { return {}; }, async release() {} },
    };

    const runPage = (mistakeAtMid: boolean) => {
      const engine = createEngine({ reference, model: mockModel as never });
      const session = engine.startMemorization(
        { surah: 2, fromAyah: 6, toAyah: 16 },
        { ...LIVE_CONFIRM_POLICY, pageRanges: [{ surah: 2, fromAyah: 6, toAyah: 16 }] }
      );
      const confirmed: CheckerEvent[] = [];
      session.subscribe((ev) => {
        if (ev.type === 'checker' && ev.state === 'confirmed') confirmed.push(ev);
      });

      let frame = 0;
      const mid = Math.floor(words.length / 2);
      for (let i = 0; i < words.length; i += 2) {
        let str = '';
        for (let j = i; j < Math.min(words.length, i + 2); j++) {
          str += mistakeAtMid && j === mid
            ? wrongPhones
            : reference.phonemes.slice(words[j]!.start, words[j]!.end);
        }
        const k = 3;
        const stride = 4;
        const nFrames = str.length * stride;
        const ids = new Int32Array(nFrames * k);
        const probs = new Float32Array(nFrames * k);
        const phonemes: { p: string; start: number; end: number; conf: number }[] = [];
        const startFrame = frame;
        for (const ch of str) {
          const id = tokenId.get(ch) ?? 1;
          const i0 = (frame - startFrame) * k;
          ids[i0] = id; probs[i0] = Math.log(0.9);
          ids[i0 + 1] = 0; probs[i0 + 1] = Math.log(0.08);
          ids[i0 + 2] = 1; probs[i0 + 2] = Math.log(0.02);
          for (let f = 1; f < stride; f++) {
            const idx = (frame + f - startFrame) * k;
            ids[idx] = 0; probs[idx] = Math.log(0.96);
            ids[idx + 1] = id; probs[idx + 1] = Math.log(0.03);
            ids[idx + 2] = 1; probs[idx + 2] = Math.log(0.01);
          }
          phonemes.push({ p: ch, start: frame, end: frame, conf: 0.9 });
          frame += stride;
        }
        session.pushEvidence({
          inventory: reference.inventoryId,
          frameMs: 40,
          phonemes,
          posteriors: { startFrame, nFrames, k, ids, probs },
        });
      }
      session.endEvidence();
      return confirmed;
    };

    expect(runPage(false)).toHaveLength(0);
    const withMistake = runPage(true);
    expect(withMistake.length).toBeGreaterThanOrEqual(1);
    expect(withMistake.length).toBeLessThanOrEqual(2);
    expect(withMistake.some((e) => e.location.ayah === 11 && e.location.word === 8)).toBe(true);
  }, 20000);
});
