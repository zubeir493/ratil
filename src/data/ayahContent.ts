import { getRatilDatabase, type RatilDatabase } from '@/data/db';
import type { AppLanguage } from '@/i18n/useI18n';

export const CLEAR_QURAN_RESOURCE_ID = 131;
export const TAFSIR_SADI_RESOURCE_ID = 91;

export type AyahCommentaryKind = 'translation' | 'tafsir';

export interface AyahCommentaryResult {
  kind: AyahCommentaryKind;
  resourceId: number;
  surah: number;
  ayah: number;
  resolvedFromAyah?: number;
  text: string;
  fromCache: boolean;
}

export class AyahCommentaryUnavailableError extends Error {
  constructor(message = 'Unable to load offline or network commentary') {
    super(message);
    this.name = 'AyahCommentaryUnavailableError';
  }
}

const REQUEST_TIMEOUT_MS = 12_000;
const inFlightChapterFetches = new Map<string, Promise<Record<number, string>>>();

/** Strips HTML tags/footnotes and decodes HTML entities cleanly into readable prose. */
export function sanitizeCommentaryHtml(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/<sup\b[^>]*>.*?<\/sup>/gi, '')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseAyahNumberFromKey(verseKey: string | undefined): number | null {
  if (!verseKey) return null;
  const colon = verseKey.indexOf(':');
  const num = Number(colon >= 0 ? verseKey.slice(colon + 1) : verseKey);
  return Number.isInteger(num) && num >= 1 ? num : null;
}

async function fetchJsonWithTimeout<T>(
  url: string,
  fetchImpl: typeof fetch
): Promise<T> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
  try {
    const res = await fetchImpl(url, controller ? { signal: controller.signal } : undefined);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return (await res.json()) as T;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchClearQuranChapter(
  surah: number,
  fetchImpl: typeof fetch
): Promise<Record<number, string>> {
  const map: Record<number, string> = {};

  // 1. Primary fast Surah endpoint for Dr. Mustafa Khattab's Clear Quran
  try {
    const cdnData = await fetchJsonWithTimeout<{
      chapter?: { chapter?: number; verse?: number; text?: string }[];
    }>(
      `https://cdn.jsdelivr.net/gh/fawazahmed0/quran-api@1/editions/eng-mustafakhattaba/${surah}.json`,
      fetchImpl
    );
    if (Array.isArray(cdnData.chapter)) {
      for (const item of cdnData.chapter) {
        if (
          typeof item?.verse === 'number' &&
          Number.isInteger(item.verse) &&
          item.verse >= 1 &&
          typeof item.text === 'string'
        ) {
          const clean = sanitizeCommentaryHtml(item.text);
          if (clean) map[item.verse] = clean;
        }
      }
      if (Object.keys(map).length > 0) return map;
    }
  } catch {
    // fall through to Quran Foundation API v4 fallback
  }

  // 2. Fallback: Quran Foundation API v4 endpoint (resource_id=131)
  const v4Data = await fetchJsonWithTimeout<{
    verses?: {
      verse_number?: number;
      verse_key?: string;
      translations?: { text?: string }[];
    }[];
  }>(
    `https://api.quran.com/api/v4/verses/by_chapter/${surah}?translations=${CLEAR_QURAN_RESOURCE_ID}&translation_fields=text&per_page=300`,
    fetchImpl
  );
  if (Array.isArray(v4Data.verses)) {
    for (const v of v4Data.verses) {
      const ayahNum = v.verse_number ?? parseAyahNumberFromKey(v.verse_key);
      const rawText = v.translations?.[0]?.text;
      if (ayahNum && typeof rawText === 'string') {
        const clean = sanitizeCommentaryHtml(rawText);
        if (clean) map[ayahNum] = clean;
      }
    }
  }

  return map;
}

async function fetchTafsirSadiChapter(
  surah: number,
  fetchImpl: typeof fetch
): Promise<Record<number, string>> {
  const map: Record<number, string> = {};

  // 1. Primary: Quran Foundation API v4 Tafsir As-Sa'di (resource_id=91)
  try {
    let page = 1;
    let nextPage: number | null = 1;
    while (nextPage !== null && page <= 5) {
      const v4Data = await fetchJsonWithTimeout<{
        tafsirs?: { verse_key?: string; text?: string }[];
        pagination?: { next_page?: number | null };
      }>(
        `https://api.quran.com/api/v4/tafsirs/${TAFSIR_SADI_RESOURCE_ID}/by_chapter/${surah}?per_page=300&page=${page}`,
        fetchImpl
      );
      if (Array.isArray(v4Data.tafsirs)) {
        for (const item of v4Data.tafsirs) {
          const ayahNum = parseAyahNumberFromKey(item.verse_key);
          if (ayahNum && typeof item.text === 'string') {
            const clean = sanitizeCommentaryHtml(item.text);
            if (clean) map[ayahNum] = clean;
          }
        }
      }
      nextPage = v4Data.pagination?.next_page ?? null;
      page += 1;
    }
    if (Object.keys(map).length > 0) return map;
  } catch {
    // fall through to CDN mirror fallback
  }

  // 2. Fallback: static CDN mirror of ar-tafseer-al-saddi
  const cdnData = await fetchJsonWithTimeout<
    | { ayahs?: { ayah?: number; text?: string }[] }
    | { ayah?: number; text?: string }[]
  >(
    `https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/ar-tafseer-al-saddi/${surah}.json`,
    fetchImpl
  );
  const rows = Array.isArray(cdnData) ? cdnData : cdnData.ayahs ?? [];
  for (const row of rows) {
    if (
      typeof row?.ayah === 'number' &&
      Number.isInteger(row.ayah) &&
      row.ayah >= 1 &&
      typeof row.text === 'string'
    ) {
      const clean = sanitizeCommentaryHtml(row.text);
      if (clean) map[row.ayah] = clean;
    }
  }
  return map;
}

function resolveAyahEntry(
  entries: Readonly<Record<number, string>>,
  ayah: number,
  allowGroupedFallback: boolean
): { text: string; resolvedFromAyah?: number } | null {
  const direct = entries[ayah];
  if (direct && direct.trim().length > 0) {
    return { text: direct };
  }
  // Tafsir As-Sa'di occasionally groups consecutive ayahs (e.g. 2:285 covering 2:285-286)
  if (allowGroupedFallback) {
    for (let candidate = ayah - 1; candidate >= Math.max(1, ayah - 4); candidate -= 1) {
      const hit = entries[candidate];
      if (hit && hit.trim().length > 0) {
        return { text: hit, resolvedFromAyah: candidate };
      }
    }
  }
  return null;
}

export function getCommentaryResourceIdForKind(kind: AyahCommentaryKind): number {
  return kind === 'tafsir' ? TAFSIR_SADI_RESOURCE_ID : CLEAR_QURAN_RESOURCE_ID;
}

export function getCommentaryResourceId(language: AppLanguage): number {
  return language === 'ar' ? TAFSIR_SADI_RESOURCE_ID : CLEAR_QURAN_RESOURCE_ID;
}

/**
 * Resolves cached-forever offline Surah commentary when available:
 * - `'translation'`: Dr. Mustafa Khattab's *The Clear Quran* (English)
 * - `'tafsir'`: Sheikh As-Sa'di's *Tafseer As-Sa'di* (Arabic)
 *
 * Fetches the whole Surah on first demand and persists every ayah in SQLite `translation_cache`.
 */
export async function getAyahCommentary(params: {
  surah: number;
  ayah: number;
  kind?: AyahCommentaryKind;
  language?: AppLanguage;
  db?: RatilDatabase;
  fetchImpl?: typeof fetch;
}): Promise<AyahCommentaryResult> {
  const surah = Math.max(1, Math.min(114, Math.trunc(params.surah)));
  const ayah = Math.max(1, Math.trunc(params.ayah));
  const kind: AyahCommentaryKind =
    params.kind ?? (params.language === 'ar' ? 'tafsir' : 'translation');
  const isTafsir = kind === 'tafsir';
  const resourceId = getCommentaryResourceIdForKind(kind);
  const db = params.db ?? (await getRatilDatabase());
  const fetchImpl = params.fetchImpl ?? fetch;

  const cachedMap = await db.getCachedSurahTranslations(surah, resourceId);
  const cachedHit = resolveAyahEntry(cachedMap, ayah, isTafsir);
  if (cachedHit) {
    return {
      kind,
      resourceId,
      surah,
      ayah,
      resolvedFromAyah: cachedHit.resolvedFromAyah,
      text: cachedHit.text,
      fromCache: true,
    };
  }

  const inflightKey = `${resourceId}:${surah}`;
  let pending = inFlightChapterFetches.get(inflightKey);
  if (!pending) {
    pending = (
      isTafsir
        ? fetchTafsirSadiChapter(surah, fetchImpl)
        : fetchClearQuranChapter(surah, fetchImpl)
    ).finally(() => {
      inFlightChapterFetches.delete(inflightKey);
    });
    inFlightChapterFetches.set(inflightKey, pending);
  }

  let fetchedMap: Record<number, string>;
  try {
    fetchedMap = await pending;
  } catch {
    throw new AyahCommentaryUnavailableError();
  }

  if (Object.keys(fetchedMap).length === 0) {
    throw new AyahCommentaryUnavailableError();
  }

  await db.saveSurahTranslationsCache(surah, resourceId, fetchedMap);

  const resolved = resolveAyahEntry(fetchedMap, ayah, isTafsir);
  if (!resolved) {
    throw new AyahCommentaryUnavailableError();
  }

  return {
    kind,
    resourceId,
    surah,
    ayah,
    resolvedFromAyah: resolved.resolvedFromAyah,
    text: resolved.text,
    fromCache: false,
  };
}
