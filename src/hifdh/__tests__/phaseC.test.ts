import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { getMushafPage, getPageAyahRanges } from '@/data/mushafRepository';
import {
  buildAlternateTurnQueue,
  buildQariQueueForTurn,
  clampCustomAyahTurnUnit,
  createInitialAlternateState,
  formatTurnUnitLabel,
  getAlternateQariCatalog,
  getUpcomingQariTurnAyahs,
  isQariSupportedForAlternate,
  isUserTurnFinalWordLocked,
  nextTurnUnit,
  reduceAlternateState,
  resolveAlternateQariId,
  shouldAcceptTurnPosition,
  type AlternateMachineAction,
  type AlternateMachineState,
} from '@/hifdh/alternateEngine';
import { measureMushaf } from '@/ui/components/mushafGeometry';
import {
  createMushafHtml,
  mushafAppearanceScript,
  mushafLayoutScript,
} from '@/ui/components/mushafHtml';
import { THEMES } from '@/ui/theme';
import { DEFAULT_QARI_ID, getQariById } from '@/audio/qariAudio';

function assertAudioSafetyInvariant(state: AlternateMachineState) {
  expect(state.speakerAudioActive && state.micCaptureActive).toBe(false);
}

function dispatchSafe(
  state: AlternateMachineState,
  action: AlternateMachineAction
): AlternateMachineState {
  const next = reduceAlternateState(state, action);
  assertAudioSafetyInvariant(next);
  return next;
}

describe('Phase C: Alternate Mode Turn Planner & Audio-Safety State Machine', () => {
  it('chunks single-surah and multi-surah passages cleanly without crossing surah boundaries', () => {
    // Surah 2:1..5 with 2-ayah turns, Qari First -> [1-2 Qari, 3-4 User, 5 Qari]
    const turns = buildAlternateTurnQueue({
      segments: [{ surah: 2, fromAyah: 1, toAyah: 5 }],
      turnUnit: 2,
      starter: 'qari',
    });
    expect(turns.map((t) => `${t.speaker}:${t.label}`)).toEqual([
      'qari:2:1–2',
      'user:2:3–4',
      'qari:2:5',
    ]);

    // Multi-surah Page 604 (112:1-4, 113:1-5, 114:1-6) with 3-ayah turns, Me First
    const page604 = getPageAyahRanges(getMushafPage(604));
    const pageTurns = buildAlternateTurnQueue({
      segments: page604,
      turnUnit: 3,
      starter: 'user',
    });
    expect(pageTurns.map((t) => `${t.speaker}:${t.label}`)).toEqual([
      'user:112:1–3',
      'qari:112:4',
      'user:113:1–3',
      'qari:113:4–5',
      'user:114:1–3',
      'qari:114:4–6',
    ]);
    // Every turn must carry a single surah valid for Tilawa startMemorization
    for (const turn of pageTurns) {
      expect(turn.surah).toBeGreaterThanOrEqual(112);
      expect(turn.fromAyah).toBeLessThanOrEqual(turn.toAyah);
    }

    // Multi-page Surah 78 (An-Naba, pages 582-583) with 'page' turn unit
    const nabaTurns = buildAlternateTurnQueue({
      segments: [{ surah: 78, fromAyah: 1, toAyah: 40 }],
      turnUnit: 'page',
      starter: 'qari',
    });
    expect(nabaTurns.length).toBeGreaterThanOrEqual(2);
    expect(nabaTurns[0]!.speaker).toBe('qari');
    expect(nabaTurns[1]!.speaker).toBe('user');
    expect(nabaTurns[0]!.endPage).toBeLessThan(nabaTurns[1]!.startPage);

    // Larger ayah counts (5 ayahs & custom 7 ayahs)
    const fiveAyahTurns = buildAlternateTurnQueue({
      segments: [{ surah: 78, fromAyah: 1, toAyah: 12 }],
      turnUnit: 5,
      starter: 'qari',
    });
    expect(fiveAyahTurns.map((t) => `${t.speaker}:${t.label}`)).toEqual([
      'qari:78:1–5',
      'user:78:6–10',
      'qari:78:11–12',
    ]);

    const sevenAyahTurns = buildAlternateTurnQueue({
      segments: [{ surah: 78, fromAyah: 1, toAyah: 16 }],
      turnUnit: 7,
      starter: 'user',
    });
    expect(sevenAyahTurns.map((t) => `${t.speaker}:${t.label}`)).toEqual([
      'user:78:1–7',
      'qari:78:8–14',
      'user:78:15–16',
    ]);

    // 'half-page' splits each page block cleanly in two (single-surah & multi-surah)
    const fatihahHalfTurns = buildAlternateTurnQueue({
      segments: [{ surah: 1, fromAyah: 1, toAyah: 7 }],
      turnUnit: 'half-page',
      starter: 'qari',
    });
    expect(fatihahHalfTurns.map((t) => `${t.speaker}:${t.label}`)).toEqual([
      'qari:1:1–4',
      'user:1:5–7',
    ]);

    const page604HalfTurns = buildAlternateTurnQueue({
      segments: page604,
      turnUnit: 'half-page',
      starter: 'qari',
    });
    expect(page604HalfTurns.map((t) => `${t.speaker}:${t.label}`)).toEqual([
      'qari:112:1–2',
      'user:112:3–4',
      'qari:113:1–3',
      'user:113:4–5',
      'qari:114:1–3',
      'user:114:4–6',
    ]);
  });

  it('cycles turn unit labels and respects single-page vs multi-page availability', () => {
    expect(formatTurnUnitLabel(1)).toBe('1 Ayah');
    expect(formatTurnUnitLabel(2)).toBe('2 Ayahs');
    expect(formatTurnUnitLabel(5)).toBe('5 Ayahs');
    expect(formatTurnUnitLabel('half-page', false)).toBe('Half Page');
    expect(formatTurnUnitLabel('half-page', true)).toBe('½ Page');
    expect(formatTurnUnitLabel('page', false)).toBe('Full Page');
    expect(formatTurnUnitLabel('page', true)).toBe('Page');
    expect(clampCustomAyahTurnUnit(0)).toBe(1);
    expect(clampCustomAyahTurnUnit(7.8)).toBe(7);
    expect(clampCustomAyahTurnUnit(99)).toBe(30);

    expect(nextTurnUnit(1, false)).toBe(2);
    expect(nextTurnUnit(2, false)).toBe(3);
    expect(nextTurnUnit(3, false)).toBe(5);
    expect(nextTurnUnit(5, false)).toBe('half-page');
    expect(nextTurnUnit('half-page', false)).toBe(1);
    expect(nextTurnUnit('half-page', true)).toBe('page');
    expect(nextTurnUnit('page', true)).toBe(1);
    expect(nextTurnUnit(4, true)).toBe(5);
    expect(nextTurnUnit(8, true)).toBe('half-page');
  });

  it('progresses cleanly past turn 3 (ayah 3 -> ayah 4) and ignores duplicate finish actions during handoffs', () => {
    const turns = buildAlternateTurnQueue({
      segments: [{ surah: 1, fromAyah: 1, toAyah: 4 }],
      turnUnit: 1,
      starter: 'qari',
    });
    let state = dispatchSafe(createInitialAlternateState(), {
      type: 'START',
      turns,
      loopPassage: false,
    });
    // Turn 0: Qari 1:1
    state = dispatchSafe(state, { type: 'QARI_AUDIO_PLAYING' });
    state = dispatchSafe(state, { type: 'QARI_AUDIO_FINISHED' });
    // Duplicate finish in handoff_to_user must be ignored
    const afterDupQariFinish = dispatchSafe(state, { type: 'QARI_AUDIO_FINISHED' });
    expect(afterDupQariFinish).toBe(state);
    expect(state.currentTurnIndex).toBe(1);

    // Turn 1: User 1:2
    state = dispatchSafe(state, { type: 'MIC_LISTENING' });
    state = dispatchSafe(state, { type: 'USER_TURN_FINISHED' });
    // Duplicate finish in handoff_to_qari must be ignored
    const afterDupUserFinish = dispatchSafe(state, { type: 'USER_TURN_FINISHED' });
    expect(afterDupUserFinish).toBe(state);
    expect(state.currentTurnIndex).toBe(2);

    // Turn 2: Qari 1:3 -> hands off to Turn 3 (User 1:4) without stalling or looping Turn 2
    state = dispatchSafe(state, { type: 'QARI_AUDIO_PLAYING' });
    expect(state.phase).toBe('qari_turn');
    state = dispatchSafe(state, { type: 'QARI_AUDIO_FINISHED' });
    expect(state.phase).toBe('handoff_to_user');
    expect(state.currentTurnIndex).toBe(3);

    // Turn 3: User 1:4 -> completed
    state = dispatchSafe(state, { type: 'MIC_LISTENING' });
    state = dispatchSafe(state, { type: 'USER_TURN_FINISHED' });
    expect(state.phase).toBe('completed');
    expect(state.completedTurns).toBe(4);
  });

  it('enforces zero speaker/mic overlap across every state transition including skip, pause, resume, loop & fail', () => {
    const turns = buildAlternateTurnQueue({
      segments: [{ surah: 112, fromAyah: 1, toAyah: 4 }],
      turnUnit: 2,
      starter: 'qari',
    });

    let state = createInitialAlternateState();
    assertAudioSafetyInvariant(state);

    // Turn 0: Qari 112:1-2
    state = dispatchSafe(state, { type: 'START', turns, loopPassage: false });
    expect(state.phase).toBe('qari_loading');
    expect(state.speakerAudioActive).toBe(true);
    expect(state.micCaptureActive).toBe(false);

    state = dispatchSafe(state, { type: 'QARI_AUDIO_PLAYING' });
    expect(state.phase).toBe('qari_turn');
    expect(state.speakerAudioActive).toBe(true);
    expect(state.micCaptureActive).toBe(false);

    // Qari finishes -> enters silent acoustic-decay handoff BEFORE mic opens
    state = dispatchSafe(state, { type: 'QARI_AUDIO_FINISHED' });
    expect(state.phase).toBe('handoff_to_user');
    expect(state.speakerAudioActive).toBe(false);
    expect(state.micCaptureActive).toBe(false);
    expect(state.currentTurnIndex).toBe(1);

    // Pause during handoff -> both OFF
    state = dispatchSafe(state, { type: 'PAUSE' });
    expect(state.phase).toBe('paused');
    expect(state.speakerAudioActive).toBe(false);
    expect(state.micCaptureActive).toBe(false);

    // Resume on Turn 1 (user 112:3-4)
    state = dispatchSafe(state, { type: 'RESUME' });
    expect(state.phase).toBe('user_starting');
    expect(state.speakerAudioActive).toBe(false);
    expect(state.micCaptureActive).toBe(true);

    state = dispatchSafe(state, { type: 'MIC_LISTENING' });
    expect(state.phase).toBe('user_turn');
    expect(state.micCaptureActive).toBe(true);
    expect(state.speakerAudioActive).toBe(false);

    // Finish final turn -> completed
    state = dispatchSafe(state, { type: 'USER_TURN_FINISHED' });
    expect(state.phase).toBe('completed');
    expect(state.completedTurns).toBe(2);
    expect(state.speakerAudioActive).toBe(false);
    expect(state.micCaptureActive).toBe(false);

    // Looping passage wraps cleanly back to Turn 0 via handoff_to_qari / SKIP_TURN
    let loopState = dispatchSafe(createInitialAlternateState(), {
      type: 'START',
      turns,
      loopPassage: true,
    });
    loopState = dispatchSafe(loopState, { type: 'QARI_AUDIO_FINISHED' });
    loopState = dispatchSafe(loopState, { type: 'MIC_LISTENING' });
    loopState = dispatchSafe(loopState, { type: 'USER_TURN_FINISHED' });
    expect(loopState.phase).toBe('handoff_to_qari');
    expect(loopState.currentTurnIndex).toBe(0);
    expect(loopState.speakerAudioActive).toBe(false);
    expect(loopState.micCaptureActive).toBe(false);

    // Skip & error failure transitions also keep both channels safe
    loopState = dispatchSafe(loopState, { type: 'SKIP_TURN' });
    expect(loopState.currentTurnIndex).toBe(1);
    expect(loopState.micCaptureActive).toBe(true);
    loopState = dispatchSafe(loopState, { type: 'FAIL', message: 'Offline MP3 missing' });
    expect(loopState.phase).toBe('error');
    expect(loopState.errorMessage).toBe('Offline MP3 missing');
    loopState = dispatchSafe(loopState, { type: 'STOP' });
    expect(loopState.phase).toBe('idle');
  });

  it('detects final word completion, error-gate blocking, and controlled overshoot handoff', () => {
    const turn = buildAlternateTurnQueue({
      segments: [{ surah: 1, fromAyah: 1, toAyah: 2 }],
      turnUnit: 2,
      starter: 'user',
    })[0]!;

    // Al-Fatihah 1:2 ("Al-hamdu lillahi rabbil-'alamin") has 4 words
    expect(
      isUserTurnFinalWordLocked({
        turn,
        word: { surah: 1, ayah: 1, word: 4 },
        errorGateActive: false,
      })
    ).toBe('not-done');

    expect(
      isUserTurnFinalWordLocked({
        turn,
        word: { surah: 1, ayah: 2, word: 3 },
        errorGateActive: false,
      })
    ).toBe('penultimate-long-ayah');

    expect(
      isUserTurnFinalWordLocked({
        turn,
        word: { surah: 1, ayah: 2, word: 4 },
        errorGateActive: false,
      })
    ).toBe('exact-final');

    // Never auto-finish while user has an unresolved skip/mistake gate
    expect(
      isUserTurnFinalWordLocked({
        turn,
        word: { surah: 1, ayah: 2, word: 4 },
        errorGateActive: true,
      })
    ).toBe('not-done');

    // Slight overshoot into Qari's next ayah triggers immediate handoff
    expect(
      isUserTurnFinalWordLocked({
        turn,
        word: { surah: 1, ayah: 3, word: 1 },
        errorGateActive: false,
      })
    ).toBe('overshoot');

    expect(shouldAcceptTurnPosition({ turn, word: { surah: 1, ayah: 3, word: 2 } })).toEqual({
      accept: true,
      isOvershoot: true,
    });
    expect(shouldAcceptTurnPosition({ turn, word: { surah: 1, ayah: 4, word: 1 } })).toEqual({
      accept: false,
      isOvershoot: false,
    });
  });

  it('filters ayah-timed reciters, falls back from untimed full-surah reciters, and prefetches upcoming Qari turns', () => {
    expect(isQariSupportedForAlternate(getQariById('luhaidan'))).toBe(false);
    expect(isQariSupportedForAlternate(getQariById('ahmad_taleb'))).toBe(false);
    expect(isQariSupportedForAlternate(getQariById('husary'))).toBe(true);

    const catalog = getAlternateQariCatalog();
    expect(catalog.some((q) => q.id === 'luhaidan')).toBe(false);
    expect(catalog.some((q) => q.id === 'ahmad_taleb')).toBe(false);

    expect(resolveAlternateQariId('luhaidan')).toEqual({
      qariId: DEFAULT_QARI_ID,
      fellBackFromUnsupported: true,
    });
    expect(resolveAlternateQariId('ahmad_taleb')).toEqual({
      qariId: DEFAULT_QARI_ID,
      fellBackFromUnsupported: true,
    });
    expect(resolveAlternateQariId('shuraim')).toEqual({
      qariId: 'shuraim',
      fellBackFromUnsupported: false,
    });

    const turns = buildAlternateTurnQueue({
      segments: [{ surah: 1, fromAyah: 1, toAyah: 6 }],
      turnUnit: 2,
      starter: 'qari',
    });
    expect(buildQariQueueForTurn(turns[0]!)).toEqual([
      { surah: 1, ayah: 1, page: 1 },
      { surah: 1, ayah: 2, page: 1 },
    ]);
    // Looking ahead from Turn 1 (user) prefetches Turn 2 (Qari 1:5-6)
    expect(getUpcomingQariTurnAyahs(turns, 1, 1)).toEqual([
      { surah: 1, ayah: 5, page: 1 },
      { surah: 1, ayah: 6, page: 1 },
    ]);
  });

  it('renders soft-gold ayah highlights and gold active-word cursor for Qari turns without altering default classes', () => {
    const page = getMushafPage(1);
    const geometry = measureMushaf(page, 390, 680);
    const html = createMushafHtml('test-font', geometry.words.map(({ token }) => token));
    const initialScript = html.match(/<script>([\s\S]*?)<\/script>/)?.[1]!;

    const words = geometry.words.map(() => ({
      className: 'word',
      style: {
        top: '',
        recallLineTop: '',
        setProperty(_name: string, v: string) {
          this.recallLineTop = v;
        },
      },
    }));
    const cursor = {
      className: '',
      offsetWidth: 0,
      style: { left: '', top: '', width: '', height: '', opacity: '', background: '' },
    };
    const createdBars: { className: string; style: Record<string, string> }[] = [];
    const highlights = {
      children: createdBars,
      style: { setProperty: () => {} },
      set textContent(_v: string) {
        createdBars.length = 0;
      },
      appendChild: (el: { className: string; style: Record<string, string> }) =>
        createdBars.push(el),
    };
    const container = {
      children: words,
      className: '',
      style: { visibility: 'hidden', setProperty: () => {} },
    };
    const context = {
      document: {
        getElementById: (id: string) =>
          id === 'cursor' ? cursor : id === 'highlights' ? highlights : container,
        createElement: () => ({ className: '', style: {} as Record<string, string> }),
        fonts: { load: async () => [{ status: 'loaded' }] },
      },
      window: {
        devicePixelRatio: 2,
        ReactNativeWebView: { postMessage: () => {} },
      },
      requestAnimationFrame: () => {},
    };

    runInNewContext(initialScript, context);
    runInNewContext(mushafLayoutScript(geometry), context);

    const states = geometry.words.map(({ token }, idx) => ({
      visible: true,
      active: false,
      qariTurn: token.surah === 1 && token.ayah === 1,
      qariActive: idx === 1,
      error: null,
      bookmarked: false,
    }));
    runInNewContext(mushafAppearanceScript(THEMES.ivory, states), context);

    expect(createdBars.some((b) => b.className === 'hl qari')).toBe(true);
    expect(cursor.style.opacity).toBe('1');
    expect(cursor.style.background).toBe(THEMES.ivory.tokens.goldTintBorder);
    expect(words[1]?.className).toBe('word qari qari-word');

    // Switching back to standard Recite active word restores rose locked highlight
    const reciteStates = geometry.words.map((_, idx) => ({
      visible: true,
      active: idx === 0,
      error: null,
      bookmarked: false,
    }));
    runInNewContext(mushafAppearanceScript(THEMES.ivory, reciteStates), context);
    expect(cursor.style.background).toBe(THEMES.ivory.lockedHighlight);
    expect(words[1]?.className).toBe('word');
  });
});
