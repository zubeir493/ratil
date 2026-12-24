import type { CheckerEvent, PositionCandidate, WordRef } from '@tilawa/core';
import rawMutashabihat from '@/data/mutashabihat.json';
import { getMushafPage, getSurahMeta, type MushafWordToken } from '@/data/mushafRepository';

export interface MutashabihatEndpoint {
  s: number;
  a: number;
  w: number;
  p: number;
  txt: string;
  ph: string;
}

export interface RawMutashabihatPair {
  id: string;
  ctx: string;
  a: MutashabihatEndpoint;
  b: MutashabihatEndpoint;
}

interface RawMutashabihatIndex {
  version: number;
  count: number;
  pairs: RawMutashabihatPair[];
}

export interface MutashabihatLocationInfo {
  surah: number;
  ayah: number;
  word: number;
  page: number;
  arabic: string;
  phonemes: string;
  surahName: string;
}

export interface MutashabihatSlip {
  pairId: string;
  sharedContext: string;
  expected: MutashabihatLocationInfo;
  sibling: MutashabihatLocationInfo;
  matchSource: 'position_observed' | 'checker_observed';
}

export interface MutashabihatCatalogEntry {
  pairId: string;
  sharedContext: string;
  sideA: MutashabihatLocationInfo;
  sideB: MutashabihatLocationInfo;
}

interface OrientedPair {
  id: string;
  ctx: string;
  self: MutashabihatEndpoint;
  sibling: MutashabihatEndpoint;
}

const rawIndex = rawMutashabihat as RawMutashabihatIndex;
let byAyahCache: Map<string, OrientedPair[]> | null = null;
let byPairIdCache: Map<string, RawMutashabihatPair> | null = null;

function ayahKey(surah: number, ayah: number): string {
  return `${surah}:${ayah}`;
}

function ensureIndexes(): {
  byAyah: Map<string, OrientedPair[]>;
  byPairId: Map<string, RawMutashabihatPair>;
} {
  if (byAyahCache && byPairIdCache) {
    return { byAyah: byAyahCache, byPairId: byPairIdCache };
  }

  const byAyah = new Map<string, OrientedPair[]>();
  const byPairId = new Map<string, RawMutashabihatPair>();

  const pushOriented = (key: string, entry: OrientedPair) => {
    const existing = byAyah.get(key);
    if (existing) {
      existing.push(entry);
    } else {
      byAyah.set(key, [entry]);
    }
  };

  for (const pair of rawIndex.pairs) {
    byPairId.set(pair.id, pair);
    pushOriented(ayahKey(pair.a.s, pair.a.a), {
      id: pair.id,
      ctx: pair.ctx,
      self: pair.a,
      sibling: pair.b,
    });
    pushOriented(ayahKey(pair.b.s, pair.b.a), {
      id: pair.id,
      ctx: pair.ctx,
      self: pair.b,
      sibling: pair.a,
    });
  }

  byAyahCache = byAyah;
  byPairIdCache = byPairId;
  return { byAyah, byPairId };
}

function endpointToInfo(ep: MutashabihatEndpoint): MutashabihatLocationInfo {
  return {
    surah: ep.s,
    ayah: ep.a,
    word: ep.w,
    page: ep.p,
    arabic: ep.txt,
    phonemes: ep.ph,
    surahName: getSurahMeta(ep.s)?.nameSimple ?? `Surah ${ep.s}`,
  };
}

/** Normalize Tilawa v3/v6 atomic phonemes to core consonant/long-vowel skeleton for resilient comparison. */
function normalizePhonemes(raw: string): string {
  return raw
    .replace(/ā/g, 'A')
    .replace(/ī/g, 'I')
    .replace(/ū/g, 'U')
    .replace(/ɫ/g, 'ل')
    .replace(/ʀ/g, 'ر')
    .replace(/[ŋں]/g, 'ن')
    .replace(/[ɱ۾]/g, 'م')
    .replace(/Q/g, 'ق')
    .replace(/T/g, 'ط')
    .replace(/B/g, 'ب')
    .replace(/J/g, 'ج')
    .replace(/D/g, 'د')
    .replace(/[§|aiu]/g, '')
    .replace(/\s+/g, '')
    .trim();
}

function levenshteinSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const m = a.length;
  const n = b.length;
  const dp = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;
  for (let i = 1; i <= m; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const cur = dp[j]!;
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + cost);
      prev = cur;
    }
  }
  const dist = dp[n]!;
  return 1 - dist / Math.max(m, n);
}

function candidateMatchesSiblingAyah(
  candidate: PositionCandidate,
  sibling: MutashabihatEndpoint
): boolean {
  if (candidate.word.surah === sibling.s && candidate.word.ayah === sibling.a) {
    return true;
  }
  const { start, end } = candidate.span;
  if (start.surah === sibling.s && end.surah === sibling.s) {
    return sibling.a >= start.ayah && sibling.a <= end.ayah;
  }
  return false;
}

export function getMutashabihatPairCount(): number {
  return rawIndex.pairs.length;
}

export function getMutashabihatByPairId(pairId: string): MutashabihatCatalogEntry | null {
  const { byPairId } = ensureIndexes();
  const pair = byPairId.get(pairId);
  if (!pair) return null;
  return {
    pairId: pair.id,
    sharedContext: pair.ctx,
    sideA: endpointToInfo(pair.a),
    sideB: endpointToInfo(pair.b),
  };
}

export function getMutashabihatForAyah(
  surah: number,
  ayah: number
): MutashabihatCatalogEntry[] {
  const { byAyah } = ensureIndexes();
  const list = byAyah.get(ayahKey(surah, ayah)) ?? [];
  return list.map((item) => ({
    pairId: item.id,
    sharedContext: item.ctx,
    sideA: endpointToInfo(item.self),
    sideB: endpointToInfo(item.sibling),
  }));
}

/**
 * Checks whether a `wrong_word` or `skipped_passage` checker event corresponds
 * to a curated Quranic mutashabihat pair — using either `position.observed`
 * candidates pointing at the sibling ayah or phonetic similarity between
 * `checker.observed` and the sibling verse's divergent word.
 */
export function detectMutashabihatSlip(params: {
  checker: Pick<CheckerEvent, 'errorClass' | 'location' | 'observed' | 'expected'>;
  positionObserved?: readonly PositionCandidate[];
}): MutashabihatSlip | null {
  const { checker, positionObserved = [] } = params;
  if (checker.errorClass !== 'wrong_word' && checker.errorClass !== 'skipped_passage') {
    return null;
  }

  const { byAyah } = ensureIndexes();
  const candidates = byAyah.get(ayahKey(checker.location.surah, checker.location.ayah));
  if (!candidates || candidates.length === 0) {
    return null;
  }

  const wordDistance = (ep: MutashabihatEndpoint) => Math.abs(ep.w - checker.location.word);

  // 1. Prefer direct position.observed coordinate matches against sibling ayahs.
  if (positionObserved.length > 0) {
    let bestPosMatch: { pair: OrientedPair; rankScore: number } | null = null;
    for (const pair of candidates) {
      const dist = wordDistance(pair.self);
      const maxDist = checker.errorClass === 'skipped_passage' ? 8 : 3;
      if (dist > maxDist) continue;
      for (let i = 0; i < positionObserved.length; i++) {
        const obs = positionObserved[i]!;
        if (candidateMatchesSiblingAyah(obs, pair.sibling)) {
          const rankScore = (10 - dist) * 10 - i * 3 + obs.confidence;
          if (!bestPosMatch || rankScore > bestPosMatch.rankScore) {
            bestPosMatch = { pair, rankScore };
          }
        }
      }
    }
    if (bestPosMatch) {
      return {
        pairId: bestPosMatch.pair.id,
        sharedContext: bestPosMatch.pair.ctx,
        expected: endpointToInfo(bestPosMatch.pair.self),
        sibling: endpointToInfo(bestPosMatch.pair.sibling),
        matchSource: 'position_observed',
      };
    }
  }

  // 2. Fallback/memorization mode: check if checker.observed phonemes match the sibling word.
  const observedRaw = checker.observed?.trim();
  if (!observedRaw) {
    return null;
  }
  const observedNorm = normalizePhonemes(observedRaw);
  const observedParts = observedRaw.split('|').filter(Boolean);

  let bestPhoneticMatch: { pair: OrientedPair; score: number } | null = null;
  for (const pair of candidates) {
    const dist = wordDistance(pair.self);
    if (dist > (checker.errorClass === 'skipped_passage' ? 4 : 2)) continue;

    const sibPh = pair.sibling.ph;
    const expPh = pair.self.ph;
    if (!sibPh) continue;

    let sim = Math.max(
      levenshteinSimilarity(observedRaw, sibPh),
      levenshteinSimilarity(observedNorm, normalizePhonemes(sibPh))
    );
    for (const part of observedParts) {
      const partSim = Math.max(
        levenshteinSimilarity(part, sibPh),
        levenshteinSimilarity(normalizePhonemes(part), normalizePhonemes(sibPh))
      );
      if (partSim > sim) sim = partSim;
    }

    const expSim = Math.max(
      levenshteinSimilarity(observedRaw, expPh),
      levenshteinSimilarity(observedNorm, normalizePhonemes(expPh))
    );

    if (sim >= 0.72 && sim > expSim + 0.05) {
      const score = sim - dist * 0.04;
      if (!bestPhoneticMatch || score > bestPhoneticMatch.score) {
        bestPhoneticMatch = { pair, score };
      }
    }
  }

  if (bestPhoneticMatch) {
    return {
      pairId: bestPhoneticMatch.pair.id,
      sharedContext: bestPhoneticMatch.pair.ctx,
      expected: endpointToInfo(bestPhoneticMatch.pair.self),
      sibling: endpointToInfo(bestPhoneticMatch.pair.sibling),
      matchSource: 'checker_observed',
    };
  }

  return null;
}

/** Extracts an ayah's tokens from the Mushaf page for side-by-side comparison cards. */
export function getAyahTokensForComparison(
  surah: number,
  ayah: number,
  pageHint?: number
): MushafWordToken[] {
  const meta = getSurahMeta(surah);
  const startPage = pageHint ?? meta?.startPage ?? 1;
  const endPage = meta?.endPage ?? startPage;
  const result: MushafWordToken[] = [];

  for (let p = startPage; p <= Math.min(endPage, startPage + 2); p++) {
    const pageData = getMushafPage(p);
    for (const tok of pageData.recitableTokens) {
      if (tok.surah === surah && tok.ayah === ayah) {
        result.push(tok);
      }
    }
    if (result.length > 0 && pageData.recitableTokens[pageData.recitableTokens.length - 1]?.ayah !== ayah) {
      break;
    }
  }
  return result;
}

export function buildMutashabihatComparison(slipOrCoord: {
  expected: Pick<WordRef, 'surah' | 'ayah' | 'word'> & { page?: number };
  sibling: Pick<WordRef, 'surah' | 'ayah' | 'word'> & { page?: number };
}): {
  expectedTokens: MushafWordToken[];
  siblingTokens: MushafWordToken[];
} {
  return {
    expectedTokens: getAyahTokensForComparison(
      slipOrCoord.expected.surah,
      slipOrCoord.expected.ayah,
      slipOrCoord.expected.page
    ),
    siblingTokens: getAyahTokensForComparison(
      slipOrCoord.sibling.surah,
      slipOrCoord.sibling.ayah,
      slipOrCoord.sibling.page
    ),
  };
}
