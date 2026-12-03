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

const fontBase64Cache = new Map<number, Promise<string>>();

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
 * its base64 payload in memory.
 */
export function loadMushafPageFont(page: number): Promise<string> {
  const cached = fontBase64Cache.get(page);
  if (cached) return cached;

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

  fontBase64Cache.set(page, pending);
  return pending;
}
