import {
  createEmptyCard,
  fsrs,
  Rating,
  State,
  type Card,
  type Grade,
} from 'ts-fsrs';

export type HifdhTier = 'sabaq' | 'sabqi' | 'manzil';
export type FSRSGradeName = 'Again' | 'Hard' | 'Good' | 'Easy';
export type StabilityTier = 'mastered' | 'review' | 'fragile' | 'unseen';

export interface SessionTelemetryInput {
  confirmedCount: number;
  resolvedCount: number;
  hesitationCount: number;
  skippedPassageCount: number;
  uncertainCount?: number;
}

export interface GradedSessionOutcome {
  rating: Grade;
  label: FSRSGradeName;
  reason: string;
}

export interface FSRSCardRecord {
  cardKey: string;
  pageNumber: number;
  surah: number | null;
  state: number;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  learningSteps: number;
  reps: number;
  lapses: number;
  dueAt: string;
  lastReviewAt: string | null;
  lastGrade: FSRSGradeName | null;
}

export interface PageStabilityMetrics {
  confirmedCount: number;
  resolvedCount: number;
  hesitationCount: number;
  mutashabihatCount?: number;
  manualMarkCount?: number;
}

const scheduler = fsrs({
  enable_fuzz: false,
  enable_short_term: true,
});

export function pageCardKey(pageNumber: number): string {
  return `page:${pageNumber}`;
}

export function gradeLabelFromRating(rating: Grade): FSRSGradeName {
  switch (rating) {
    case Rating.Again:
      return 'Again';
    case Rating.Hard:
      return 'Hard';
    case Rating.Easy:
      return 'Easy';
    case Rating.Good:
    default:
      return 'Good';
  }
}

/**
 * Auto-grades a completed page/passage from deterministic session telemetry per spec:
 * - Easy: 0 confirmed errors, 0 self-corrections, <=1 hesitation
 * - Good: 0 confirmed errors, <=2 self-corrections/hesitations
 * - Hard: 1-2 confirmed errors or frequent hesitations/self-corrections (>2)
 * - Again: >=3 confirmed errors or any skipped_passage
 * Never penalizes on `uncertain` events.
 */
export function gradeFromSessionTelemetry(
  telemetry: SessionTelemetryInput
): GradedSessionOutcome {
  const confirmed = Math.max(0, telemetry.confirmedCount);
  const resolved = Math.max(0, telemetry.resolvedCount);
  const hesitations = Math.max(0, telemetry.hesitationCount);
  const skipped = Math.max(0, telemetry.skippedPassageCount);

  if (confirmed >= 3 || skipped > 0) {
    return {
      rating: Rating.Again,
      label: 'Again',
      reason:
        skipped > 0
          ? `${skipped} skipped passage${skipped === 1 ? '' : 's'} detected`
          : `${confirmed} confirmed errors`,
    };
  }

  if (confirmed >= 1) {
    return {
      rating: Rating.Hard,
      label: 'Hard',
      reason: `${confirmed} confirmed error${confirmed === 1 ? '' : 's'}`,
    };
  }

  if (resolved === 0 && hesitations <= 1) {
    return {
      rating: Rating.Easy,
      label: 'Easy',
      reason: hesitations === 0 ? 'Clean recitation' : 'Clean with 1 minor pause',
    };
  }

  if (resolved + hesitations <= 2) {
    return {
      rating: Rating.Good,
      label: 'Good',
      reason: `${resolved} self-correction${resolved === 1 ? '' : 's'}, ${hesitations} pause${hesitations === 1 ? '' : 's'}`,
    };
  }

  return {
    rating: Rating.Hard,
    label: 'Hard',
    reason: `${resolved + hesitations} combined self-corrections & hesitations`,
  };
}

export function createNewFSRSCardRecord(
  cardKey: string,
  pageNumber: number,
  now: Date = new Date(),
  surah: number | null = null
): FSRSCardRecord {
  const empty = createEmptyCard(now);
  return {
    cardKey,
    pageNumber,
    surah,
    state: empty.state,
    stability: empty.stability,
    difficulty: empty.difficulty,
    elapsedDays: 0,
    scheduledDays: empty.scheduled_days,
    learningSteps: empty.learning_steps,
    reps: empty.reps,
    lapses: empty.lapses,
    dueAt: empty.due.toISOString(),
    lastReviewAt: empty.last_review ? empty.last_review.toISOString() : null,
    lastGrade: null,
  };
}

function recordToTsFsrsCard(record: FSRSCardRecord): Card {
  return {
    due: new Date(record.dueAt),
    stability: record.stability,
    difficulty: record.difficulty,
    scheduled_days: record.scheduledDays,
    learning_steps: record.learningSteps,
    reps: record.reps,
    lapses: record.lapses,
    state: record.state as State,
    last_review: record.lastReviewAt ? new Date(record.lastReviewAt) : undefined,
  };
}

export function scheduleFSRSCard(params: {
  existing: FSRSCardRecord | null;
  cardKey: string;
  pageNumber: number;
  grade: Grade;
  now?: Date;
  surah?: number | null;
}): {
  card: FSRSCardRecord;
  nextDueAt: Date;
  scheduledDays: number;
} {
  const now = params.now ?? new Date();
  const baseCard = params.existing
    ? recordToTsFsrsCard(params.existing)
    : createEmptyCard(now);

  const item = scheduler.next(baseCard, now, params.grade);
  const next = item.card;
  const elapsedDays =
    baseCard.last_review !== undefined
      ? Math.max(0, Math.floor((now.getTime() - baseCard.last_review.getTime()) / 86400000))
      : 0;

  const updated: FSRSCardRecord = {
    cardKey: params.cardKey,
    pageNumber: params.pageNumber,
    surah: params.surah ?? params.existing?.surah ?? null,
    state: next.state,
    stability: next.stability,
    difficulty: next.difficulty,
    elapsedDays,
    scheduledDays: next.scheduled_days,
    learningSteps: next.learning_steps,
    reps: next.reps,
    lapses: next.lapses,
    dueAt: next.due.toISOString(),
    lastReviewAt: (next.last_review ?? now).toISOString(),
    lastGrade: gradeLabelFromRating(params.grade),
  };

  return {
    card: updated,
    nextDueAt: next.due,
    scheduledDays: next.scheduled_days,
  };
}

export function getCardRetrievability(
  record: FSRSCardRecord,
  now: Date = new Date()
): number {
  const card = recordToTsFsrsCard(record);
  if (card.state === State.New) return 0;
  return scheduler.retrievability(card, now);
}

export function isFSRSCardDue(
  record: FSRSCardRecord,
  now: Date = new Date()
): boolean {
  return new Date(record.dueAt).getTime() <= now.getTime();
}

export function computePageStabilityScore(metrics: PageStabilityMetrics): number {
  const penalty =
    metrics.confirmedCount * 22 +
    (metrics.mutashabihatCount ?? 0) * 14 +
    metrics.resolvedCount * 8 +
    metrics.hesitationCount * 5 +
    (metrics.manualMarkCount ?? 0) * 4;
  return Math.max(0, Math.min(100, 100 - penalty));
}

export function getPageStabilityTier(
  metrics: PageStabilityMetrics & { sessionsCount?: number }
): StabilityTier {
  const totalActivity =
    metrics.confirmedCount +
    metrics.resolvedCount +
    metrics.hesitationCount +
    (metrics.mutashabihatCount ?? 0) +
    (metrics.manualMarkCount ?? 0) +
    (metrics.sessionsCount ?? 0);
  if (totalActivity === 0) return 'unseen';
  if (metrics.confirmedCount >= 2 || (metrics.mutashabihatCount ?? 0) >= 2) {
    return 'fragile';
  }
  const score = computePageStabilityScore(metrics);
  if (score >= 82 && metrics.confirmedCount === 0) return 'mastered';
  if (score >= 55) return 'review';
  return 'fragile';
}
