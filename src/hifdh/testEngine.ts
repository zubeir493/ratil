import type { WordRef } from '@tilawa/core';
import type {
  HifdhRangeRecord,
  PageHeatmapSummary,
  SaveSessionResult,
  WordEventLogEntry,
} from '@/data/db';
import type { FSRSCardRecord } from '@/hifdh/fsrsScheduler';
import {
  TOTAL_MUSHAF_PAGES,
  ayahCoordKey,
  getMushafPage,
  getPageAyahRanges,
  getPageForAyah,
  getPageMeta,
  getSurahMeta,
  matchesWordRef,
  type MushafLine,
  type MushafPageData,
  type MushafWordToken,
} from '@/data/mushafRepository';
import { isUserTurnFinalWordLocked } from '@/hifdh/alternateEngine';
import type { PassageRange } from '@/hifdh/sessionReducer';
import {
  MAX_JUSTIFIED_GAP_EM,
  MIN_WORD_GAP_EM,
  computeTestFlowMetrics,
} from '@/ui/components/mushafGeometry';

export type TestScopeType = 'surah' | 'juz' | 'page-range' | 'weak-spots';
export type TestPromptType = 'text' | 'audio';
export type TestLengthOption = 5 | 10 | 20;
export type ContinuationAyahsOption = 3 | 5 | 7;
export type TestViewPhase = 'setup' | 'countdown' | 'active' | 'summary';
export type PromptOutcomeStatus = 'pending' | 'active' | 'clean' | 'mistakes' | 'skipped';

export const AUTO_NEXT_QUESTION_MS = 5000;
export const TEST_LENGTH_OPTIONS: readonly TestLengthOption[] = [5, 10, 20];
export const CONTINUATION_LENGTH_OPTIONS: readonly ContinuationAyahsOption[] = [3, 5, 7];

export const TEST_SCOPE_META: Record<
  TestScopeType,
  { label: string; subtitle: string }
> = {
  surah: {
    label: 'Surah',
    subtitle: 'Random prompts from a single surah',
  },
  juz: {
    label: 'Juz',
    subtitle: 'Random prompts across a 1–30 Juz',
  },
  'page-range': {
    label: 'Pages',
    subtitle: 'Pick any Mushaf page span (1–604)',
  },
  'weak-spots': {
    label: 'Weak Spots',
    subtitle: 'Prioritize FSRS due pages & heatmap mistakes',
  },
};

export interface TestQuizConfig {
  scope: TestScopeType;
  surahId: number;
  juzNumber: number;
  fromPage: number;
  toPage: number;
  questionCount: TestLengthOption;
  continuationLength: ContinuationAyahsOption;
  promptType: TestPromptType;
  qariId: string;
}

export interface QuizWordToken {
  id: string;
  surah: number;
  ayah: number;
  word: number;
  wordEnd?: number;
  text: string;
  page: number;
}

export interface QuizAyahTokens {
  surah: number;
  ayah: number;
  page: number;
  tokens: QuizWordToken[];
}

export interface TestPromptItem {
  index: number;
  promptRef: {
    surah: number;
    ayah: number;
    page: number;
    surahName: string;
    surahNameArabic: string;
    arabicText: string;
    wordCount: number;
  };
  continuationRange: PassageRange & {
    startPage: number;
    endPage: number;
  };
  continuationAyahs: QuizAyahTokens[];
  totalContinuationWords: number;
}

export interface PromptAttemptResult {
  promptIndex: number;
  promptRef: TestPromptItem['promptRef'];
  continuationRange: TestPromptItem['continuationRange'];
  status: PromptOutcomeStatus;
  promptTextPeeked: boolean;
  revealedWordIds: Record<string, true>;
  hintedWordIds: Record<string, true>;
  confirmedWordIds: Record<string, true>;
  resolvedWordIds: Record<string, true>;
  hesitationWordIds: Record<string, true>;
  confirmedCount: number;
  resolvedCount: number;
  hesitationCount: number;
  hintsCount: number;
  wordsCompletedCount: number;
  totalContinuationWords: number;
  farthestLockedWord: WordRef | null;
}

export interface WeakSpotDatabaseSnapshot {
  dueCards: readonly FSRSCardRecord[];
  heatmaps: readonly PageHeatmapSummary[];
  wordEvents: readonly WordEventLogEntry[];
  ranges: readonly HifdhRangeRecord[];
  fallbackPage: number;
}

export interface BuiltTestDeck {
  prompts: TestPromptItem[];
  candidatePoolCount: number;
  usedWeakFallback: boolean;
  weakSignalSummary: string;
}

export interface TestExamSummary {
  totalPrompts: number;
  completedCount: number;
  cleanCount: number;
  mistakesCount: number;
  skippedCount: number;
  accuracyPct: number;
  totalConfirmedMistakes: number;
  totalResolvedCorrections: number;
  totalHesitations: number;
  totalHintsUsed: number;
  testedPages: number[];
  missedPrompts: PromptAttemptResult[];
  allResults: PromptAttemptResult[];
  saveResult: SaveSessionResult | null;
}

const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function toArabicIndicNumber(n: number): string {
  return String(Math.max(0, Math.trunc(n))).replace(
    /\d/g,
    (d) => ARABIC_INDIC_DIGITS[Number(d)] ?? d
  );
}

export function getJuzPageRange(juzNumber: number): {
  juz: number;
  fromPage: number;
  toPage: number;
  pages: number[];
} {
  const juz = Math.max(1, Math.min(30, Math.trunc(juzNumber)));
  const pages: number[] = [];
  for (let p = 1; p <= TOTAL_MUSHAF_PAGES; p++) {
    if (getPageMeta(p).juz === juz) {
      pages.push(p);
    }
  }
  return {
    juz,
    fromPage: pages[0] ?? 1,
    toPage: pages[pages.length - 1] ?? 1,
    pages,
  };
}

export function getAyahWordTokens(surah: number, ayah: number): QuizWordToken[] {
  const tokens: QuizWordToken[] = [];
  const startPage = getPageForAyah(surah, ayah);
  for (let p = startPage; p <= Math.min(TOTAL_MUSHAF_PAGES, startPage + 2); p++) {
    const pageData = getMushafPage(p);
    for (const tok of pageData.recitableTokens) {
      if (tok.surah === surah && tok.ayah === ayah) {
        const cleanText = tok.text.replace(/^۞\s*/, '').trim();
        tokens.push({
          id: tok.id,
          surah: tok.surah,
          ayah: tok.ayah,
          word: tok.word,
          wordEnd: tok.wordEnd,
          text: cleanText,
          page: p,
        });
      }
    }
    const lastOnPage = pageData.recitableTokens[pageData.recitableTokens.length - 1];
    if (
      lastOnPage &&
      (lastOnPage.surah > surah || (lastOnPage.surah === surah && lastOnPage.ayah > ayah))
    ) {
      break;
    }
  }
  return tokens;
}

export function formatTestScopeLabel(config: TestQuizConfig): string {
  switch (config.scope) {
    case 'surah': {
      const meta = getSurahMeta(config.surahId);
      return meta ? `Surah ${meta.nameSimple}` : `Surah ${config.surahId}`;
    }
    case 'juz':
      return `Juz ${config.juzNumber}`;
    case 'page-range': {
      const low = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, Math.min(config.fromPage, config.toPage)));
      const high = Math.max(low, Math.min(TOTAL_MUSHAF_PAGES, Math.max(config.fromPage, config.toPage)));
      return low === high ? `Page ${low}` : `Pages ${low}–${high}`;
    }
    case 'weak-spots':
      return 'Weak Spots';
  }
}

interface CandidateCoord {
  surah: number;
  ayah: number;
  weight: number;
}

function dedupeCandidates(raw: CandidateCoord[]): CandidateCoord[] {
  const map = new Map<string, CandidateCoord>();
  for (const item of raw) {
    const meta = getSurahMeta(item.surah);
    if (!meta || item.ayah < 1 || item.ayah >= meta.versesCount) {
      continue;
    }
    const key = `${item.surah}:${item.ayah}`;
    const existing = map.get(key);
    if (!existing || item.weight > existing.weight) {
      map.set(key, item);
    }
  }
  return Array.from(map.values());
}

function collectCandidatesOnPages(
  pages: readonly number[],
  weight = 1,
  maxWeightBonusPerPage = 0
): CandidateCoord[] {
  const list: CandidateCoord[] = [];
  for (const page of pages) {
    if (page < 1 || page > TOTAL_MUSHAF_PAGES) continue;
    const ranges = getPageAyahRanges(getMushafPage(page));
    for (const seg of ranges) {
      const meta = getSurahMeta(seg.surah);
      if (!meta) continue;
      for (let a = seg.fromAyah; a <= seg.toAyah; a++) {
        if (a < meta.versesCount) {
          list.push({
            surah: seg.surah,
            ayah: a,
            weight: weight + maxWeightBonusPerPage,
          });
        }
      }
    }
  }
  return list;
}

function shuffleWithRng<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

function isCandidateValidWithoutOverlap(
  cand: CandidateCoord,
  continuationLength: number,
  coveredAll: ReadonlySet<string>
): boolean {
  const meta = getSurahMeta(cand.surah);
  if (!meta) return false;
  const toAyah = Math.min(meta.versesCount, cand.ayah + Math.max(1, continuationLength));
  for (let a = cand.ayah; a <= toAyah; a++) {
    if (coveredAll.has(`${cand.surah}:${a}`)) {
      return false;
    }
  }
  return true;
}

function recordCandidateSpan(
  cand: CandidateCoord,
  continuationLength: number,
  coveredAll: Set<string>,
  coveredRecited: Set<string>,
  usedPrompts: Set<string>
): void {
  const meta = getSurahMeta(cand.surah);
  const toAyah = meta
    ? Math.min(meta.versesCount, cand.ayah + Math.max(1, continuationLength))
    : cand.ayah + Math.max(1, continuationLength);
  usedPrompts.add(`${cand.surah}:${cand.ayah}`);
  coveredAll.add(`${cand.surah}:${cand.ayah}`);
  for (let a = cand.ayah + 1; a <= toAyah; a++) {
    const k = `${cand.surah}:${a}`;
    coveredAll.add(k);
    coveredRecited.add(k);
  }
}

function countOverlapWithSet(
  cand: CandidateCoord,
  continuationLength: number,
  coveredSet: ReadonlySet<string>
): number {
  const meta = getSurahMeta(cand.surah);
  const toAyah = meta
    ? Math.min(meta.versesCount, cand.ayah + Math.max(1, continuationLength))
    : cand.ayah + Math.max(1, continuationLength);
  let overlap = 0;
  for (let a = cand.ayah; a <= toAyah; a++) {
    if (coveredSet.has(`${cand.surah}:${a}`)) overlap += 1;
  }
  return overlap;
}

function sampleCandidates(
  candidates: readonly CandidateCoord[],
  count: number,
  prioritizeByWeight: boolean,
  continuationLength: number,
  rng: () => number
): CandidateCoord[] {
  if (candidates.length === 0 || count <= 0) return [];

  let ordered: CandidateCoord[];
  if (prioritizeByWeight) {
    // Group into weight bands so top weak spots come first while keeping fresh variety within each tier
    const tierHigh: CandidateCoord[] = [];
    const tierMid: CandidateCoord[] = [];
    const tierLow: CandidateCoord[] = [];
    for (const c of candidates) {
      if (c.weight >= 8) tierHigh.push(c);
      else if (c.weight >= 3) tierMid.push(c);
      else tierLow.push(c);
    }
    ordered = [
      ...shuffleWithRng(tierHigh, rng),
      ...shuffleWithRng(tierMid, rng),
      ...shuffleWithRng(tierLow, rng),
    ];
  } else {
    ordered = shuffleWithRng(candidates, rng);
  }

  const picked: CandidateCoord[] = [];
  const usedPrompts = new Set<string>();
  const coveredAll = new Set<string>();
  const coveredRecited = new Set<string>();

  // Pass 1: Strict zero-overlap across every prompt + recited continuation range
  for (const cand of ordered) {
    if (picked.length >= count) break;
    if (isCandidateValidWithoutOverlap(cand, continuationLength, coveredAll)) {
      picked.push(cand);
      recordCandidateSpan(cand, continuationLength, coveredAll, coveredRecited, usedPrompts);
    }
  }

  // Pass 2 (only if pool cannot fit `count` disjoint blocks): avoid repeating recited ayahs as prompt or recitation
  if (picked.length < count) {
    for (const cand of ordered) {
      if (picked.length >= count) break;
      const key = `${cand.surah}:${cand.ayah}`;
      if (usedPrompts.has(key) || coveredRecited.has(key)) continue;
      const recitedOverlap = (() => {
        const meta = getSurahMeta(cand.surah);
        const toAyah = meta
          ? Math.min(meta.versesCount, cand.ayah + Math.max(1, continuationLength))
          : cand.ayah + Math.max(1, continuationLength);
        for (let a = cand.ayah + 1; a <= toAyah; a++) {
          if (coveredRecited.has(`${cand.surah}:${a}`)) return true;
        }
        return false;
      })();
      if (!recitedOverlap) {
        picked.push(cand);
        recordCandidateSpan(cand, continuationLength, coveredAll, coveredRecited, usedPrompts);
      }
    }
  }

  // Pass 3 (very compact passages like short surahs): pick unused prompts with minimum overlap
  if (picked.length < count) {
    const remaining = ordered
      .filter((c) => !usedPrompts.has(`${c.surah}:${c.ayah}`))
      .sort(
        (a, b) =>
          countOverlapWithSet(a, continuationLength, coveredAll) -
          countOverlapWithSet(b, continuationLength, coveredAll)
      );
    for (const cand of remaining) {
      if (picked.length >= count) break;
      const key = `${cand.surah}:${cand.ayah}`;
      if (usedPrompts.has(key)) continue;
      picked.push(cand);
      recordCandidateSpan(cand, continuationLength, coveredAll, coveredRecited, usedPrompts);
    }
  }

  return picked;
}

export function buildWeakSpotPool(weak: WeakSpotDatabaseSnapshot): {
  candidates: CandidateCoord[];
  usedFallback: boolean;
  summary: string;
} {
  const raw: CandidateCoord[] = [];

  for (const ev of weak.wordEvents) {
    const baseWeight =
      ev.eventType === 'confirmed' || ev.eventType === 'mutashabihat'
        ? 10
        : ev.eventType === 'manual_mark'
          ? 9
          : ev.eventType === 'resolved'
            ? 6
            : 4;
    const weight = baseWeight + Math.min(4, Math.max(0, ev.occurrences - 1));
    raw.push({ surah: ev.surah, ayah: ev.ayah, weight });
  }

  const sortedDue = [...weak.dueCards].sort((a, b) => {
    const dueCmp = a.dueAt.localeCompare(b.dueAt);
    if (dueCmp !== 0) return dueCmp;
    return a.stability - b.stability;
  });
  for (const card of sortedDue.slice(0, 24)) {
    raw.push(...collectCandidatesOnPages([card.pageNumber], 7));
  }

  const fragilePages = weak.heatmaps
    .filter(
      (h) =>
        h.confirmedCount > 0 ||
        h.hesitationCount > 0 ||
        h.manualMarkCount > 0 ||
        h.isDue ||
        (h.sessionsCount > 0 && h.stabilityScore < 85)
    )
    .sort((a, b) => a.stabilityScore - b.stabilityScore)
    .slice(0, 24);
  for (const hp of fragilePages) {
    const bonus = hp.stabilityScore < 60 ? 3 : 1;
    raw.push(...collectCandidatesOnPages([hp.page], 5, bonus));
  }

  const dedupedWeak = dedupeCandidates(raw);
  if (dedupedWeak.length > 0) {
    const dueCount = weak.dueCards.length;
    const flaggedPagesCount = fragilePages.length;
    const parts: string[] = [];
    if (dueCount > 0) parts.push(`${dueCount} FSRS due`);
    if (flaggedPagesCount > 0) parts.push(`${flaggedPagesCount} weak page${flaggedPagesCount === 1 ? '' : 's'}`);
    if (weak.wordEvents.length > 0) parts.push(`${dedupedWeak.length} ayahs`);
    return {
      candidates: dedupedWeak,
      usedFallback: false,
      summary: parts.length > 0 ? parts.join(' · ') : `${dedupedWeak.length} weak ayahs`,
    };
  }

  // Clean fallback when database has zero due/fragile history yet
  const fallbackPages = new Set<number>();
  for (const r of weak.ranges) {
    for (let p = r.startPage; p <= Math.min(r.endPage, r.startPage + 4); p++) {
      fallbackPages.add(p);
    }
  }
  if (fallbackPages.size === 0) {
    fallbackPages.add(Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, weak.fallbackPage)));
  }

  const fallbackCandidates = dedupeCandidates(
    collectCandidatesOnPages(Array.from(fallbackPages), 1)
  );
  return {
    candidates: fallbackCandidates,
    usedFallback: true,
    summary:
      weak.ranges.length > 0
        ? 'No FSRS/heatmap flags yet · using your active Hifdh range'
        : `No FSRS/heatmap flags yet · sampling Page ${weak.fallbackPage}`,
  };
}

export function buildTestPromptDeck(
  config: TestQuizConfig,
  weak: WeakSpotDatabaseSnapshot,
  rng: () => number = Math.random
): BuiltTestDeck {
  let pool: CandidateCoord[] = [];
  let usedWeakFallback = false;
  let weakSignalSummary = '';

  if (config.scope === 'surah') {
    const meta = getSurahMeta(config.surahId);
    if (meta) {
      for (let a = 1; a < meta.versesCount; a++) {
        pool.push({ surah: meta.id, ayah: a, weight: 1 });
      }
      pool = dedupeCandidates(pool);
    }
  } else if (config.scope === 'juz') {
    const juzInfo = getJuzPageRange(config.juzNumber);
    pool = dedupeCandidates(collectCandidatesOnPages(juzInfo.pages, 1));
  } else if (config.scope === 'page-range') {
    const low = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, Math.min(config.fromPage, config.toPage)));
    const high = Math.max(low, Math.min(TOTAL_MUSHAF_PAGES, Math.max(config.fromPage, config.toPage)));
    const pages: number[] = [];
    for (let p = low; p <= high; p++) pages.push(p);
    pool = dedupeCandidates(collectCandidatesOnPages(pages, 1));
  } else {
    const weakPool = buildWeakSpotPool(weak);
    pool = weakPool.candidates;
    usedWeakFallback = weakPool.usedFallback;
    weakSignalSummary = weakPool.summary;
  }

  const sampled = sampleCandidates(
    pool,
    config.questionCount,
    config.scope === 'weak-spots',
    config.continuationLength,
    rng
  );

  const prompts: TestPromptItem[] = [];
  for (const cand of sampled) {
    const meta = getSurahMeta(cand.surah);
    if (!meta || cand.ayah >= meta.versesCount) continue;

    const promptTokens = getAyahWordTokens(cand.surah, cand.ayah);
    const promptPage = promptTokens[0]?.page ?? getPageForAyah(cand.surah, cand.ayah);
    const promptArabic = promptTokens.map((t) => t.text).join(' ');

    const fromAyah = cand.ayah + 1;
    const toAyah = Math.min(meta.versesCount, cand.ayah + config.continuationLength);
    const continuationAyahs: QuizAyahTokens[] = [];
    let totalContinuationWords = 0;

    for (let a = fromAyah; a <= toAyah; a++) {
      const tokens = getAyahWordTokens(cand.surah, a);
      totalContinuationWords += tokens.length;
      continuationAyahs.push({
        surah: cand.surah,
        ayah: a,
        page: tokens[0]?.page ?? getPageForAyah(cand.surah, a),
        tokens,
      });
    }

    const startPage = getPageForAyah(cand.surah, fromAyah);
    const endPage = getPageForAyah(cand.surah, toAyah);

    prompts.push({
      index: prompts.length,
      promptRef: {
        surah: cand.surah,
        ayah: cand.ayah,
        page: promptPage,
        surahName: meta.nameSimple,
        surahNameArabic: meta.nameArabic,
        arabicText: promptArabic,
        wordCount: promptTokens.length,
      },
      continuationRange: {
        surah: cand.surah,
        fromAyah,
        toAyah,
        startPage,
        endPage,
      },
      continuationAyahs,
      totalContinuationWords,
    });
  }

  return {
    prompts,
    candidatePoolCount: pool.length,
    usedWeakFallback,
    weakSignalSummary,
  };
}

export function createInitialPromptAttempts(
  prompts: readonly TestPromptItem[]
): PromptAttemptResult[] {
  return prompts.map((p, idx) => ({
    promptIndex: p.index,
    promptRef: p.promptRef,
    continuationRange: p.continuationRange,
    status: idx === 0 ? 'active' : 'pending',
    promptTextPeeked: false,
    revealedWordIds: {},
    hintedWordIds: {},
    confirmedWordIds: {},
    resolvedWordIds: {},
    hesitationWordIds: {},
    confirmedCount: 0,
    resolvedCount: 0,
    hesitationCount: 0,
    hintsCount: 0,
    wordsCompletedCount: 0,
    totalContinuationWords: p.totalContinuationWords,
    farthestLockedWord: null,
  }));
}

export function applyLockedWordToAttempt(
  prompt: TestPromptItem,
  attempt: PromptAttemptResult,
  locked: WordRef,
  options?: { strictBefore?: boolean; contiguousOnly?: boolean }
): PromptAttemptResult {
  if (locked.surah !== prompt.continuationRange.surah) {
    return attempt;
  }

  const strictBefore = options?.strictBefore === true;
  const contiguousOnly = options?.contiguousOnly === true || strictBefore;
  const flatTokens: QuizWordToken[] = [];
  for (const ayahBlock of prompt.continuationAyahs) {
    for (const tok of ayahBlock.tokens) {
      flatTokens.push(tok);
    }
  }

  const findTokIndex = (ref: WordRef): number =>
    flatTokens.findIndex(
      (tok) =>
        tok.ayah === ref.ayah &&
        ref.word >= tok.word &&
        ref.word <= (tok.wordEnd ?? tok.word)
    );

  const lockedIdx = findTokIndex(locked);
  const prevFar = attempt.farthestLockedWord;
  const prevIdx = prevFar ? findTokIndex(prevFar) : -1;

  if (contiguousOnly) {
    if (lockedIdx === -1) {
      return attempt;
    }
    const isContiguous =
      prevIdx === -1 ? lockedIdx <= 3 : lockedIdx <= prevIdx || lockedIdx - prevIdx <= 2;
    if (!isContiguous) {
      return attempt;
    }
  }

  let changed = false;
  const nextRevealed: Record<string, true> = { ...attempt.revealedWordIds };
  for (let idx = 0; idx < flatTokens.length; idx++) {
    const tok = flatTokens[idx]!;
    const shouldReveal = strictBefore
      ? idx < lockedIdx
      : tok.ayah < locked.ayah ||
        (tok.ayah === locked.ayah && tok.word <= locked.word);
    if (shouldReveal && !nextRevealed[tok.id]) {
      nextRevealed[tok.id] = true;
      changed = true;
    }
  }

  const isFarther =
    !prevFar ||
    locked.ayah > prevFar.ayah ||
    (locked.ayah === prevFar.ayah && locked.word > prevFar.word);

  if (!changed && !isFarther) {
    return attempt;
  }

  let completedCount = 0;
  for (const tok of flatTokens) {
    if (nextRevealed[tok.id]) {
      completedCount += 1;
    }
  }

  return {
    ...attempt,
    revealedWordIds: nextRevealed,
    wordsCompletedCount: completedCount,
    farthestLockedWord: isFarther ? locked : prevFar,
  };
}

export function getNextHintToken(
  prompt: TestPromptItem,
  attempt: PromptAttemptResult,
  blockedWords?: readonly WordRef[] | null
): QuizWordToken | null {
  if (blockedWords && blockedWords.length > 0) {
    for (const ayahBlock of prompt.continuationAyahs) {
      for (const tok of ayahBlock.tokens) {
        if (
          !attempt.revealedWordIds[tok.id] &&
          !attempt.hintedWordIds[tok.id] &&
          blockedWords.some((bw) =>
            matchesWordRef(
              {
                ...tok,
                glyphs: '',
                advance: 0,
                pageWordIndex: 0,
              },
              bw
            )
          )
        ) {
          return tok;
        }
      }
    }
  }

  for (const ayahBlock of prompt.continuationAyahs) {
    for (const tok of ayahBlock.tokens) {
      if (!attempt.revealedWordIds[tok.id] && !attempt.hintedWordIds[tok.id]) {
        return tok;
      }
    }
  }
  return null;
}

export function applyHintTokenToAttempt(
  attempt: PromptAttemptResult,
  token: QuizWordToken
): PromptAttemptResult {
  if (attempt.hintedWordIds[token.id]) {
    return attempt;
  }
  const nextHinted: Record<string, true> = { ...attempt.hintedWordIds, [token.id]: true };
  const nextRevealed: Record<string, true> = { ...attempt.revealedWordIds, [token.id]: true };
  return {
    ...attempt,
    hintedWordIds: nextHinted,
    revealedWordIds: nextRevealed,
    hintsCount: attempt.hintsCount + 1,
    wordsCompletedCount: attempt.revealedWordIds[token.id]
      ? attempt.wordsCompletedCount
      : attempt.wordsCompletedCount + 1,
  };
}

export function isPromptContinuationCompleted(options: {
  prompt: TestPromptItem;
  word: WordRef;
  errorGateActive: boolean;
}) {
  const { prompt, word, errorGateActive } = options;
  return isUserTurnFinalWordLocked({
    turn: {
      index: prompt.index,
      speaker: 'user',
      surah: prompt.continuationRange.surah,
      fromAyah: prompt.continuationRange.fromAyah,
      toAyah: prompt.continuationRange.toAyah,
      startPage: prompt.continuationRange.startPage,
      endPage: prompt.continuationRange.endPage,
      ayahCount: prompt.continuationRange.toAyah - prompt.continuationRange.fromAyah + 1,
      label: `${prompt.continuationRange.surah}:${prompt.continuationRange.fromAyah}–${prompt.continuationRange.toAyah}`,
    },
    word,
    errorGateActive,
  });
}

export function finalizePromptAttempt(
  attempt: PromptAttemptResult,
  reason: 'completed' | 'next'
): PromptAttemptResult {
  const reachedAllWords =
    attempt.totalContinuationWords > 0 &&
    attempt.wordsCompletedCount >= attempt.totalContinuationWords;

  let status: PromptOutcomeStatus;
  if (reason === 'completed' || reachedAllWords) {
    status = attempt.confirmedCount > 0 ? 'mistakes' : 'clean';
  } else if (attempt.confirmedCount > 0) {
    status = 'mistakes';
  } else if (attempt.wordsCompletedCount === 0 && attempt.hintsCount === 0) {
    status = 'skipped';
  } else if (attempt.wordsCompletedCount >= Math.max(1, Math.floor(attempt.totalContinuationWords * 0.75))) {
    status = 'clean';
  } else {
    status = 'skipped';
  }

  return {
    ...attempt,
    status,
  };
}

export interface TestQuestionSpan {
  surah: number;
  fromAyah: number;
  toAyah: number;
}

export function getQuestionPageNumbers(prompt: TestPromptItem): number[] {
  const start = Math.min(prompt.promptRef.page, prompt.continuationRange.startPage);
  const end = Math.max(prompt.promptRef.page, prompt.continuationRange.endPage);
  const pages: number[] = [];
  for (let p = start; p <= end; p++) {
    if (p >= 1 && p <= TOTAL_MUSHAF_PAGES) {
      pages.push(p);
    }
  }
  return pages.length > 0 ? pages : [prompt.promptRef.page];
}

function computeReferenceWidestLineEm(lines: readonly MushafLine[]): number {
  let widest = 1;
  for (const line of lines) {
    if (line.type !== 'text' || line.tokens.length === 0) continue;
    const width =
      line.tokens.reduce((sum, token) => sum + token.advance / 1000, 0) +
      (line.tokens.length - 1) * 0.14;
    if (width > widest) widest = width;
  }
  return widest;
}

/**
 * Crops a Mushaf page to ONLY the lines and tokens inside the active test question
 * (`fromAyah` where the question starts through `toAyah` where the answer ends),
 * hiding every unrelated ayah before and after.
 */
export function buildCroppedQuestionPageData(
  pageData: MushafPageData,
  span: TestQuestionSpan
): MushafPageData | null {
  const isIncluded = (tok: MushafWordToken) =>
    tok.surah === span.surah && tok.ayah >= span.fromAyah && tok.ayah <= span.toAyah;

  let firstRow = -1;
  let lastRow = -1;
  for (let r = 0; r < pageData.lines.length; r++) {
    const line = pageData.lines[r]!;
    if (line.type === 'text' && line.tokens.some(isIncluded)) {
      if (firstRow === -1) firstRow = r;
      lastRow = r;
    }
  }

  if (firstRow === -1 || lastRow === -1) {
    return null;
  }

  // Keep surah-header / basmala only when the question begins at ayah 1 of that surah.
  let startSlice = firstRow;
  if (span.fromAyah === 1) {
    let probe = firstRow - 1;
    while (probe >= 0 && firstRow - probe <= 2) {
      const candidate = pageData.lines[probe]!;
      if (candidate.type === 'basmala') {
        startSlice = probe;
        probe -= 1;
      } else if (candidate.type === 'surah-header' && candidate.surah === span.surah) {
        startSlice = probe;
        break;
      } else {
        break;
      }
    }
  }

  const croppedLines: MushafLine[] = [];
  const recitableTokens: MushafWordToken[] = [];
  const ayahKeysSet = new Set<string>();
  const ayahKeys: string[] = [];
  const ayahWordBounds: { ayahKey: string; startWordIdx: number; endWordIdx: number }[] = [];
  const boundsByKey = new Map<string, { ayahKey: string; startWordIdx: number; endWordIdx: number }>();

  let pageWordIndex = 0;
  for (let r = startSlice; r <= lastRow; r++) {
    const srcLine = pageData.lines[r]!;
    const lineNumber = croppedLines.length + 1;
    if (srcLine.type !== 'text') {
      croppedLines.push({ ...srcLine, lineNumber });
      continue;
    }

    const keptTokens: MushafWordToken[] = [];
    for (const tok of srcLine.tokens) {
      if (!isIncluded(tok)) continue;
      if (tok.isMarkerOnly) {
        keptTokens.push({ ...tok, pageWordIndex });
      } else {
        const nextTok: MushafWordToken = { ...tok, pageWordIndex };
        const recIdx = recitableTokens.length;
        recitableTokens.push(nextTok);
        keptTokens.push(nextTok);

        const key = ayahCoordKey(nextTok.surah, nextTok.ayah);
        if (!ayahKeysSet.has(key)) {
          ayahKeysSet.add(key);
          ayahKeys.push(key);
        }
        const existingBound = boundsByKey.get(key);
        if (existingBound) {
          existingBound.endWordIdx = recIdx;
        } else {
          const bound = { ayahKey: key, startWordIdx: recIdx, endWordIdx: recIdx };
          boundsByKey.set(key, bound);
          ayahWordBounds.push(bound);
        }
        pageWordIndex += 1;
      }
    }

    if (keptTokens.length > 0) {
      croppedLines.push({
        type: 'text',
        lineNumber,
        centered: srcLine.centered,
        tokens: keptTokens,
      });
    }
  }

  if (croppedLines.length === 0) {
    return null;
  }

  return {
    page: pageData.page,
    juz: pageData.juz,
    hizb: pageData.hizb,
    surahs: [span.surah],
    lines: croppedLines,
    recitableTokens,
    ayahKeys,
    ayahWordBounds,
    primaryPassage: {
      surah: span.surah,
      fromAyah: span.fromAyah,
      toAyah: span.toAyah,
    },
    referenceWidestLineEm: computeReferenceWidestLineEm(pageData.lines),
  };
}

/**
 * Merges every line of an active test question (`promptRef` through `continuationRange.toAyah`)
 * into ONE continuous straight passage without page breaks or page footers, preserving each
 * token's authentic QUL page font (`fontPage`).
 */
export function buildContinuousQuestionPageData(
  prompt: TestPromptItem
): MushafPageData | null {
  const pages = getQuestionPageNumbers(prompt);
  const span: TestQuestionSpan = {
    surah: prompt.promptRef.surah,
    fromAyah: prompt.promptRef.ayah,
    toAyah: prompt.continuationRange.toAyah,
  };

  const mergedLines: MushafLine[] = [];
  const recitableTokens: MushafWordToken[] = [];
  const ayahKeysSet = new Set<string>();
  const ayahKeys: string[] = [];
  const ayahWordBounds: { ayahKey: string; startWordIdx: number; endWordIdx: number }[] = [];
  const boundsByKey = new Map<string, { ayahKey: string; startWordIdx: number; endWordIdx: number }>();

  let maxRefWidest = 1;
  let pageWordIndex = 0;

  for (const p of pages) {
    const fullPage = getMushafPage(p);
    const cropped = buildCroppedQuestionPageData(fullPage, span);
    if (!cropped) continue;
    if ((cropped.referenceWidestLineEm ?? 1) > maxRefWidest) {
      maxRefWidest = cropped.referenceWidestLineEm!;
    }

    for (const line of cropped.lines) {
      const lineNumber = mergedLines.length + 1;
      if (line.type !== 'text') {
        mergedLines.push({ ...line, lineNumber });
        continue;
      }

      const nextTokens: MushafWordToken[] = [];
      for (const tok of line.tokens) {
        if (tok.isMarkerOnly) {
          nextTokens.push({ ...tok, fontPage: p, pageWordIndex });
        } else {
          const nextTok: MushafWordToken = { ...tok, fontPage: p, pageWordIndex };
          const recIdx = recitableTokens.length;
          recitableTokens.push(nextTok);
          nextTokens.push(nextTok);

          const key = ayahCoordKey(nextTok.surah, nextTok.ayah);
          if (!ayahKeysSet.has(key)) {
            ayahKeysSet.add(key);
            ayahKeys.push(key);
          }
          const existingBound = boundsByKey.get(key);
          if (existingBound) {
            existingBound.endWordIdx = recIdx;
          } else {
            const bound = { ayahKey: key, startWordIdx: recIdx, endWordIdx: recIdx };
            boundsByKey.set(key, bound);
            ayahWordBounds.push(bound);
          }
          pageWordIndex += 1;
        }
      }

      if (nextTokens.length > 0) {
        mergedLines.push({
          type: 'text',
          lineNumber,
          centered: line.centered,
          tokens: nextTokens,
        });
      }
    }
  }

  if (mergedLines.length === 0) {
    return null;
  }

  const baseMeta = getPageMeta(pages[0] ?? prompt.promptRef.page);
  return {
    page: pages[0] ?? prompt.promptRef.page,
    juz: baseMeta.juz,
    hizb: baseMeta.hizb,
    surahs: [span.surah],
    lines: mergedLines,
    recitableTokens,
    ayahKeys,
    ayahWordBounds,
    primaryPassage: {
      surah: span.surah,
      fromAyah: span.fromAyah,
      toAyah: span.toAyah,
    },
    referenceWidestLineEm: maxRefWidest,
  };
}

/**
 * Reflows a continuous test passage so ayahs pack sequentially from the top-right edge,
 * filling each full line edge-to-edge while centering short/underfilled lines cleanly.
 */
export function reflowContinuousQuestionPageForWidth(
  pageData: MushafPageData,
  viewportWidth: number
): MushafPageData {
  if (viewportWidth <= 0) return pageData;
  const { lineWidth, fontSize, maxLineEm } = computeTestFlowMetrics(viewportWidth);
  const gapEm = MIN_WORD_GAP_EM;

  const headerLines = pageData.lines.filter((l) => l.type !== 'text');
  const allTokens = pageData.lines.flatMap((l) => (l.type === 'text' ? l.tokens : []));
  if (allTokens.length === 0) return pageData;

  const headerLineCount = headerLines.length;
  const nextLines: MushafLine[] = headerLines.map((hl, idx) => ({
    ...hl,
    lineNumber: idx + 1,
  }));

  const rawTextLines: MushafWordToken[][] = [];
  let curTokens: MushafWordToken[] = [];
  let curEm = 0;

  // Wrap each word and ayah-end medallion independently (matching classic Madani Mushaf flow)
  // so a trailing marker that overflows never pulls the preceding word down and leaves a gap.
  for (const tok of allTokens) {
    const tokEm = tok.advance / 1000;
    const extraGap = curTokens.length > 0 ? gapEm : 0;
    if (curTokens.length > 0 && curEm + extraGap + tokEm > maxLineEm) {
      rawTextLines.push(curTokens);
      curTokens = [tok];
      curEm = tokEm;
    } else {
      curTokens.push(tok);
      curEm += extraGap + tokEm;
    }
  }

  if (curTokens.length > 0) {
    rawTextLines.push(curTokens);
  }

  rawTextLines.forEach((tokens, idx) => {
    const isLastText = idx === rawTextLines.length - 1;
    const inkEm = tokens.reduce((sum, tok) => sum + tok.advance / 1000, 0);
    const gaps = tokens.length - 1;
    const minOccupiedEm = inkEm + Math.max(0, gaps) * gapEm;
    const justifiedGapEm =
      gaps > 0 ? (lineWidth - 2 - inkEm * fontSize) / (gaps * Math.max(1, fontSize)) : Infinity;
    const centered =
      tokens.length <= 1 ||
      justifiedGapEm > MAX_JUSTIFIED_GAP_EM ||
      (isLastText && minOccupiedEm < maxLineEm * 0.88);

    nextLines.push({
      type: 'text',
      lineNumber: headerLineCount + idx + 1,
      centered,
      tokens,
    });
  });

  return {
    ...pageData,
    lines: nextLines,
    referenceWidestLineEm: undefined,
  };
}

export function isCoordVisibleBeforePrompt(
  surah: number,
  ayah: number,
  promptRef: Pick<TestPromptItem['promptRef'], 'surah' | 'ayah'>,
  includePromptAyah: boolean
): boolean {
  if (surah < promptRef.surah) return true;
  if (surah > promptRef.surah) return false;
  return includePromptAyah ? ayah <= promptRef.ayah : ayah < promptRef.ayah;
}

export function summarizeTestExam(
  prompts: readonly TestPromptItem[],
  attempts: readonly PromptAttemptResult[],
  saveResult: SaveSessionResult | null
): TestExamSummary {
  const finished = attempts.filter((a) => a.status !== 'pending');
  let cleanCount = 0;
  let mistakesCount = 0;
  let skippedCount = 0;
  let totalConfirmedMistakes = 0;
  let totalResolvedCorrections = 0;
  let totalHesitations = 0;
  let totalHintsUsed = 0;
  const pageSet = new Set<number>();

  for (const res of finished) {
    const normalized =
      res.status === 'active' ? finalizePromptAttempt(res, 'next') : res;
    if (normalized.status === 'clean') cleanCount += 1;
    else if (normalized.status === 'mistakes') mistakesCount += 1;
    else if (normalized.status === 'skipped') skippedCount += 1;

    totalConfirmedMistakes += normalized.confirmedCount;
    totalResolvedCorrections += normalized.resolvedCount;
    totalHesitations += normalized.hesitationCount;
    totalHintsUsed += normalized.hintsCount;

    pageSet.add(normalized.promptRef.page);
    for (
      let p = normalized.continuationRange.startPage;
      p <= normalized.continuationRange.endPage;
      p++
    ) {
      pageSet.add(p);
    }
  }

  const normalizedAll = finished.map((a) =>
    a.status === 'active' ? finalizePromptAttempt(a, 'next') : a
  );
  const completedCount = normalizedAll.length;
  const accuracyPct =
    completedCount > 0 ? Math.round((cleanCount / completedCount) * 100) : 0;

  const missedPrompts = normalizedAll.filter(
    (a) =>
      a.status === 'mistakes' ||
      a.status === 'skipped' ||
      a.hesitationCount > 0 ||
      a.hintsCount > 0
  );

  return {
    totalPrompts: prompts.length,
    completedCount,
    cleanCount,
    mistakesCount,
    skippedCount,
    accuracyPct,
    totalConfirmedMistakes,
    totalResolvedCorrections,
    totalHesitations,
    totalHintsUsed,
    testedPages: Array.from(pageSet).sort((a, b) => a - b),
    missedPrompts,
    allResults: normalizedAll,
    saveResult,
  };
}
