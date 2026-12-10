import { TOTAL_MUSHAF_PAGES, getPageMeta } from '@/data/mushafRepository';
import { getJuzPageRange } from '@/hifdh/testEngine';

export const JUZ_WHEEL_TOTAL = 30;

export interface JuzMetaSummary {
  juz: number;
  fromPage: number;
  toPage: number;
  pageCount: number;
  firstSurahId: number;
  lastSurahId: number;
}

export interface PageSpanMetaSummary {
  fromPage: number;
  toPage: number;
  pageCount: number;
  fromJuz: number;
  toJuz: number;
  firstSurahId: number;
  lastSurahId: number;
}

const juzSummaryCache = new Map<number, JuzMetaSummary>();

export function getJuzMetaSummary(juzNumber: number): JuzMetaSummary {
  const juz = Math.max(1, Math.min(JUZ_WHEEL_TOTAL, Math.trunc(juzNumber)));
  const cached = juzSummaryCache.get(juz);
  if (cached) return cached;

  const { fromPage, toPage, pages } = getJuzPageRange(juz);
  const startMeta = getPageMeta(fromPage);
  const endMeta = getPageMeta(toPage);
  const summary: JuzMetaSummary = {
    juz,
    fromPage,
    toPage,
    pageCount: pages.length,
    firstSurahId: startMeta.surahs[0] ?? 1,
    lastSurahId: endMeta.surahs[endMeta.surahs.length - 1] ?? startMeta.surahs[0] ?? 1,
  };
  juzSummaryCache.set(juz, summary);
  return summary;
}

export function getPageSpanMetaSummary(fromPage: number, toPage: number): PageSpanMetaSummary {
  const low = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, Math.trunc(Math.min(fromPage, toPage))));
  const high = Math.max(low, Math.min(TOTAL_MUSHAF_PAGES, Math.trunc(Math.max(fromPage, toPage))));
  const startMeta = getPageMeta(low);
  const endMeta = getPageMeta(high);
  return {
    fromPage: low,
    toPage: high,
    pageCount: high - low + 1,
    fromJuz: startMeta.juz,
    toJuz: endMeta.juz,
    firstSurahId: startMeta.surahs[0] ?? 1,
    lastSurahId: endMeta.surahs[endMeta.surahs.length - 1] ?? startMeta.surahs[0] ?? 1,
  };
}

/**
 * Computes the SVG annular wedge path and centered label position for Juz `1..30`
 * arranged clockwise starting from 12 o'clock.
 */
export function buildJuzWheelArcGeometry(options: {
  juz: number;
  cx: number;
  cy: number;
  innerRadius: number;
  outerRadius: number;
  labelRadius: number;
  gapRad?: number;
}): { path: string; labelX: number; labelY: number } {
  const {
    juz,
    cx,
    cy,
    innerRadius,
    outerRadius,
    labelRadius,
    gapRad = 0.014,
  } = options;
  const idx = Math.max(0, Math.min(JUZ_WHEEL_TOTAL - 1, Math.trunc(juz) - 1));
  const step = (2 * Math.PI) / JUZ_WHEEL_TOTAL;
  const a0 = idx * step + gapRad;
  const a1 = (idx + 1) * step - gapRad;
  const mid = (idx + 0.5) * step;

  const ox0 = cx + outerRadius * Math.sin(a0);
  const oy0 = cy - outerRadius * Math.cos(a0);
  const ox1 = cx + outerRadius * Math.sin(a1);
  const oy1 = cy - outerRadius * Math.cos(a1);
  const ix1 = cx + innerRadius * Math.sin(a1);
  const iy1 = cy - innerRadius * Math.cos(a1);
  const ix0 = cx + innerRadius * Math.sin(a0);
  const iy0 = cy - innerRadius * Math.cos(a0);

  const path = [
    `M ${ox0.toFixed(2)} ${oy0.toFixed(2)}`,
    `A ${outerRadius} ${outerRadius} 0 0 1 ${ox1.toFixed(2)} ${oy1.toFixed(2)}`,
    `L ${ix1.toFixed(2)} ${iy1.toFixed(2)}`,
    `A ${innerRadius} ${innerRadius} 0 0 0 ${ix0.toFixed(2)} ${iy0.toFixed(2)}`,
    'Z',
  ].join(' ');

  return {
    path,
    labelX: cx + labelRadius * Math.sin(mid),
    labelY: cy - labelRadius * Math.cos(mid),
  };
}

/**
 * Resolves a Juz (`1..30`) from coordinates relative to the center of the ring,
 * returning `null` if the touch is inside the center medallion or outside the ring.
 */
export function getJuzFromRingTouch(
  dx: number,
  dy: number,
  innerHitRadius: number,
  outerHitRadius: number
): number | null {
  const dist = Math.hypot(dx, dy);
  if (dist < innerHitRadius || dist > outerHitRadius) {
    return null;
  }
  const angle = (Math.atan2(dx, -dy) + 2 * Math.PI) % (2 * Math.PI);
  const rawIdx = Math.floor((angle / (2 * Math.PI)) * JUZ_WHEEL_TOTAL);
  return Math.max(1, Math.min(JUZ_WHEEL_TOTAL, rawIdx + 1));
}

export type RangeSliderDragMode = 'from' | 'to' | 'window';

/**
 * Resolves which part of the dual-thumb 604-page slider is targeted at a horizontal touch
 * position and computes updated `[fromPage, toPage]` bounds.
 */
export function selectRangeSliderDragMode(
  fraction01: number,
  currentFrom: number,
  currentTo: number,
  isRTL = false
): RangeSliderDragMode {
  const low = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, Math.trunc(Math.min(currentFrom, currentTo))));
  const high = Math.max(low, Math.min(TOTAL_MUSHAF_PAGES, Math.trunc(Math.max(currentFrom, currentTo))));
  const clampedFrac = Math.max(0, Math.min(1, fraction01));
  const directionalFrac = isRTL ? 1 - clampedFrac : clampedFrac;
  const touchPage = 1 + directionalFrac * (TOTAL_MUSHAF_PAGES - 1);

  if (low === high) {
    return touchPage >= high ? 'to' : 'from';
  }

  const distFrom = Math.abs(touchPage - low);
  const distTo = Math.abs(touchPage - high);
  const span = high - low;
  // If touching comfortably inside a wide span away from both thumbs, slide the whole window.
  if (span >= 36 && touchPage > low + span * 0.25 && touchPage < high - span * 0.25) {
    return 'window';
  }
  return distFrom <= distTo ? 'from' : 'to';
}

export function applyRangeSliderDrag(
  mode: RangeSliderDragMode,
  fraction01: number,
  anchorFrom: number,
  anchorTo: number,
  isRTL = false
): { fromPage: number; toPage: number } {
  const low = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, Math.trunc(Math.min(anchorFrom, anchorTo))));
  const high = Math.max(low, Math.min(TOTAL_MUSHAF_PAGES, Math.trunc(Math.max(anchorFrom, anchorTo))));
  const clampedFrac = Math.max(0, Math.min(1, fraction01));
  const directionalFrac = isRTL ? 1 - clampedFrac : clampedFrac;
  const page = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, 1 + Math.round(directionalFrac * (TOTAL_MUSHAF_PAGES - 1))));

  if (mode === 'from') {
    return { fromPage: Math.min(page, high), toPage: high };
  }
  if (mode === 'to') {
    return { fromPage: low, toPage: Math.max(page, low) };
  }
  return computeScrubbedPageBounds(fraction01, low, high, isRTL);
}

/**
 * Maps a normalized `0..1` horizontal position along the 604-page Mushaf bar to
 * updated `[fromPage, toPage]` bounds while preserving the active window width.
 */
export function computeScrubbedPageBounds(
  fraction01: number,
  currentFrom: number,
  currentTo: number,
  isRTL = false
): { fromPage: number; toPage: number } {
  const low = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, Math.trunc(Math.min(currentFrom, currentTo))));
  const high = Math.max(low, Math.min(TOTAL_MUSHAF_PAGES, Math.trunc(Math.max(currentFrom, currentTo))));
  const span = high - low;
  const clampedFrac = Math.max(0, Math.min(1, fraction01));
  const directionalFrac = isRTL ? 1 - clampedFrac : clampedFrac;
  const centerPage = 1 + Math.round(directionalFrac * (TOTAL_MUSHAF_PAGES - 1));
  const halfSpan = Math.floor(span / 2);
  const nextFrom = Math.max(
    1,
    Math.min(TOTAL_MUSHAF_PAGES - span, centerPage - halfSpan)
  );
  const nextTo = Math.min(TOTAL_MUSHAF_PAGES, nextFrom + span);
  return { fromPage: nextFrom, toPage: nextTo };
}
