import type { WordRef } from '@tilawa/core';
import rawPagesJson from './mushaf-qpc2.json';
import rawMetaJson from './quran-meta.json';

export const TOTAL_MUSHAF_PAGES = 604;

export interface SurahMeta {
  id: number;
  nameArabic: string;
  nameSimple: string;
  nameComplex: string;
  meaning: string;
  revelationPlace: string;
  versesCount: number;
  bismillahPre: boolean;
  startPage: number;
  endPage: number;
}

export interface HizbStartMeta {
  hizb: number;
  juz: number;
  page: number;
  surah: number;
  ayah: number;
}

export interface PageMeta {
  p: number;
  juz: number;
  hizb: number;
  surahs: number[];
}

export interface MushafWordToken {
  id: string;
  surah: number;
  ayah: number;
  /** 1-based Tilawa word index (for joined two-word tokens, the starting word index). */
  word: number;
  /** Optional inclusive end word index when one Mushaf token spans 2 Tilawa words. */
  wordEnd?: number;
  text: string;
  qpcV2: string;
  endMarker?: string;
  endMarkerQpcV2?: string;
  isMarkerOnly?: boolean;
  /** 0-based order of recitable words within the page (-1 for marker-only tokens). */
  pageWordIndex: number;
}

export interface MushafSurahHeaderLine {
  lineNumber: number;
  type: 'surah-header';
  surah: number;
  text: string;
}

export interface MushafBasmalaLine {
  lineNumber: number;
  type: 'basmala';
  qpcV2: string;
}

export interface MushafTextLine {
  lineNumber: number;
  type: 'text';
  tokens: MushafWordToken[];
}

export type MushafLine =
  | MushafSurahHeaderLine
  | MushafBasmalaLine
  | MushafTextLine;

export interface MushafPageData {
  page: number;
  juz: number;
  hizb: number;
  surahs: number[];
  lines: MushafLine[];
  recitableTokens: MushafWordToken[];
  ayahKeys: string[];
  ayahWordBounds: { ayahKey: string; startWordIdx: number; endWordIdx: number }[];
  primaryPassage: { surah: number; fromAyah: number; toAyah: number } | null;
}

interface CompactToken {
  m?: 1;
  s: number;
  a: number;
  w?: number;
  we?: number;
  txt: string;
  q: string;
  en?: string;
  mq?: string;
}

interface CompactLine {
  n: number;
  t: 'h' | 'b' | 'x';
  s?: number;
  txt?: string;
  q?: string;
  w?: CompactToken[];
}

interface CompactPage {
  p: number;
  l: CompactLine[];
}

interface QuranMetaFile {
  chapters: SurahMeta[];
  hizbStarts: HizbStartMeta[];
  pageMeta: PageMeta[];
}

const rawPages = rawPagesJson as CompactPage[];
const rawMeta = rawMetaJson as QuranMetaFile;

const pageCache = new Map<number, MushafPageData>();
const surahMap = new Map<number, SurahMeta>(rawMeta.chapters.map((c) => [c.id, c]));

let ayahPageIndexCache: Map<string, number> | null = null;

export function wordCoordKey(surah: number, ayah: number, word: number): string {
  return `${surah}:${ayah}:${word}`;
}

export function ayahCoordKey(surah: number, ayah: number): string {
  return `${surah}:${ayah}`;
}

export function matchesWordRef(token: MushafWordToken, ref: WordRef): boolean {
  if (token.isMarkerOnly || token.surah !== ref.surah || token.ayah !== ref.ayah) {
    return false;
  }
  const end = token.wordEnd ?? token.word;
  return ref.word >= token.word && ref.word <= end;
}

export function getSurahList(): SurahMeta[] {
  return rawMeta.chapters;
}

export function getSurahMeta(surah: number): SurahMeta | undefined {
  return surahMap.get(surah);
}

export function getHizbStarts(): HizbStartMeta[] {
  return rawMeta.hizbStarts;
}

export function getJuzStarts(): HizbStartMeta[] {
  return rawMeta.hizbStarts.filter((h) => h.hizb % 2 === 1);
}

export function getPageMeta(pageNumber: number): PageMeta {
  const clamped = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, Math.trunc(pageNumber)));
  return rawMeta.pageMeta[clamped - 1]!;
}

export function getPageForAyah(surah: number, ayah: number): number {
  if (!ayahPageIndexCache) {
    ayahPageIndexCache = new Map<string, number>();
    for (const page of rawPages) {
      for (const line of page.l) {
        if (line.t === 'x' && line.w) {
          for (const tok of line.w) {
            const key = ayahCoordKey(tok.s, tok.a);
            if (!ayahPageIndexCache.has(key)) {
              ayahPageIndexCache.set(key, page.p);
            }
          }
        }
      }
    }
  }
  return ayahPageIndexCache.get(ayahCoordKey(surah, ayah)) ?? getSurahMeta(surah)?.startPage ?? 1;
}

export function getPageForWord(ref: WordRef): number {
  return getPageForAyah(ref.surah, ref.ayah);
}

/**
 * Resolves the actual Uthmanic Arabic word(s) on the Mushaf for a Tilawa WordRef.
 * Never returns Tilawa's internal phonetic symbols.
 */
export function getArabicTextForLocation(
  ref: WordRef
): { arabic: string; surahName: string; page: number } | null {
  const page = getPageForWord(ref);
  const pageData = getMushafPage(page);
  const matched = pageData.recitableTokens.find((tok) => matchesWordRef(tok, ref));
  if (matched) {
    const surahMeta = getSurahMeta(matched.surah);
    return {
      arabic: matched.text.replace(/^۞\s*/, '').trim(),
      surahName: surahMeta?.nameSimple ?? `Surah ${matched.surah}`,
      page,
    };
  }
  const surahMeta = getSurahMeta(ref.surah);
  if (surahMeta) {
    for (let p = surahMeta.startPage; p <= surahMeta.endPage; p++) {
      const candidatePage = getMushafPage(p);
      const hit = candidatePage.recitableTokens.find((tok) => matchesWordRef(tok, ref));
      if (hit) {
        return {
          arabic: hit.text.replace(/^۞\s*/, '').trim(),
          surahName: surahMeta.nameSimple,
          page: p,
        };
      }
    }
  }
  return null;
}

export function getMushafPage(pageNumber: number): MushafPageData {
  const page = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, Math.trunc(pageNumber)));
  const cached = pageCache.get(page);
  if (cached) {
    return cached;
  }

  const compact = rawPages[page - 1];
  const meta = getPageMeta(page);
  if (!compact) {
    throw new Error(`Missing Mushaf page ${page}`);
  }

  const recitableTokens: MushafWordToken[] = [];
  const ayahKeys: string[] = [];
  const ayahBoundsMap = new Map<string, { startWordIdx: number; endWordIdx: number }>();

  let firstSurah: number | null = null;
  let minAyah = Infinity;
  let maxAyah = 0;

  const lines: MushafLine[] = compact.l.map((line) => {
    if (line.t === 'h') {
      return {
        lineNumber: line.n,
        type: 'surah-header',
        surah: line.s ?? 1,
        text: line.txt ?? '',
      };
    }
    if (line.t === 'b') {
      return {
        lineNumber: line.n,
        type: 'basmala',
        qpcV2: line.q ?? 'ﭑﭒﭓ',
      };
    }

    const tokens: MushafWordToken[] = (line.w ?? []).map((tok, idx) => {
      const aKey = ayahCoordKey(tok.s, tok.a);
      if (!ayahBoundsMap.has(aKey)) {
        ayahKeys.push(aKey);
      }

      if (tok.m === 1) {
        return {
          id: `${page}:${line.n}:m:${aKey}:${idx}`,
          surah: tok.s,
          ayah: tok.a,
          word: 0,
          text: tok.txt,
          qpcV2: tok.q,
          isMarkerOnly: true,
          pageWordIndex: -1,
        };
      }

      const wIdx = tok.w ?? 1;
      const pageWordIndex = recitableTokens.length;
      const token: MushafWordToken = {
        id: wordCoordKey(tok.s, tok.a, wIdx),
        surah: tok.s,
        ayah: tok.a,
        word: wIdx,
        ...(tok.we !== undefined && { wordEnd: tok.we }),
        text: tok.txt,
        qpcV2: tok.q,
        ...(tok.en !== undefined && { endMarker: tok.en }),
        ...(tok.mq !== undefined && { endMarkerQpcV2: tok.mq }),
        pageWordIndex,
      };
      recitableTokens.push(token);

      const existingBounds = ayahBoundsMap.get(aKey);
      if (!existingBounds) {
        ayahBoundsMap.set(aKey, { startWordIdx: pageWordIndex, endWordIdx: pageWordIndex });
      } else {
        existingBounds.endWordIdx = pageWordIndex;
      }

      if (firstSurah === null) {
        firstSurah = tok.s;
      }
      if (tok.s === firstSurah) {
        minAyah = Math.min(minAyah, tok.a);
        maxAyah = Math.max(maxAyah, tok.a);
      }

      return token;
    });

    return {
      lineNumber: line.n,
      type: 'text',
      tokens,
    };
  });

  const ayahWordBounds = ayahKeys.map((ayahKey) => {
    const bounds = ayahBoundsMap.get(ayahKey);
    return {
      ayahKey,
      startWordIdx: bounds?.startWordIdx ?? 0,
      endWordIdx: bounds?.endWordIdx ?? -1,
    };
  });

  const primaryPassage =
    firstSurah !== null && maxAyah >= minAyah
      ? { surah: firstSurah, fromAyah: minAyah, toAyah: maxAyah }
      : null;

  const built: MushafPageData = {
    page,
    juz: meta.juz,
    hizb: meta.hizb,
    surahs: meta.surahs,
    lines,
    recitableTokens,
    ayahKeys,
    ayahWordBounds,
    primaryPassage,
  };

  pageCache.set(page, built);
  return built;
}
