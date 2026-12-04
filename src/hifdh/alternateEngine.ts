import type { WordRef } from '@tilawa/core';
import type { QariProfile, QueuedAyah } from '@/audio/qariAudio';
import { DEFAULT_QARI_ID, QARI_CATALOG, getQariById } from '@/audio/qariAudio';
import { getPageForAyah } from '@/data/mushafRepository';
import { defaultGetAyahWordCount, type PassageRange } from '@/hifdh/sessionReducer';

export const ALTERNATE_AYAH_UNIT_PRESETS = [1, 2, 3, 5] as const;
export const MIN_ALTERNATE_AYAH_UNIT = 1;
export const MAX_ALTERNATE_AYAH_UNIT = 30;

export type AlternateTurnUnit = number | 'half-page' | 'page';
export type AlternateStarter = 'qari' | 'user';
export type AlternateSpeaker = 'qari' | 'user';

export type AlternatePhase =
  | 'idle'
  | 'qari_loading'
  | 'qari_turn'
  | 'handoff_to_user'
  | 'user_starting'
  | 'user_turn'
  | 'handoff_to_qari'
  | 'paused'
  | 'completed'
  | 'error';

export interface AlternateTurn {
  index: number;
  speaker: AlternateSpeaker;
  surah: number;
  fromAyah: number;
  toAyah: number;
  startPage: number;
  endPage: number;
  ayahCount: number;
  label: string;
}

export interface AlternateMachineState {
  phase: AlternatePhase;
  turns: AlternateTurn[];
  currentTurnIndex: number;
  loopPassage: boolean;
  speakerAudioActive: boolean;
  micCaptureActive: boolean;
  completedTurns: number;
  errorMessage: string | null;
}

export type AlternateMachineAction =
  | { type: 'START'; turns: AlternateTurn[]; loopPassage: boolean }
  | { type: 'QARI_AUDIO_PLAYING' }
  | { type: 'QARI_AUDIO_FINISHED' }
  | { type: 'MIC_LISTENING' }
  | { type: 'USER_TURN_FINISHED' }
  | { type: 'SKIP_TURN' }
  | { type: 'PAUSE' }
  | { type: 'RESUME' }
  | { type: 'STOP' }
  | { type: 'FAIL'; message: string };

export function oppositeSpeaker(speaker: AlternateSpeaker): AlternateSpeaker {
  return speaker === 'qari' ? 'user' : 'qari';
}

export function isQariSupportedForAlternate(reciter: QariProfile): boolean {
  return reciter.sourceType === 'everyayah' || reciter.supportsAyahTiming === true;
}

export function getAlternateQariCatalog(): QariProfile[] {
  return QARI_CATALOG.filter(isQariSupportedForAlternate);
}

export function resolveAlternateQariId(preferredQariId: string): {
  qariId: string;
  fellBackFromUnsupported: boolean;
} {
  const chosen = getQariById(preferredQariId);
  if (isQariSupportedForAlternate(chosen)) {
    return { qariId: chosen.id, fellBackFromUnsupported: false };
  }
  return { qariId: DEFAULT_QARI_ID, fellBackFromUnsupported: true };
}

export function clampCustomAyahTurnUnit(count: number): number {
  if (!Number.isFinite(count)) return MIN_ALTERNATE_AYAH_UNIT;
  return Math.max(
    MIN_ALTERNATE_AYAH_UNIT,
    Math.min(MAX_ALTERNATE_AYAH_UNIT, Math.trunc(count))
  );
}

export function formatTurnUnitLabel(unit: AlternateTurnUnit, compact = false): string {
  if (unit === 'half-page') return compact ? '½ Page' : 'Half Page';
  if (unit === 'page') return compact ? 'Page' : 'Full Page';
  const count = clampCustomAyahTurnUnit(unit);
  if (count === 1) return '1 Ayah';
  return `${count} Ayahs`;
}

export function nextTurnUnit(
  current: AlternateTurnUnit,
  allowPageUnit: boolean
): AlternateTurnUnit {
  if (current === 'page') return 1;
  if (current === 'half-page') return allowPageUnit ? 'page' : 1;
  const count = clampCustomAyahTurnUnit(current);
  for (const preset of ALTERNATE_AYAH_UNIT_PRESETS) {
    if (preset > count) return preset;
  }
  return 'half-page';
}

export function formatTurnAyahRange(surah: number, fromAyah: number, toAyah: number): string {
  return fromAyah === toAyah ? `${surah}:${fromAyah}` : `${surah}:${fromAyah}–${toAyah}`;
}

export function buildAlternateTurnQueue(options: {
  segments: readonly PassageRange[];
  turnUnit: AlternateTurnUnit;
  starter: AlternateStarter;
  getPageForAyahFn?: (surah: number, ayah: number) => number;
}): AlternateTurn[] {
  const { segments, turnUnit, starter, getPageForAyahFn = getPageForAyah } = options;
  const turns: AlternateTurn[] = [];
  let speaker: AlternateSpeaker = starter;

  const pushTurn = (surah: number, fromAyah: number, toAyah: number) => {
    turns.push({
      index: turns.length,
      speaker,
      surah,
      fromAyah,
      toAyah,
      startPage: getPageForAyahFn(surah, fromAyah),
      endPage: getPageForAyahFn(surah, toAyah),
      ayahCount: toAyah - fromAyah + 1,
      label: formatTurnAyahRange(surah, fromAyah, toAyah),
    });
    speaker = oppositeSpeaker(speaker);
  };

  for (const seg of segments) {
    if (seg.toAyah < seg.fromAyah) continue;

    if (turnUnit === 'page' || turnUnit === 'half-page') {
      let chunkStart = seg.fromAyah;
      let chunkPage = getPageForAyahFn(seg.surah, chunkStart);
      for (let a = seg.fromAyah + 1; a <= seg.toAyah + 1; a++) {
        const nextPage = a <= seg.toAyah ? getPageForAyahFn(seg.surah, a) : -1;
        if (nextPage !== chunkPage) {
          const blockFrom = chunkStart;
          const blockTo = a - 1;
          const blockCount = blockTo - blockFrom + 1;

          if (turnUnit === 'half-page' && blockCount >= 2) {
            const firstHalfCount = Math.ceil(blockCount / 2);
            const splitEnd = blockFrom + firstHalfCount - 1;
            pushTurn(seg.surah, blockFrom, splitEnd);
            pushTurn(seg.surah, splitEnd + 1, blockTo);
          } else {
            pushTurn(seg.surah, blockFrom, blockTo);
          }

          chunkStart = a;
          chunkPage = nextPage;
        }
      }
      continue;
    }

    const size = clampCustomAyahTurnUnit(turnUnit);
    for (let fromAyah = seg.fromAyah; fromAyah <= seg.toAyah; fromAyah += size) {
      const toAyah = Math.min(seg.toAyah, fromAyah + size - 1);
      pushTurn(seg.surah, fromAyah, toAyah);
    }
  }

  return turns;
}

export function buildQariQueueForTurn(
  turn: AlternateTurn,
  getPageForAyahFn: (surah: number, ayah: number) => number = getPageForAyah
): QueuedAyah[] {
  const queue: QueuedAyah[] = [];
  for (let ayah = turn.fromAyah; ayah <= turn.toAyah; ayah++) {
    queue.push({
      surah: turn.surah,
      ayah,
      page: getPageForAyahFn(turn.surah, ayah),
    });
  }
  return queue;
}

export function getUpcomingQariTurnAyahs(
  turns: readonly AlternateTurn[],
  fromTurnIndex: number,
  lookaheadTurns = 2,
  getPageForAyahFn: (surah: number, ayah: number) => number = getPageForAyah
): QueuedAyah[] {
  const ayahs: QueuedAyah[] = [];
  let qariTurnsFound = 0;
  for (let i = Math.max(0, fromTurnIndex); i < turns.length; i++) {
    const t = turns[i]!;
    if (t.speaker !== 'qari') continue;
    for (let a = t.fromAyah; a <= t.toAyah; a++) {
      ayahs.push({ surah: t.surah, ayah: a, page: getPageForAyahFn(t.surah, a) });
    }
    qariTurnsFound += 1;
    if (qariTurnsFound >= lookaheadTurns) break;
  }
  return ayahs;
}

export type TurnCompletionCheck =
  | 'overshoot'
  | 'exact-final'
  | 'penultimate-long-ayah'
  | 'not-done';

export function isUserTurnFinalWordLocked(options: {
  turn: AlternateTurn;
  word: WordRef;
  errorGateActive: boolean;
  getAyahWordCount?: (surah: number, ayah: number) => number;
}): TurnCompletionCheck {
  const {
    turn,
    word,
    errorGateActive,
    getAyahWordCount = defaultGetAyahWordCount,
  } = options;
  if (errorGateActive || word.surah !== turn.surah) {
    return 'not-done';
  }
  if (word.ayah > turn.toAyah) {
    return 'overshoot';
  }
  if (word.ayah < turn.toAyah) {
    return 'not-done';
  }
  const endWordCount = getAyahWordCount(turn.surah, turn.toAyah);
  if (word.word >= endWordCount) {
    return 'exact-final';
  }
  if (endWordCount >= 4 && word.word === endWordCount - 1) {
    return 'penultimate-long-ayah';
  }
  return 'not-done';
}

export function shouldAcceptTurnPosition(options: {
  turn: AlternateTurn;
  word: WordRef;
}): { accept: boolean; isOvershoot: boolean } {
  const { turn, word } = options;
  if (word.surah !== turn.surah) {
    return { accept: false, isOvershoot: false };
  }
  if (word.ayah >= turn.fromAyah && word.ayah <= turn.toAyah) {
    return { accept: true, isOvershoot: false };
  }
  // Allow 1-ayah overshoot immediately into Qari's next ayah so rapid continuous speech triggers clean handoff.
  if (word.ayah === turn.toAyah + 1 && word.word <= 3) {
    return { accept: true, isOvershoot: true };
  }
  return { accept: false, isOvershoot: false };
}

export function isSpeakerAudioPhase(phase: AlternatePhase): boolean {
  return phase === 'qari_loading' || phase === 'qari_turn';
}

export function isMicCapturePhase(phase: AlternatePhase): boolean {
  return phase === 'user_starting' || phase === 'user_turn';
}

export function isAlternateSessionActivePhase(phase: AlternatePhase): boolean {
  return (
    phase !== 'idle' &&
    phase !== 'completed' &&
    phase !== 'error'
  );
}

export function createInitialAlternateState(): AlternateMachineState {
  return {
    phase: 'idle',
    turns: [],
    currentTurnIndex: 0,
    loopPassage: false,
    speakerAudioActive: false,
    micCaptureActive: false,
    completedTurns: 0,
    errorMessage: null,
  };
}

function enterTurnPhase(
  state: AlternateMachineState,
  turnIndex: number
): AlternateMachineState {
  const turn = state.turns[turnIndex];
  if (!turn) {
    return {
      ...state,
      phase: 'completed',
      speakerAudioActive: false,
      micCaptureActive: false,
    };
  }
  if (turn.speaker === 'qari') {
    return {
      ...state,
      currentTurnIndex: turnIndex,
      phase: 'qari_loading',
      speakerAudioActive: true,
      micCaptureActive: false,
      errorMessage: null,
    };
  }
  return {
    ...state,
    currentTurnIndex: turnIndex,
    phase: 'user_starting',
    speakerAudioActive: false,
    micCaptureActive: true,
    errorMessage: null,
  };
}

function advanceTurn(state: AlternateMachineState): AlternateMachineState {
  const nextCompleted = state.completedTurns + 1;
  const nextIndex = state.currentTurnIndex + 1;
  if (nextIndex < state.turns.length) {
    return enterTurnPhase(
      { ...state, completedTurns: nextCompleted },
      nextIndex
    );
  }
  if (state.loopPassage && state.turns.length > 0) {
    return enterTurnPhase(
      { ...state, completedTurns: nextCompleted },
      0
    );
  }
  return {
    ...state,
    phase: 'completed',
    completedTurns: nextCompleted,
    speakerAudioActive: false,
    micCaptureActive: false,
  };
}

/**
 * Pure turn state machine asserting strict mutual exclusion:
 * `speakerAudioActive` and `micCaptureActive` are NEVER both true.
 */
export function reduceAlternateState(
  state: AlternateMachineState,
  action: AlternateMachineAction
): AlternateMachineState {
  switch (action.type) {
    case 'START': {
      if (action.turns.length === 0) {
        return createInitialAlternateState();
      }
      return enterTurnPhase(
        {
          phase: 'idle',
          turns: action.turns,
          currentTurnIndex: 0,
          loopPassage: action.loopPassage,
          speakerAudioActive: false,
          micCaptureActive: false,
          completedTurns: 0,
          errorMessage: null,
        },
        0
      );
    }

    case 'QARI_AUDIO_PLAYING': {
      if (
        state.phase !== 'qari_loading' &&
        state.phase !== 'qari_turn' &&
        state.phase !== 'handoff_to_qari'
      ) {
        return state;
      }
      return {
        ...state,
        phase: 'qari_turn',
        speakerAudioActive: true,
        micCaptureActive: false,
      };
    }

    case 'QARI_AUDIO_FINISHED': {
      if (state.phase !== 'qari_turn' && state.phase !== 'qari_loading') {
        return state;
      }
      const nextIndex = state.currentTurnIndex + 1;
      const hasNext = nextIndex < state.turns.length || state.loopPassage;
      if (!hasNext) {
        return {
          ...state,
          phase: 'completed',
          completedTurns: state.completedTurns + 1,
          speakerAudioActive: false,
          micCaptureActive: false,
        };
      }
      // Enter transitional silent gap (`handoff_to_user` or `handoff_to_qari`) where BOTH audio & mic are OFF.
      const resolvedNext = nextIndex < state.turns.length ? nextIndex : 0;
      const nextTurn = state.turns[resolvedNext]!;
      return {
        ...state,
        currentTurnIndex: resolvedNext,
        completedTurns: state.completedTurns + 1,
        phase: nextTurn.speaker === 'user' ? 'handoff_to_user' : 'handoff_to_qari',
        speakerAudioActive: false,
        micCaptureActive: false,
      };
    }

    case 'MIC_LISTENING': {
      if (
        state.phase !== 'user_starting' &&
        state.phase !== 'handoff_to_user' &&
        state.phase !== 'user_turn'
      ) {
        return state;
      }
      return {
        ...state,
        phase: 'user_turn',
        speakerAudioActive: false,
        micCaptureActive: true,
      };
    }

    case 'USER_TURN_FINISHED': {
      if (state.phase !== 'user_turn' && state.phase !== 'user_starting') {
        return state;
      }
      const nextIndex = state.currentTurnIndex + 1;
      const hasNext = nextIndex < state.turns.length || state.loopPassage;
      if (!hasNext) {
        return {
          ...state,
          phase: 'completed',
          completedTurns: state.completedTurns + 1,
          speakerAudioActive: false,
          micCaptureActive: false,
        };
      }
      const resolvedNext = nextIndex < state.turns.length ? nextIndex : 0;
      const nextTurn = state.turns[resolvedNext]!;
      return {
        ...state,
        currentTurnIndex: resolvedNext,
        completedTurns: state.completedTurns + 1,
        phase: nextTurn.speaker === 'qari' ? 'handoff_to_qari' : 'handoff_to_user',
        speakerAudioActive: false,
        micCaptureActive: false,
      };
    }

    case 'SKIP_TURN': {
      if (!isAlternateSessionActivePhase(state.phase) && state.phase !== 'paused') {
        return state;
      }
      return advanceTurn(state);
    }

    case 'PAUSE': {
      if (
        !isAlternateSessionActivePhase(state.phase) ||
        state.phase === 'paused'
      ) {
        return state;
      }
      return {
        ...state,
        phase: 'paused',
        speakerAudioActive: false,
        micCaptureActive: false,
      };
    }

    case 'RESUME': {
      if (state.phase !== 'paused') return state;
      return enterTurnPhase(state, state.currentTurnIndex);
    }

    case 'STOP': {
      return createInitialAlternateState();
    }

    case 'FAIL': {
      return {
        ...state,
        phase: 'error',
        speakerAudioActive: false,
        micCaptureActive: false,
        errorMessage: action.message,
      };
    }
  }
}
