import { wordCoordKey } from '@/data/mushafRepository';
import type { PronunciationNoteSummary } from '@/engine/pronunciation';

export interface BufferedPronunciationNote {
  coordKey: string;
  page: number;
  note: PronunciationNoteSummary;
  createdAtIso: string;
}

export type PronunciationNoteMap = Readonly<Record<string, BufferedPronunciationNote>>;

export function addBufferedPronunciationNote(
  buffer: readonly BufferedPronunciationNote[],
  note: PronunciationNoteSummary,
  page: number,
  createdAtIso: string = new Date().toISOString()
): BufferedPronunciationNote[] {
  const coordKey = wordCoordKey(note.surah, note.ayah, note.word);
  const filtered = buffer.filter((entry) => entry.note.eventId !== note.eventId);
  return [...filtered, { coordKey, page, note, createdAtIso }];
}

export function resolvePronunciationBufferEntry(
  buffer: readonly BufferedPronunciationNote[],
  eventId: string
): { nextBuffer: BufferedPronunciationNote[]; removed: boolean } {
  const nextBuffer = buffer.filter((entry) => entry.note.eventId !== eventId);
  return {
    nextBuffer,
    removed: nextBuffer.length !== buffer.length,
  };
}

export function partitionPronunciationBuffer(
  buffer: readonly BufferedPronunciationNote[],
  predicate: (entry: BufferedPronunciationNote) => boolean
): {
  flushed: BufferedPronunciationNote[];
  remaining: BufferedPronunciationNote[];
} {
  const flushed: BufferedPronunciationNote[] = [];
  const remaining: BufferedPronunciationNote[] = [];
  for (const entry of buffer) {
    if (predicate(entry)) {
      flushed.push(entry);
    } else {
      remaining.push(entry);
    }
  }
  return { flushed, remaining };
}

export function applyScopedStopPronunciationCleanup(options: {
  keepHighlights: boolean;
  flushAllBufferedNotes: () => void;
  clearTransientHighlightsAndNotice: () => void;
}): 'flushed' | 'cleared' {
  if (options.keepHighlights) {
    options.flushAllBufferedNotes();
    return 'flushed';
  }
  options.clearTransientHighlightsAndNotice();
  return 'cleared';
}
