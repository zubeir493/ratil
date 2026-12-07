import type { WordRef } from '@tilawa/core';
import rawPagesJson from './mushaf-qpc4.json';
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
  glyphs: string;
  /** Advance in thousandths of an em in this page's V4 font. */
  advance: number;
  isMarkerOnly?: boolean;
  /** Optional Mushaf page font number when combining tokens across a page boundary. */
  fontPage?: number;
  /** 0-based order of recitable words within the page (-1 for marker-only tokens). */
  pageWordIndex: number;
}

export interface MushafSurahHeaderLine {
  lineNumber: number;
  type: 'surah-header';
  surah: number;
}

export interface MushafBasmalaLine {
  lineNumber: number;
  type: 'basmala';
}

export interface MushafTextLine {
  lineNumber: number;
  type: 'text';
  centered: boolean;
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
  referenceWidestLineEm?: number;
}

interface CompactToken {
  m?: 1;
  s: number;
  a: number;
  w?: number;
  we?: number;
  txt: string;
  q: string;
  u: number;
}

interface CompactLine {
  n: number;
  t: 'h' | 'b' | 'x' | 'c';
  s?: number;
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
        if (line.w) {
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

export interface QpcPageWordToken {
  token: MushafWordToken;
  page: number;
}

export interface AyahPreviewWord {
  word: number;
  wordEnd?: number;
  text: string;
}

/**
 * Resolves clean Uthmanic Arabic words and word indices for a single ayah
 * to render native high-speed previews in Review and Ayah sheets.
 */
export function getAyahWordsForPreview(
  surah: number,
  ayah: number,
  pageHint?: number
): { words: AyahPreviewWord[]; page: number } {
  const meta = getSurahMeta(surah);
  const startPage = pageHint ?? getPageForAyah(surah, ayah);
  const endPage = meta?.endPage ?? startPage;
  const words: AyahPreviewWord[] = [];
  let firstPage = startPage;

  for (let p = startPage; p <= Math.min(endPage, startPage + 2); p++) {
    const pageData = getMushafPage(p);
    let sawAyah = false;
    let endedOnLaterAyah = false;
    for (const line of pageData.lines) {
      if (line.type !== 'text') continue;
      for (const tok of line.tokens) {
        if (tok.surah === surah && tok.ayah === ayah) {
          sawAyah = true;
          if (!tok.isMarkerOnly) {
            if (words.length === 0) firstPage = p;
            const cleaned = tok.text.replace(/^۞\s*/, '').trim();
            if (cleaned) {
              words.push({
                word: tok.word,
                ...(tok.wordEnd !== undefined && { wordEnd: tok.wordEnd }),
                text: cleaned,
              });
            }
          }
        } else if (sawAyah) {
          endedOnLaterAyah = true;
        }
      }
    }
    if (words.length > 0 && endedOnLaterAyah) {
      break;
    }
  }
  return { words, page: firstPage };
}

/**
 * Resolves the exact QPC V4 glyph token(s) and page font for a single WordRef.
 */
export function getQpcTokenForWord(ref: WordRef): QpcPageWordToken | null {
  const page = getPageForWord(ref);
  const pageData = getMushafPage(page);
  const matched = pageData.recitableTokens.find((tok) => matchesWordRef(tok, ref));
  if (matched) {
    return { token: matched, page };
  }
  const surahMeta = getSurahMeta(ref.surah);
  if (surahMeta) {
    for (let p = surahMeta.startPage; p <= surahMeta.endPage; p++) {
      const candidatePage = getMushafPage(p);
      const hit = candidatePage.recitableTokens.find((tok) => matchesWordRef(tok, ref));
      if (hit) {
        return { token: hit, page: p };
      }
    }
  }
  return null;
}

/**
 * Resolves all QPC V4 tokens (and their page fonts) for an ayah, optionally including
 * the ornate ayah-end medallion token.
 */
export function getQpcTokensForAyah(
  surah: number,
  ayah: number,
  options?: { includeMarker?: boolean; pageHint?: number }
): QpcPageWordToken[] {
  const includeMarker = options?.includeMarker ?? true;
  const meta = getSurahMeta(surah);
  const startPage = options?.pageHint ?? getPageForAyah(surah, ayah);
  const endPage = meta?.endPage ?? startPage;
  const result: QpcPageWordToken[] = [];

  for (let p = startPage; p <= Math.min(endPage, startPage + 2); p++) {
    const pageData = getMushafPage(p);
    let sawAyah = false;
    let endedOnLaterAyah = false;
    for (const line of pageData.lines) {
      if (line.type !== 'text') continue;
      for (const tok of line.tokens) {
        if (tok.surah === surah && tok.ayah === ayah) {
          sawAyah = true;
          if (includeMarker || !tok.isMarkerOnly) {
            result.push({ token: tok, page: p });
          }
        } else if (sawAyah) {
          endedOnLaterAyah = true;
        }
      }
    }
    if (result.length > 0 && endedOnLaterAyah) {
      break;
    }
  }
  return result;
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
      };
    }
    if (line.t === 'b') {
      return {
        lineNumber: line.n,
        type: 'basmala',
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
          glyphs: tok.q,
          advance: tok.u,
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
        glyphs: tok.q,
        advance: tok.u,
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
      centered: line.t === 'c',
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

export interface PageAyahRange {
  surah: number;
  fromAyah: number;
  toAyah: number;
}

export function getPageAyahRanges(pageData: MushafPageData): PageAyahRange[] {
  const ranges: PageAyahRange[] = [];
  for (const key of pageData.ayahKeys) {
    const sep = key.indexOf(':');
    if (sep <= 0) continue;
    const surah = Number(key.slice(0, sep));
    const ayah = Number(key.slice(sep + 1));
    if (!Number.isInteger(surah) || !Number.isInteger(ayah)) continue;
    const last = ranges[ranges.length - 1];
    if (last && last.surah === surah && ayah <= last.toAyah + 1) {
      if (ayah > last.toAyah) last.toAyah = ayah;
      if (ayah < last.fromAyah) last.fromAyah = ayah;
    } else {
      ranges.push({ surah, fromAyah: ayah, toAyah: ayah });
    }
  }
  return ranges;
}
