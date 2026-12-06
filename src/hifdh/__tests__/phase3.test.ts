import { describe, expect, it } from 'vitest';
import { Rating } from 'ts-fsrs';
import type { CheckerEvent, PositionEvent } from '@tilawa/core';
import { AudioCoalescingPump, SpeechGate } from '@/engine/RecitationEngineAdapter';
import { RatilDatabase, wrapExpoDatabase } from '@/data/db';
import { getPageForAyah } from '@/data/mushafRepository';
import { MockSQLiteDatabase } from '@/engine/__tests__/mocks/expo-sqlite';
import {
  computePageStabilityScore,
  getPageStabilityTier,
  gradeFromSessionTelemetry,
  isFSRSCardDue,
  pageCardKey,
  scheduleFSRSCard,
} from '@/hifdh/fsrsScheduler';
import {
  buildMutashabihatComparison,
  detectMutashabihatSlip,
  getMutashabihatForAyah,
  getMutashabihatPairCount,
} from '@/hifdh/mutashabihatDetector';
import {
  createSessionReducerState,
  reduceEventStream,
  reduceSessionEvent,
} from '@/hifdh/sessionReducer';

function makePos(
  surah: number,
  ayah: number,
  word: number,
  timeMs: number,
  observedExtras: { surah: number; ayah: number; word: number; confidence?: number }[] = []
): PositionEvent {
  return {
    type: 'position',
    v: 1,
    timeMs,
    referenceVersion: 'v3',
    expected: { surah, ayah, word },
    state: 'locked',
    observed: [
      {
        word: { surah, ayah, word },
        span: { start: { surah, ayah, word: 1 }, end: { surah, ayah, word } },
        confidence: 0.94,
        cost: 0.05,
        per: 0.02,
      },
      ...observedExtras.map((ex) => ({
        word: { surah: ex.surah, ayah: ex.ayah, word: ex.word },
        span: {
          start: { surah: ex.surah, ayah: ex.ayah, word: 1 },
          end: { surah: ex.surah, ayah: ex.ayah, word: ex.word },
        },
        confidence: ex.confidence ?? 0.85,
        cost: 0.12,
        per: 0.05,
      })),
    ],
  };
}

function makeChecker(
  id: string,
  state: CheckerEvent['state'],
  errorClass: CheckerEvent['errorClass'],
  surah: number,
  ayah: number,
  word: number,
  timeMs: number,
  extra?: Partial<CheckerEvent>
): CheckerEvent {
  return {
    type: 'checker',
    v: 1,
    id,
    timeMs,
    state,
    errorClass,
    location: { surah, ayah, word },
    confidence: 0.88,
    ...extra,
  };
}

describe('Phase 3: sessionReducer Takrar, Hesitation & Synthetic Benchmark', () => {
  const synthWordCounts = (_surah: number, ayah: number) => (ayah === 1 ? 5 : 6);

  it('increments clean Takrar only on full target completion before restart', () => {
    const events: (PositionEvent | CheckerEvent)[] = [
      // Pass 1 clean completion (words 1..5, then back to 1)
      makePos(1, 1, 1, 400),
      makePos(1, 1, 2, 800),
      makePos(1, 1, 3, 1200),
      makePos(1, 1, 4, 1600),
      makePos(1, 1, 5, 2000),
      // Restart pass 2
      makePos(1, 1, 1, 2600),
      makePos(1, 1, 2, 3000),
      makePos(1, 1, 3, 3400),
      makePos(1, 1, 4, 3800),
      makePos(1, 1, 5, 4200),
      // Restart pass 3
      makePos(1, 1, 1, 4800),
    ];

    const state = reduceEventStream(events, {
      takrarTarget: { surah: 1, fromAyah: 1, toAyah: 1, goalCount: 5 },
      getAyahWordCount: synthWordCounts,
    });

    expect(state.takrarCleanCount).toBe(2);
    expect(state.takrarStumbleCount).toBe(0);
    expect(state.takrarLogs.map((l) => l.kind)).toEqual(['clean', 'clean']);
  });

  it('classifies backward jump after suspected or confirmed mid-ayah mistake as stumble_restart', () => {
    const events: (PositionEvent | CheckerEvent)[] = [
      makePos(2, 1, 1, 500),
      makePos(2, 1, 2, 900),
      makePos(2, 1, 3, 1300),
      makeChecker('chk1', 'suspected', 'wrong_word', 2, 1, 3, 1450),
      // Restarts immediately mid-ayah without finishing word 5
      makePos(2, 1, 1, 2000),
      // Now finishes cleanly on pass 2 and restarts
      makePos(2, 1, 2, 2400),
      makePos(2, 1, 3, 2800),
      makePos(2, 1, 4, 3200),
      makePos(2, 1, 5, 3600),
      makePos(2, 1, 1, 4100),
      // Even if reaching word 5 later, if confirmed occurred right before restart:
      makePos(2, 1, 2, 4500),
      makePos(2, 1, 3, 4900),
      makePos(2, 1, 4, 5300),
      makeChecker('chk2', 'confirmed', 'wrong_word', 2, 1, 4, 5400),
      makePos(2, 1, 5, 5800),
      makePos(2, 1, 1, 6300),
    ];

    const state = reduceEventStream(events, {
      takrarTarget: { surah: 2, fromAyah: 1, toAyah: 1, goalCount: 5 },
      getAyahWordCount: synthWordCounts,
    });

    expect(state.takrarCleanCount).toBe(1);
    expect(state.takrarStumbleCount).toBe(2);
    expect(state.takrarLogs.map((l) => l.kind)).toEqual([
      'stumble_restart',
      'clean',
      'stumble_restart',
    ]);
  });

  it('never penalizes Takrar completion when a suspected suspicion ends uncertain', () => {
    const events: (PositionEvent | CheckerEvent)[] = [
      makePos(2, 1, 1, 300),
      makePos(2, 1, 2, 700),
      makeChecker('chk_unc', 'suspected', 'wrong_word', 2, 1, 2, 850),
      makeChecker('chk_unc', 'uncertain', 'wrong_word', 2, 1, 2, 1050),
      makePos(2, 1, 3, 1200),
      makePos(2, 1, 4, 1600),
      makePos(2, 1, 5, 2000),
      makePos(2, 1, 1, 2600),
    ];

    const state = reduceEventStream(events, {
      takrarTarget: { surah: 2, fromAyah: 1, toAyah: 1, goalCount: 5 },
      getAyahWordCount: synthWordCounts,
    });

    expect(state.takrarCleanCount).toBe(1);
    expect(state.takrarStumbleCount).toBe(0);
    expect(state.uncertainCount).toBe(1);
    expect(state.confirmedCount).toBe(0);
  });

  it('achieves >95% accuracy across 40 mixed synthetic Takrar and Stumble loops', () => {
    let state = createSessionReducerState({
      takrarTarget: { surah: 10, fromAyah: 1, toAyah: 2, goalCount: 50 },
      getAyahWordCount: synthWordCounts,
    });
    const opts = { getAyahWordCount: synthWordCounts };
    const expectedKinds: ('clean' | 'stumble_restart')[] = [];
    let t = 0;

    for (let trial = 0; trial < 40; trial++) {
      const shouldStumble = trial % 3 === 1;
      expectedKinds.push(shouldStumble ? 'stumble_restart' : 'clean');

      // Start ayah 1
      for (let w = 1; w <= 5; w++) {
        t += 450;
        state = reduceSessionEvent(state, makePos(10, 1, w, t), opts);
      }

      if (shouldStumble) {
        // Stumble mid-ayah 2 at word 3 and restart without finishing ayah 2
        for (let w = 1; w <= 3; w++) {
          t += 450;
          state = reduceSessionEvent(state, makePos(10, 2, w, t), opts);
        }
        t += 150;
        state = reduceSessionEvent(
          state,
          makeChecker(`stumble_${trial}`, 'suspected', 'omitted_word', 10, 2, 3, t),
          opts
        );
      } else {
        // Complete all 6 words of ayah 2 cleanly
        for (let w = 1; w <= 6; w++) {
          t += 450;
          state = reduceSessionEvent(state, makePos(10, 2, w, t), opts);
        }
      }

      // Loop restart to ayah 1 word 1
      t += 700;
      state = reduceSessionEvent(state, makePos(10, 1, 1, t), opts);
    }

    expect(state.takrarLogs.length).toBe(expectedKinds.length);
    let matches = 0;
    for (let i = 0; i < expectedKinds.length; i++) {
      if (state.takrarLogs[i]!.kind === expectedKinds[i]) matches++;
    }
    expect(matches / expectedKinds.length).toBeGreaterThanOrEqual(0.95);
    expect(state.takrarCleanCount).toBe(27);
    expect(state.takrarStumbleCount).toBe(13);
  });

  it('tracks mid-ayah hesitation latency and ignores ayah-boundary breath pauses', () => {
    const events: PositionEvent[] = [
      makePos(1, 1, 1, 500),
      makePos(1, 1, 2, 1000),
      // 2900ms pause mid-ayah on 1:1:3 -> should log hesitation
      makePos(1, 1, 3, 3900),
      makePos(1, 1, 4, 4300),
      // 4200ms breath pause entering new ayah 1:2:1 -> must be ignored!
      makePos(1, 2, 1, 8500),
      makePos(1, 2, 2, 8900),
    ];

    const state = reduceEventStream(events, {
      hesitationThresholdMs: 2500,
    });

    expect(state.hesitationCount).toBe(1);
    expect(state.wordEvents).toHaveLength(1);
    expect(state.wordEvents[0]!.ayah).toBe(1);
    expect(state.wordEvents[0]!.word).toBe(3);
    expect(state.wordEvents[0]!.latencyMs).toBe(2900);
  });
});

describe('Phase 3: Mutashabihat Detector', () => {
  it('loads curated Quranic mutashabihat pairs with real Uthmanic context', () => {
    expect(getMutashabihatPairCount()).toBeGreaterThan(2000);
    const pairs = getMutashabihatForAyah(2, 60);
    expect(pairs.some((p) => p.sideB.surah === 7 && p.sideB.ayah === 160)).toBe(true);
  });

  it('flags a mutashabihat_slip when position.observed matches a sibling ayah', () => {
    const checker = makeChecker('m1', 'confirmed', 'wrong_word', 2, 35, 7, 1500);
    const pos = makePos(2, 35, 6, 1400, [{ surah: 7, ayah: 19, word: 6, confidence: 0.91 }]);

    const slip = detectMutashabihatSlip({
      checker,
      positionObserved: pos.observed,
    });

    expect(slip).not.toBeNull();
    expect(slip!.sibling.surah).toBe(7);
    expect(slip!.sibling.ayah).toBe(19);
    expect(slip!.matchSource).toBe('position_observed');

    const cmp = buildMutashabihatComparison({
      expected: slip!.expected,
      sibling: slip!.sibling,
    });
    expect(cmp.expectedTokens.length).toBeGreaterThan(5);
    expect(cmp.siblingTokens.length).toBeGreaterThan(5);
  });

  it('flags a mutashabihat_slip in locked memorization mode from checker.observed phonemes', () => {
    const slip = detectMutashabihatSlip({
      checker: {
        errorClass: 'wrong_word',
        location: { surah: 2, ayah: 60, word: 9 },
        expected: 'فaںفaجaرaت',
        observed: 'فaمبaجaسaت',
      },
      positionObserved: [],
    });

    expect(slip).not.toBeNull();
    expect(slip!.sibling.surah).toBe(7);
    expect(slip!.sibling.ayah).toBe(160);
    expect(slip!.sibling.word).toBe(16);
    expect(slip!.matchSource).toBe('checker_observed');
  });
});

describe('Phase 3: FSRS Grading & Scheduling', () => {
  it('grades telemetry deterministically without penalizing uncertain events', () => {
    expect(
      gradeFromSessionTelemetry({
        confirmedCount: 0,
        resolvedCount: 0,
        hesitationCount: 1,
        skippedPassageCount: 0,
        uncertainCount: 12,
      }).rating
    ).toBe(Rating.Easy);

    expect(
      gradeFromSessionTelemetry({
        confirmedCount: 0,
        resolvedCount: 1,
        hesitationCount: 1,
        skippedPassageCount: 0,
      }).rating
    ).toBe(Rating.Good);

    expect(
      gradeFromSessionTelemetry({
        confirmedCount: 2,
        resolvedCount: 0,
        hesitationCount: 0,
        skippedPassageCount: 0,
      }).rating
    ).toBe(Rating.Hard);

    expect(
      gradeFromSessionTelemetry({
        confirmedCount: 0,
        resolvedCount: 3,
        hesitationCount: 1,
        skippedPassageCount: 0,
      }).rating
    ).toBe(Rating.Hard);

    expect(
      gradeFromSessionTelemetry({
        confirmedCount: 3,
        resolvedCount: 0,
        hesitationCount: 0,
        skippedPassageCount: 0,
      }).rating
    ).toBe(Rating.Again);

    expect(
      gradeFromSessionTelemetry({
        confirmedCount: 0,
        resolvedCount: 0,
        hesitationCount: 0,
        skippedPassageCount: 1,
      }).rating
    ).toBe(Rating.Again);
  });

  it('schedules increasing review intervals via ts-fsrs and computes stability tiers', () => {
    const t0 = new Date('2026-12-01T08:00:00Z');
    const first = scheduleFSRSCard({
      existing: null,
      cardKey: pageCardKey(2),
      pageNumber: 2,
      grade: Rating.Easy,
      now: t0,
      surah: 2,
    });
    expect(first.card.reps).toBe(1);
    expect(isFSRSCardDue(first.card, t0)).toBe(false);

    const tNext = new Date(first.nextDueAt.getTime() + 60_000);
    const second = scheduleFSRSCard({
      existing: first.card,
      cardKey: pageCardKey(2),
      pageNumber: 2,
      grade: Rating.Good,
      now: tNext,
    });
    expect(second.card.stability).toBeGreaterThan(first.card.stability);

    expect(
      getPageStabilityTier({
        confirmedCount: 0,
        resolvedCount: 0,
        hesitationCount: 0,
        sessionsCount: 1,
      })
    ).toBe('mastered');
    expect(
      getPageStabilityTier({
        confirmedCount: 2,
        resolvedCount: 1,
        hesitationCount: 1,
        sessionsCount: 1,
      })
    ).toBe('fragile');
    expect(
      computePageStabilityScore({
        confirmedCount: 1,
        resolvedCount: 1,
        hesitationCount: 1,
      })
    ).toBe(65);
  });
});

describe('Phase 3: SQLite persistence & heatmap repository', () => {
  it('persists sessions, word events, Takrar logs, FSRS cards, manual marks & Hifdh ranges', async () => {
    const mockSqlite = new MockSQLiteDatabase(':memory:');
    const db = new RatilDatabase(wrapExpoDatabase(mockSqlite as never));
    await db.init();

    // Seed range
    const sabaq = await db.upsertHifdhRange({
      tier: 'sabaq',
      startPage: 9,
      endPage: 9,
      label: 'Al-Baqarah · Page 9',
      now: new Date('2026-12-02T09:00:00Z'),
    });
    expect(sabaq.tier).toBe('sabaq');

    const sabqi = await db.upsertHifdhRange({
      tier: 'sabqi',
      startPage: 6,
      endPage: 7,
      label: 'Pages 6-7',
      now: new Date('2026-12-02T09:00:00Z'),
    });
    expect(sabqi.endPage).toBe(7);

    // Run synthetic session on page 9 with a mutashabihat slip at 2:60:9 and a hesitation
    const events: (PositionEvent | CheckerEvent)[] = [
      makePos(2, 60, 1, 200),
      makePos(2, 60, 2, 600),
      makePos(2, 60, 3, 3400), // 2800ms pause -> hesitation
      makeChecker('err_mut', 'confirmed', 'wrong_word', 2, 60, 9, 3900, {
        expected: 'فaںفaجaرaت',
        observed: 'فaمبaجaسaت',
      }),
    ];
    const summary = reduceEventStream(events);

    const saved = await db.saveSessionTelemetry({
      sessionId: 'sess_test_1',
      mode: 'memorize',
      primaryPage: getPageForAyah(2, 60),
      summary,
      startedAt: new Date('2026-12-02T09:05:00Z'),
      endedAt: new Date('2026-12-02T09:06:00Z'),
    });

    expect(saved.outcome?.label).toBe('Hard');
    expect(saved.updatedCards).toHaveLength(1);
    expect(saved.updatedCards[0]!.pageNumber).toBe(9);

    // Bookmark persistence toggle
    const markedOn = await db.toggleManualWeakMark({
      surah: 2,
      ayah: 60,
      word: 2,
      page: 9,
    });
    expect(markedOn).toBe(true);

    const overlay = await db.getPageHeatmapOverlay(9);
    expect(overlay.wordErrors['2:60:9']).toBe('confirmed');
    expect(overlay.wordErrors['2:60:3']).toBe('hesitation');
    expect(overlay.bookmarkedWords['2:60:2']).toBe(true);

    const logs = await db.getWordEventLogs({ pageNumber: 9 });
    expect(logs.some((l) => l.eventType === 'mutashabihat')).toBe(true);
    expect(logs.some((l) => l.eventType === 'hesitation')).toBe(true);

    const heatmaps = await db.getAllPageHeatmaps(new Date('2026-12-02T09:10:00Z'));
    expect(heatmaps).toHaveLength(604);
    const page9 = heatmaps[8]!;
    expect(page9.confirmedCount).toBe(1);
    expect(page9.hesitationCount).toBe(1);
    expect(page9.manualMarkCount).toBe(1);

    const dashboard = await db.getDashboardSummary(new Date('2026-12-02T09:10:00Z'));
    expect(dashboard.dueCards.length).toBeGreaterThanOrEqual(2);
    expect(dashboard.todaySessionsCount).toBe(1);
  });
});

describe('Phase 3 Stability: SpeechGate & AudioCoalescingPump', () => {
  it('tracks read-only isSpeaking across speech & 3s pauses without clipping PCM frames', () => {
    const gate = new SpeechGate({ marginDb: 11, hangMs: 4800, preRollMs: 300 });
    const silentChunk = new Float32Array(3200); // zero amplitude = silence
    expect(gate.push(silentChunk).length).toBe(3200);
    expect(gate.isSpeaking).toBe(false);

    // Inject loud speech (~0.20 peak / -17 dBFS RMS modulated wave)
    const loudChunk = new Float32Array(3200);
    for (let i = 0; i < loudChunk.length; i++) {
      loudChunk[i] = 0.2 * Math.sin((2 * Math.PI * 440 * i) / 16000);
    }
    const out = gate.push(loudChunk);
    expect(out.length).toBe(3200);
    expect(gate.isSpeaking).toBe(true);

    // 3000ms pause (well within 4800ms hangover) continues passing silence & keeping speech active
    for (let i = 0; i < 15; i++) {
      expect(gate.push(silentChunk).length).toBe(3200);
    }
    expect(gate.isSpeaking).toBe(true);

    // Past 4800ms hangover clears read-only isSpeaking cleanly while still not clipping frames
    for (let i = 0; i < 12; i++) {
      expect(gate.push(silentChunk).length).toBe(3200);
    }
    expect(gate.isSpeaking).toBe(false);
  });

  it('coalesces overlapping chunks while inference is in flight so queue never spirals', async () => {
    const deliveredLengths: number[] = [];
    let releaseFirst!: () => void;
    let calls = 0;

    const pump = new AudioCoalescingPump({
      sampleRate: 16000,
      maxBacklogMs: 2400,
      deliver: async (samples) => {
        calls++;
        deliveredLengths.push(samples.length);
        if (calls === 1) {
          await new Promise<void>((resolve) => {
            releaseFirst = resolve;
          });
        }
      },
    });

    // Chunk 1 starts in-flight; Chunks 2..4 arrive while blocked -> should coalesce into ONE batch!
    pump.enqueue(new Float32Array(3200));
    pump.enqueue(new Float32Array(3200));
    pump.enqueue(new Float32Array(3200));
    pump.enqueue(new Float32Array(3200));

    releaseFirst();
    await new Promise((r) => setTimeout(r, 10));

    expect(calls).toBe(2);
    expect(deliveredLengths).toEqual([3200, 9600]);
    pump.dispose();
  });

  it('retains 100% of speech across multi-second backlogs by default and yields bounded catch-up batches', async () => {
    const deliveredLengths: number[] = [];
    let releaseFirst!: () => void;
    let calls = 0;

    const pump = new AudioCoalescingPump({
      sampleRate: 16000,
      deliver: async (samples) => {
        calls++;
        deliveredLengths.push(samples.length);
        if (calls === 1) {
          await new Promise<void>((resolve) => {
            releaseFirst = resolve;
          });
        }
      },
    });

    // Enqueue 4.0 seconds (64,000 samples) while delivery is stalled: zero samples should be dropped.
    pump.enqueue(new Float32Array(3200));
    for (let i = 0; i < 19; i++) {
      pump.enqueue(new Float32Array(3200));
    }

    releaseFirst();
    await new Promise((r) => setTimeout(r, 80));

    const totalDelivered = deliveredLengths.reduce((sum, n) => sum + n, 0);
    expect(totalDelivered).toBe(64000);
    expect(deliveredLengths.slice(1).every((len) => len <= 12800)).toBe(true);
    pump.dispose();
  });

  it('defaults reader settings (vibrateOnMistake ON, pauseOnMistake ON, next-word, heatmap OFF) and supports persistence + reset', async () => {
    const mockSqlite = new MockSQLiteDatabase();
    const db = wrapExpoDatabase(mockSqlite as never);
    const ratilDb = new RatilDatabase(db);
    const settings = await ratilDb.getReaderSettings();
    expect(settings.confirmAfter).toBe('next-word');
    expect(settings.minConfidence).toBe(0.54);
    expect(settings.vibrateOnMistake).toBe(true);
    expect(settings.pauseOnMistake).toBe(true);
    expect(settings.showStabilityHeatmap).toBe(false);

    await ratilDb.saveReaderSettings({
      showStabilityHeatmap: true,
      vibrateOnMistake: false,
      pauseOnMistake: false,
    });
    const updated = await ratilDb.getReaderSettings();
    expect(updated.showStabilityHeatmap).toBe(true);
    expect(updated.vibrateOnMistake).toBe(false);
    expect(updated.pauseOnMistake).toBe(false);

    await ratilDb.toggleManualWeakMark({ surah: 2, ayah: 255, word: 1, page: 42 });
    const beforeReset = await ratilDb.getPageHeatmapOverlay(42);
    expect(Object.keys(beforeReset.bookmarkedWords).length).toBe(1);

    await ratilDb.resetStabilityHeatmap();
    const afterReset = await ratilDb.getPageHeatmapOverlay(42);
    expect(Object.keys(afterReset.bookmarkedWords).length).toBe(0);
    expect(Object.keys(afterReset.wordErrors).length).toBe(0);
  });
});
