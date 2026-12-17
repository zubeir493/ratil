export type AyahRepeatOption = 1 | 3 | 5 | 0; // 0 = Infinity (∞)
export type PlaybackSpeedOption = 0.75 | 1 | 1.25 | 1.5;

export const AYAH_REPEAT_OPTIONS: readonly AyahRepeatOption[] = [1, 3, 5, 0];
export const PLAYBACK_SPEED_OPTIONS: readonly PlaybackSpeedOption[] = [0.75, 1, 1.25, 1.5];

export function formatAyahRepeatLabel(repeat: AyahRepeatOption): string {
  return repeat === 0 ? '∞' : `${repeat}×`;
}

export function formatSpeedLabel(speed: PlaybackSpeedOption): string {
  return `${speed.toFixed(speed === 1 ? 1 : speed === 0.75 || speed === 1.25 ? 2 : 1)}×`;
}

export interface NextPlaybackStepInput {
  queueIndex: number;
  queueLength: number;
  ayahRepetition: number;
  repeatPerAyah: AyahRepeatOption;
  loopRange: boolean;
}

export interface NextPlaybackStepResult {
  action: 'repeat-ayah' | 'advance-ayah' | 'wrap-range' | 'complete';
  nextQueueIndex: number;
  nextAyahRepetition: number;
}

export function computeNextPlaybackStep(
  input: NextPlaybackStepInput
): NextPlaybackStepResult {
  const { queueIndex, queueLength, ayahRepetition, repeatPerAyah, loopRange } = input;
  if (queueLength <= 0 || queueIndex < 0) {
    return { action: 'complete', nextQueueIndex: 0, nextAyahRepetition: 1 };
  }

  // ∞ on single-ayah selection loops that ayah forever; ∞ on multi-ayah loops per-ayah only when loopRange=false,
  // unless users expect ∞ on a single ayah OR continuous per-ayah repeat. Here 0 explicitly matches spec "∞".
  if (repeatPerAyah === 0 || ayahRepetition < repeatPerAyah) {
    return {
      action: 'repeat-ayah',
      nextQueueIndex: queueIndex,
      nextAyahRepetition: ayahRepetition + 1,
    };
  }

  if (queueIndex + 1 < queueLength) {
    return {
      action: 'advance-ayah',
      nextQueueIndex: queueIndex + 1,
      nextAyahRepetition: 1,
    };
  }

  if (loopRange) {
    return {
      action: 'wrap-range',
      nextQueueIndex: 0,
      nextAyahRepetition: 1,
    };
  }

  return {
    action: 'complete',
    nextQueueIndex: queueIndex,
    nextAyahRepetition: ayahRepetition,
  };
}

export const CONTINUOUS_HANDOFF_LEAD_MS = 75;
export const CONTINUOUS_TAIL_FADE_MS = 100;
export const CONTINUOUS_LOOKAHEAD_WINDOW_MS = 260;

export interface ContinuousHandoffTimingInput {
  currentTimeSec: number;
  durationSec: number;
  playbackRate: number;
  echoPauseEnabled: boolean;
  hasNextStep: boolean;
  lookaheadWindowMs?: number;
}

/**
 * Returns delay (ms) until the next pre-buffered ayah should begin playing so
 * consecutive per-ayah MP3 tracks overlap/cross-fade seamlessly without a cut.
 * Returns `null` when playback should wait for normal EOF (echo pause, final
 * track, invalid/ultra-short track, or before the lookahead window is reached).
 */
export function computeContinuousHandoffDelayMs(
  input: ContinuousHandoffTimingInput
): number | null {
  const {
    currentTimeSec,
    durationSec,
    playbackRate,
    echoPauseEnabled,
    hasNextStep,
    lookaheadWindowMs = CONTINUOUS_LOOKAHEAD_WINDOW_MS,
  } = input;

  if (
    !hasNextStep ||
    echoPauseEnabled ||
    !Number.isFinite(durationSec) ||
    durationSec < 0.45 ||
    !Number.isFinite(currentTimeSec) ||
    currentTimeSec < 0
  ) {
    return null;
  }

  const safeRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
  const remainingRealMs = ((durationSec - currentTimeSec) / safeRate) * 1000;
  if (remainingRealMs > lookaheadWindowMs) {
    return null;
  }

  return Math.max(0, Math.round(remainingRealMs - CONTINUOUS_HANDOFF_LEAD_MS));
}

export function collectUpcomingQueueTargets<T extends { surah: number; ayah: number }>(
  queue: readonly T[],
  currentIndex: number,
  count: number,
  loopRange: boolean
): T[] {
  if (queue.length === 0 || count <= 0) return [];
  const result: T[] = [];
  const seen = new Set<number>();
  const maxItems = Math.min(count, queue.length);
  for (let offset = 1; offset <= queue.length && result.length < maxItems; offset++) {
    const rawIdx = currentIndex + offset;
    if (rawIdx >= queue.length && !loopRange) break;
    const idx = rawIdx % queue.length;
    if (idx === currentIndex || seen.has(idx)) continue;
    seen.add(idx);
    const item = queue[idx];
    if (item) result.push(item);
  }
  return result;
}

export function computeEchoPauseDurationMs(
  trackDurationSeconds: number,
  playbackSpeed: number
): number {
  const safeDurationSec =
    Number.isFinite(trackDurationSeconds) && trackDurationSeconds > 0
      ? trackDurationSeconds
      : 2.5;
  const safeRate = playbackSpeed > 0 ? playbackSpeed : 1;
  const scaledMs = Math.round((safeDurationSec / safeRate) * 1000);
  return Math.max(1200, Math.min(20000, scaledMs));
}
