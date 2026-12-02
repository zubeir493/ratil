import * as Font from 'expo-font';
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { MUSHAF_FONT_ASSETS } from './mushafFontAssets';

export const BUNDLED_FONTS = { UthmanicHafs: 'UthmanicHafs' } as const;

const fontBase64Cache = new Map<number, Promise<string>>();

export function loadBundledMushafFonts() {
  return Font.loadAsync({
    [BUNDLED_FONTS.UthmanicHafs]: require('../../assets/fonts/uthmanic_hafs_v22.ttf'),
  });
}

export function loadMushafPageFont(page: number): Promise<string> {
  const cached = fontBase64Cache.get(page);
  if (cached) return cached;

  const assetId = MUSHAF_FONT_ASSETS[page - 1];
  if (assetId === undefined) return Promise.reject(new Error(`Missing Mushaf font for page ${page}`));

  const pending = (async () => {
    const asset = await Asset.fromModule(assetId).downloadAsync();
    if (!asset.localUri) throw new Error(`Unable to read Mushaf font for page ${page}`);
    return new File(asset.localUri).base64();
  })().catch((err) => {
    fontBase64Cache.delete(page);
    throw err;
  });

  fontBase64Cache.set(page, pending);
  return pending;
}
