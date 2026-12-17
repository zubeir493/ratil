import type { PositionEvent, WordRef } from '@tilawa/core';
import rawPagesJson from '@/data/mushaf-qpc4.json';
import { getMushafPage, getPageForAyah, getSurahMeta, TOTAL_MUSHAF_PAGES } from '@/data/mushafRepository';

interface CompactToken {
  m?: 1;
  s: number;
  a: number;
  w?: number;
  txt: string;
}

interface CompactLine {
  n: number;
  t: 'h' | 'b' | 'x' | 'c';
  w?: CompactToken[];
}

interface CompactPage {
  p: number;
  l: CompactLine[];
}

export interface WordSearchVariant {
  stripped: string;
  expanded: string;
}

export interface SearchableAyah {
  key: string;
  surah: number;
  ayah: number;
  page: number;
  surahNameSimple: string;
  surahNameArabic: string;
  surahArNorm: string;
  text: string;
  strippedFull: string;
  expandedFull: string;
  words: string[];
  wordVariants?: WordSearchVariant[];
}

export interface QuranSearchResult {
  key: string;
  surah: number;
  ayah: number;
  page: number;
  surahNameSimple: string;
  surahNameArabic: string;
  text: string;
  matchedBy: 'reference' | 'page' | 'text' | 'voice';
  confidence?: number;
}

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹';
const DEFINITE_ARTICLE_PREFIXES = new Set([
  'al',
  'an',
  'ar',
  'as',
  'ash',
  'at',
  'az',
  'ad',
  'adh',
  'ali',
]);

function normalizeLatinSurahForms(raw: string): {
  compact: string;
  baseCompact: string;
  folded: string;
  baseFolded: string;
  collapsed: string;
  spaced: string;
} {
  const withoutDiacritics = raw
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    // Strip apostrophes/hamza/ayn marks before word splitting so "An'am" -> "anam" cleanly
    .replace(/['’‘`´ʻʿʾ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/^(?:surah|sura|surat)\s+/i, '')
    .trim();

  const words = withoutDiacritics.split(/\s+/).filter(Boolean);
  const baseWords =
    words.length > 1 && DEFINITE_ARTICLE_PREFIXES.has(words[0]!) ? words.slice(1) : words;

  const fold = (value: string) =>
    value
      .replace(/ph/g, 'f')
      .replace(/ou|oo/g, 'u')
      .replace(/ee/g, 'i')
      .replace(/aa/g, 'a')
      .replace(/ai|ei/g, 'ay')
      .replace(/iy/g, 'y')
      .replace(/ah$/g, 'a');

  const compact = words.join('');
  const baseCompact = baseWords.join('');
  const folded = fold(compact);
  const baseFolded = fold(baseCompact);
  const collapsed = baseFolded.replace(/(.)\1+/g, '$1');

  return {
    compact,
    baseCompact,
    folded,
    baseFolded,
    collapsed,
    spaced: withoutDiacritics,
  };
}

function boundedLevenshtein(a: string, b: string, maxDist: number): number {
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const curr = new Array<number>(n + 1);
    curr[0] = i;
    let rowMin = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const cell = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
      curr[j] = cell;
      if (cell < rowMin) rowMin = cell;
    }
    if (rowMin > maxDist) return maxDist + 1;
    prev = curr;
  }
  return prev[n]!;
}

function normalizeDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, (digit) =>
    String(ARABIC_DIGITS.indexOf(digit) % 10)
  );
}

function stripMarksAndNormalizeLetters(input: string): string {
  return input
    .replace(/\u200F/g, '')
    .replace(/[\u0610-\u061A\u064B-\u065F\u06D6-\u06E4\u06E9-\u06ED]/g, '')
    .replace(/\u0640/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Produces both strict consonant-stripped form and Imla'ei-expanded form
 * so queries in either Uthmani or everyday Arabic spelling match reliably.
 */
export function normalizeArabicSearchForms(input: string): {
  stripped: string;
  expanded: string;
} {
  const cleaned = input
    .replace(/\u200F/g, '')
    .replace(/\u06DE/g, ' ')
    .replace(/ء([أإآا])/g, '$1');

  const strippedRaw = cleaned
    .replace(/\u0670/g, '')
    .replace(/\u06E5/g, '')
    .replace(/[\u06E6\u06E7]/g, 'ي')
    .replace(/\u06E8/g, 'ن');

  const expandedRaw = cleaned
    // Uthmani waw + dagger alef before ta marbuta -> standard alif (الصلوة -> الصلاة)
    .replace(/\u0648[\u064B-\u065F]*\u0670(?=\u0629)/g, 'ا')
    // Plural/internal waw + dagger alef (السموت / السموات -> السماوات)
    .replace(/\u0648[\u064B-\u065F]*\u0670/g, 'وا')
    // Tatweel + dagger alef / standalone dagger alef -> alif (العـٰلمين -> العالمين)
    .replace(/\u0640?\u0670/g, 'ا')
    .replace(/\u06E5/g, 'و')
    .replace(/[\u06E6\u06E7]/g, 'ي')
    .replace(/\u06E8/g, 'ن');

  const stripped = stripMarksAndNormalizeLetters(strippedRaw).replace(/ء(?=ا)/g, '');
  const expanded = stripMarksAndNormalizeLetters(expandedRaw).replace(/ء(?=ا)/g, '');

  return { stripped, expanded };
}

interface SurahSearchEntry {
  surah: number;
  firstAyah: SearchableAyah;
  simpleForms: ReturnType<typeof normalizeLatinSurahForms>;
  complexForms: ReturnType<typeof normalizeLatinSurahForms>;
  meaningSpaced: string;
}

let cachedAyahs: SearchableAyah[] | null = null;
let cachedAyahMap: Map<string, SearchableAyah> | null = null;
let cachedSurahEntries: SurahSearchEntry[] | null = null;

function ensureIndex(): {
  list: SearchableAyah[];
  map: Map<string, SearchableAyah>;
  surahs: SurahSearchEntry[];
} {
  if (cachedAyahs && cachedAyahMap && cachedSurahEntries) {
    return { list: cachedAyahs, map: cachedAyahMap, surahs: cachedSurahEntries };
  }

  const rawPages = rawPagesJson as CompactPage[];
  const list: SearchableAyah[] = [];
  const map = new Map<string, SearchableAyah>();
  const surahs: SurahSearchEntry[] = [];
  const wordsByKey = new Map<string, { surah: number; ayah: number; page: number; words: string[] }>();

  for (const page of rawPages) {
    for (const line of page.l) {
      if (!line.w) continue;
      for (const tok of line.w) {
        if (tok.m === 1) continue;
        const cleanWord = tok.txt.replace(/^۞\s*/, '').trim();
        if (!cleanWord) continue;
        const key = `${tok.s}:${tok.a}`;
        let entry = wordsByKey.get(key);
        if (!entry) {
          entry = { surah: tok.s, ayah: tok.a, page: page.p, words: [] };
          wordsByKey.set(key, entry);
        }
        entry.words.push(cleanWord);
      }
    }
  }

  const surahNormCache = new Map<number, string>();

  for (const [key, entry] of wordsByKey) {
    const surahMeta = getSurahMeta(entry.surah);
    const surahNameArabic = surahMeta?.nameArabic ?? '';
    let surahArNorm = surahNormCache.get(entry.surah);
    if (surahArNorm === undefined) {
      surahArNorm = stripMarksAndNormalizeLetters(surahNameArabic);
      surahNormCache.set(entry.surah, surahArNorm);
    }
    const fullText = entry.words.join(' ');
    const fullForms = normalizeArabicSearchForms(fullText);

    const item: SearchableAyah = {
      key,
      surah: entry.surah,
      ayah: entry.ayah,
      page: entry.page,
      surahNameSimple: surahMeta?.nameSimple ?? `Surah ${entry.surah}`,
      surahNameArabic,
      surahArNorm,
      text: fullText,
      strippedFull: fullForms.stripped,
      expandedFull: fullForms.expanded,
      words: entry.words,
    };
    list.push(item);
    map.set(key, item);
    if (entry.ayah === 1) {
      surahs.push({
        surah: entry.surah,
        firstAyah: item,
        simpleForms: normalizeLatinSurahForms(item.surahNameSimple),
        complexForms: normalizeLatinSurahForms(surahMeta?.nameComplex ?? item.surahNameSimple),
        meaningSpaced: (surahMeta?.meaning ?? '').toLowerCase(),
      });
    }
  }

  cachedAyahs = list;
  cachedAyahMap = map;
  cachedSurahEntries = surahs;
  return { list, map, surahs };
}

/** Pre-builds the in-memory ayah search index ahead of keystrokes. */
export function warmQuranSearchIndex(): void {
  ensureIndex();
}

function getWordVariants(item: SearchableAyah): WordSearchVariant[] {
  if (!item.wordVariants) {
    item.wordVariants = item.words.map((w) => normalizeArabicSearchForms(w));
  }
  return item.wordVariants;
}

function matchesMixedWordSequence(
  item: SearchableAyah,
  queryTokens: string[]
): boolean {
  const n = queryTokens.length;
  if (n === 0 || n > item.words.length) return false;
  const firstTok = queryTokens[0]!;
  if (!item.strippedFull.includes(firstTok) && !item.expandedFull.includes(firstTok)) {
    return false;
  }
  const variants = getWordVariants(item);
  const limit = variants.length - n;

  for (let start = 0; start <= limit; start++) {
    let matched = true;
    for (let j = 0; j < n; j++) {
      const qTok = queryTokens[j]!;
      const word = variants[start + j]!;
      const isLast = j === n - 1;
      const isFirst = j === 0;
      const hit = isFirst && isLast
        ? word.stripped.includes(qTok) || word.expanded.includes(qTok)
        : isLast
          ? word.stripped.startsWith(qTok) || word.expanded.startsWith(qTok)
          : word.stripped === qTok || word.expanded === qTok;
      if (!hit) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

export function getSearchableAyah(surah: number, ayah: number): SearchableAyah | null {
  const { map } = ensureIndex();
  return map.get(`${surah}:${ayah}`) ?? null;
}

function buildPageMatchResult(
  pageNumber: number,
  map: Map<string, SearchableAyah>,
  list: SearchableAyah[]
): QuranSearchResult | null {
  if (pageNumber < 1 || pageNumber > TOTAL_MUSHAF_PAGES) return null;
  const pageData = getMushafPage(pageNumber);
  const firstTok = pageData.recitableTokens[0];
  const exact = firstTok ? map.get(`${firstTok.surah}:${firstTok.ayah}`) : list.find((a) => a.page === pageNumber);
  if (!exact) return null;
  return {
    key: `page:${pageNumber}:${exact.key}`,
    surah: exact.surah,
    ayah: exact.ayah,
    page: pageNumber,
    surahNameSimple: exact.surahNameSimple,
    surahNameArabic: exact.surahNameArabic,
    text: exact.text,
    matchedBy: 'page',
  };
}

function scoreLatinSurahMatch(
  entry: SurahSearchEntry,
  qForms: ReturnType<typeof normalizeLatinSurahForms>,
  rawQueryLower: string
): number | null {
  const qBase = qForms.baseCompact || qForms.compact;
  const qFull = qForms.compact;
  const qFolded = qForms.baseFolded || qForms.folded;
  if (!qBase && !qFull) return null;

  const { simpleForms: s, complexForms: c } = entry;
  if (String(entry.surah) === qFull) return 0;

  if (
    s.baseCompact === qBase ||
    s.compact === qFull ||
    c.baseCompact === qBase ||
    c.compact === qFull
  ) {
    return 1;
  }

  if (
    s.baseFolded === qFolded ||
    s.folded === qForms.folded ||
    c.baseFolded === qFolded ||
    c.folded === qForms.folded
  ) {
    return 2;
  }

  if (
    s.baseCompact.startsWith(qBase) ||
    s.compact.startsWith(qFull) ||
    s.baseFolded.startsWith(qFolded) ||
    c.baseCompact.startsWith(qBase)
  ) {
    return 3;
  }

  if (
    s.compact.includes(qFull) ||
    s.baseCompact.includes(qBase) ||
    s.baseFolded.includes(qFolded) ||
    s.collapsed.includes(qForms.collapsed) ||
    c.baseCompact.includes(qBase) ||
    c.baseFolded.includes(qFolded)
  ) {
    return 4;
  }

  if (rawQueryLower.length >= 3 && entry.meaningSpaced.includes(rawQueryLower)) {
    return 5;
  }

  return null;
}

function findMatchingSurahsLatin(
  surahs: SurahSearchEntry[],
  rawLatin: string,
  limit: number
): SurahSearchEntry[] {
  const qForms = normalizeLatinSurahForms(rawLatin);
  const rawLower = qForms.spaced;
  const scored: { entry: SurahSearchEntry; rank: number }[] = [];

  for (const entry of surahs) {
    const rank = scoreLatinSurahMatch(entry, qForms, rawLower);
    if (rank !== null) {
      scored.push({ entry, rank });
    }
  }

  if (scored.length === 0 && qForms.baseCompact.length >= 4) {
    const maxDist = qForms.baseCompact.length >= 6 ? 2 : 1;
    const targetA = qForms.baseCompact;
    const targetB = qForms.baseFolded;
    for (const entry of surahs) {
      const dist = Math.min(
        boundedLevenshtein(targetA, entry.simpleForms.baseCompact, maxDist),
        boundedLevenshtein(targetB, entry.simpleForms.baseFolded, maxDist)
      );
      if (dist <= maxDist) {
        scored.push({ entry, rank: 6 + dist });
      }
    }
  }

  scored.sort((a, b) => a.rank - b.rank || a.entry.surah - b.entry.surah);
  return scored.slice(0, limit).map((s) => s.entry);
}

export function searchQuranAyahs(rawQuery: string, limit = 40): QuranSearchResult[] {
  const trimmed = normalizeDigits(rawQuery.trim());
  if (!trimmed) return [];

  const { list, map, surahs } = ensureIndex();

  // Direct page lookup (`pg 434`, `p.434`, `page 434`, `ص 434`, `صفحة 434`)
  const explicitPageMatch = /^(?:pg|page|p|ص|صفحة|صفحه)\.?\s*(\d{1,3})$/i.exec(trimmed);
  if (explicitPageMatch) {
    const pageNum = Number(explicitPageMatch[1]);
    const pageHit = buildPageMatchResult(pageNum, map, list);
    return pageHit ? [pageHit] : [];
  }

  // Direct `surah:ayah` or `surah/ayah` lookup (e.g., 35:1)
  const refMatch = /^(\d{1,3})\s*[:/]\s*(\d{1,3})$/.exec(trimmed);
  if (refMatch) {
    const s = Number(refMatch[1]);
    const a = Number(refMatch[2]);
    const exact = map.get(`${s}:${a}`);
    if (exact) {
      return [
        {
          key: exact.key,
          surah: exact.surah,
          ayah: exact.ayah,
          page: exact.page,
          surahNameSimple: exact.surahNameSimple,
          surahNameArabic: exact.surahNameArabic,
          text: exact.text,
          matchedBy: 'reference',
        },
      ];
    }
  }

  const asciiFolded = trimmed
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const isLatinOrNumeric = /^[a-z0-9\s'’‘`´ʻʿʾ.,:/-]+$/.test(asciiFolded);

  if (isLatinOrNumeric) {
    if (asciiFolded.length < 2 && !/^\d+$/.test(asciiFolded)) return [];
    const results: QuranSearchResult[] = [];
    if (/^\d{1,3}$/.test(asciiFolded)) {
      const numericPage = Number(asciiFolded);
      const pageHit = buildPageMatchResult(numericPage, map, list);
      if (pageHit && numericPage > 114) {
        return [pageHit];
      }
      if (pageHit) {
        results.push(pageHit);
      }
    }

    // `Surah Ayah` or `Surah:Ayah` (e.g. `Anam 15`, `Baqarah 255`, `Al-Kahf 10`)
    const nameWithAyahMatch = /^([a-z'’‘`´ʻʿʾ\s.-]+?)[\s:/]+(\d{1,3})$/.exec(asciiFolded);
    if (nameWithAyahMatch) {
      const surahMatches = findMatchingSurahsLatin(surahs, nameWithAyahMatch[1]!, limit);
      const ayahNum = Number(nameWithAyahMatch[2]);
      for (const sEntry of surahMatches) {
        const ayahItem = map.get(`${sEntry.surah}:${ayahNum}`);
        if (ayahItem) {
          results.push({
            key: ayahItem.key,
            surah: ayahItem.surah,
            ayah: ayahItem.ayah,
            page: ayahItem.page,
            surahNameSimple: ayahItem.surahNameSimple,
            surahNameArabic: ayahItem.surahNameArabic,
            text: ayahItem.text,
            matchedBy: 'reference',
          });
        }
      }
      if (results.length > 0) return results.slice(0, limit);
    }

    const matchedSurahs = findMatchingSurahsLatin(surahs, asciiFolded, limit);
    for (const entry of matchedSurahs) {
      const item = entry.firstAyah;
      results.push({
        key: item.key,
        surah: item.surah,
        ayah: item.ayah,
        page: item.page,
        surahNameSimple: item.surahNameSimple,
        surahNameArabic: item.surahNameArabic,
        text: item.text,
        matchedBy: 'reference',
      });
      if (results.length >= limit) break;
    }
    return results;
  }

  const queryForms = normalizeArabicSearchForms(trimmed);
  const qStripped = queryForms.stripped;
  const qExpanded = queryForms.expanded;
  const strippedTokens = qStripped ? qStripped.split(' ').filter(Boolean) : [];
  const expandedTokens = qExpanded ? qExpanded.split(' ').filter(Boolean) : [];
  const surahArQuery = qStripped.replace(/^سوره\s+/, '');

  if (qStripped.length < 2 && qExpanded.length < 2) return [];

  const exactStarts: QuranSearchResult[] = [];
  const containsMatches: QuranSearchResult[] = [];
  const surahHeaderMatches: QuranSearchResult[] = [];

  for (const item of list) {
    if (item.ayah === 1) {
      if (item.surahArNorm && (item.surahArNorm === surahArQuery || item.surahArNorm.includes(surahArQuery))) {
        surahHeaderMatches.push({
          key: item.key,
          surah: item.surah,
          ayah: item.ayah,
          page: item.page,
          surahNameSimple: item.surahNameSimple,
          surahNameArabic: item.surahNameArabic,
          text: item.text,
          matchedBy: 'reference',
        });
      }
    }

    const startsWith =
      (qStripped.length >= 2 && item.strippedFull.startsWith(qStripped)) ||
      (qExpanded.length >= 2 && item.expandedFull.startsWith(qExpanded));
    const includesFull =
      startsWith ||
      (qStripped.length >= 2 && item.strippedFull.includes(qStripped)) ||
      (qExpanded.length >= 2 && item.expandedFull.includes(qExpanded)) ||
      (strippedTokens.length >= 2 && matchesMixedWordSequence(item, strippedTokens)) ||
      (expandedTokens.length >= 2 && matchesMixedWordSequence(item, expandedTokens));

    if (!includesFull) continue;

    const result: QuranSearchResult = {
      key: item.key,
      surah: item.surah,
      ayah: item.ayah,
      page: item.page,
      surahNameSimple: item.surahNameSimple,
      surahNameArabic: item.surahNameArabic,
      text: item.text,
      matchedBy: 'text',
    };

    if (startsWith) {
      exactStarts.push(result);
    } else {
      containsMatches.push(result);
    }
  }

  const seenKeys = new Set<string>();
  const combined: QuranSearchResult[] = [];
  for (const r of [...surahHeaderMatches, ...exactStarts, ...containsMatches]) {
    if (seenKeys.has(r.key)) continue;
    seenKeys.add(r.key);
    combined.push(r);
    if (combined.length >= limit) break;
  }
  return combined;
}

/**
 * Converts live Tilawa `PositionEvent` candidates into SearchSheet ayah matches
 * for optional Voice Search.
 */
export function resolveVoiceSearchResults(
  event: PositionEvent,
  limit = 6
): QuranSearchResult[] {
  const candidates =
    event.observed.length > 0
      ? event.observed
      : (event.hypotheses ?? []);
  if (candidates.length === 0) return [];

  const seen = new Set<string>();
  const results: QuranSearchResult[] = [];

  for (const cand of candidates) {
    const ref: WordRef = cand.span?.start ?? cand.word;
    const key = `${ref.surah}:${ref.ayah}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const ayahItem = getSearchableAyah(ref.surah, ref.ayah);
    if (ayahItem) {
      results.push({
        key: ayahItem.key,
        surah: ayahItem.surah,
        ayah: ayahItem.ayah,
        page: ayahItem.page,
        surahNameSimple: ayahItem.surahNameSimple,
        surahNameArabic: ayahItem.surahNameArabic,
        text: ayahItem.text,
        matchedBy: 'voice',
        confidence: cand.confidence,
      });
    } else {
      const surahMeta = getSurahMeta(ref.surah);
      results.push({
        key,
        surah: ref.surah,
        ayah: ref.ayah,
        page: getPageForAyah(ref.surah, ref.ayah),
        surahNameSimple: surahMeta?.nameSimple ?? `Surah ${ref.surah}`,
        surahNameArabic: surahMeta?.nameArabic ?? '',
        text: '',
        matchedBy: 'voice',
        confidence: cand.confidence,
      });
    }

    if (results.length >= limit) break;
  }

  return results;
}
