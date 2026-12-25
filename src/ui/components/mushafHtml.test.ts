import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import { getMushafPage } from '@/data/mushafRepository';
import { THEMES } from '@/ui/theme';
import {
  HIZB_MARK_GAP_EM,
  MIN_WORD_GAP_EM,
  hasLeadingHizbMark,
  measureMushaf,
} from './mushafGeometry';
import { createMushafHtml, mushafAppearanceScript, mushafLayoutScript } from './mushafHtml';

it('reports a page painted only after fonts, geometry and masked appearance are applied', async () => {
  const page = getMushafPage(2);
  const geometry = measureMushaf(page, 390, 680);
  const html = createMushafHtml('test-font', geometry.words.map(({ token }) => token));
  expect(html).not.toContain('#words {position:relative');
  expect(html).not.toContain('.word.locked::before');
  const initialScript = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  if (!initialScript) throw new Error('Missing Mushaf document script');

  const events: string[] = [];
  const frames: (() => void)[] = [];
  const properties = new Map<string, string>();
  const words = geometry.words.map(() => ({
    className: 'word',
    style: {
      top: '',
      recallLineTop: '',
      setProperty(_name: string, value: string) { this.recallLineTop = value; },
    },
  }));
  const container = {
    children: words,
    className: '',
    style: {
      visibility: 'hidden',
      setProperty: (key: string, value: string) => properties.set(key, value),
    },
  };
  const context = {
    document: {
      getElementById: () => container,
      fonts: { load: async () => [{ status: 'loaded' }] },
    },
    window: {
      devicePixelRatio: 2.75,
      ReactNativeWebView: { postMessage: (event: string) => events.push(event) },
    },
    requestAnimationFrame: (callback: () => void) => frames.push(callback),
  };
  runInNewContext(initialScript, context);
  await Promise.resolve();
  expect(events).toEqual(['ready']);
  expect(container.style.visibility).toBe('hidden');

  const appearances = geometry.words.map(({ token }) => ({
    visible: Boolean(token.isMarkerOnly), active: false, bookmarked: false, error: null,
  }));
  runInNewContext(mushafLayoutScript(geometry) + mushafAppearanceScript(THEMES.p3, appearances), context);
  expect(properties.get('--row-height')).toBe(`${geometry.rowHeight}px`);
  expect(properties.get('--recall-line-height')).toBe(`${1 / 2.75}px`);
  expect(properties.get('--resolvedBg')).toBe(THEMES.p3.errorResolvedSoft);
  for (const { style } of words) {
    const physicalRow = (parseFloat(style.top) + parseFloat(style.recallLineTop)) * 2.75;
    expect(physicalRow).toBeCloseTo(Math.round(physicalRow), 8);
  }
  expect(words[0]?.className).toBe('word masked');
  expect(container.style.visibility).toBe('visible');
  frames.shift()?.();
  expect(events).toEqual(['ready']);
  frames.shift()?.();
  expect(events).toEqual(['ready', 'painted']);

  const resized = measureMushaf(page, 320, 480);
  runInNewContext(mushafLayoutScript(resized) + mushafAppearanceScript(THEMES.sepia, appearances), context);
  expect(properties.get('--font-size')).toBe(`${resized.fontSize}px`);
  expect(container.className).toBe('sepia');
  expect(container.style.visibility).toBe('visible');
  expect(frames).toHaveLength(0);
});

it('glides and resizes the single highlight cursor across locked words of varying lengths', () => {
  const page = getMushafPage(2);
  const geometry = measureMushaf(page, 390, 680);
  const html = createMushafHtml('test-font', geometry.words.map(({ token }) => token));
  expect(html).not.toContain('#words {position:relative');
  expect(html).not.toContain('.word.locked::before');
  const initialScript = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  if (!initialScript) throw new Error('Missing Mushaf document script');

  const words = geometry.words.map(() => ({
    className: 'word',
    style: {
      top: '',
      recallLineTop: '',
      setProperty(_name: string, value: string) { this.recallLineTop = value; },
    },
  }));
  const container = {
    children: words,
    className: '',
    style: {
      visibility: 'hidden',
      setProperty: () => {},
    },
  };
  const cursor = {
    className: '',
    offsetWidth: 0,
    style: { left: '', top: '', width: '', height: '', opacity: '', background: '' },
  };
  const context = {
    document: {
      getElementById: (id: string) => (id === 'cursor' ? cursor : container),
      fonts: { load: async () => [{ status: 'loaded' }] },
    },
    window: {
      devicePixelRatio: 2,
      ReactNativeWebView: { postMessage: () => {} },
    },
    requestAnimationFrame: () => {},
  };
  runInNewContext(initialScript, context);
  runInNewContext(mushafLayoutScript(geometry), context);

  const states1 = geometry.words.map((_, idx) => ({
    visible: idx <= 0, active: idx === 0, bookmarked: false, error: null,
  }));
  runInNewContext(mushafAppearanceScript(THEMES.p3, states1), context);
  expect(cursor.style.opacity).toBe('1');
  expect(cursor.style.width).toBe(`${geometry.words[0]?.width}px`);
  expect(cursor.style.left).toBe(`${geometry.words[0]?.left}px`);
  expect(cursor.className).toBe('animate');

  const secondIdx = 1;
  const states2 = geometry.words.map((_, idx) => ({
    visible: idx <= secondIdx, active: idx === secondIdx, bookmarked: false, error: null,
  }));
  runInNewContext(mushafAppearanceScript(THEMES.p3, states2), context);
  expect(cursor.style.width).toBe(`${geometry.words[secondIdx]?.width}px`);
  expect(cursor.style.left).toBe(`${geometry.words[secondIdx]?.left}px`);
  expect(words[secondIdx]?.className).toContain('word-reveal');
  expect(words[secondIdx]?.className).not.toContain('ayah-complete');
});

it('merges consecutive highlighted words on the same row into a single highlight bar regardless of color', () => {
  const page = getMushafPage(2);
  const geometry = measureMushaf(page, 390, 680);
  const tokens = geometry.words.map(({ token }) => token);
  const html = createMushafHtml('test-font', tokens);
  const initialScript = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  if (!initialScript) throw new Error('Missing Mushaf document script');

  const row0 = geometry.words[0]!.top;
  const firstRowIndices: number[] = [];
  for (let i = 0; i < geometry.words.length; i++) {
    if (Math.abs(geometry.words[i]!.top - row0) < 0.5) firstRowIndices.push(i);
    else break;
  }
  const nextRowFirstIdx = firstRowIndices.length;
  expect(firstRowIndices.length).toBeGreaterThanOrEqual(4);
  expect(geometry.words[nextRowFirstIdx]).toBeDefined();

  const words = geometry.words.map(({ token }) => ({
    className: 'word',
    hasAttribute: (attr: string) => attr === 'data-marker' && Boolean(token.isMarkerOnly),
    style: {
      top: '',
      recallLineTop: '',
      setProperty(_name: string, value: string) { this.recallLineTop = value; },
    },
  }));
  const container = {
    children: words,
    className: '',
    style: { visibility: 'hidden', setProperty: () => {} },
  };
  const cursor = {
    className: '',
    offsetWidth: 0,
    style: { left: '', top: '', width: '', height: '', opacity: '', background: '' },
  };
  const createdBars: { className: string; style: Record<string, string> }[] = [];
  const highlights = {
    children: createdBars,
    style: { setProperty: () => {} },
    set textContent(_v: string) { createdBars.length = 0; },
    appendChild: (el: { className: string; style: Record<string, string> }) => createdBars.push(el),
  };
  const context = {
    document: {
      getElementById: (id: string) => (id === 'cursor' ? cursor : id === 'highlights' ? highlights : container),
      createElement: () => ({ className: '', style: {} as Record<string, string> }),
      fonts: { load: async () => [{ status: 'loaded' }] },
    },
    window: {
      devicePixelRatio: 2,
      ReactNativeWebView: { postMessage: () => {} },
    },
    requestAnimationFrame: () => {},
  };

  runInNewContext(initialScript, context);
  runInNewContext(mushafLayoutScript(geometry), context);

  // Consecutive confirmed words 0 & 1 on row 0 + confirmed word wrapping onto row 1,
  // plus consecutive hesitation words 2 & 3 on row 0 -> 1 confirmed bar for [0..1], 1 for row 1, 1 hesitation bar for [2..3].
  const states = geometry.words.map((_, idx) => ({
    visible: false,
    active: false,
    bookmarked: false,
    error:
      idx === 0 || idx === 1 || idx === nextRowFirstIdx
        ? ('confirmed' as const)
        : idx === 2 || idx === 3
          ? ('hesitation' as const)
          : null,
  }));
  runInNewContext(mushafAppearanceScript(THEMES.p3, states), context);

  const confirmedBars = createdBars.filter((bar) => bar.className === 'hl confirmed');
  const hesitationBars = createdBars.filter((bar) => bar.className.split(' ').includes('hesitation'));
  expect(confirmedBars).toHaveLength(2);
  expect(hesitationBars).toHaveLength(1);
  expect(hesitationBars[0]?.className).toContain('hl-enter');

  const row0ConfirmedLeft = Math.min(geometry.words[0]!.left, geometry.words[1]!.left);
  const row0ConfirmedRight = Math.max(
    geometry.words[0]!.left + geometry.words[0]!.width,
    geometry.words[1]!.left + geometry.words[1]!.width
  );
  expect(parseFloat(confirmedBars[0]!.style.left!)).toBeCloseTo(row0ConfirmedLeft, 3);
  expect(parseFloat(confirmedBars[0]!.style.width!)).toBeCloseTo(row0ConfirmedRight - row0ConfirmedLeft, 3);

  const row0HesitationLeft = Math.min(geometry.words[2]!.left, geometry.words[3]!.left);
  const row0HesitationRight = Math.max(
    geometry.words[2]!.left + geometry.words[2]!.width,
    geometry.words[3]!.left + geometry.words[3]!.width
  );
  expect(parseFloat(hesitationBars[0]!.style.left!)).toBeCloseTo(row0HesitationLeft, 3);
  expect(parseFloat(hesitationBars[0]!.style.width!)).toBeCloseTo(row0HesitationRight - row0HesitationLeft, 3);

  // Bridging across an intervening ayah marker medallion on the same row produces 1 highlight bar
  const page1 = getMushafPage(1);
  const geom1 = measureMushaf(page1, 390, 680);
  const markerIdx = geom1.words.findIndex(({ token }) => token.isMarkerOnly);
  expect(markerIdx).toBeGreaterThan(0);
  const markerRow = geom1.words[markerIdx]!.top;
  if (
    Math.abs(geom1.words[markerIdx - 1]!.top - markerRow) < 0.5 &&
    Math.abs(geom1.words[markerIdx + 1]!.top - markerRow) < 0.5
  ) {
    const html1 = createMushafHtml('test-font', geom1.words.map(({ token }) => token));
    const script1 = html1.match(/<script>([\s\S]*?)<\/script>/)?.[1]!;
    const bars1: { className: string; style: Record<string, string> }[] = [];
    const words1 = geom1.words.map(({ token }) => ({
      className: 'word',
      hasAttribute: (attr: string) => attr === 'data-marker' && Boolean(token.isMarkerOnly),
      style: { top: '', recallLineTop: '', setProperty(_n: string, v: string) { this.recallLineTop = v; } },
    }));
    const ctx1 = {
      document: {
        getElementById: (id: string) =>
          id === 'cursor'
            ? { className: '', offsetWidth: 0, style: { left: '', top: '', width: '', height: '', opacity: '', background: '' } }
            : id === 'highlights'
              ? { children: bars1, style: { setProperty: () => {} }, set textContent(_v: string) { bars1.length = 0; }, appendChild: (el: { className: string; style: Record<string, string> }) => bars1.push(el) }
              : { children: words1, className: '', style: { visibility: 'hidden', setProperty: () => {} } },
        createElement: () => ({ className: '', style: {} as Record<string, string> }),
        fonts: { load: async () => [{ status: 'loaded' }] },
      },
      window: { devicePixelRatio: 2, ReactNativeWebView: { postMessage: () => {} } },
      requestAnimationFrame: () => {},
    };
    runInNewContext(script1, ctx1);
    runInNewContext(mushafLayoutScript(geom1), ctx1);
    const statesBridge = geom1.words.map((_, idx) => ({
      visible: true,
      active: false,
      bookmarked: false,
      error: idx === markerIdx - 1 || idx === markerIdx + 1 ? ('confirmed' as const) : null,
    }));
    runInNewContext(mushafAppearanceScript(THEMES.p3, statesBridge), ctx1);
    expect(bars1.filter((b) => b.className === 'hl confirmed')).toHaveLength(1);
  }
});

it('applies KFGQPC V4 WOFF2 font, burgundy CPAL ayah marks, 90deg corners, and underline-only masking', () => {
  const page = getMushafPage(1);
  const geometry = measureMushaf(page, 390, 680);
  const html = createMushafHtml('test-font', geometry.words.map(({ token }) => token));

  expect(html).toContain("src:url(data:font/woff2;base64,test-font) format('woff2')");
  expect(html).toContain('<bdo dir="rtl">');
  expect(html).toContain('document.fonts.load(\'24px Mushaf\', \'\\uFC41\')');
  expect(html).toContain('@font-palette-values --ratil-ivory');
  expect(html).toContain('@font-palette-values --ratil-night');
  expect(html).toContain('.hl {position:fixed;border-radius:0;');
  expect(html).toContain('border-radius:0; opacity:0; pointer-events:none;');
  expect(html).not.toContain('.hl.veil');
  expect(html).not.toContain("emitRun('veil'");
  expect(html).toContain('.ivory .word, .p3 .word, .sepia .word {font-palette:--ratil-ivory}');
  expect(html).toContain('.night.neutral-markers [data-marker], .black.neutral-markers [data-marker] {font-palette:--ratil-night-neutral}');
  expect(html).toContain('.hl.hesitation {background:var(--hesitationBg);border-bottom:2px dotted var(--hesitation);transform-origin:right center}');
  expect(html).toContain('.hl.confirmed {background:var(--errorBg);border-bottom:2px dashed var(--mistake)}');
  expect(html).toContain('.hl.resolved {background:var(--resolvedBg)}');
  expect(html).toContain('ratilMistakeNudge 220ms ease-out 1');
  expect(html).toContain('ratilWordReveal 220ms cubic-bezier(0.22,1,0.36,1) 1');
  expect(html).not.toContain('ratilAyahComplete');
  expect(html).not.toContain('ayah-complete');

  const neutralScript = mushafAppearanceScript(
    THEMES.ivory,
    geometry.words.map(() => ({ visible: true, active: false, error: null, bookmarked: false })),
    { burgundyAyahMarks: false }
  );
  expect(neutralScript).toContain('"ivory neutral-markers"');

  const burgundyScript = mushafAppearanceScript(
    THEMES.night,
    geometry.words.map(() => ({ visible: true, active: false, error: null, bookmarked: false })),
    { burgundyAyahMarks: true }
  );
  expect(burgundyScript).toContain('"night"');
  expect(html).toContain('.hl.ayah-selected');

  const selectedAyahScript = mushafAppearanceScript(
    THEMES.ivory,
    geometry.words.map((_, idx) => ({
      visible: true,
      active: false,
      error: null,
      bookmarked: false,
      ayahSelected: idx < 3,
    }))
  );
  expect(selectedAyahScript).toContain('word ayah-selected');
  expect(html).toContain('.hl.search-highlight {background:var(--locked);border-radius:3px}');
  expect(html).toContain('@keyframes ratilSearchHighlight');
  const searchHighlightScript = mushafAppearanceScript(
    THEMES.ivory,
    geometry.words.map((_, idx) => ({
      visible: true,
      active: false,
      error: null,
      bookmarked: false,
      searchHighlighted: idx < 3,
    }))
  );
  expect(searchHighlightScript).toContain('word search-highlight');

  // Verify Madani V4 Page 1 keeps line 5 (1:4+5) and page 531 keeps 54:50
  const p1 = getMushafPage(1);
  const p1Line5 = p1.lines[4];
  expect(p1Line5?.type).toBe('text');
  expect(getMushafPage(531).recitableTokens[0]?.id).toBe('54:50:1');
});

it('overrides CPAL 14 to transparent, keeps 13 as normal ink, and separates leading Hizb marks', () => {
  const page5 = getMushafPage(5);
  const geom5 = measureMushaf(page5, 390, 680);
  const html5 = createMushafHtml('test-font', geom5.words.map(({ token }) => token));

  // Light palettes: 10 & 11 burgundy, 12 paper, 13 ink (#1A1718), 14 transparent (#00000000)
  expect(html5).toContain('10 #6B1D2F,11 #6B1D2F,12 #FAF8F4,\n    13 #1A1718,14 #00000000');
  // Neutral ivory keeps 13 as ink and 14 transparent
  expect(html5).toContain('10 #3A3336,11 #595054,12 #FAF8F4,\n    13 #1A1718,14 #00000000');
  // Night palettes: 10 & 11 burgundy (#932942), 12 paper (#121011), 13 ink (#EDE8E6), 14 transparent
  expect(html5).toContain('10 #932942,11 #932942,12 #121011,\n    13 #EDE8E6,14 #00000000');
  expect(html5).toContain('10 #C7BCBF,11 #EDE8E6,12 #121011,\n    13 #EDE8E6,14 #00000000');

  // Hizb token (2:26:1 "۞ إِنَّ") renders first glyph wrapped in <span class="hizb-mark">
  const hizbToken = geom5.words.find(({ token }) => token.text.includes('۞'))?.token;
  expect(hizbToken).toBeDefined();
  const cps = Array.from(hizbToken!.glyphs, (ch) => `&#${ch.codePointAt(0)};`);
  expect(cps.length).toBeGreaterThanOrEqual(2);
  expect(html5).toContain('.hizb-mark {display:inline-block;margin-left:0.22em}');
  expect(html5).toContain(`<bdo dir="rtl"><span class="hizb-mark">${cps[0]}</span>${cps.slice(1).join('')}</bdo>`);
});

it('measures leading Hizb mark tokens with HIZB_MARK_GAP_EM and preserves gap to next word on Page 132', () => {
  const page132 = getMushafPage(132);
  const geometry = measureMushaf(page132, 390, 680);
  const hizbIdx = geometry.words.findIndex(({ token }) => hasLeadingHizbMark(token));
  expect(hizbIdx).toBeGreaterThanOrEqual(0);

  const hizbWord = geometry.words[hizbIdx]!;
  const nextWord = geometry.words[hizbIdx + 1]!;
  expect(nextWord.top).toBe(hizbWord.top);

  const expectedWidth = (hizbWord.token.advance / 1000 + HIZB_MARK_GAP_EM) * geometry.fontSize;
  expect(hizbWord.width).toBeCloseTo(expectedWidth, 6);

  const separation = hizbWord.left - (nextWord.left + nextWord.width);
  expect(separation).toBeGreaterThanOrEqual(MIN_WORD_GAP_EM * geometry.fontSize - 1e-6);
});

it('plays hesitation draw animation once per span and preserves word-reveal / mistake-nudge across rapid paints', () => {
  const page = getMushafPage(2);
  const geometry = measureMushaf(page, 390, 680);
  const html = createMushafHtml('test-font', geometry.words.map(({ token }) => token));
  expect(html).toContain('.hl.hesitation.hl-enter {animation:ratilHesitationDraw 320ms linear 1}');
  expect(html).not.toContain('.hl.hesitation {animation:ratilHesitationDraw');

  const initialScript = html.match(/<script>([\s\S]*?)<\/script>/)?.[1]!;
  let fakeNow = 1000;
  const words = geometry.words.map(({ token }) => ({
    className: 'word',
    hasAttribute: (attr: string) => attr === 'data-marker' && Boolean(token.isMarkerOnly),
    style: { top: '', recallLineTop: '', setProperty(_n: string, v: string) { this.recallLineTop = v; } },
  }));
  const createdBars: { className: string; style: Record<string, string> }[] = [];
  const context = {
    performance: { now: () => fakeNow },
    document: {
      getElementById: (id: string) =>
        id === 'cursor'
          ? { className: '', offsetWidth: 0, style: { left: '', top: '', width: '', height: '', opacity: '', background: '' } }
          : id === 'highlights'
            ? { children: createdBars, style: { setProperty: () => {} }, set textContent(_v: string) { createdBars.length = 0; }, appendChild: (el: { className: string; style: Record<string, string> }) => createdBars.push(el) }
            : { children: words, className: '', style: { visibility: 'hidden', setProperty: () => {} } },
      createElement: () => ({ className: '', style: {} as Record<string, string> }),
      fonts: { load: async () => [{ status: 'loaded' }] },
    },
    window: { devicePixelRatio: 2, ReactNativeWebView: { postMessage: () => {} } },
    requestAnimationFrame: () => {},
  };

  runInNewContext(initialScript, context);
  runInNewContext(mushafLayoutScript(geometry), context);

  // Paint 1 (t=1000ms): word 0 & 1 visible; word 2..4 masked
  const states1 = geometry.words.map((_, idx) => ({
    visible: idx < 2,
    active: idx === 1,
    bookmarked: false,
    error: idx === 0 ? ('hesitation' as const) : null,
  }));
  runInNewContext(mushafAppearanceScript(THEMES.ivory, states1), context);
  const firstHesitation = createdBars.filter((b) => b.className.split(' ').includes('hesitation'));
  expect(firstHesitation).toHaveLength(1);
  expect(firstHesitation[0]?.className).toBe('hl hesitation hl-enter');

  // Paint 2 (t=1060ms): reveal word 2 & mark word 1 confirmed mistake
  fakeNow = 1060;
  const states2 = geometry.words.map((_, idx) => ({
    visible: idx < 3,
    active: idx === 2,
    bookmarked: false,
    error: idx === 0 ? ('hesitation' as const) : idx === 1 ? ('confirmed' as const) : null,
  }));
  runInNewContext(mushafAppearanceScript(THEMES.ivory, states2), context);
  // Hesitation bar on word 0 stayed in place -> no hl-enter re-trigger
  const secondHesitation = createdBars.filter((b) => b.className.split(' ').includes('hesitation'));
  expect(secondHesitation).toHaveLength(1);
  expect(secondHesitation[0]?.className).toBe('hl hesitation');
  expect(words[2]?.className).toContain('word-reveal');
  expect(words[1]?.className).toContain('mistake-nudge');

  // Paint 3 (t=1120ms, within 240ms window): reveal word 3 -> word 2 & word 1 keep their animations!
  fakeNow = 1120;
  const states3 = geometry.words.map((_, idx) => ({
    visible: idx < 4,
    active: idx === 3,
    bookmarked: false,
    error: idx === 0 ? ('hesitation' as const) : idx === 1 ? ('confirmed' as const) : null,
  }));
  runInNewContext(mushafAppearanceScript(THEMES.ivory, states3), context);
  expect(words[2]?.className).toContain('word-reveal');
  expect(words[1]?.className).toContain('mistake-nudge');
  expect(words[3]?.className).toContain('word-reveal');

  // Paint 4 (t=1400ms, past 240ms expiry): word 2 & 1 animations cleanly finish
  fakeNow = 1400;
  runInNewContext(mushafAppearanceScript(THEMES.ivory, states3), context);
  expect(words[2]?.className).not.toContain('word-reveal');
  expect(words[1]?.className).not.toContain('mistake-nudge');
});
