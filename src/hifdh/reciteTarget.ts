import type { WordRef } from '@tilawa/core';
import {
  getMushafPage,
  getPageAyahRanges,
  getPageForAyah,
  getSurahMeta,
  type MushafPageData,
  type PageAyahRange,
} from '@/data/mushafRepository';
import { compareWordRef } from '@/hifdh/errorGate';
import { defaultGetAyahWordCount, type PassageRange } from '@/hifdh/sessionReducer';

export type ReciteTargetScope = 'ayah-range' | 'page' | 'surah';

export interface AyahRangeSelection {
  surah: number;
  fromAyah: number;
  toAyah: number;
}

export interface ResolvedReciteTarget {
  scope: ReciteTargetScope;
  segments: PassageRange[];
  primaryPassage: PassageRange;
  startPage: number;
  endPage: number;
  totalAyahs: number;
  /** Compact pill / status label (e.g. "2:17–19", "Page 4", "Al-Mulk"). */
  shortLabel: string;
  /** Descriptive target summary (e.g. "Al-Baqarah 2:17–19 · 3 ayahs"). */
  description: string;
}

export function normalizeAyahRange(selection: AyahRangeSelection): AyahRangeSelection {
  const surah = Math.max(1, Math.min(114, Math.trunc(selection.surah)));
  const versesCount = getSurahMeta(surah)?.versesCount ?? 1;
  const fromAyah = Math.max(1, Math.min(versesCount, Math.trunc(selection.fromAyah)));
  const toAyah = Math.max(fromAyah, Math.min(versesCount, Math.trunc(selection.toAyah)));
  return { surah, fromAyah, toAyah };
}

export function defaultAyahRangeForPage(pageData: MushafPageData): AyahRangeSelection {
  const primary = pageData.primaryPassage;
  if (!primary) {
    return { surah: pageData.surahs[0] ?? 1, fromAyah: 1, toAyah: 1 };
  }
  return normalizeAyahRange({
    surah: primary.surah,
    fromAyah: primary.fromAyah,
    toAyah: Math.min(primary.toAyah, primary.fromAyah + 2),
  });
}

export function resolveReciteTarget(options: {
  scope: ReciteTargetScope;
  pageData: MushafPageData;
  ayahRange: AyahRangeSelection;
  surahId?: number;
}): ResolvedReciteTarget {
  const { scope, pageData, ayahRange, surahId } = options;

  if (scope === 'ayah-range') {
    const norm = normalizeAyahRange(ayahRange);
    const meta = getSurahMeta(norm.surah);
    const startPage = getPageForAyah(norm.surah, norm.fromAyah);
    const endPage = getPageForAyah(norm.surah, norm.toAyah);
    const totalAyahs = norm.toAyah - norm.fromAyah + 1;
    const rangeRef =
      norm.fromAyah === norm.toAyah
        ? `${norm.surah}:${norm.fromAyah}`
        : `${norm.surah}:${norm.fromAyah}–${norm.toAyah}`;
    const name = meta?.nameSimple ?? `Surah ${norm.surah}`;
    return {
      scope,
      segments: [norm],
      primaryPassage: norm,
      startPage,
      endPage,
      totalAyahs,
      shortLabel: rangeRef,
      description: `${name} ${rangeRef} · ${totalAyahs} ${totalAyahs === 1 ? 'ayah' : 'ayahs'}`,
    };
  }

  if (scope === 'surah') {
    const pickedSurah =
      surahId && pageData.surahs.includes(surahId)
        ? surahId
        : (pageData.primaryPassage?.surah ?? pageData.surahs[0] ?? 1);
    const meta = getSurahMeta(pickedSurah);
    const versesCount = meta?.versesCount ?? 1;
    const seg: PassageRange = { surah: pickedSurah, fromAyah: 1, toAyah: versesCount };
    const startPage = meta?.startPage ?? pageData.page;
    const endPage = meta?.endPage ?? pageData.page;
    const name = meta?.nameSimple ?? `Surah ${pickedSurah}`;
    const pageSpan =
      startPage === endPage ? `Page ${startPage}` : `Pages ${startPage}–${endPage}`;
    return {
      scope,
      segments: [seg],
      primaryPassage: seg,
      startPage,
      endPage,
      totalAyahs: versesCount,
      shortLabel: name,
      description: `${name} (1–${versesCount}) · ${pageSpan}`,
    };
  }

  // 'page' — full page, including multi-surah pages (e.g. Page 604 Surahs 112–114)
  const rawSegments = getPageAyahRanges(pageData);
  const segments: PassageRange[] =
    rawSegments.length > 0
      ? rawSegments
      : pageData.primaryPassage
        ? [pageData.primaryPassage]
        : [{ surah: pageData.surahs[0] ?? 1, fromAyah: 1, toAyah: 1 }];
  const firstSeg = segments[0]!;
  const lastSeg = segments[segments.length - 1]!;
  const totalAyahs = segments.reduce((sum, s) => sum + (s.toAyah - s.fromAyah + 1), 0);

  let description: string;
  if (segments.length === 1) {
    const name = getSurahMeta(firstSeg.surah)?.nameSimple ?? `Surah ${firstSeg.surah}`;
    const rangeRef =
      firstSeg.fromAyah === firstSeg.toAyah
        ? `${firstSeg.surah}:${firstSeg.fromAyah}`
        : `${firstSeg.surah}:${firstSeg.fromAyah}–${firstSeg.toAyah}`;
    description = `Page ${pageData.page} · ${name} ${rangeRef} (${totalAyahs} ${totalAyahs === 1 ? 'ayah' : 'ayahs'})`;
  } else {
    description = `Page ${pageData.page} · Surahs ${firstSeg.surah}–${lastSeg.surah} (${totalAyahs} ayahs)`;
  }

  return {
    scope: 'page',
    segments,
    primaryPassage: firstSeg,
    startPage: pageData.page,
    endPage: pageData.page,
    totalAyahs,
    shortLabel: `Page ${pageData.page}`,
    description,
  };
}

export function isWordInTargetSegments(
  word: WordRef,
  segments: readonly PageAyahRange[]
): boolean {
  return segments.some(
    (seg) => word.surah === seg.surah && word.ayah >= seg.fromAyah && word.ayah <= seg.toAyah
  );
}

export function isWordAtTargetTail(
  word: WordRef,
  segments: readonly PassageRange[],
  getAyahWordCount: (surah: number, ayah: number) => number = defaultGetAyahWordCount
): boolean {
  const lastSeg = segments[segments.length - 1];
  if (!lastSeg) return false;
  if (word.surah === lastSeg.surah && word.ayah === lastSeg.toAyah) {
    const endCount = getAyahWordCount(lastSeg.surah, lastSeg.toAyah);
    const tailThreshold = endCount >= 4 ? endCount - 1 : endCount;
    return word.word >= tailThreshold;
  }
  // Allow slight 1-ayah overshoot past lastSeg.toAyah during rapid repetition
  return word.surah === lastSeg.surah && word.ayah === lastSeg.toAyah + 1;
}

export function isWordNearTargetStart(
  word: WordRef,
  segments: readonly PassageRange[],
  getAyahWordCount: (surah: number, ayah: number) => number = defaultGetAyahWordCount
): boolean {
  const firstSeg = segments[0];
  if (!firstSeg || word.surah !== firstSeg.surah) return false;
  const firstWordCount = getAyahWordCount(firstSeg.surah, firstSeg.fromAyah);
  if (word.ayah === firstSeg.fromAyah) {
    const startWindow = Math.max(4, Math.ceil(firstWordCount * 0.7));
    return word.word <= startWindow;
  }
  // Short opening ayahs (e.g. 112:1 has 4 words) may lock initially on ayah+1 during fast continuous loops
  const totalAyahs = segments.reduce((sum, s) => sum + (s.toAyah - s.fromAyah + 1), 0);
  if (totalAyahs >= 2 && firstWordCount <= 5 && word.ayah === firstSeg.fromAyah + 1 && word.word <= 3) {
    return true;
  }
  return false;
}

export function getTargetStartWord(segments: readonly PassageRange[]): WordRef | null {
  const first = segments[0];
  if (!first) return null;
  return { surah: first.surah, ayah: first.fromAyah, word: 1 };
}

export function computeTargetProgress(options: {
  word: WordRef | null;
  segments: readonly PassageRange[];
}): { completedAyahs: number; totalAyahs: number; fraction: number } {
  const { word, segments } = options;
  const totalAyahs = segments.reduce((sum, s) => sum + (s.toAyah - s.fromAyah + 1), 0);
  if (!word || totalAyahs <= 0) {
    return { completedAyahs: 0, totalAyahs, fraction: 0 };
  }
  let count = 0;
  for (const seg of segments) {
    if (word.surah > seg.surah || (word.surah === seg.surah && word.ayah > seg.toAyah)) {
      count += seg.toAyah - seg.fromAyah + 1;
    } else if (word.surah === seg.surah && word.ayah >= seg.fromAyah) {
      count += word.ayah - seg.fromAyah + 1;
      break;
    }
  }
  return {
    completedAyahs: Math.min(totalAyahs, count),
    totalAyahs,
    fraction: Math.min(1, count / totalAyahs),
  };
}

export function getSegmentsStartPage(segments: readonly PassageRange[]): number {
  const first = segments[0];
  if (!first) return 1;
  return getPageForAyah(first.surah, first.fromAyah);
}

export function comparePassagesEnd(
  farthest: WordRef | null,
  segments: readonly PassageRange[]
): number {
  const last = segments[segments.length - 1];
  if (!farthest || !last) return -1;
  return compareWordRef(farthest, { surah: last.surah, ayah: last.toAyah, word: 1 });
}

export function isPageWithinTarget(
  pageNumber: number,
  segments: readonly PassageRange[]
): boolean {
  const pageData = getMushafPage(pageNumber);
  return getPageAyahRanges(pageData).some((pr) =>
    segments.some(
      (seg) =>
        seg.surah === pr.surah &&
        Math.max(seg.fromAyah, pr.fromAyah) <= Math.min(seg.toAyah, pr.toAyah)
    )
  );
}
