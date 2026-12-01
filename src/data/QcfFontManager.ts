import * as Font from 'expo-font';
import { Directory, File, Paths } from 'expo-file-system';
import { TOTAL_MUSHAF_PAGES } from './mushafRepository';

export const BUNDLED_FONTS = {
  UthmanicHafs: 'UthmanicHafs',
  QPC2BSML: 'QPC2BSML',
  Surahs: 'Surahs',
} as const;

const QCF2_BASE_URL =
  'https://raw.githubusercontent.com/nuqayah/qpc-fonts/master/mushaf-v2';

const loadedQcfPages = new Set<number>();
const inFlightPageLoads = new Map<number, Promise<string | null>>();

export function qcfFontFamilyForPage(page: number): string {
  const padded = String(Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, page))).padStart(3, '0');
  return `QCF2${padded}`;
}

export async function loadBundledMushafFonts(): Promise<void> {
  await Font.loadAsync({
    [BUNDLED_FONTS.UthmanicHafs]: require('../../assets/fonts/uthmanic_hafs_v22.ttf'),
    [BUNDLED_FONTS.QPC2BSML]: require('../../assets/fonts/QPC2BSML.ttf'),
    [BUNDLED_FONTS.Surahs]: require('../../assets/fonts/Surahs.ttf'),
  });
}

function getFontCacheDirectory(): Directory {
  const dir = new Directory(Paths.document, 'qcf2-fonts');
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

export function isPageQcfFontLoaded(page: number): boolean {
  const family = qcfFontFamilyForPage(page);
  return loadedQcfPages.has(page) || Font.isLoaded(family);
}

/**
 * Ensures the per-page KFGQPC QCF V2 font (`QCF2XXX.ttf`) is cached locally and
 * registered with `expo-font`. Returns the font family name on success or `null`
 * if offline/unavailable (in which case callers fall back cleanly to UthmanicHafs).
 */
export async function ensurePageQcfFont(
  page: number,
  options?: { allowNetworkDownload?: boolean }
): Promise<string | null> {
  if (page < 1 || page > TOTAL_MUSHAF_PAGES) {
    return null;
  }
  const family = qcfFontFamilyForPage(page);
  if (isPageQcfFontLoaded(page)) {
    loadedQcfPages.add(page);
    return family;
  }

  const existingTask = inFlightPageLoads.get(page);
  if (existingTask) {
    return existingTask;
  }

  const task = (async () => {
    try {
      const dir = getFontCacheDirectory();
      const targetFile = new File(dir, `${family}.ttf`);

      if (!targetFile.exists || targetFile.size < 4096) {
        if (options?.allowNetworkDownload === false) {
          return null;
        }
        const partFile = new File(dir, `${family}.ttf.part`);
        if (partFile.exists) {
          partFile.delete();
        }
        const url = `${QCF2_BASE_URL}/${family}.ttf`;
        const downloaded = await File.downloadFileAsync(url, partFile, {
          idempotent: true,
        });
        if (!downloaded.exists || downloaded.size < 4096) {
          if (partFile.exists) partFile.delete();
          return null;
        }
        if (targetFile.exists) {
          targetFile.delete();
        }
        await downloaded.move(targetFile);
      }

      await Font.loadAsync({ [family]: targetFile.uri });
      loadedQcfPages.add(page);
      return family;
    } catch {
      return null;
    } finally {
      inFlightPageLoads.delete(page);
    }
  })();

  inFlightPageLoads.set(page, task);
  return task;
}

export function getCachedQcfFontStats(): { cachedPages: number; totalBytes: number } {
  try {
    const dir = new Directory(Paths.document, 'qcf2-fonts');
    if (!dir.exists) {
      return { cachedPages: 0, totalBytes: 0 };
    }
    let cachedPages = 0;
    let totalBytes = 0;
    for (const entry of dir.list()) {
      if (entry instanceof File && entry.name.endsWith('.ttf')) {
        cachedPages += 1;
        totalBytes += entry.size;
      }
    }
    return { cachedPages, totalBytes };
  } catch {
    return { cachedPages: 0, totalBytes: 0 };
  }
}

export function clearCachedQcfFonts(): void {
  try {
    const dir = new Directory(Paths.document, 'qcf2-fonts');
    if (dir.exists) {
      dir.delete();
    }
    loadedQcfPages.clear();
  } catch {
    // Best-effort cache cleanup
  }
}
