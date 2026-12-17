import * as SQLite from 'expo-sqlite';
import {
  getPageForAyah,
  getPageMeta,
  getSurahMeta,
  TOTAL_MUSHAF_PAGES,
  wordCoordKey,
} from '@/data/mushafRepository';
import {
  computePageStabilityScore,
  getPageStabilityTier,
  gradeFromSessionTelemetry,
  isFSRSCardDue,
  pageCardKey,
  scheduleFSRSCard,
  type FSRSCardRecord,
  type FSRSGradeName,
  type GradedSessionOutcome,
  type HifdhTier,
  type StabilityTier,
} from '@/hifdh/fsrsScheduler';
import {
  buildMemorizedPagesFromJuz,
  buildSeededFsrsCardsPlan,
  DEFAULT_DAILY_NEW_GOAL_PAGES,
  DEFAULT_DAILY_REVISION_GOAL_PAGES,
  findNextNewMemorizationPage,
  normalizeDailyNewGoalPages,
  normalizeDailyRevisionGoalPages,
  normalizeJourneyLevel,
  normalizeMemorizedJuz,
  type DailyNewGoalPages,
  type JourneyLevel,
  type SaveOnboardingProfileInput,
  type TodayPlanSummary,
  type UserProfileRecord,
} from '@/hifdh/dailyPlan';
import type {
  PersistedWordEventType,
  SessionReducerState,
} from '@/hifdh/sessionReducer';
import type { PronunciationRuleGroup } from '@/engine/pronunciation';
import type { WordErrorTone } from '@/ui/components/WordToken';

export interface SQLiteExecutor {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: unknown[]): Promise<void>;
  getFirstAsync<T>(sql: string, params?: unknown[]): Promise<T | null>;
  getAllAsync<T>(sql: string, params?: unknown[]): Promise<T[]>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

export interface HifdhRangeRecord {
  id: string;
  tier: HifdhTier;
  startPage: number;
  endPage: number;
  label: string;
  completedToday: boolean;
  lastCompletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WordEventLogEntry {
  id: string;
  sessionId: string | null;
  surah: number;
  ayah: number;
  word: number;
  pageNumber: number;
  eventType: PersistedWordEventType;
  errorClass: string | null;
  latencyMs: number | null;
  mutashabihatPairId: string | null;
  observedText: string | null;
  createdAt: string;
  occurrences: number;
}

export interface AyahBookmarkRecord {
  ayahKey: string;
  surah: number;
  ayah: number;
  pageNumber: number;
  createdAt: string;
}

export interface NeedsReviewAyahEntry {
  surah: number;
  ayah: number;
  pageNumber: number;
  mistakeCount: number;
  hesitationCount: number;
  totalCount: number;
  focusWord: number;
  mutashabihatPairId: string | null;
  lastOccurredAt: string;
}

export interface PageHeatmapSummary {
  page: number;
  juz: number;
  surah: number;
  confirmedCount: number;
  resolvedCount: number;
  hesitationCount: number;
  mutashabihatCount: number;
  manualMarkCount: number;
  sessionsCount: number;
  stabilityScore: number;
  tier: StabilityTier;
  fsrsCard: FSRSCardRecord | null;
  isDue: boolean;
}

export interface PageHeatmapOverlay {
  wordErrors: Record<string, WordErrorTone>;
  bookmarkedWords: Record<string, true>;
}

export interface SessionRecord {
  id: string;
  mode: string;
  primaryPage: number;
  pages: number[];
  surah: number | null;
  fromAyah: number | null;
  toAyah: number | null;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  wordsRecited: number;
  confirmedCount: number;
  resolvedCount: number;
  hesitationCount: number;
  uncertainCount: number;
  skippedPassageCount: number;
  mutashabihatCount: number;
  takrarCleanCount: number;
  takrarStumbleCount: number;
  fsrsGrade: FSRSGradeName | null;
}

export interface DailyActivityDay {
  dateKey: string;
  weekdayIndex: number;
  wordsRecited: number;
  durationMs: number;
  pagesCount: number;
  sessionsCount: number;
  active: boolean;
}

export type StatsPeriod = 'day' | 'week' | 'month' | 'year' | 'lifetime';

export interface PeriodActivityStats {
  engagementMs: number;
  completionPct: number;
  versesRecited: number;
  recitationTimeMs: number;
  streakDays: number;
  deedsEstimated: number;
  pagesPracticed: number;
  cleanRepeats: number;
  cleanAccuracyPct: number | null;
}

export interface ActivitySummary {
  currentStreakDays: number;
  bestStreakDays: number;
  activeDaysLast30: number;
  totalMinutesAllTime: number;
  totalWordsAllTime: number;
  totalSessionsAllTime: number;
  todayMinutes: number;
  todayAccuracyPct: number | null;
  reviewedPagesCount: number;
  last7Days: DailyActivityDay[];
  statsByPeriod: Record<StatsPeriod, PeriodActivityStats>;
}

export interface DashboardSummary {
  sabaqRanges: HifdhRangeRecord[];
  sabqiRanges: HifdhRangeRecord[];
  manzilRanges: HifdhRangeRecord[];
  dueCards: FSRSCardRecord[];
  totalCards: number;
  todaySessionsCount: number;
  todayWordsRecited: number;
  todayTakrarClean: number;
  recentSessions: SessionRecord[];
  userProfile: UserProfileRecord | null;
  todayPlan: TodayPlanSummary;
  inProgressJuz: number[];
  activity: ActivitySummary;
  tajweedFocus7d: TajweedFocusItem[];
}

export interface PronunciationSlipRecordInput {
  id: string;
  sessionId?: string | null;
  surah: number;
  ayah: number;
  word: number;
  pageNumber: number;
  ruleGroup: PronunciationRuleGroup;
  errorClass: string;
  createdAt?: string;
}

export interface TajweedFocusItem {
  ruleGroup: PronunciationRuleGroup;
  count: number;
}

export interface SaveSessionResult {
  sessionId: string;
  outcome: GradedSessionOutcome | null;
  updatedCards: FSRSCardRecord[];
}

export interface ReaderSettingsPersisted {
  vibrateOnMistake: boolean;
  pauseOnMistake: boolean;
  showStabilityHeatmap: boolean;
  hesitationThresholdMs: number;
  confirmAfter: 'next-word';
  minConfidence: number;
}

const DEFAULT_READER_SETTINGS: ReaderSettingsPersisted = {
  vibrateOnMistake: true,
  pauseOnMistake: true,
  showStabilityHeatmap: false,
  hesitationThresholdMs: 2500,
  confirmAfter: 'next-word',
  minConfidence: 0.54,
};

const MIGRATIONS_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  primary_page INTEGER NOT NULL,
  pages_json TEXT NOT NULL,
  surah INTEGER,
  from_ayah INTEGER,
  to_ayah INTEGER,
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  words_recited INTEGER NOT NULL,
  confirmed_count INTEGER NOT NULL,
  resolved_count INTEGER NOT NULL,
  hesitation_count INTEGER NOT NULL,
  uncertain_count INTEGER NOT NULL,
  skipped_passage_count INTEGER NOT NULL,
  mutashabihat_count INTEGER NOT NULL,
  takrar_clean_count INTEGER NOT NULL,
  takrar_stumble_count INTEGER NOT NULL,
  fsrs_grade TEXT
);

CREATE TABLE IF NOT EXISTS word_events (
  id TEXT PRIMARY KEY,
  session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE,
  surah INTEGER NOT NULL,
  ayah INTEGER NOT NULL,
  word INTEGER NOT NULL,
  page_number INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  error_class TEXT,
  latency_ms INTEGER,
  mutashabihat_pair_id TEXT,
  observed_text TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_word_events_page ON word_events(page_number);
CREATE INDEX IF NOT EXISTS idx_word_events_coord ON word_events(surah, ayah, word);
CREATE INDEX IF NOT EXISTS idx_word_events_type ON word_events(event_type, created_at);

CREATE TABLE IF NOT EXISTS takrar_logs (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  surah INTEGER NOT NULL,
  ayah_start INTEGER NOT NULL,
  ayah_end INTEGER NOT NULL,
  page_number INTEGER NOT NULL,
  kind TEXT NOT NULL,
  reached_word INTEGER NOT NULL,
  restarted_word INTEGER NOT NULL,
  time_ms INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fsrs_cards (
  card_key TEXT PRIMARY KEY,
  page_number INTEGER NOT NULL UNIQUE,
  rub_id INTEGER,
  surah INTEGER,
  state INTEGER NOT NULL,
  stability REAL NOT NULL,
  difficulty REAL NOT NULL,
  elapsed_days INTEGER NOT NULL,
  scheduled_days INTEGER NOT NULL,
  learning_steps INTEGER NOT NULL,
  reps INTEGER NOT NULL,
  lapses INTEGER NOT NULL,
  due_at TEXT NOT NULL,
  last_review_at TEXT,
  last_grade TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fsrs_cards_due ON fsrs_cards(due_at);

CREATE TABLE IF NOT EXISTS hifdh_ranges (
  id TEXT PRIMARY KEY,
  tier TEXT NOT NULL,
  start_page INTEGER NOT NULL,
  end_page INTEGER NOT NULL,
  label TEXT NOT NULL,
  completed_today INTEGER NOT NULL DEFAULT 0,
  last_completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  journey_level TEXT NOT NULL,
  memorized_juz_json TEXT NOT NULL,
  daily_new_goal_pages REAL NOT NULL,
  daily_revision_goal_pages INTEGER NOT NULL,
  onboarding_completed INTEGER NOT NULL DEFAULT 0,
  onboarding_skipped INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ayah_bookmarks (
  ayah_key TEXT PRIMARY KEY,
  surah INTEGER NOT NULL,
  ayah INTEGER NOT NULL,
  page_number INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS translation_cache (
  cache_key TEXT PRIMARY KEY,
  surah INTEGER NOT NULL,
  ayah INTEGER NOT NULL,
  resource_id INTEGER NOT NULL,
  text TEXT NOT NULL,
  cached_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_translation_cache_lookup
  ON translation_cache(resource_id, surah, ayah);

CREATE TABLE IF NOT EXISTS pronunciation_events (
  id TEXT PRIMARY KEY,
  session_id TEXT,
  surah INTEGER NOT NULL,
  ayah INTEGER NOT NULL,
  word INTEGER NOT NULL,
  page_number INTEGER NOT NULL,
  rule_group TEXT NOT NULL,
  error_class TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pronunciation_events_recent
  ON pronunciation_events(created_at, rule_group);
`;

function clampPage(page: number): number {
  return Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, Math.trunc(page)));
}

function sameLocalDay(isoA: string | null, isoB: string): boolean {
  if (!isoA) return false;
  return isoA.slice(0, 10) === isoB.slice(0, 10);
}

interface RawFsrsRow {
  card_key: string;
  page_number: number;
  surah: number | null;
  state: number;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  due_at: string;
  last_review_at: string | null;
  last_grade: string | null;
}

function mapFsrsRow(row: RawFsrsRow): FSRSCardRecord {
  return {
    cardKey: row.card_key,
    pageNumber: row.page_number,
    surah: row.surah,
    state: row.state,
    stability: row.stability,
    difficulty: row.difficulty,
    elapsedDays: row.elapsed_days,
    scheduledDays: row.scheduled_days,
    learningSteps: row.learning_steps,
    reps: row.reps,
    lapses: row.lapses,
    dueAt: row.due_at,
    lastReviewAt: row.last_review_at,
    lastGrade: (row.last_grade as FSRSGradeName | null) ?? null,
  };
}

interface RawRangeRow {
  id: string;
  tier: string;
  start_page: number;
  end_page: number;
  label: string;
  completed_today: number;
  last_completed_at: string | null;
  created_at: string;
  updated_at: string;
}

function mapRangeRow(row: RawRangeRow, todayIso: string): HifdhRangeRecord {
  const completedIsCurrentDay =
    row.completed_today === 1 && sameLocalDay(row.last_completed_at, todayIso);
  return {
    id: row.id,
    tier: (row.tier as HifdhTier) || 'manzil',
    startPage: row.start_page,
    endPage: row.end_page,
    label: row.label,
    completedToday: completedIsCurrentDay,
    lastCompletedAt: row.last_completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

interface RawUserProfileRow {
  id: number;
  journey_level: string;
  memorized_juz_json: string;
  daily_new_goal_pages: number;
  daily_revision_goal_pages: number;
  onboarding_completed: number;
  onboarding_skipped: number;
  created_at: string;
  updated_at: string;
}

function mapUserProfileRow(row: RawUserProfileRow): UserProfileRecord {
  const journeyLevel: JourneyLevel = normalizeJourneyLevel(row.journey_level);
  let parsedJuz: number[] = [];
  try {
    const raw = JSON.parse(row.memorized_juz_json) as unknown;
    if (Array.isArray(raw)) {
      parsedJuz = raw.filter((n): n is number => typeof n === 'number');
    }
  } catch {
    parsedJuz = [];
  }
  return {
    journeyLevel,
    memorizedJuz: normalizeMemorizedJuz(journeyLevel, parsedJuz),
    dailyNewGoalPages: normalizeDailyNewGoalPages(journeyLevel, row.daily_new_goal_pages),
    dailyRevisionGoalPages: normalizeDailyRevisionGoalPages(row.daily_revision_goal_pages),
    onboardingCompleted: row.onboarding_completed === 1,
    onboardingSkipped: row.onboarding_skipped === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class RatilDatabase {
  private readonly db: SQLiteExecutor;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor(executor: SQLiteExecutor) {
    this.db = executor;
  }

  private enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
    const next = this.writeQueue.then(task, task);
    this.writeQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      await this.db.execAsync(MIGRATIONS_SQL);
      const nowIso = new Date().toISOString();
      await this.db.runAsync(
        `INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)`,
        [1, nowIso]
      );
      await this.db.runAsync(
        `INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)`,
        [2, nowIso]
      );
      await this.db.runAsync(
        `INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)`,
        [3, nowIso]
      );
      this.initialized = true;
    })();

    try {
      await this.initPromise;
    } catch (err) {
      this.initPromise = null;
      throw err;
    }
  }

  async getSetting(key: string): Promise<string | null> {
    await this.init();
    const row = await this.db.getFirstAsync<{ value: string }>(
      `SELECT value FROM app_settings WHERE key = ?`,
      [key]
    );
    return row?.value ?? null;
  }

  async setSetting(key: string, value: string): Promise<void> {
    await this.init();
    const now = new Date().toISOString();
    await this.enqueueWrite(async () => {
      await this.db.runAsync(
        `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        [key, value, now]
      );
    });
  }

  async getReaderSettings(): Promise<ReaderSettingsPersisted> {
    const rawVibrate = await this.getSetting('vibrate_on_mistake');
    const rawPause = await this.getSetting('pause_on_mistake');
    const rawHeatmap = await this.getSetting('show_stability_heatmap');

    return {
      vibrateOnMistake: rawVibrate === null ? DEFAULT_READER_SETTINGS.vibrateOnMistake : rawVibrate !== '0',
      pauseOnMistake: rawPause === null ? DEFAULT_READER_SETTINGS.pauseOnMistake : rawPause === '1',
      showStabilityHeatmap: rawHeatmap === '1',
      hesitationThresholdMs: DEFAULT_READER_SETTINGS.hesitationThresholdMs,
      confirmAfter: DEFAULT_READER_SETTINGS.confirmAfter,
      minConfidence: DEFAULT_READER_SETTINGS.minConfidence,
    };
  }

  async saveReaderSettings(next: Partial<ReaderSettingsPersisted>): Promise<void> {
    if (next.vibrateOnMistake !== undefined) {
      await this.setSetting('vibrate_on_mistake', next.vibrateOnMistake ? '1' : '0');
    }
    if (next.pauseOnMistake !== undefined) {
      await this.setSetting('pause_on_mistake', next.pauseOnMistake ? '1' : '0');
    }
    if (next.showStabilityHeatmap !== undefined) {
      await this.setSetting('show_stability_heatmap', next.showStabilityHeatmap ? '1' : '0');
    }
  }

  async getFSRSCard(pageNumber: number): Promise<FSRSCardRecord | null> {
    await this.init();
    const row = await this.db.getFirstAsync<RawFsrsRow>(
      `SELECT * FROM fsrs_cards WHERE page_number = ?`,
      [clampPage(pageNumber)]
    );
    return row ? mapFsrsRow(row) : null;
  }

  async getAllFSRSCards(): Promise<FSRSCardRecord[]> {
    await this.init();
    const rows = await this.db.getAllAsync<RawFsrsRow>(
      `SELECT * FROM fsrs_cards ORDER BY due_at ASC, page_number ASC`
    );
    return rows.map(mapFsrsRow);
  }

  async getDueFSRSCards(now: Date = new Date()): Promise<FSRSCardRecord[]> {
    const all = await this.getAllFSRSCards();
    return all.filter((card) => isFSRSCardDue(card, now));
  }

  async upsertFSRSCard(card: FSRSCardRecord): Promise<void> {
    await this.init();
    const nowIso = new Date().toISOString();
    await this.enqueueWrite(async () => {
      await this.db.runAsync(
        `INSERT INTO fsrs_cards (
          card_key, page_number, rub_id, surah, state, stability, difficulty,
          elapsed_days, scheduled_days, learning_steps, reps, lapses, due_at,
          last_review_at, last_grade, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(card_key) DO UPDATE SET
          page_number = excluded.page_number,
          surah = excluded.surah,
          state = excluded.state,
          stability = excluded.stability,
          difficulty = excluded.difficulty,
          elapsed_days = excluded.elapsed_days,
          scheduled_days = excluded.scheduled_days,
          learning_steps = excluded.learning_steps,
          reps = excluded.reps,
          lapses = excluded.lapses,
          due_at = excluded.due_at,
          last_review_at = excluded.last_review_at,
          last_grade = excluded.last_grade,
          updated_at = excluded.updated_at`,
        [
          card.cardKey,
          card.pageNumber,
          getPageMeta(card.pageNumber).hizb,
          card.surah,
          card.state,
          card.stability,
          card.difficulty,
          card.elapsedDays,
          card.scheduledDays,
          card.learningSteps,
          card.reps,
          card.lapses,
          card.dueAt,
          card.lastReviewAt,
          card.lastGrade,
          nowIso,
        ]
      );
    });
  }

  async saveSessionTelemetry(params: {
    sessionId: string;
    mode: string;
    primaryPage: number;
    summary: SessionReducerState;
    startedAt?: Date;
    endedAt?: Date;
    scheduleFsrs?: boolean;
  }): Promise<SaveSessionResult> {
    await this.init();
    const now = params.endedAt ?? new Date();
    const started = params.startedAt ?? new Date(params.summary.startedAtMs);
    const durationMs = Math.max(0, Math.round(params.summary.lastEventTimeMs || now.getTime() - started.getTime()));
    const pages =
      params.summary.pagesVisited.length > 0
        ? params.summary.pagesVisited
        : [clampPage(params.primaryPage)];

    const shouldGradeFSRS =
      params.scheduleFsrs !== false &&
      (params.summary.distinctWordsCount >= 3 ||
        params.summary.wordEvents.length > 0 ||
        params.summary.takrarCleanCount > 0);

    const outcome = shouldGradeFSRS
      ? gradeFromSessionTelemetry({
          confirmedCount: params.summary.confirmedCount,
          resolvedCount: params.summary.resolvedCount,
          hesitationCount: params.summary.hesitationCount,
          skippedPassageCount: params.summary.skippedPassageCount,
          uncertainCount: params.summary.uncertainCount,
        })
      : null;

    const updatedCards: FSRSCardRecord[] = [];

    await this.enqueueWrite(async () => {
      await this.db.withTransactionAsync(async () => {
        await this.db.runAsync(
          `INSERT INTO sessions (
            id, mode, primary_page, pages_json, surah, from_ayah, to_ayah,
            started_at, ended_at, duration_ms, words_recited,
            confirmed_count, resolved_count, hesitation_count, uncertain_count,
            skipped_passage_count, mutashabihat_count, takrar_clean_count,
            takrar_stumble_count, fsrs_grade
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            params.sessionId,
            params.mode,
            clampPage(params.primaryPage),
            JSON.stringify(pages),
            params.summary.activePassage?.surah ?? params.summary.lastLocked?.ref.surah ?? null,
            params.summary.activePassage?.fromAyah ?? null,
            params.summary.activePassage?.toAyah ?? null,
            started.toISOString(),
            now.toISOString(),
            durationMs,
            params.summary.distinctWordsCount,
            params.summary.confirmedCount,
            params.summary.resolvedCount,
            params.summary.hesitationCount,
            params.summary.uncertainCount,
            params.summary.skippedPassageCount,
            params.summary.mutashabihatCount,
            params.summary.takrarCleanCount,
            params.summary.takrarStumbleCount,
            outcome?.label ?? null,
          ]
        );

        for (const ev of params.summary.wordEvents) {
          await this.db.runAsync(
            `INSERT OR IGNORE INTO word_events (
              id, session_id, surah, ayah, word, page_number, event_type,
              error_class, latency_ms, mutashabihat_pair_id, observed_text, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              `${params.sessionId}:${ev.id}`,
              params.sessionId,
              ev.surah,
              ev.ayah,
              ev.word,
              ev.page,
              ev.eventType,
              ev.errorClass,
              ev.latencyMs,
              ev.mutashabihatPairId,
              ev.observedText,
              new Date(ev.createdAtMs).toISOString(),
            ]
          );
        }

        for (const tlog of params.summary.takrarLogs) {
          const page = getPageForAyah(tlog.surah, tlog.ayahStart);
          await this.db.runAsync(
            `INSERT OR IGNORE INTO takrar_logs (
              id, session_id, surah, ayah_start, ayah_end, page_number,
              kind, reached_word, restarted_word, time_ms, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              `${params.sessionId}:${tlog.id}`,
              params.sessionId,
              tlog.surah,
              tlog.ayahStart,
              tlog.ayahEnd,
              page,
              tlog.kind,
              tlog.reachedWord.word,
              tlog.restartedAtWord.word,
              Math.round(tlog.timeMs),
              now.toISOString(),
            ]
          );
        }

        if (outcome) {
          for (const page of pages) {
            const existingRow = await this.db.getFirstAsync<RawFsrsRow>(
              `SELECT * FROM fsrs_cards WHERE page_number = ?`,
              [page]
            );
            const existing = existingRow ? mapFsrsRow(existingRow) : null;
            const pageSurah = getPageMeta(page).surahs[0] ?? null;

            const pageEvents = params.summary.wordEvents.filter((e) => e.page === page);
            const pageOutcome =
              pages.length > 1
                ? gradeFromSessionTelemetry({
                    confirmedCount: pageEvents.filter(
                      (e) => e.eventType === 'confirmed' || e.eventType === 'mutashabihat'
                    ).length,
                    resolvedCount: pageEvents.filter((e) => e.eventType === 'resolved').length,
                    hesitationCount: pageEvents.filter((e) => e.eventType === 'hesitation').length,
                    skippedPassageCount: pageEvents.filter(
                      (e) => e.errorClass === 'skipped_passage'
                    ).length,
                  })
                : outcome;

            const scheduled = scheduleFSRSCard({
              existing,
              cardKey: pageCardKey(page),
              pageNumber: page,
              grade: pageOutcome.rating,
              now,
              surah: pageSurah,
            });
            updatedCards.push(scheduled.card);

            await this.db.runAsync(
              `INSERT INTO fsrs_cards (
                card_key, page_number, rub_id, surah, state, stability, difficulty,
                elapsed_days, scheduled_days, learning_steps, reps, lapses, due_at,
                last_review_at, last_grade, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(card_key) DO UPDATE SET
                page_number = excluded.page_number,
                surah = excluded.surah,
                state = excluded.state,
                stability = excluded.stability,
                difficulty = excluded.difficulty,
                elapsed_days = excluded.elapsed_days,
                scheduled_days = excluded.scheduled_days,
                learning_steps = excluded.learning_steps,
                reps = excluded.reps,
                lapses = excluded.lapses,
                due_at = excluded.due_at,
                last_review_at = excluded.last_review_at,
                last_grade = excluded.last_grade,
                updated_at = excluded.updated_at`,
              [
                scheduled.card.cardKey,
                scheduled.card.pageNumber,
                getPageMeta(scheduled.card.pageNumber).hizb,
                scheduled.card.surah,
                scheduled.card.state,
                scheduled.card.stability,
                scheduled.card.difficulty,
                scheduled.card.elapsedDays,
                scheduled.card.scheduledDays,
                scheduled.card.learningSteps,
                scheduled.card.reps,
                scheduled.card.lapses,
                scheduled.card.dueAt,
                scheduled.card.lastReviewAt,
                scheduled.card.lastGrade,
                now.toISOString(),
              ]
            );
          }

          if (outcome.label === 'Good' || outcome.label === 'Easy') {
            for (const page of pages) {
              await this.db.runAsync(
                `UPDATE hifdh_ranges
                 SET completed_today = 1, last_completed_at = ?, updated_at = ?
                 WHERE start_page <= ? AND end_page >= ?`,
                [now.toISOString(), now.toISOString(), page, page]
              );
            }
          }
        }
      });
    });

    return {
      sessionId: params.sessionId,
      outcome,
      updatedCards,
    };
  }

  async toggleManualWeakMark(params: {
    surah: number;
    ayah: number;
    word: number;
    page?: number;
  }): Promise<boolean> {
    await this.init();
    const page = params.page ?? getPageForAyah(params.surah, params.ayah);
    const existing = await this.db.getFirstAsync<{ id: string }>(
      `SELECT id FROM word_events
       WHERE surah = ? AND ayah = ? AND word = ? AND event_type = 'manual_mark'
       LIMIT 1`,
      [params.surah, params.ayah, params.word]
    );

    if (existing) {
      await this.enqueueWrite(async () => {
        await this.db.runAsync(
          `DELETE FROM word_events
           WHERE surah = ? AND ayah = ? AND word = ? AND event_type = 'manual_mark'`,
          [params.surah, params.ayah, params.word]
        );
      });
      return false;
    }

    const now = new Date().toISOString();
    const id = `manual:${params.surah}:${params.ayah}:${params.word}`;
    await this.enqueueWrite(async () => {
      await this.db.runAsync(
        `INSERT OR REPLACE INTO word_events (
          id, session_id, surah, ayah, word, page_number, event_type,
          error_class, latency_ms, mutashabihat_pair_id, observed_text, created_at
        ) VALUES (?, NULL, ?, ?, ?, ?, 'manual_mark', NULL, NULL, NULL, NULL, ?)`,
        [id, params.surah, params.ayah, params.word, page, now]
      );
    });
    return true;
  }

  /** Lists saved whole-ayah bookmarks ordered newest-first. */
  async getAyahBookmarks(): Promise<AyahBookmarkRecord[]> {
    await this.init();
    const rows = await this.db.getAllAsync<{
      ayah_key: string;
      surah: number;
      ayah: number;
      page_number: number;
      created_at: string;
    }>(
      `SELECT ayah_key, surah, ayah, page_number, created_at
       FROM ayah_bookmarks
       ORDER BY created_at DESC`
    );
    return rows.map((r) => ({
      ayahKey: r.ayah_key,
      surah: r.surah,
      ayah: r.ayah,
      pageNumber: r.page_number,
      createdAt: r.created_at,
    }));
  }

  /** Checks whether a specific ayah is bookmarked in `ayah_bookmarks`. */
  async isAyahBookmarked(surah: number, ayah: number): Promise<boolean> {
    await this.init();
    const key = `${Math.trunc(surah)}:${Math.trunc(ayah)}`;
    const row = await this.db.getFirstAsync<{ ayah_key: string }>(
      `SELECT ayah_key FROM ayah_bookmarks WHERE ayah_key = ? LIMIT 1`,
      [key]
    );
    return Boolean(row);
  }

  /** Toggles an ayah bookmark in `ayah_bookmarks` and returns its new state (`true` = saved). */
  async toggleAyahBookmark(params: {
    surah: number;
    ayah: number;
    pageNumber?: number;
    now?: Date;
  }): Promise<boolean> {
    await this.init();
    const surah = Math.max(1, Math.min(114, Math.trunc(params.surah)));
    const ayah = Math.max(1, Math.trunc(params.ayah));
    const key = `${surah}:${ayah}`;
    const existing = await this.db.getFirstAsync<{ ayah_key: string }>(
      `SELECT ayah_key FROM ayah_bookmarks WHERE ayah_key = ? LIMIT 1`,
      [key]
    );

    if (existing) {
      await this.enqueueWrite(async () => {
        await this.db.runAsync(`DELETE FROM ayah_bookmarks WHERE ayah_key = ?`, [key]);
      });
      return false;
    }

    const page = clampPage(params.pageNumber ?? getPageForAyah(surah, ayah));
    const nowIso = (params.now ?? new Date()).toISOString();
    await this.enqueueWrite(async () => {
      await this.db.runAsync(
        `INSERT OR REPLACE INTO ayah_bookmarks (ayah_key, surah, ayah, page_number, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        [key, surah, ayah, page, nowIso]
      );
    });
    return true;
  }

  /** Returns all cached translation/tafsir texts for a Surah & resource ID keyed by 1-based ayah number. */
  async getCachedSurahTranslations(
    surah: number,
    resourceId: number
  ): Promise<Record<number, string>> {
    await this.init();
    const rows = await this.db.getAllAsync<{ ayah: number; text: string }>(
      `SELECT ayah, text
       FROM translation_cache
       WHERE surah = ? AND resource_id = ?
       ORDER BY ayah ASC`,
      [Math.trunc(surah), Math.trunc(resourceId)]
    );
    const out: Record<number, string> = {};
    for (const row of rows) {
      if (row.text && row.text.trim().length > 0) {
        out[row.ayah] = row.text;
      }
    }
    return out;
  }

  /** Persists a Surah's fetched translation/tafsir texts cleanly in one transaction. */
  async saveSurahTranslationsCache(
    surah: number,
    resourceId: number,
    entries: Readonly<Record<number, string>>,
    now: Date = new Date()
  ): Promise<void> {
    await this.init();
    const safeSurah = Math.max(1, Math.min(114, Math.trunc(surah)));
    const safeResource = Math.trunc(resourceId);
    const nowIso = now.toISOString();
    const items = Object.entries(entries)
      .map(([a, txt]) => [Number(a), typeof txt === 'string' ? txt.trim() : ''] as const)
      .filter(([a, txt]) => Number.isInteger(a) && a >= 1 && txt.length > 0);
    if (items.length === 0) return;

    await this.enqueueWrite(async () => {
      await this.db.withTransactionAsync(async () => {
        for (const [ayahNum, text] of items) {
          const cacheKey = `${safeResource}:${safeSurah}:${ayahNum}`;
          await this.db.runAsync(
            `INSERT OR REPLACE INTO translation_cache (
              cache_key, surah, ayah, resource_id, text, cached_at
            ) VALUES (?, ?, ?, ?, ?, ?)`,
            [cacheKey, safeSurah, ayahNum, safeResource, text, nowIso]
          );
        }
      });
    });
  }

  async deleteWordEventsForCoord(
    surah: number,
    ayah: number,
    word: number
  ): Promise<void> {
    await this.init();
    await this.enqueueWrite(async () => {
      await this.db.runAsync(
        `DELETE FROM word_events WHERE surah = ? AND ayah = ? AND word = ?`,
        [surah, ayah, word]
      );
    });
  }

  async resetStabilityHeatmap(): Promise<void> {
    await this.init();
    await this.enqueueWrite(async () => {
      await this.db.withTransactionAsync(async () => {
        await this.db.runAsync(`DELETE FROM takrar_logs`);
        await this.db.runAsync(`DELETE FROM word_events`);
        await this.db.runAsync(`DELETE FROM pronunciation_events`);
        await this.db.runAsync(`DELETE FROM fsrs_cards`);
        await this.db.runAsync(`DELETE FROM sessions`);
      });
    });
  }

  async getPageHeatmapOverlay(pageNumber: number): Promise<PageHeatmapOverlay> {
    await this.init();
    const rows = await this.db.getAllAsync<{
      surah: number;
      ayah: number;
      word: number;
      event_type: string;
    }>(
      `SELECT surah, ayah, word, event_type FROM word_events WHERE page_number = ?`,
      [clampPage(pageNumber)]
    );

    const priority: Record<string, number> = {
      hesitation: 1,
      resolved: 2,
      confirmed: 3,
      mutashabihat: 3,
    };

    const wordErrors: Record<string, WordErrorTone> = {};
    const bookmarkedWords: Record<string, true> = {};

    for (const row of rows) {
      const key = wordCoordKey(row.surah, row.ayah, row.word);
      if (row.event_type === 'manual_mark') {
        bookmarkedWords[key] = true;
        continue;
      }

      const incomingPriority = priority[row.event_type] ?? 0;
      if (incomingPriority === 0) continue;

      const currentTone = wordErrors[key];
      const currentPriority = currentTone ? priority[currentTone] ?? 0 : 0;
      if (incomingPriority >= currentPriority) {
        wordErrors[key] =
          row.event_type === 'mutashabihat' || row.event_type === 'confirmed'
            ? 'confirmed'
            : row.event_type === 'resolved'
              ? 'resolved'
              : 'hesitation';
      }
    }

    return { wordErrors, bookmarkedWords };
  }

  async getAllPageHeatmaps(now: Date = new Date()): Promise<PageHeatmapSummary[]> {
    await this.init();

    const eventRows = await this.db.getAllAsync<{
      page_number: number;
      event_type: string;
      cnt: number;
    }>(
      `SELECT page_number, event_type, COUNT(*) as cnt
       FROM word_events
       GROUP BY page_number, event_type`
    );

    const sessionRows = await this.db.getAllAsync<{
      primary_page: number;
      cnt: number;
    }>(
      `SELECT primary_page, COUNT(*) as cnt
       FROM sessions
       GROUP BY primary_page`
    );

    const fsrsRows = await this.db.getAllAsync<RawFsrsRow>(`SELECT * FROM fsrs_cards`);

    const statsByPage = new Map<
      number,
      {
        confirmed: number;
        resolved: number;
        hesitation: number;
        mutashabihat: number;
        manualMark: number;
        sessions: number;
      }
    >();

    const ensureStat = (page: number) => {
      let entry = statsByPage.get(page);
      if (!entry) {
        entry = {
          confirmed: 0,
          resolved: 0,
          hesitation: 0,
          mutashabihat: 0,
          manualMark: 0,
          sessions: 0,
        };
        statsByPage.set(page, entry);
      }
      return entry;
    };

    for (const row of eventRows) {
      const s = ensureStat(row.page_number);
      if (row.event_type === 'confirmed') s.confirmed += row.cnt;
      else if (row.event_type === 'resolved') s.resolved += row.cnt;
      else if (row.event_type === 'hesitation') s.hesitation += row.cnt;
      else if (row.event_type === 'mutashabihat') {
        s.mutashabihat += row.cnt;
        s.confirmed += row.cnt;
      } else if (row.event_type === 'manual_mark') s.manualMark += row.cnt;
    }

    for (const row of sessionRows) {
      ensureStat(row.primary_page).sessions += row.cnt;
    }

    const cardByPage = new Map<number, FSRSCardRecord>();
    for (const row of fsrsRows) {
      const card = mapFsrsRow(row);
      cardByPage.set(card.pageNumber, card);
      ensureStat(card.pageNumber).sessions = Math.max(
        ensureStat(card.pageNumber).sessions,
        card.reps
      );
    }

    const summaries: PageHeatmapSummary[] = [];
    for (let page = 1; page <= TOTAL_MUSHAF_PAGES; page++) {
      const meta = getPageMeta(page);
      const stat = statsByPage.get(page) ?? {
        confirmed: 0,
        resolved: 0,
        hesitation: 0,
        mutashabihat: 0,
        manualMark: 0,
        sessions: 0,
      };
      const fsrsCard = cardByPage.get(page) ?? null;
      const metrics = {
        confirmedCount: stat.confirmed,
        resolvedCount: stat.resolved,
        hesitationCount: stat.hesitation,
        mutashabihatCount: stat.mutashabihat,
        manualMarkCount: stat.manualMark,
        sessionsCount: stat.sessions,
      };
      summaries.push({
        page,
        juz: meta.juz,
        surah: meta.surahs[0] ?? 1,
        confirmedCount: stat.confirmed,
        resolvedCount: stat.resolved,
        hesitationCount: stat.hesitation,
        mutashabihatCount: stat.mutashabihat,
        manualMarkCount: stat.manualMark,
        sessionsCount: stat.sessions,
        stabilityScore: computePageStabilityScore(metrics),
        tier: getPageStabilityTier(metrics),
        fsrsCard,
        isDue: fsrsCard ? isFSRSCardDue(fsrsCard, now) : false,
      });
    }

    return summaries;
  }

  async getWordEventLogs(options: {
    eventType?: PersistedWordEventType | 'all';
    pageNumber?: number;
    limit?: number;
  } = {}): Promise<WordEventLogEntry[]> {
    await this.init();
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (options.eventType && options.eventType !== 'all') {
      conditions.push(`we.event_type = ?`);
      params.push(options.eventType);
    }
    if (options.pageNumber !== undefined) {
      conditions.push(`we.page_number = ?`);
      params.push(clampPage(options.pageNumber));
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = Math.max(1, Math.min(250, options.limit ?? 100));
    params.push(limit);

    const rows = await this.db.getAllAsync<{
      id: string;
      session_id: string | null;
      surah: number;
      ayah: number;
      word: number;
      page_number: number;
      event_type: string;
      error_class: string | null;
      latency_ms: number | null;
      mutashabihat_pair_id: string | null;
      observed_text: string | null;
      created_at: string;
      occurrences: number;
    }>(
      `SELECT we.*,
        (SELECT COUNT(*) FROM word_events w2
         WHERE w2.surah = we.surah AND w2.ayah = we.ayah AND w2.word = we.word) as occurrences
       FROM word_events we
       ${whereClause}
       ORDER BY we.created_at DESC
       LIMIT ?`,
      params
    );

    return rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      surah: row.surah,
      ayah: row.ayah,
      word: row.word,
      pageNumber: row.page_number,
      eventType: row.event_type as PersistedWordEventType,
      errorClass: row.error_class,
      latencyMs: row.latency_ms,
      mutashabihatPairId: row.mutashabihat_pair_id,
      observedText: row.observed_text,
      createdAt: row.created_at,
      occurrences: row.occurrences,
    }));
  }

  /**
   * Returns up to `limit` distinct ayahs (default 5) ranked by recurring
   * recitation mistakes and hesitations for the Review tab's Needs Review list.
   */
  async getNeedsReviewAyahs(options: {
    pageNumber?: number;
    limit?: number;
  } = {}): Promise<NeedsReviewAyahEntry[]> {
    await this.init();
    const conditions = [`event_type IN ('confirmed', 'mutashabihat', 'hesitation')`];
    const params: unknown[] = [];

    if (options.pageNumber !== undefined) {
      conditions.push(`page_number = ?`);
      params.push(clampPage(options.pageNumber));
    }

    const limit = Math.max(1, Math.min(25, options.limit ?? 5));
    const rows = await this.db.getAllAsync<{
      surah: number;
      ayah: number;
      word: number;
      page_number: number;
      event_type: string;
      mutashabihat_pair_id: string | null;
      created_at: string;
    }>(
      `SELECT surah, ayah, word, page_number, event_type, mutashabihat_pair_id, created_at
       FROM word_events
       WHERE ${conditions.join(' AND ')}
       ORDER BY created_at DESC`,
      params
    );

    const byAyah = new Map<string, NeedsReviewAyahEntry>();
    for (const row of rows) {
      const key = `${row.surah}:${row.ayah}`;
      const isMistake = row.event_type === 'confirmed' || row.event_type === 'mutashabihat';
      const existing = byAyah.get(key);
      if (!existing) {
        byAyah.set(key, {
          surah: row.surah,
          ayah: row.ayah,
          pageNumber: options.pageNumber !== undefined ? row.page_number : getPageForAyah(row.surah, row.ayah),
          mistakeCount: isMistake ? 1 : 0,
          hesitationCount: row.event_type === 'hesitation' ? 1 : 0,
          totalCount: 1,
          focusWord: Math.max(1, row.word),
          mutashabihatPairId: row.mutashabihat_pair_id,
          lastOccurredAt: row.created_at,
        });
      } else {
        if (isMistake) existing.mistakeCount += 1;
        else existing.hesitationCount += 1;
        existing.totalCount += 1;
        if (!existing.mutashabihatPairId && row.mutashabihat_pair_id) {
          existing.mutashabihatPairId = row.mutashabihat_pair_id;
        }
      }
    }

    return Array.from(byAyah.values())
      .sort((a, b) => {
        const weightDiff =
          b.mistakeCount * 2 + b.hesitationCount - (a.mistakeCount * 2 + a.hesitationCount);
        if (weightDiff !== 0) return weightDiff;
        return b.lastOccurredAt.localeCompare(a.lastOccurredAt);
      })
      .slice(0, limit);
  }

  async getHifdhRanges(now: Date = new Date()): Promise<HifdhRangeRecord[]> {
    await this.init();
    const rows = await this.db.getAllAsync<RawRangeRow>(
      `SELECT * FROM hifdh_ranges ORDER BY
        CASE tier WHEN 'sabaq' THEN 1 WHEN 'sabqi' THEN 2 ELSE 3 END,
        start_page ASC`
    );
    const todayIso = now.toISOString();
    return rows.map((r) => mapRangeRow(r, todayIso));
  }

  async upsertHifdhRange(input: {
    id?: string;
    tier: HifdhTier;
    startPage: number;
    endPage: number;
    label: string;
    now?: Date;
  }): Promise<HifdhRangeRecord> {
    await this.init();
    const start = clampPage(Math.min(input.startPage, input.endPage));
    const end = clampPage(Math.max(input.startPage, input.endPage));
    const nowIso = (input.now ?? new Date()).toISOString();
    const id = input.id ?? `range_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    await this.enqueueWrite(async () => {
      await this.db.withTransactionAsync(async () => {
        await this.db.runAsync(
          `INSERT INTO hifdh_ranges (
            id, tier, start_page, end_page, label, completed_today,
            last_completed_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 0, NULL, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            tier = excluded.tier,
            start_page = excluded.start_page,
            end_page = excluded.end_page,
            label = excluded.label,
            updated_at = excluded.updated_at`,
          [id, input.tier, start, end, input.label, nowIso, nowIso]
        );

        // Seed initial FSRS cards for Sabqi / Manzil pages so they join the spaced-repetition queue immediately.
        if (input.tier === 'sabqi' || input.tier === 'manzil') {
          for (let page = start; page <= end; page++) {
            const exists = await this.db.getFirstAsync<{ card_key: string }>(
              `SELECT card_key FROM fsrs_cards WHERE page_number = ?`,
              [page]
            );
            if (!exists) {
              const cardKey = pageCardKey(page);
              const surah = getPageMeta(page).surahs[0] ?? null;
              await this.db.runAsync(
                `INSERT OR IGNORE INTO fsrs_cards (
                  card_key, page_number, rub_id, surah, state, stability, difficulty,
                  elapsed_days, scheduled_days, learning_steps, reps, lapses, due_at,
                  last_review_at, last_grade, updated_at
                ) VALUES (?, ?, ?, ?, 0, 0, 0, 0, 0, 0, 0, 0, ?, NULL, NULL, ?)`,
                [cardKey, page, getPageMeta(page).hizb, surah, nowIso, nowIso]
              );
            }
          }
        }
      });
    });

    const row = await this.db.getFirstAsync<RawRangeRow>(
      `SELECT * FROM hifdh_ranges WHERE id = ?`,
      [id]
    );
    return mapRangeRow(row!, nowIso);
  }

  async toggleHifdhRangeCompletedToday(
    id: string,
    completed: boolean,
    now: Date = new Date()
  ): Promise<void> {
    await this.init();
    const nowIso = now.toISOString();
    await this.enqueueWrite(async () => {
      await this.db.runAsync(
        `UPDATE hifdh_ranges
         SET completed_today = ?, last_completed_at = ?, updated_at = ?
         WHERE id = ?`,
        [completed ? 1 : 0, completed ? nowIso : null, nowIso, id]
      );
    });
  }

  async deleteHifdhRange(id: string): Promise<void> {
    await this.init();
    await this.enqueueWrite(async () => {
      await this.db.runAsync(`DELETE FROM hifdh_ranges WHERE id = ?`, [id]);
    });
  }

  async getRecentSessions(limit = 20): Promise<SessionRecord[]> {
    await this.init();
    const rows = await this.db.getAllAsync<{
      id: string;
      mode: string;
      primary_page: number;
      pages_json: string;
      surah: number | null;
      from_ayah: number | null;
      to_ayah: number | null;
      started_at: string;
      ended_at: string;
      duration_ms: number;
      words_recited: number;
      confirmed_count: number;
      resolved_count: number;
      hesitation_count: number;
      uncertain_count: number;
      skipped_passage_count: number;
      mutashabihat_count: number;
      takrar_clean_count: number;
      takrar_stumble_count: number;
      fsrs_grade: string | null;
    }>(`SELECT * FROM sessions ORDER BY ended_at DESC LIMIT ?`, [limit]);

    return rows.map((row) => ({
      id: row.id,
      mode: row.mode,
      primaryPage: row.primary_page,
      pages: JSON.parse(row.pages_json) as number[],
      surah: row.surah,
      fromAyah: row.from_ayah,
      toAyah: row.to_ayah,
      startedAt: row.started_at,
      endedAt: row.ended_at,
      durationMs: row.duration_ms,
      wordsRecited: row.words_recited,
      confirmedCount: row.confirmed_count,
      resolvedCount: row.resolved_count,
      hesitationCount: row.hesitation_count,
      uncertainCount: row.uncertain_count,
      skippedPassageCount: row.skipped_passage_count,
      mutashabihatCount: row.mutashabihat_count,
      takrarCleanCount: row.takrar_clean_count,
      takrarStumbleCount: row.takrar_stumble_count,
      fsrsGrade: (row.fsrs_grade as FSRSGradeName | null) ?? null,
    }));
  }

  async getUserProfile(): Promise<UserProfileRecord | null> {
    await this.init();
    const row = await this.db.getFirstAsync<RawUserProfileRow>(
      `SELECT * FROM user_profile WHERE id = 1`
    );
    return row ? mapUserProfileRow(row) : null;
  }

  /**
   * Saves the onboarding/plan `user_profile`, seeds initial spaced-repetition page cards
   * staggered according to the user's daily revision goal, and syncs clean starter ranges
   * so Today's Plan works immediately without manual setup.
   */
  async saveUserProfileAndSeedPlan(
    input: SaveOnboardingProfileInput
  ): Promise<{ profile: UserProfileRecord; seededCardsCount: number }> {
    await this.init();
    const now = input.now ?? new Date();
    const nowIso = now.toISOString();

    const journeyLevel = normalizeJourneyLevel(input.journeyLevel);
    const memorizedJuz = normalizeMemorizedJuz(journeyLevel, input.memorizedJuz);
    const dailyNewGoalPages: DailyNewGoalPages = normalizeDailyNewGoalPages(
      journeyLevel,
      input.dailyNewGoalPages
    );
    const dailyRevisionGoalPages = normalizeDailyRevisionGoalPages(
      input.dailyRevisionGoalPages
    );
    const memorizedPages = buildMemorizedPagesFromJuz(memorizedJuz);
    const memorizedSet = new Set(memorizedPages);

    const existingRows = await this.db.getAllAsync<RawFsrsRow>(`SELECT * FROM fsrs_cards`);
    const existingByPage = new Map<number, FSRSCardRecord>();
    for (const row of existingRows) {
      const card = mapFsrsRow(row);
      existingByPage.set(card.pageNumber, card);
    }

    const { cardsToUpsert, pageNumbersToDeleteSeeded } = buildSeededFsrsCardsPlan({
      memorizedPages,
      dailyRevisionGoalPages,
      existingCards: existingByPage,
      now,
    });

    const nextNewPage =
      dailyNewGoalPages > 0 ? findNextNewMemorizationPage(memorizedSet) : null;

    await this.enqueueWrite(async () => {
      await this.db.withTransactionAsync(async () => {
        await this.db.runAsync(
          `INSERT INTO user_profile (
            id, journey_level, memorized_juz_json, daily_new_goal_pages,
            daily_revision_goal_pages, onboarding_completed, onboarding_skipped,
            created_at, updated_at
          ) VALUES (1, ?, ?, ?, ?, 1, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            journey_level = excluded.journey_level,
            memorized_juz_json = excluded.memorized_juz_json,
            daily_new_goal_pages = excluded.daily_new_goal_pages,
            daily_revision_goal_pages = excluded.daily_revision_goal_pages,
            onboarding_completed = 1,
            onboarding_skipped = excluded.onboarding_skipped,
            updated_at = excluded.updated_at`,
          [
            journeyLevel,
            JSON.stringify(memorizedJuz),
            dailyNewGoalPages,
            dailyRevisionGoalPages,
            input.skipped ? 1 : 0,
            nowIso,
            nowIso,
          ]
        );

        for (const stalePage of pageNumbersToDeleteSeeded) {
          await this.db.runAsync(
            `DELETE FROM fsrs_cards WHERE page_number = ? AND last_grade IS NULL`,
            [stalePage]
          );
        }

        for (const card of cardsToUpsert) {
          await this.db.runAsync(
            `INSERT INTO fsrs_cards (
              card_key, page_number, rub_id, surah, state, stability, difficulty,
              elapsed_days, scheduled_days, learning_steps, reps, lapses, due_at,
              last_review_at, last_grade, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(card_key) DO UPDATE SET
              page_number = excluded.page_number,
              rub_id = excluded.rub_id,
              surah = excluded.surah,
              state = excluded.state,
              stability = excluded.stability,
              difficulty = excluded.difficulty,
              elapsed_days = excluded.elapsed_days,
              scheduled_days = excluded.scheduled_days,
              learning_steps = excluded.learning_steps,
              reps = excluded.reps,
              lapses = excluded.lapses,
              due_at = excluded.due_at,
              last_review_at = excluded.last_review_at,
              updated_at = excluded.updated_at
            WHERE fsrs_cards.last_grade IS NULL`,
            [
              card.cardKey,
              card.pageNumber,
              getPageMeta(card.pageNumber).hizb,
              card.surah,
              card.state,
              card.stability,
              card.difficulty,
              card.elapsedDays,
              card.scheduledDays,
              card.learningSteps,
              card.reps,
              card.lapses,
              card.dueAt,
              card.lastReviewAt,
              card.lastGrade,
              nowIso,
            ]
          );
        }

        // Maintain neutral onboarding starter range for New Memorization when applicable
        await this.db.runAsync(`DELETE FROM hifdh_ranges WHERE id LIKE 'onboarding:%'`);
        if (nextNewPage !== null && dailyNewGoalPages > 0) {
          const spanEnd = Math.min(
            TOTAL_MUSHAF_PAGES,
            nextNewPage + Math.max(0, Math.ceil(dailyNewGoalPages) - 1)
          );
          const surahMeta = getSurahMeta(getPageMeta(nextNewPage).surahs[0] ?? 1);
          const surahLabel = surahMeta?.nameSimple ?? `${getPageMeta(nextNewPage).surahs[0] ?? 1}`;
          const label =
            nextNewPage === spanEnd
              ? `${surahLabel} · ${nextNewPage}`
              : `${surahLabel} · ${nextNewPage}–${spanEnd}`;
          await this.db.runAsync(
            `INSERT INTO hifdh_ranges (
              id, tier, start_page, end_page, label, completed_today,
              last_completed_at, created_at, updated_at
            ) VALUES ('onboarding:new', 'sabaq', ?, ?, ?, 0, NULL, ?, ?)`,
            [nextNewPage, spanEnd, label, nowIso, nowIso]
          );
        }
      });
    });

    const saved = await this.getUserProfile();
    return {
      profile: saved!,
      seededCardsCount: cardsToUpsert.length,
    };
  }

  /**
   * Toggles a single Juz (1..30) in the user's memorized set directly from the
   * Hifdh progress strip while preserving real review history on FSRS cards.
   */
  async toggleMemorizedJuzStatus(
    juz: number,
    now: Date = new Date()
  ): Promise<UserProfileRecord> {
    const safeJuz = Math.max(1, Math.min(30, Math.trunc(juz)));
    const existing = await this.getUserProfile();
    const currentSet = new Set(existing?.memorizedJuz ?? []);
    if (currentSet.has(safeJuz)) {
      currentSet.delete(safeJuz);
    } else {
      currentSet.add(safeJuz);
    }
    const nextJuz = Array.from(currentSet).sort((a, b) => a - b);
    const nextLevel: JourneyLevel =
      nextJuz.length === 0 ? 'starting' : nextJuz.length === 30 ? 'hafiz' : 'partial';

    let nextNewGoal: DailyNewGoalPages =
      existing?.dailyNewGoalPages ?? DEFAULT_DAILY_NEW_GOAL_PAGES;
    if (nextLevel === 'hafiz') {
      nextNewGoal = 0;
    } else if (existing?.journeyLevel === 'hafiz' && nextNewGoal === 0) {
      nextNewGoal = DEFAULT_DAILY_NEW_GOAL_PAGES;
    }

    const res = await this.saveUserProfileAndSeedPlan({
      journeyLevel: nextLevel,
      memorizedJuz: nextJuz,
      dailyNewGoalPages: nextNewGoal,
      dailyRevisionGoalPages:
        existing?.dailyRevisionGoalPages ?? DEFAULT_DAILY_REVISION_GOAL_PAGES,
      skipped: existing?.onboardingSkipped ?? false,
      now,
    });
    return res.profile;
  }

  async getDashboardSummary(now: Date = new Date()): Promise<DashboardSummary> {
    const [ranges, allCards, recentSessions, userProfile] = await Promise.all([
      this.getHifdhRanges(now),
      this.getAllFSRSCards(),
      this.getRecentSessions(10),
      this.getUserProfile(),
    ]);

    const todayPrefix = now.toISOString().slice(0, 10);
    const todayRows = await this.db.getFirstAsync<{
      sessions_cnt: number;
      words_sum: number;
      takrar_sum: number;
    }>(
      `SELECT COUNT(*) as sessions_cnt,
              COALESCE(SUM(words_recited), 0) as words_sum,
              COALESCE(SUM(takrar_clean_count), 0) as takrar_sum
       FROM sessions
       WHERE substr(ended_at, 1, 10) = ?`,
      [todayPrefix]
    );

    const todayPageRows = await this.db.getAllAsync<{
      pages_json: string;
    }>(
      `SELECT pages_json FROM sessions WHERE substr(ended_at, 1, 10) = ? AND words_recited >= 3`,
      [todayPrefix]
    );

    const dueCards = allCards.filter((card) => isFSRSCardDue(card, now));

    const memorizedJuz = userProfile?.memorizedJuz ?? [];
    const memorizedPages = buildMemorizedPagesFromJuz(memorizedJuz);
    const memorizedPageSet = new Set(memorizedPages);

    const completedTodayPages = new Set<number>();
    for (const row of todayPageRows) {
      try {
        const list = JSON.parse(row.pages_json) as unknown;
        if (Array.isArray(list)) {
          for (const p of list) {
            if (typeof p === 'number' && Number.isInteger(p)) {
              completedTodayPages.add(p);
            }
          }
        }
      } catch {
        // ignore malformed row
      }
    }

    let newCompletedToday = 0;
    let revisionCompletedToday = 0;
    for (const p of completedTodayPages) {
      if (memorizedPageSet.has(p)) {
        revisionCompletedToday += 1;
      } else {
        newCompletedToday += 1;
      }
    }

    const journeyLevel: JourneyLevel = userProfile?.journeyLevel ?? 'starting';
    const dailyNewGoalPages: DailyNewGoalPages =
      userProfile?.dailyNewGoalPages ?? DEFAULT_DAILY_NEW_GOAL_PAGES;
    const dailyRevisionGoalPages =
      userProfile?.dailyRevisionGoalPages ?? DEFAULT_DAILY_REVISION_GOAL_PAGES;

    const nextNewPage =
      dailyNewGoalPages > 0
        ? findNextNewMemorizationPage(memorizedPageSet, completedTodayPages)
        : null;
    const nextRevisionPage = dueCards[0]?.pageNumber ?? memorizedPages[0] ?? null;

    const todayPlan: TodayPlanSummary = {
      hasCompletedOnboarding: userProfile?.onboardingCompleted ?? false,
      journeyLevel,
      memorizedJuzCount: memorizedJuz.length,
      memorizedPagesCount: memorizedPages.length,
      dailyNewGoalPages,
      dailyRevisionGoalPages,
      newCompletedToday,
      revisionCompletedToday,
      dueRevisionCount: dueCards.length,
      nextNewPage,
      nextRevisionPage,
    };

    // Compute streak & activity stats across persisted sessions
    const startOf7Days = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6)
    );
    const startOf7Key = startOf7Days.toISOString().slice(0, 10);
    const startOf30Key = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 29)
    )
      .toISOString()
      .slice(0, 10);

    const startOfYearKey = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 364)
    )
      .toISOString()
      .slice(0, 10);

    const [dailyRows, weekPageRows, allSessionStatsRows] = await Promise.all([
      this.db.getAllAsync<{
        day_key: string;
        sessions_cnt: number;
        words_sum: number;
        duration_sum: number;
        errors_sum: number;
      }>(
        `SELECT substr(ended_at, 1, 10) as day_key,
                COUNT(*) as sessions_cnt,
                COALESCE(SUM(words_recited), 0) as words_sum,
                COALESCE(SUM(duration_ms), 0) as duration_sum,
                COALESCE(SUM(confirmed_count), 0) as errors_sum
         FROM sessions
         GROUP BY substr(ended_at, 1, 10)
         ORDER BY day_key ASC`
      ),
      this.db.getAllAsync<{
        day_key: string;
        pages_json: string;
      }>(
        `SELECT substr(ended_at, 1, 10) as day_key, pages_json
         FROM sessions
         WHERE substr(ended_at, 1, 10) >= ? AND words_recited >= 1`,
        [startOf7Key]
      ),
      this.db.getAllAsync<{
        ended_at: string;
        duration_ms: number;
        words_recited: number;
        confirmed_count: number;
        takrar_clean_count: number;
        from_ayah: number | null;
        to_ayah: number | null;
        pages_json: string;
        mode: string;
      }>(
        `SELECT ended_at, duration_ms, words_recited, confirmed_count, takrar_clean_count,
                from_ayah, to_ayah, pages_json, mode
         FROM sessions`
      ),
    ]);

    const dayAggMap = new Map<
      string,
      { sessions: number; words: number; durationMs: number; errors: number; active: boolean }
    >();
    const activeDayKeys: string[] = [];
    let totalDurationMsAllTime = 0;
    let totalWordsAllTime = 0;
    let totalSessionsAllTime = 0;
    let activeDaysLast30 = 0;

    for (const row of dailyRows) {
      if (!row.day_key || row.day_key.length < 10) continue;
      const active = row.words_sum > 0 || row.duration_sum >= 5000;
      dayAggMap.set(row.day_key, {
        sessions: row.sessions_cnt,
        words: row.words_sum,
        durationMs: row.duration_sum,
        errors: row.errors_sum,
        active,
      });
      totalDurationMsAllTime += row.duration_sum;
      totalWordsAllTime += row.words_sum;
      totalSessionsAllTime += row.sessions_cnt;
      if (active) {
        activeDayKeys.push(row.day_key);
        if (row.day_key >= startOf30Key && row.day_key <= todayPrefix) {
          activeDaysLast30 += 1;
        }
      }
    }

    const weekPagesByDay = new Map<string, Set<number>>();
    for (const row of weekPageRows) {
      let set = weekPagesByDay.get(row.day_key);
      if (!set) {
        set = new Set<number>();
        weekPagesByDay.set(row.day_key, set);
      }
      try {
        const list = JSON.parse(row.pages_json) as unknown;
        if (Array.isArray(list)) {
          for (const p of list) {
            if (typeof p === 'number' && Number.isInteger(p)) set.add(p);
          }
        }
      } catch {
        // ignore malformed row
      }
    }

    const activeDaySet = new Set(activeDayKeys);
    let bestStreakDays = 0;
    let runLen = 0;
    let prevEpochDay: number | null = null;
    for (const key of activeDayKeys) {
      const epochDay = Math.floor(Date.parse(`${key}T00:00:00Z`) / 86_400_000);
      if (!Number.isFinite(epochDay)) continue;
      if (prevEpochDay !== null && epochDay === prevEpochDay + 1) {
        runLen += 1;
      } else {
        runLen = 1;
      }
      if (runLen > bestStreakDays) bestStreakDays = runLen;
      prevEpochDay = epochDay;
    }

    const todayUtcMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const yesterdayKey = new Date(todayUtcMidnight - 86_400_000).toISOString().slice(0, 10);
    let currentStreakDays = 0;
    let streakCursorMs = activeDaySet.has(todayPrefix)
      ? todayUtcMidnight
      : activeDaySet.has(yesterdayKey)
        ? todayUtcMidnight - 86_400_000
        : -1;
    while (streakCursorMs > 0) {
      const k = new Date(streakCursorMs).toISOString().slice(0, 10);
      if (!activeDaySet.has(k)) break;
      currentStreakDays += 1;
      streakCursorMs -= 86_400_000;
    }

    const last7Days: DailyActivityDay[] = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const d = new Date(todayUtcMidnight - offset * 86_400_000);
      const dateKey = d.toISOString().slice(0, 10);
      const agg = dayAggMap.get(dateKey);
      last7Days.push({
        dateKey,
        weekdayIndex: d.getUTCDay(),
        wordsRecited: agg?.words ?? 0,
        durationMs: agg?.durationMs ?? 0,
        pagesCount: weekPagesByDay.get(dateKey)?.size ?? 0,
        sessionsCount: agg?.sessions ?? 0,
        active: agg?.active ?? false,
      });
    }

    const todayAgg = dayAggMap.get(todayPrefix);
    const todayWords = todayAgg?.words ?? 0;
    const todayAccuracyPct =
      todayWords > 0
        ? Math.max(0, Math.min(100, Math.round(((todayWords - (todayAgg?.errors ?? 0)) / todayWords) * 100)))
        : null;
    const reviewedPagesCount = allCards.filter((c) => c.reps > 0 || c.lastReviewAt !== null).length;

    const computePeriodStats = (period: StatsPeriod, minDayKey: string): PeriodActivityStats => {
      let engagementMs = 0;
      let recitationTimeMs = 0;
      let words = 0;
      let errors = 0;
      let cleanRepeats = 0;
      let versesRecited = 0;
      const pagesSet = new Set<number>();

      for (const s of allSessionStatsRows) {
        const dayKey = s.ended_at ? s.ended_at.slice(0, 10) : '';
        if (minDayKey && dayKey < minDayKey) continue;
        engagementMs += s.duration_ms || 0;
        if (s.mode !== 'listen') {
          recitationTimeMs += s.duration_ms || 0;
        }
        words += s.words_recited || 0;
        errors += s.confirmed_count || 0;
        cleanRepeats += s.takrar_clean_count || 0;
        if (s.words_recited > 0) {
          if (s.from_ayah !== null && s.to_ayah !== null && s.to_ayah >= s.from_ayah) {
            versesRecited += Math.min(
              s.to_ayah - s.from_ayah + 1,
              Math.max(1, Math.round(s.words_recited / 10))
            );
          } else {
            versesRecited += Math.max(1, Math.round(s.words_recited / 12));
          }
        }
        try {
          const list = JSON.parse(s.pages_json) as unknown;
          if (Array.isArray(list)) {
            for (const p of list) {
              if (typeof p === 'number' && Number.isInteger(p)) pagesSet.add(p);
            }
          }
        } catch {
          // ignore malformed pages_json
        }
      }

      const dailyCombinedGoal = Math.max(1, dailyNewGoalPages + dailyRevisionGoalPages);
      const completionPct =
        period === 'lifetime'
          ? Math.min(
              100,
              Math.round((Math.max(memorizedPages.length, pagesSet.size) / TOTAL_MUSHAF_PAGES) * 100)
            )
          : period === 'year'
            ? Math.min(100, Math.round((pagesSet.size / TOTAL_MUSHAF_PAGES) * 100))
            : period === 'month'
              ? Math.min(100, Math.round((pagesSet.size / (dailyCombinedGoal * 30)) * 100))
              : period === 'week'
                ? Math.min(100, Math.round((pagesSet.size / (dailyCombinedGoal * 7)) * 100))
                : Math.min(100, Math.round((pagesSet.size / dailyCombinedGoal) * 100));

      return {
        engagementMs,
        completionPct,
        versesRecited,
        recitationTimeMs,
        streakDays:
          period === 'lifetime' || period === 'year' ? bestStreakDays : currentStreakDays,
        deedsEstimated: Math.round(words * 43),
        pagesPracticed: pagesSet.size,
        cleanRepeats,
        cleanAccuracyPct:
          words > 0 ? Math.max(0, Math.min(100, Math.round(((words - errors) / words) * 100))) : null,
      };
    };

    const statsByPeriod: Record<StatsPeriod, PeriodActivityStats> = {
      day: computePeriodStats('day', todayPrefix),
      week: computePeriodStats('week', startOf7Key),
      month: computePeriodStats('month', startOf30Key),
      year: computePeriodStats('year', startOfYearKey),
      lifetime: computePeriodStats('lifetime', ''),
    };

    const activity: ActivitySummary = {
      currentStreakDays,
      bestStreakDays,
      activeDaysLast30,
      totalMinutesAllTime: Math.round(totalDurationMsAllTime / 60_000),
      totalWordsAllTime,
      totalSessionsAllTime,
      todayMinutes: Math.round((todayAgg?.durationMs ?? 0) / 60_000),
      todayAccuracyPct,
      reviewedPagesCount,
      last7Days,
      statsByPeriod,
    };

    return {
      sabaqRanges: ranges.filter((r) => r.tier === 'sabaq'),
      sabqiRanges: ranges.filter((r) => r.tier === 'sabqi'),
      manzilRanges: ranges.filter((r) => r.tier === 'manzil'),
      dueCards,
      totalCards: allCards.length,
      todaySessionsCount: todayRows?.sessions_cnt ?? 0,
      todayWordsRecited: todayRows?.words_sum ?? 0,
      todayTakrarClean: todayRows?.takrar_sum ?? 0,
      recentSessions,
      userProfile,
      todayPlan,
      inProgressJuz: (() => {
        const memorizedJuzSet = new Set(memorizedJuz);
        const touchedJuz = new Set<number>();
        for (const card of allCards) {
          if (card.reps > 0 || card.lastReviewAt !== null) {
            const j = getPageMeta(card.pageNumber).juz;
            if (!memorizedJuzSet.has(j)) touchedJuz.add(j);
          }
        }
        for (const row of allSessionStatsRows) {
          if ((row.words_recited || 0) <= 0) continue;
          try {
            const pages = JSON.parse(row.pages_json) as unknown;
            if (Array.isArray(pages)) {
              for (const p of pages) {
                if (typeof p === 'number' && Number.isInteger(p) && p >= 1 && p <= TOTAL_MUSHAF_PAGES) {
                  const j = getPageMeta(p).juz;
                  if (!memorizedJuzSet.has(j)) touchedJuz.add(j);
                }
              }
            }
          } catch {
            // ignore malformed row
          }
        }
        return Array.from(touchedJuz).sort((a, b) => a - b);
      })(),
      activity,
      tajweedFocus7d: await this.getTajweedFocusSummary(7, 3),
    };
  }

  async recordPronunciationSlips(
    slips: readonly PronunciationSlipRecordInput[]
  ): Promise<void> {
    if (slips.length === 0) return;
    await this.init();
    const nowIso = new Date().toISOString();
    await this.enqueueWrite(async () => {
      await this.db.withTransactionAsync(async () => {
        for (const slip of slips) {
          await this.db.runAsync(
            `INSERT OR IGNORE INTO pronunciation_events (
              id, session_id, surah, ayah, word, page_number, rule_group, error_class, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              slip.id,
              slip.sessionId ?? null,
              slip.surah,
              slip.ayah,
              slip.word,
              clampPage(slip.pageNumber),
              slip.ruleGroup,
              slip.errorClass,
              slip.createdAt ?? nowIso,
            ]
          );
        }
      });
    });
  }

  async deletePronunciationSlip(id: string): Promise<void> {
    if (!id) return;
    await this.init();
    await this.enqueueWrite(async () => {
      await this.db.runAsync(`DELETE FROM pronunciation_events WHERE id = ?`, [id]);
    });
  }

  async getTajweedFocusSummary(days = 7, limit = 3): Promise<TajweedFocusItem[]> {
    await this.init();
    const cutoff = new Date(Date.now() - Math.max(1, days) * 86_400_000).toISOString();
    const rows = await this.db.getAllAsync<{ rule_group: string; cnt: number }>(
      `SELECT rule_group, COUNT(*) as cnt
       FROM pronunciation_events
       WHERE created_at >= ?
       GROUP BY rule_group
       ORDER BY cnt DESC, MAX(created_at) DESC
       LIMIT ?`,
      [cutoff, Math.max(1, limit)]
    );
    return rows
      .filter((r) => r.cnt > 0)
      .map((r) => ({
        ruleGroup: r.rule_group as PronunciationRuleGroup,
        count: Number(r.cnt) || 0,
      }));
  }
}

export function wrapExpoDatabase(db: SQLite.SQLiteDatabase): SQLiteExecutor {
  return {
    execAsync: (sql) => db.execAsync(sql),
    runAsync: async (sql, params = []) => {
      await db.runAsync(sql, params as SQLite.SQLiteBindParams);
    },
    getFirstAsync: <T>(sql: string, params: unknown[] = []) =>
      db.getFirstAsync<T>(sql, params as SQLite.SQLiteBindParams),
    getAllAsync: <T>(sql: string, params: unknown[] = []) =>
      db.getAllAsync<T>(sql, params as SQLite.SQLiteBindParams),
    withTransactionAsync: (task) => db.withExclusiveTransactionAsync(task),
  };
}

let singletonPromise: Promise<RatilDatabase> | null = null;

export async function getRatilDatabase(): Promise<RatilDatabase> {
  if (!singletonPromise) {
    singletonPromise = (async () => {
      const nativeDb = await SQLite.openDatabaseAsync('ratil.db');
      const wrapped = new RatilDatabase(wrapExpoDatabase(nativeDb));
      await wrapped.init();
      return wrapped;
    })();
  }
  return singletonPromise;
}
