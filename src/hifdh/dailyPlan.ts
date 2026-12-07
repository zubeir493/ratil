import { State } from 'ts-fsrs';
import { getJuzStarts, getPageMeta, TOTAL_MUSHAF_PAGES } from '@/data/mushafRepository';
import { pageCardKey, type FSRSCardRecord } from '@/hifdh/fsrsScheduler';

export type JourneyLevel = 'starting' | 'partial' | 'hafiz';
export type DailyNewGoalPages = number;
export type JuzSelectionMode = 'from-end' | 'from-start' | 'range';

export const ALL_JUZ_LIST: readonly number[] = Array.from({ length: 30 }, (_, idx) => idx + 1);
export const DEFAULT_DAILY_NEW_GOAL_PAGES: DailyNewGoalPages = 1;
export const DEFAULT_DAILY_REVISION_GOAL_PAGES = 5;

export interface UserProfileRecord {
  journeyLevel: JourneyLevel;
  memorizedJuz: number[];
  dailyNewGoalPages: DailyNewGoalPages;
  dailyRevisionGoalPages: number;
  onboardingCompleted: boolean;
  onboardingSkipped: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SaveOnboardingProfileInput {
  journeyLevel: JourneyLevel;
  memorizedJuz: number[];
  dailyNewGoalPages: DailyNewGoalPages;
  dailyRevisionGoalPages: number;
  skipped?: boolean;
  now?: Date;
}

export interface TodayPlanSummary {
  hasCompletedOnboarding: boolean;
  journeyLevel: JourneyLevel;
  memorizedJuzCount: number;
  memorizedPagesCount: number;
  dailyNewGoalPages: DailyNewGoalPages;
  dailyRevisionGoalPages: number;
  newCompletedToday: number;
  revisionCompletedToday: number;
  dueRevisionCount: number;
  nextNewPage: number | null;
  nextRevisionPage: number | null;
}

const DAY_MS = 86_400_000;

export function normalizeJourneyLevel(raw: string | null | undefined): JourneyLevel {
  if (raw === 'hafiz' || raw === 'partial' || raw === 'starting') return raw;
  return 'starting';
}

export function normalizeMemorizedJuz(
  journeyLevel: JourneyLevel,
  rawJuz: readonly number[]
): number[] {
  if (journeyLevel === 'hafiz') return [...ALL_JUZ_LIST];
  if (journeyLevel === 'starting') return [];
  const unique = new Set<number>();
  for (const val of rawJuz) {
    if (typeof val !== 'number' || !Number.isFinite(val)) continue;
    const j = Math.trunc(val);
    if (j >= 1 && j <= 30) unique.add(j);
  }
  return Array.from(unique).sort((a, b) => a - b);
}

export function normalizeDailyNewGoalPages(
  journeyLevel: JourneyLevel,
  rawGoal: number
): DailyNewGoalPages {
  if (journeyLevel === 'hafiz') return 0;
  if (!Number.isFinite(rawGoal)) return DEFAULT_DAILY_NEW_GOAL_PAGES;
  if (rawGoal <= 0) return 0;
  if (rawGoal < 0.75) return 0.5;
  return Math.max(1, Math.min(40, Math.round(rawGoal)));
}

export function estimateKhatmaDays(
  remainingPages: number,
  dailyNewGoalPages: number
): number | null {
  if (dailyNewGoalPages <= 0 || remainingPages <= 0) return null;
  return Math.max(1, Math.ceil(remainingPages / dailyNewGoalPages));
}

export function normalizeDailyRevisionGoalPages(rawPages: number): number {
  if (!Number.isFinite(rawPages)) return DEFAULT_DAILY_REVISION_GOAL_PAGES;
  return Math.max(1, Math.min(100, Math.trunc(rawPages)));
}

/** Resolves all sorted Mushaf page numbers (1..604) belonging to the given Juz numbers. */
export function buildMemorizedPagesFromJuz(juzNumbers: readonly number[]): number[] {
  const juzSet = new Set<number>();
  for (const j of juzNumbers) {
    if (Number.isInteger(j) && j >= 1 && j <= 30) juzSet.add(j);
  }
  if (juzSet.size === 0) return [];
  if (juzSet.size === 30) {
    return Array.from({ length: TOTAL_MUSHAF_PAGES }, (_, idx) => idx + 1);
  }
  const pages: number[] = [];
  for (let p = 1; p <= TOTAL_MUSHAF_PAGES; p++) {
    if (juzSet.has(getPageMeta(p).juz)) {
      pages.push(p);
    }
  }
  return pages;
}

/**
 * Finds the next unmemorized page (1..604) for Daily New Memorization, preferring pages
 * not yet recited today and falling back to the lowest unmemorized page.
 */
export function findNextNewMemorizationPage(
  memorizedPages: ReadonlySet<number>,
  completedTodayPages?: ReadonlySet<number>
): number | null {
  if (memorizedPages.size >= TOTAL_MUSHAF_PAGES) return null;
  let firstUnmemorized: number | null = null;
  for (let p = 1; p <= TOTAL_MUSHAF_PAGES; p++) {
    if (memorizedPages.has(p)) continue;
    if (firstUnmemorized === null) firstUnmemorized = p;
    if (!completedTodayPages?.has(p)) {
      return p;
    }
  }
  return firstUnmemorized;
}

/**
 * Computes initial FSRS revision cards to seed from the user's memorized Juz selection
 * and daily revision target.
 *
 * Existing cards that already have real user review history (`lastGrade !== null`) are
 * always preserved untouched; unreviewed seeded cards are staggered in daily batches
 * matching `dailyRevisionGoalPages` starting from Day 0 so "Today's Plan" works right away.
 */
export function buildSeededFsrsCardsPlan(params: {
  memorizedPages: readonly number[];
  dailyRevisionGoalPages: number;
  existingCards: ReadonlyMap<number, FSRSCardRecord>;
  now?: Date;
}): {
  cardsToUpsert: FSRSCardRecord[];
  pageNumbersToDeleteSeeded: number[];
} {
  const now = params.now ?? new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const lastReviewIso = new Date(nowMs - 14 * DAY_MS).toISOString();
  const batchSize = normalizeDailyRevisionGoalPages(params.dailyRevisionGoalPages);
  const memorizedSet = new Set(params.memorizedPages);

  const pageNumbersToDeleteSeeded: number[] = [];
  let reviewedDueTodayCount = 0;

  for (const [page, card] of params.existingCards.entries()) {
    const isSeededOnly = card.lastGrade === null;
    if (isSeededOnly && !memorizedSet.has(page)) {
      pageNumbersToDeleteSeeded.push(page);
      continue;
    }
    if (!isSeededOnly && memorizedSet.has(page)) {
      if (new Date(card.dueAt).getTime() <= nowMs) {
        reviewedDueTodayCount += 1;
      }
    }
  }

  const unreviewedPages: number[] = [];
  for (const page of params.memorizedPages) {
    const existing = params.existingCards.get(page);
    if (existing && existing.lastGrade !== null) continue;
    unreviewedPages.push(page);
  }

  const dayZeroQuota = Math.max(0, batchSize - reviewedDueTodayCount);
  const cardsToUpsert: FSRSCardRecord[] = [];

  for (let i = 0; i < unreviewedPages.length; i++) {
    const page = unreviewedPages[i]!;
    let dayOffset = 0;
    if (dayZeroQuota === 0) {
      dayOffset = 1 + Math.floor(i / batchSize);
    } else if (i >= dayZeroQuota) {
      dayOffset = 1 + Math.floor((i - dayZeroQuota) / batchSize);
    }

    const dueIso = dayOffset === 0 ? nowIso : new Date(nowMs + dayOffset * DAY_MS).toISOString();
    const surah = getPageMeta(page).surahs[0] ?? null;

    cardsToUpsert.push({
      cardKey: pageCardKey(page),
      pageNumber: page,
      surah,
      state: State.Review,
      stability: 14,
      difficulty: 5,
      elapsedDays: 14,
      scheduledDays: 14,
      learningSteps: 0,
      reps: 1,
      lapses: 0,
      dueAt: dueIso,
      lastReviewAt: lastReviewIso,
      lastGrade: null,
    });
  }

  return {
    cardsToUpsert,
    pageNumbersToDeleteSeeded,
  };
}

/** Converts a high-level Juz selection mode (from-end, from-start, or custom span) into sorted 1..30 Juz IDs. */
export function computeJuzListFromMode(
  mode: JuzSelectionMode,
  count: number,
  rangeFrom = 1,
  rangeTo = 1
): number[] {
  const safeCount = Math.max(1, Math.min(30, Math.trunc(count || 1)));
  if (mode === 'from-end') {
    const start = 31 - safeCount;
    return Array.from({ length: safeCount }, (_, idx) => start + idx);
  }
  if (mode === 'from-start') {
    return Array.from({ length: safeCount }, (_, idx) => 1 + idx);
  }
  const a = Math.max(1, Math.min(30, Math.trunc(rangeFrom || 1)));
  const b = Math.max(1, Math.min(30, Math.trunc(rangeTo || a)));
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  return Array.from({ length: high - low + 1 }, (_, idx) => low + idx);
}

/** Infers the intuitive Juz input mode when restoring an existing memorized Juz list. */
export function inferJuzModeFromList(juzList: readonly number[]): {
  mode: JuzSelectionMode;
  count: number;
  rangeFrom: number;
  rangeTo: number;
} {
  const normalized = normalizeMemorizedJuz('partial', juzList);
  if (normalized.length === 0) {
    return { mode: 'from-end', count: 1, rangeFrom: 30, rangeTo: 30 };
  }
  const first = normalized[0]!;
  const last = normalized[normalized.length - 1]!;
  const contiguous = normalized.length === last - first + 1;
  if (contiguous && last === 30) {
    return { mode: 'from-end', count: normalized.length, rangeFrom: first, rangeTo: 30 };
  }
  if (contiguous && first === 1) {
    return { mode: 'from-start', count: normalized.length, rangeFrom: 1, rangeTo: last };
  }
  return { mode: 'range', count: normalized.length, rangeFrom: first, rangeTo: last };
}

export interface JuzSpanSummary {
  juzCount: number;
  startJuz: number;
  endJuz: number;
  firstSurahId: number;
  lastSurahId: number;
  pageCount: number;
}

/** Computes exact Surah boundary and page-count metadata for any memorized Juz selection. */
export function getJuzSpanSummary(juzNumbers: readonly number[]): JuzSpanSummary | null {
  const normalized = normalizeMemorizedJuz('partial', juzNumbers);
  if (normalized.length === 0) return null;
  const pages = buildMemorizedPagesFromJuz(normalized);
  if (pages.length === 0) return null;

  const startJuz = normalized[0]!;
  const endJuz = normalized[normalized.length - 1]!;
  const firstPage = pages[0]!;
  const lastPage = pages[pages.length - 1]!;

  const juzStarts = getJuzStarts();
  const startMeta = juzStarts.find((item) => item.juz === startJuz);
  const firstSurahId = startMeta?.surah ?? getPageMeta(firstPage).surahs[0] ?? 1;
  const lastPageSurahs = getPageMeta(lastPage).surahs;
  const lastSurahId = lastPageSurahs[lastPageSurahs.length - 1] ?? firstSurahId;

  return {
    juzCount: normalized.length,
    startJuz,
    endJuz,
    firstSurahId,
    lastSurahId,
    pageCount: pages.length,
  };
}
