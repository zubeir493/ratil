import type { CheckerEvent, WordRef } from '@tilawa/core';
import {
  getMushafPage,
  getPageForWord,
  matchesWordRef,
  type MushafWordToken,
} from '@/data/mushafRepository';
import {
  setRecallFrontierForPage,
  type RecallFrontier,
} from './autoRevealController';

/**
 * Skip/omission error classes recognized by legacy checks.
 */
export function isBlockingSkipErrorClass(
  errorClass: CheckerEvent['errorClass']
): boolean {
  return errorClass === 'omitted_word' || errorClass === 'skipped_passage';
}

/**
 * Any mistake class that freezes forward cursor & Blind Mode reveal under strict Stop-and-Vibrate mode.
 */
export function isBlockingErrorClass(
  errorClass: CheckerEvent['errorClass']
): boolean {
  return (
    errorClass === 'wrong_word' ||
    errorClass === 'omitted_word' ||
    errorClass === 'skipped_passage'
  );
}

export interface RecitationErrorGate {
  eventId: string;
  /** Remaining blocked words in reading order (`compareWordRef` ascending). */
  blockedWords: WordRef[];
  /** Page containing the earliest remaining blocked word (`blockedWords[0]`). */
  gatePage: number;
  /** Count of recitable tokens on `gatePage` before `blockedWords[0]`. */
  preErrorRevealCount: number;
  /** Word immediately preceding `blockedWords[0]` on `gatePage`, if any. */
  anchorTokenBeforeError: WordRef | null;
  /** Last blocked word covered by the gate when activated. */
  lastBlockedWord: WordRef;
}

export interface GatePositionResolution {
  gate: RecitationErrorGate | null;
  allowTrackingUpdate: boolean;
  cleared: boolean;
}

export interface GateTapResolution {
  gate: RecitationErrorGate | null;
  cleared: boolean;
  revealedUpTo: { page: number; count: number } | null;
}

export function compareWordRef(a: WordRef, b: WordRef): number {
  if (a.surah !== b.surah) return a.surah - b.surah;
  if (a.ayah !== b.ayah) return a.ayah - b.ayah;
  return a.word - b.word;
}

function buildGateFromBlockedWords(
  eventId: string,
  blockedWords: WordRef[],
  lastBlockedWord: WordRef
): RecitationErrorGate | null {
  if (blockedWords.length === 0) return null;
  const first = blockedWords[0]!;
  const gatePage = getPageForWord(first);
  const tokens = getMushafPage(gatePage).recitableTokens;
  const idx = tokens.findIndex((tok) => matchesWordRef(tok, first));
  const preErrorRevealCount = idx >= 0 ? idx : 0;
  const prevTok = idx > 0 ? tokens[idx - 1] : null;
  const anchorTokenBeforeError = prevTok
    ? { surah: prevTok.surah, ayah: prevTok.ayah, word: prevTok.word }
    : null;
  return {
    eventId,
    blockedWords,
    gatePage,
    preErrorRevealCount,
    anchorTokenBeforeError,
    lastBlockedWord,
  };
}

function dedupeAndSortWords(words: readonly WordRef[]): WordRef[] {
  const sorted = [...words].sort(compareWordRef);
  const out: WordRef[] = [];
  for (const w of sorted) {
    const prev = out[out.length - 1];
    if (!prev || compareWordRef(prev, w) !== 0) {
      out.push({ surah: w.surah, ayah: w.ayah, word: w.word });
    }
  }
  return out;
}

/**
 * Activates or preserves the earliest active error gate.
 * Keeps an earlier unresolved error gate intact if a later confirmation fires behind it.
 */
export function activateErrorGate(
  existing: RecitationErrorGate | null,
  eventId: string,
  affectedWords: readonly WordRef[]
): RecitationErrorGate | null {
  const sorted = dedupeAndSortWords(affectedWords);
  if (sorted.length === 0) return existing;
  if (
    existing &&
    existing.eventId !== eventId &&
    compareWordRef(existing.blockedWords[0]!, sorted[0]!) < 0
  ) {
    return existing;
  }
  return buildGateFromBlockedWords(eventId, sorted, sorted[sorted.length - 1]!);
}

/**
 * Clamps a cross-page Recall frontier so words at or after `(maxPage, maxWordCountOnPage)` remain hidden.
 */
export function clampFrontierForGate(
  frontier: RecallFrontier | null,
  maxPage: number,
  maxWordCountOnPage: number
): RecallFrontier | null {
  if (!frontier) return null;
  if (frontier.page < maxPage) return frontier;
  if (frontier.page === maxPage && frontier.wordCount <= maxWordCountOnPage) return frontier;
  const prevPageTotal =
    maxPage > 1 ? getMushafPage(maxPage - 1).recitableTokens.length : 0;
  return setRecallFrontierForPage(maxPage, maxWordCountOnPage, prevPageTotal);
}

/**
 * Clamps per-page mic reveal progress so no word at or after `(maxPage, maxWordCountOnPage)` stays revealed.
 */
export function clampMicProgressForGate(
  micProgress: Record<number, number>,
  maxPage: number,
  maxWordCountOnPage: number
): Record<number, number> {
  const next: Record<number, number> = {};
  for (const [pageKey, count] of Object.entries(micProgress)) {
    const page = Number(pageKey);
    if (!Number.isInteger(page)) continue;
    if (page < maxPage) {
      next[page] = count;
    } else if (page === maxPage) {
      const clamped = Math.min(count, maxWordCountOnPage);
      if (clamped > 0) next[page] = clamped;
    }
  }
  return next;
}

function pageWordIndexOf(word: WordRef): { page: number; index: number } | null {
  const page = getPageForWord(word);
  const index = getMushafPage(page).recitableTokens.findIndex((tok) =>
    matchesWordRef(tok, word)
  );
  return index >= 0 ? { page, index } : null;
}

function isWithinOneContiguousWord(fromWord: WordRef, toWord: WordRef): boolean {
  const fromLoc = pageWordIndexOf(fromWord);
  const toLoc = pageWordIndexOf(toWord);
  if (!fromLoc || !toLoc) return false;
  if (fromLoc.page === toLoc.page) {
    return toLoc.index >= fromLoc.index && toLoc.index - fromLoc.index <= 1;
  }
  if (toLoc.page === fromLoc.page + 1) {
    const fromTotal = getMushafPage(fromLoc.page).recitableTokens.length;
    return fromTotal - fromLoc.index + toLoc.index <= 1;
  }
  return false;
}

/**
 * Evaluates a `position: locked` update while an error gate is blocking progress.
 * Allows returning earlier to lead in, and unlocks blocked words only as the reciter
 * lands on or steps cleanly through `blockedWords[0]` rather than continuing past the gap.
 */
export function stepErrorGateOnPosition(options: {
  gate: RecitationErrorGate;
  word: WordRef;
  spanStart: WordRef | null;
  prevRawWord: WordRef | null;
  prevRawSpanStart: WordRef | null;
}): GatePositionResolution {
  const { gate, word, spanStart, prevRawWord, prevRawSpanStart } = options;
  const target = gate.blockedWords[0];
  if (!target) {
    return { gate: null, allowTrackingUpdate: true, cleared: true };
  }

  const cmpToTarget = compareWordRef(word, target);
  if (cmpToTarget < 0) {
    const inCurrentAyah =
      word.surah === target.surah && word.ayah === target.ayah;
    const isImmediateAnchor =
      gate.anchorTokenBeforeError !== null &&
      compareWordRef(word, gate.anchorTokenBeforeError) === 0;
    if (!inCurrentAyah && !isImmediateAnchor) {
      // Do not drift backward to an unrelated earlier ayah while blocked on the current error.
      return { gate, allowTrackingUpdate: false, cleared: false };
    }
    // Reciter stepped back within the blocked ayah (e.g. restarting from word 1 before reaching the missed word).
    return { gate, allowTrackingUpdate: true, cleared: false };
  }

  const tokenOfTarget = getMushafPage(gate.gatePage).recitableTokens[gate.preErrorRevealCount];
  const landedDirectly =
    cmpToTarget === 0 || (tokenOfTarget !== undefined && matchesWordRef(tokenOfTarget, word));

  const coveredThroughTargetWindow =
    isWithinOneContiguousWord(target, word) ||
    (word.surah === target.surah &&
      (compareWordRef(word, gate.lastBlockedWord) <= 0 ||
        isWithinOneContiguousWord(gate.lastBlockedWord, word)));

  const steppedThroughFromBefore =
    prevRawWord !== null &&
    compareWordRef(prevRawWord, target) < 0 &&
    coveredThroughTargetWindow;

  const spanChangedToBeforeOrAtTarget =
    spanStart !== null &&
    compareWordRef(spanStart, target) <= 0 &&
    (prevRawSpanStart === null || compareWordRef(prevRawSpanStart, spanStart) !== 0) &&
    coveredThroughTargetWindow;

  if (!landedDirectly && !steppedThroughFromBefore && !spanChangedToBeforeOrAtTarget) {
    // Still reciting past the error without going back to fix the missed/wrong word.
    return { gate, allowTrackingUpdate: false, cleared: false };
  }

  // Unlock only the blocked word(s) actually covered up to `word` (or matched inside its V4 token).
  const targetPage = getPageForWord(word);
  const matchedToken = getMushafPage(targetPage).recitableTokens.find((tok) =>
    matchesWordRef(tok, word)
  );
  const remaining = gate.blockedWords.filter((b) => {
    if (matchedToken && matchesWordRef(matchedToken, b)) return false;
    return compareWordRef(b, word) > 0;
  });

  if (remaining.length === 0) {
    return { gate: null, allowTrackingUpdate: true, cleared: true };
  }

  const nextGate = buildGateFromBlockedWords(
    gate.eventId,
    remaining,
    gate.lastBlockedWord
  );
  return { gate: nextGate, allowTrackingUpdate: true, cleared: false };
}

/**
 * Unblocks an error word manually tapped by the user.
 * Reveals only the tapped word cleanly and advances the gate past any contiguous leading cleared words.
 */
export function tapErrorGateWord(
  gate: RecitationErrorGate,
  token: MushafWordToken
): GateTapResolution {
  const remaining = gate.blockedWords.filter((w) => !matchesWordRef(token, w));
  if (remaining.length === 0) {
    const page = getPageForWord({ surah: token.surah, ayah: token.ayah, word: token.word });
    return {
      gate: null,
      cleared: true,
      revealedUpTo: { page, count: token.pageWordIndex + 1 },
    };
  }
  const nextGate = buildGateFromBlockedWords(
    gate.eventId,
    remaining,
    gate.lastBlockedWord
  );
  return {
    gate: nextGate,
    cleared: false,
    revealedUpTo: nextGate
      ? { page: nextGate.gatePage, count: nextGate.preErrorRevealCount }
      : null,
  };
}
