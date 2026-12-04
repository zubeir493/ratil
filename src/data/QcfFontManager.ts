import * as Font from 'expo-font';
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import {
  Newsreader_400Regular,
  Newsreader_500Medium,
  Newsreader_600SemiBold,
} from '@expo-google-fonts/newsreader';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from '@expo-google-fonts/plus-jakarta-sans';
import { Amiri_400Regular, Amiri_700Bold } from '@expo-google-fonts/amiri';
import {
  IBMPlexSansArabic_400Regular,
  IBMPlexSansArabic_500Medium,
  IBMPlexSansArabic_600SemiBold,
} from '@expo-google-fonts/ibm-plex-sans-arabic';
import {
  JetBrainsMono_400Regular,
  JetBrainsMono_500Medium,
} from '@expo-google-fonts/jetbrains-mono';
import { FONT_FAMILIES } from '@/theme/tokens';
import { MUSHAF_FONT_ASSETS } from './mushafFontAssets';

export const BUNDLED_FONTS = {
  UthmanicHafs: FONT_FAMILIES.uthmanicHafs,
} as const;

const UTHMANIC_HAFS_ASSET = require('../../assets/fonts/uthmanic_hafs_v22.ttf');

const MAX_FONT_BASE64_CACHE = 24;
const TOTAL_MUSHAF_FONTS = MUSHAF_FONT_ASSETS.length;

const fontBase64Cache = new Map<number, Promise<string>>();
let latestPreloadGeneration = 0;

function touchCacheEntry(page: number, entry: Promise<string>): void {
  fontBase64Cache.delete(page);
  fontBase64Cache.set(page, entry);
  while (fontBase64Cache.size > MAX_FONT_BASE64_CACHE) {
    const oldestKey = fontBase64Cache.keys().next().value;
    if (oldestKey === undefined) break;
    fontBase64Cache.delete(oldestKey);
  }
}

export function loadBundledMushafFonts() {
  return Font.loadAsync({
    [FONT_FAMILIES.uthmanicHafs]: UTHMANIC_HAFS_ASSET,
    Newsreader_400Regular,
    Newsreader_500Medium,
    Newsreader_600SemiBold,
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    Amiri_400Regular,
    Amiri_700Bold,
    IBMPlexSansArabic_400Regular,
    IBMPlexSansArabic_500Medium,
    IBMPlexSansArabic_600SemiBold,
    JetBrainsMono_400Regular,
    JetBrainsMono_500Medium,
  });
}

/**
 * Loads the per-page QUL KFGQPC V4 WOFF2 font for `page` (1-604) and caches
 * its base64 payload in a bounded LRU memory cache.
 */
export function loadMushafPageFont(page: number): Promise<string> {
  const cached = fontBase64Cache.get(page);
  if (cached) {
    touchCacheEntry(page, cached);
    return cached;
  }

  const assetId = MUSHAF_FONT_ASSETS[page - 1];
  if (assetId === undefined) {
    return Promise.reject(new Error(`Missing Mushaf font for page ${page}`));
  }

  const pending = (async () => {
    const asset = await Asset.fromModule(assetId).downloadAsync();
    if (!asset.localUri) {
      throw new Error(`Unable to read Mushaf font for page ${page}`);
    }
    return new File(asset.localUri).base64();
  })().catch((err) => {
    fontBase64Cache.delete(page);
    throw err;
  });

  touchCacheEntry(page, pending);
  return pending;
}

/**
 * Quietly warms a few adjacent Mushaf fonts one at a time in background without
 * starving active rendering or audio playback.
 */
export async function preloadMushafFontsAround(
  centerPage: number,
  radius = 2
): Promise<void> {
  const gen = ++latestPreloadGeneration;
  const safeCenter = Math.max(1, Math.min(TOTAL_MUSHAF_FONTS, Math.trunc(centerPage)));
  const targets: number[] = [];
  for (let delta = 1; delta <= radius; delta++) {
    if (safeCenter + delta <= TOTAL_MUSHAF_FONTS) targets.push(safeCenter + delta);
    if (safeCenter - delta >= 1) targets.push(safeCenter - delta);
  }

  for (const p of targets) {
    if (gen !== latestPreloadGeneration) return;
    if (fontBase64Cache.has(p)) continue;
    await loadMushafPageFont(p).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 35));
  }
}
