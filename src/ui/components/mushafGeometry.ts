import type { MushafPageData, MushafWordToken } from '@/data/mushafRepository';

export const MIN_WORD_GAP_EM = 0.14;
export const MAX_JUSTIFIED_GAP_EM = 0.78;
export const HIZB_MARK_GAP_EM = 0.22;

export function hasLeadingHizbMark(token: Pick<MushafWordToken, 'text' | 'glyphs'>): boolean {
  return token.text.trimStart().startsWith('۞') && Array.from(token.glyphs).length >= 2;
}

export function tokenAdvanceEm(token: Pick<MushafWordToken, 'advance' | 'text' | 'glyphs'>): number {
  return token.advance / 1000 + (hasLeadingHizbMark(token) ? HIZB_MARK_GAP_EM : 0);
}

export const MUSHAF_PAGE_TOP_PADDING = 12;
export const MUSHAF_PAGE_FOOTER_HEIGHT = 28;
export const MUSHAF_PRINT_HEADER_HEIGHT = 58;
export const MUSHAF_PRINT_FOOTER_HEIGHT = 76;
export const TEST_MUSHAF_FONT_SCALE = 1.25;
// Classic 15-line Madani Mushaf fits ~17.8em per full line; anchor scaled test text to that baseline.
const BASE_MUSHAF_LINE_EM = 17.8;

function scaledRowHeight(lineWidth: number, fontScale: number): number {
  const baseFontSize = (Math.max(1, lineWidth) - 2) / BASE_MUSHAF_LINE_EM;
  return Math.max(24, Math.round(baseFontSize * fontScale * 1.48));
}

export interface PositionedWord {
  token: MushafWordToken;
  left: number;
  top: number;
  width: number;
}

export function computeTestFlowMetrics(width: number): {
  lineWidth: number;
  fontSize: number;
  rowHeight: number;
  maxLineEm: number;
} {
  const safeWidth = Math.max(1, width);
  const margin = Math.min(18, Math.max(10, safeWidth * 0.032));
  const lineWidth = Math.max(1, Math.min(640, safeWidth - margin * 2));
  const rowHeight = scaledRowHeight(lineWidth, TEST_MUSHAF_FONT_SCALE);
  const fontSize = rowHeight / 1.48;
  const maxLineEm = Math.max(4, (lineWidth - 4) / Math.max(1, fontSize));
  return { lineWidth, fontSize, rowHeight, maxLineEm };
}

function resolvePageMetrics(
  page: MushafPageData,
  width: number,
  height: number,
  vertical: boolean,
  fontScale = 1
) {
  const safeWidth = Math.max(1, width);
  const opening = page.page <= 2;
  if (vertical) {
    const margin = Math.min(18, Math.max(10, safeWidth * 0.032));
    const lineWidth = Math.max(1, Math.min(640, safeWidth - margin * 2));
    const left = (safeWidth - lineWidth) / 2;
    const rowHeight =
      fontScale === 1
        ? Math.max(24, lineWidth / (opening ? 8.15 : 8.55))
        : scaledRowHeight(lineWidth, fontScale);
    const top = MUSHAF_PAGE_TOP_PADDING;
    return { left, top, lineWidth, rowHeight };
  }
  const margin = Math.min(opening ? 26 : 24, Math.max(10, safeWidth * (opening ? 0.06 : 0.035)));
  const lineWidth = Math.max(1, Math.min(630, safeWidth - margin * 2));
  const left = (safeWidth - lineWidth) / 2;
  const availableHeight = Math.max(
    1,
    height - MUSHAF_PRINT_HEADER_HEIGHT - MUSHAF_PRINT_FOOTER_HEIGHT
  );
  const rowHeight = Math.min(
    availableHeight / page.lines.length,
    lineWidth / (opening ? 8.2 : 8.7)
  );
  const extraHeight = availableHeight - page.lines.length * rowHeight;
  const top = MUSHAF_PRINT_HEADER_HEIGHT + extraHeight * (opening ? 0.43 : 0.5);
  return { left, top, lineWidth, rowHeight };
}

export function measureMushafVerticalHeight(
  page: MushafPageData,
  width: number,
  includeFooter = false,
  fontScale = 1
): number {
  const { rowHeight } = resolvePageMetrics(page, width, 0, true, fontScale);
  const footerHeight = includeFooter ? MUSHAF_PAGE_FOOTER_HEIGHT : 10;
  return Math.round(MUSHAF_PAGE_TOP_PADDING + page.lines.length * rowHeight + footerHeight);
}

export function measureMushaf(
  page: MushafPageData,
  width: number,
  height: number,
  vertical = false,
  fontScale = 1
) {
  const { left, top, lineWidth, rowHeight } = resolvePageMetrics(
    page,
    width,
    height,
    vertical,
    fontScale
  );

  const widestLine = Math.max(
    1,
    page.referenceWidestLineEm ?? 0,
    ...page.lines.map((line) =>
      line.type === 'text'
        ? line.tokens.reduce((sum, token) => sum + tokenAdvanceEm(token), 0) +
          (line.tokens.length - 1) * MIN_WORD_GAP_EM
        : 0
    )
  );
  const fontSize = Math.min((lineWidth - 2) / widestLine, rowHeight / 1.48);
  const words: PositionedWord[] = [];

  page.lines.forEach((line, row) => {
    if (line.type !== 'text') return;
    const inkWidth = line.tokens.reduce((sum, token) => sum + tokenAdvanceEm(token) * fontSize, 0);
    const gaps = line.tokens.length - 1;
    const minGap = fontSize * MIN_WORD_GAP_EM;
    const justifiedGap = (lineWidth - inkWidth - 2) / Math.max(1, gaps);
    const gap = line.centered || justifiedGap > fontSize * MAX_JUSTIFIED_GAP_EM
      ? minGap
      : Math.max(minGap, justifiedGap);
    const occupied = inkWidth + gaps * gap;
    let x = left + lineWidth - (line.centered ? (lineWidth - occupied) / 2 : 1);

    for (const token of line.tokens) {
      const wordWidth = tokenAdvanceEm(token) * fontSize;
      words.push({ token, left: x - wordWidth, top: top + row * rowHeight, width: wordWidth });
      x -= wordWidth + gap;
    }
  });

  return { left, top, lineWidth, rowHeight, fontSize, words };
}
