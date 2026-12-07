import { describe, expect, it } from 'vitest';
import { RatilDatabase, wrapExpoDatabase } from '@/data/db';
import { getAyahWordsForPreview, getPageForAyah, TOTAL_MUSHAF_PAGES } from '@/data/mushafRepository';
import { MockSQLiteDatabase } from '@/engine/__tests__/mocks/expo-sqlite';
import {
  buildMemorizedPagesFromJuz,
  buildSeededFsrsCardsPlan,
  computeJuzListFromMode,
  estimateKhatmaDays,
  findNextNewMemorizationPage,
  getJuzSpanSummary,
  inferJuzModeFromList,
  normalizeDailyNewGoalPages,
  normalizeMemorizedJuz,
} from '@/hifdh/dailyPlan';
import { createSessionReducerState, reduceSessionEvent } from '@/hifdh/sessionReducer';

function makeDb() {
  const sqlite = new MockSQLiteDatabase(':memory:');
  return new RatilDatabase(wrapExpoDatabase(sqlite as never));
}

describe('Phase 2 Onboarding Quiz & Seeded Daily Plan', () => {
  it('seeds Just Starting onboarding profile with Today new memorization page and empty revision queue', async () => {
    const db = makeDb();
    await db.init();
    const now = new Date('2026-12-06T09:00:00Z');

    const { profile, seededCardsCount } = await db.saveUserProfileAndSeedPlan({
      journeyLevel: 'starting',
      memorizedJuz: [],
      dailyNewGoalPages: 1,
      dailyRevisionGoalPages: 5,
      skipped: false,
      now,
    });

    expect(profile.journeyLevel).toBe('starting');
    expect(profile.memorizedJuz).toEqual([]);
    expect(profile.dailyNewGoalPages).toBe(1);
    expect(profile.dailyRevisionGoalPages).toBe(5);
    expect(profile.onboardingCompleted).toBe(true);
    expect(profile.onboardingSkipped).toBe(false);
    expect(seededCardsCount).toBe(0);

    const summary = await db.getDashboardSummary(now);
    expect(summary.dueCards).toHaveLength(0);
    expect(summary.todayPlan.nextNewPage).toBe(1);
    expect(summary.todayPlan.nextRevisionPage).toBeNull();
    expect(summary.sabaqRanges[0]?.startPage).toBe(1);
  });

  it('seeds Partially Memorized Juz cards staggered by daily revision goal and finds next unmemorized page', async () => {
    const db = makeDb();
    await db.init();
    const now = new Date('2026-12-06T09:00:00Z');

    // Select Juz 1 & Juz 30
    const { profile, seededCardsCount } = await db.saveUserProfileAndSeedPlan({
      journeyLevel: 'partial',
      memorizedJuz: [30, 1, 30], // unordered & duplicate should normalize
      dailyNewGoalPages: 0.5,
      dailyRevisionGoalPages: 10,
      now,
    });

    const expectedPages = buildMemorizedPagesFromJuz([1, 30]);
    expect(profile.memorizedJuz).toEqual([1, 30]);
    expect(seededCardsCount).toBe(expectedPages.length);

    const summary = await db.getDashboardSummary(now);
    // Today's batch should immediately contain exactly the first 10 due revision pages
    expect(summary.dueCards).toHaveLength(10);
    expect(summary.dueCards[0]?.pageNumber).toBe(1);
    expect(summary.todayPlan.dueRevisionCount).toBe(10);
    expect(summary.todayPlan.nextRevisionPage).toBe(1);
    // Lowest unmemorized page after Juz 1 (pages 1..21) is Page 22 (Juz 2)
    expect(summary.todayPlan.nextNewPage).toBe(22);
    expect(summary.totalCards).toBe(expectedPages.length);
  });

  it('Full Hafiz auto-marks all 30 Juz, sets Revision only, and seeds all 604 pages quickly', async () => {
    const db = makeDb();
    await db.init();
    const now = new Date('2026-12-06T09:00:00Z');

    expect(normalizeMemorizedJuz('hafiz', [])).toHaveLength(30);
    expect(normalizeDailyNewGoalPages('hafiz', 2)).toBe(0);

    const t0 = performance.now();
    const { profile, seededCardsCount } = await db.saveUserProfileAndSeedPlan({
      journeyLevel: 'hafiz',
      memorizedJuz: [],
      dailyNewGoalPages: 2, // should auto-coerce to 0 (revision only)
      dailyRevisionGoalPages: 20, // 1 Juz/day
      now,
    });
    const elapsedMs = performance.now() - t0;

    expect(profile.memorizedJuz).toHaveLength(30);
    expect(profile.dailyNewGoalPages).toBe(0);
    expect(seededCardsCount).toBe(TOTAL_MUSHAF_PAGES);
    expect(elapsedMs).toBeLessThan(2000);

    const summary = await db.getDashboardSummary(now);
    expect(summary.dueCards).toHaveLength(20);
    expect(summary.todayPlan.nextNewPage).toBeNull();
    expect(summary.todayPlan.nextRevisionPage).toBe(1);
    expect(summary.sabaqRanges).toHaveLength(0);
  });

  it('preserves user-reviewed FSRS history when editing onboarding plan later', async () => {
    const db = makeDb();
    await db.init();
    const day0 = new Date('2026-12-06T09:00:00Z');

    const targetPage = getPageForAyah(100, 1);

    // Simulate user actually reciting Surah 100 cleanly before editing plan
    let reducer = createSessionReducerState({
      hesitationThresholdMs: 2500,
      activePassage: { surah: 100, fromAyah: 1, toAyah: 5 },
      startedAtMs: 1000,
    });
    for (let w = 1; w <= 4; w++) {
      reducer = reduceSessionEvent(reducer, {
        type: 'position',
        v: 1,
        timeMs: 1000 + w * 400,
        referenceVersion: '3',
        expected: { surah: 100, ayah: 1, word: w },
        state: 'locked',
        observed: [
          {
            word: { surah: 100, ayah: 1, word: w },
            span: {
              start: { surah: 100, ayah: 1, word: 1 },
              end: { surah: 100, ayah: 1, word: w },
            },
            confidence: 0.95,
            cost: 0.03,
            per: 0.01,
          },
        ],
      });
    }
    await db.saveSessionTelemetry({
      sessionId: 'real_session_juz30',
      mode: 'memorize',
      primaryPage: targetPage,
      summary: reducer,
      startedAt: day0,
      endedAt: day0,
    });

    // Save Partial plan covering Juz 30
    await db.saveUserProfileAndSeedPlan({
      journeyLevel: 'partial',
      memorizedJuz: [30],
      dailyNewGoalPages: 1,
      dailyRevisionGoalPages: 5,
      now: day0,
    });

    const reviewedCard = await db.getFSRSCard(targetPage);
    expect(reviewedCard).not.toBeNull();
    expect(reviewedCard?.lastGrade).toBe('Easy');

    // Pure helper verifies nextNewPage calculation skips completed today pages too
    const nextAfterToday = findNextNewMemorizationPage(new Set([582, 583]), new Set([1]));
    expect(nextAfterToday).toBe(2);

    const plan = buildSeededFsrsCardsPlan({
      memorizedPages: [targetPage, targetPage + 1],
      dailyRevisionGoalPages: 1,
      existingCards: new Map([[targetPage, reviewedCard!]]),
      now: day0,
    });
    // Should not overwrite user-reviewed card
    expect(plan.cardsToUpsert.some((c) => c.pageNumber === targetPage)).toBe(false);
    expect(plan.cardsToUpsert.some((c) => c.pageNumber === targetPage + 1)).toBe(true);
  });

  it('computes and infers smart Juz ranges and resolves exact Surah boundary metadata', () => {
    expect(computeJuzListFromMode('from-end', 1)).toEqual([30]);
    expect(computeJuzListFromMode('from-end', 3)).toEqual([28, 29, 30]);
    expect(computeJuzListFromMode('from-start', 5)).toEqual([1, 2, 3, 4, 5]);
    expect(computeJuzListFromMode('range', 1, 14, 12)).toEqual([12, 13, 14]);
    expect(computeJuzListFromMode('from-end', 99)).toHaveLength(30);

    expect(inferJuzModeFromList([28, 29, 30])).toEqual({
      mode: 'from-end',
      count: 3,
      rangeFrom: 28,
      rangeTo: 30,
    });
    expect(inferJuzModeFromList([1, 2, 3, 4, 5])).toEqual({
      mode: 'from-start',
      count: 5,
      rangeFrom: 1,
      rangeTo: 5,
    });
    expect(inferJuzModeFromList([12, 13, 14])).toEqual({
      mode: 'range',
      count: 3,
      rangeFrom: 12,
      rangeTo: 14,
    });
    expect(inferJuzModeFromList([])).toEqual({
      mode: 'from-end',
      count: 1,
      rangeFrom: 30,
      rangeTo: 30,
    });

    const juz30 = getJuzSpanSummary([30]);
    expect(juz30).toEqual({
      juzCount: 1,
      startJuz: 30,
      endJuz: 30,
      firstSurahId: 78,
      lastSurahId: 114,
      pageCount: buildMemorizedPagesFromJuz([30]).length,
    });

    const firstFive = getJuzSpanSummary(computeJuzListFromMode('from-start', 5));
    expect(firstFive).toEqual({
      juzCount: 5,
      startJuz: 1,
      endJuz: 5,
      firstSurahId: 1,
      lastSurahId: 4,
      pageCount: buildMemorizedPagesFromJuz([1, 2, 3, 4, 5]).length,
    });

    expect(getJuzSpanSummary([])).toBeNull();
  });

  it('computes real daily streaks, 7-day rhythm bars, and accuracy from persisted sessions', async () => {
    const db = makeDb();
    const recordDay = async (id: string, iso: string, words: number, mistakeCount = 0) => {
      let reducer = createSessionReducerState({
        hesitationThresholdMs: 2500,
        activePassage: { surah: 78, fromAyah: 1, toAyah: 5 },
        startedAtMs: 1000,
      });
      for (let w = 1; w <= words; w += 1) {
        reducer = reduceSessionEvent(reducer, {
          type: 'position',
          v: 1,
          timeMs: 1000 + w * 400,
          referenceVersion: '3',
          expected: { surah: 78, ayah: 1, word: w },
          state: 'locked',
          observed: [
            {
              word: { surah: 78, ayah: 1, word: w },
              span: {
                start: { surah: 78, ayah: 1, word: 1 },
                end: { surah: 78, ayah: 1, word: w },
              },
              confidence: 0.95,
              cost: 0.03,
              per: 0.01,
            },
          ],
        });
        if (w <= mistakeCount) {
          reducer = reduceSessionEvent(reducer, {
            type: 'checker',
            v: 1,
            id: `${id}_err_${w}`,
            timeMs: 1050 + w * 400,
            state: 'confirmed',
            errorClass: 'wrong_word',
            location: { surah: 78, ayah: 1, word: w },
            confidence: 0.88,
          });
        }
      }
      const start = new Date(iso);
      const end = new Date(start.getTime() + 120_000);
      await db.saveSessionTelemetry({
        sessionId: id,
        mode: 'memorize',
        primaryPage: 582,
        summary: reducer,
        startedAt: start,
        endedAt: end,
      });
    };

    await recordDay('s1', '2026-12-01T10:00:00Z', 10, 0);
    await recordDay('s2', '2026-12-02T10:00:00Z', 15, 0);
    // Gap on Dec 3
    await recordDay('s4', '2026-12-04T10:00:00Z', 20, 0);
    await recordDay('s5', '2026-12-05T10:00:00Z', 25, 0);
    await recordDay('s6', '2026-12-06T10:00:00Z', 20, 2);

    const summary = await db.getDashboardSummary(new Date('2026-12-06T18:00:00Z'));
    expect(summary.activity.currentStreakDays).toBe(3);
    expect(summary.activity.bestStreakDays).toBe(3);
    expect(summary.activity.activeDaysLast30).toBe(5);
    expect(summary.activity.totalWordsAllTime).toBe(90);
    expect(summary.activity.todayAccuracyPct).toBe(90);
    expect(summary.activity.last7Days).toHaveLength(7);
    expect(summary.activity.last7Days[6]).toMatchObject({
      dateKey: '2026-12-06',
      wordsRecited: 20,
      pagesCount: 1,
      active: true,
    });
    expect(summary.activity.last7Days[3]).toMatchObject({
      dateKey: '2026-12-03',
      wordsRecited: 0,
      active: false,
    });

    expect(summary.activity.statsByPeriod.day.engagementMs).toBe(9_000);
    expect(summary.activity.statsByPeriod.day.deedsEstimated).toBe(20 * 43);
    expect(summary.activity.statsByPeriod.day.cleanAccuracyPct).toBe(90);
    expect(summary.activity.statsByPeriod.lifetime.engagementMs).toBe(41_000);
    expect(summary.activity.statsByPeriod.lifetime.deedsEstimated).toBe(90 * 43);
    expect(summary.activity.statsByPeriod.lifetime.streakDays).toBe(3);
    expect(summary.activity.statsByPeriod.lifetime.pagesPracticed).toBe(1);

    // Flexible daily new memorization goal + Khatma duration calculation
    expect(normalizeDailyNewGoalPages('starting', 5)).toBe(5);
    expect(normalizeDailyNewGoalPages('partial', 20)).toBe(20);
    expect(normalizeDailyNewGoalPages('starting', 99)).toBe(40);
    expect(estimateKhatmaDays(604, 1)).toBe(604);
    expect(estimateKhatmaDays(604, 20)).toBe(31);
    expect(estimateKhatmaDays(500, 5)).toBe(100);
    expect(estimateKhatmaDays(500, 0)).toBeNull();
  });

  it('toggles single memorized Juz status, derives in-progress Juz, and ranks top 5 Needs Review ayahs with preview text', async () => {
    const db = makeDb();
    await db.init();
    const now = new Date('2026-12-07T08:00:00Z');

    // Start with Juz 30 memorized
    await db.saveUserProfileAndSeedPlan({
      journeyLevel: 'partial',
      memorizedJuz: [30],
      dailyNewGoalPages: 1,
      dailyRevisionGoalPages: 5,
      now,
    });

    // Record sessions in Juz 1 (page 2) and mistake/hesitation events across 6 ayahs
    let sPage2 = createSessionReducerState({
      hesitationThresholdMs: 2500,
      activePassage: { surah: 2, fromAyah: 1, toAyah: 7 },
      startedAtMs: 1000,
    });
    let cursorTimeMs = 1500;
    const recordWordAndErrors = (
      ayah: number,
      confirmedCount: number,
      hesitationCount: number
    ) => {
      cursorTimeMs += 200;
      sPage2 = reduceSessionEvent(sPage2, {
        type: 'position',
        v: 1,
        timeMs: cursorTimeMs,
        referenceVersion: '3',
        expected: { surah: 2, ayah, word: 1 },
        state: 'locked',
        observed: [
          {
            word: { surah: 2, ayah, word: 1 },
            span: { start: { surah: 2, ayah, word: 1 }, end: { surah: 2, ayah, word: 1 } },
            confidence: 0.94,
            cost: 0.04,
            per: 0.01,
          },
        ],
      });
      for (let h = 0; h < hesitationCount; h++) {
        cursorTimeMs += 3200;
        const targetWord = h + 2;
        sPage2 = reduceSessionEvent(sPage2, {
          type: 'position',
          v: 1,
          timeMs: cursorTimeMs,
          referenceVersion: '3',
          expected: { surah: 2, ayah, word: targetWord },
          state: 'locked',
          observed: [
            {
              word: { surah: 2, ayah, word: targetWord },
              span: {
                start: { surah: 2, ayah, word: 1 },
                end: { surah: 2, ayah, word: targetWord },
              },
              confidence: 0.94,
              cost: 0.04,
              per: 0.01,
            },
          ],
        });
      }
      for (let i = 0; i < confirmedCount; i++) {
        cursorTimeMs += 50;
        sPage2 = reduceSessionEvent(sPage2, {
          type: 'checker',
          v: 1,
          id: `err_${ayah}_${i}`,
          timeMs: cursorTimeMs,
          state: 'confirmed',
          errorClass: 'wrong_word',
          location: { surah: 2, ayah, word: 2 },
          confidence: 0.9,
        });
      }
    };

    recordWordAndErrors(2, 3, 0); // weight 6
    recordWordAndErrors(3, 2, 1); // weight 5
    recordWordAndErrors(4, 1, 1); // weight 3
    recordWordAndErrors(5, 1, 0); // weight 2
    recordWordAndErrors(6, 0, 2); // weight 2
    recordWordAndErrors(7, 0, 1); // weight 1 (6th — trimmed by default limit 5)

    await db.saveSessionTelemetry({
      sessionId: 'juz1_rev',
      mode: 'memorize',
      primaryPage: 2,
      summary: sPage2,
      startedAt: new Date('2026-12-07T07:50:00Z'),
      endedAt: now,
    });

    const summaryBeforeToggle = await db.getDashboardSummary(now);
    expect(summaryBeforeToggle.userProfile?.memorizedJuz).toEqual([30]);
    expect(summaryBeforeToggle.inProgressJuz).toEqual([1]);

    // Toggling Juz 1 marks it memorized and moves it out of inProgressJuz
    const toggledOn = await db.toggleMemorizedJuzStatus(1, now);
    expect(toggledOn.memorizedJuz).toEqual([1, 30]);
    expect(toggledOn.journeyLevel).toBe('partial');

    const summaryAfterToggle = await db.getDashboardSummary(now);
    expect(summaryAfterToggle.inProgressJuz).toEqual([]);

    // Toggling Juz 1 off restores Juz 1 to in-progress (history preserved)
    const toggledOff = await db.toggleMemorizedJuzStatus(1, now);
    expect(toggledOff.memorizedJuz).toEqual([30]);
    const summaryRestored = await db.getDashboardSummary(now);
    expect(summaryRestored.inProgressJuz).toEqual([1]);

    // Needs Review ranks top 5 ayahs by weighted severity (mistakes*2 + hesitations)
    const needsReview = await db.getNeedsReviewAyahs({ limit: 5 });
    expect(needsReview).toHaveLength(5);
    expect(needsReview[0]).toMatchObject({
      surah: 2,
      ayah: 2,
      mistakeCount: 3,
      hesitationCount: 0,
      focusWord: 2,
    });
    expect(needsReview[1]).toMatchObject({
      surah: 2,
      ayah: 3,
      mistakeCount: 2,
      hesitationCount: 1,
    });
    expect(needsReview.some((entry) => entry.ayah === 7)).toBe(false);

    // Native Uthmanic ayah word preview helper returns clean Arabic tokens for rendering
    const preview = getAyahWordsForPreview(2, 2, 2);
    expect(preview.page).toBe(2);
    expect(preview.words.length).toBeGreaterThanOrEqual(7);
    expect(preview.words[1]?.text.length).toBeGreaterThan(0);
  });
});
