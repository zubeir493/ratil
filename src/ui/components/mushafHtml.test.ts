import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import { getMushafPage } from '@/data/mushafRepository';
import { THEMES } from '@/ui/theme';
import { measureMushaf } from './mushafGeometry';
import { createMushafHtml, mushafAppearanceScript, mushafLayoutScript } from './mushafHtml';

it('reports a page painted only after fonts, geometry and masked appearance are applied', async () => {
  const page = getMushafPage(2);
  const geometry = measureMushaf(page, 390, 680);
  const html = createMushafHtml('test-font', geometry.words.map(({ token }) => token));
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
