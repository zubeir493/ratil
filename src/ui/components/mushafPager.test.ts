import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({
  Platform: { OS: 'android', select: <T>(obj: { android?: T; default?: T }) => obj.android ?? obj.default },
  Animated: {
    Value: class { constructor(public v: number) {} setValue(v: number) { this.v = v; } },
    add: (a: unknown, b: number) => ({ a, b }),
    timing: () => ({ start: () => {}, stop: () => {} }),
    spring: () => ({ start: () => {}, stop: () => {} }),
    View: 'AnimatedView',
  },
  Easing: { out: () => () => 0, cubic: () => 0 },
  PanResponder: { create: () => ({ panHandlers: {} }) },
  StyleSheet: {
    absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    hairlineWidth: 1,
    create: <T>(styles: T) => styles,
  },
  View: 'View',
  Text: 'Text',
  Pressable: 'Pressable',
  ActivityIndicator: 'ActivityIndicator',
}));

vi.mock('@/ui/useReducedMotion', () => ({
  useReducedMotion: () => false,
}));

vi.mock('@/data/mushafFontAssets', () => ({
  MUSHAF_FONT_ASSETS: Array.from({ length: 604 }, (_, idx) => idx + 1),
}));

vi.mock('expo-font', () => ({ loadAsync: vi.fn(async () => undefined) }));
vi.mock('@expo-google-fonts/newsreader', () => ({
  Newsreader_400Regular: 1,
  Newsreader_500Medium: 2,
  Newsreader_600SemiBold: 3,
}));
vi.mock('@expo-google-fonts/plus-jakarta-sans', () => ({
  PlusJakartaSans_400Regular: 1,
  PlusJakartaSans_500Medium: 2,
  PlusJakartaSans_600SemiBold: 3,
  PlusJakartaSans_700Bold: 4,
}));
vi.mock('@expo-google-fonts/amiri', () => ({
  Amiri_400Regular: 1,
  Amiri_700Bold: 2,
}));
vi.mock('@expo-google-fonts/ibm-plex-sans-arabic', () => ({
  IBMPlexSansArabic_400Regular: 1,
  IBMPlexSansArabic_500Medium: 2,
  IBMPlexSansArabic_600SemiBold: 3,
}));
vi.mock('@expo-google-fonts/jetbrains-mono', () => ({
  JetBrainsMono_400Regular: 1,
  JetBrainsMono_500Medium: 2,
}));

vi.mock('expo-asset', () => ({
  Asset: {
    fromModule: (modId: number) => ({
      localUri: `file:///mock/p${modId}.woff2`,
      downloadAsync: async function downloadAsync() {
        return { localUri: `file:///mock/p${modId}.woff2` };
      },
    }),
  },
}));

vi.mock('expo-file-system', () => ({
  File: class {
    constructor(private uri: string) {}
    async base64(): Promise<string> {
      const match = this.uri.match(/p(\d+)\.woff2$/);
      return `b64-font-${match?.[1] ?? 'unknown'}`;
    }
  },
}));

import { getCachedMushafPageFontSync, loadMushafPageFont } from '@/data/QcfFontManager';
import { computeMushafWindowPages, getPagerPaneKey } from './MushafPager';

describe('MushafPager blink-free window & QcfFontManager sync cache', () => {
  it('keeps existing page keys identical without remounting across 1 -> 2 -> 3 -> 4 -> 3 -> 2', () => {
    const sequence: Array<{ page: number; destination: number | null; expectedWindow: number[] }> = [
      { page: 1, destination: null, expectedWindow: [1, 2] },
      { page: 1, destination: 2, expectedWindow: [1, 2] },
      { page: 2, destination: null, expectedWindow: [1, 2, 3] },
      { page: 2, destination: 3, expectedWindow: [1, 2, 3] },
      { page: 3, destination: null, expectedWindow: [2, 3, 4] },
      { page: 3, destination: 4, expectedWindow: [2, 3, 4] },
      { page: 4, destination: null, expectedWindow: [3, 4, 5] },
      { page: 4, destination: 3, expectedWindow: [3, 4, 5] },
      { page: 3, destination: null, expectedWindow: [2, 3, 4] },
      { page: 3, destination: 2, expectedWindow: [2, 3, 4] },
      { page: 2, destination: null, expectedWindow: [1, 2, 3] },
    ];

    let mountedKeys = new Set<string | number>();
    for (const step of sequence) {
      const win = computeMushafWindowPages(step.page, step.destination);
      expect(win).toEqual(step.expectedWindow);
      const nextKeys = new Set(win.map((p) => getPagerPaneKey(p, null)));

      // Every page present in both the previous and current window must preserve its exact React key.
      for (const p of win) {
        if (mountedKeys.has(p)) {
          expect(nextKeys.has(p)).toBe(true);
        }
      }
      mountedKeys = nextKeys;
    }
  });

  it('includes non-adjacent jump destinations sorted ascending without dropping current window', () => {
    expect(computeMushafWindowPages(2, 434)).toEqual([1, 2, 3, 434]);
    expect(computeMushafWindowPages(604, null)).toEqual([603, 604]);
    expect(getPagerPaneKey(2, { page: 2, count: 1 })).toBe('2:1');
    expect(getPagerPaneKey(3, { page: 2, count: 1 })).toBe(3);
  });

  it('eliminates slot bucketing, zIndex churn, settledPage delay, and conditional transform in MushafPager', () => {
    const pagerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/ui/components/MushafPager.tsx'),
      'utf8'
    );
    expect(pagerSrc).not.toContain('slotPages');
    expect(pagerSrc).not.toContain('slot-');
    expect(pagerSrc).not.toContain('zPromotedPages');
    expect(pagerSrc).not.toContain('promoteTimers');
    expect(pagerSrc).not.toContain('settledPage');
    expect(pagerSrc).toContain('dragBasePage');
    expect(pagerSrc).toContain('restDisplacementThreshold: 2');
    expect(pagerSrc).toContain('restSpeedThreshold: 12');
    expect(pagerSrc).toContain('zIndex: 0');
    expect(pagerSrc).toContain('transform: [{ translateX }]');
  });

  it('returns cached Mushaf fonts synchronously via getCachedMushafPageFontSync after load', async () => {
    expect(getCachedMushafPageFontSync(0)).toBeNull();
    expect(getCachedMushafPageFontSync(605)).toBeNull();
    expect(getCachedMushafPageFontSync(2)).toBeNull();

    const loaded = await loadMushafPageFont(2);
    expect(loaded).toBe('b64-font-2');
    expect(getCachedMushafPageFontSync(2)).toBe('b64-font-2');

    // Fill cache past LRU cap (24) with unrelated pages and ensure page 2 evicts cleanly.
    for (let p = 100; p <= 125; p++) {
      await loadMushafPageFont(p);
    }
    expect(getCachedMushafPageFontSync(125)).toBe('b64-font-125');
    expect(getCachedMushafPageFontSync(2)).toBeNull();
  });
});
