import type { MushafPageData, MushafWordToken } from '@/data/mushafRepository';

const MIN_WORD_GAP_EM = 0.14;
const MAX_JUSTIFIED_GAP_EM = 0.78;

export interface PositionedWord {
  token: MushafWordToken;
  left: number;
  top: number;
  width: number;
}

export function measureMushaf(page: MushafPageData, width: number, height: number) {
  const opening = page.page <= 2;
  const margin = Math.min(opening ? 26 : 24, Math.max(10, width * (opening ? 0.06 : 0.035)));
  const lineWidth = Math.max(1, Math.min(630, width - margin * 2));
  const left = (width - lineWidth) / 2;
  const rowHeight = Math.min(Math.max(1, height - 10) / page.lines.length, lineWidth / (opening ? 8.2 : 8.7));
  const extraHeight = height - page.lines.length * rowHeight;
  const top = extraHeight * (opening ? 0.43 : 0.5);

  const widestLine = Math.max(
    1,
    ...page.lines.map((line) =>
      line.type === 'text'
        ? line.tokens.reduce((sum, token) => sum + token.advance / 1000, 0) +
          (line.tokens.length - 1) * MIN_WORD_GAP_EM
        : 0
    )
  );
  const fontSize = Math.min((lineWidth - 2) / widestLine, rowHeight / 1.48);
  const words: PositionedWord[] = [];

  page.lines.forEach((line, row) => {
    if (line.type !== 'text') return;
    const inkWidth = line.tokens.reduce((sum, token) => sum + token.advance * fontSize / 1000, 0);
    const gaps = line.tokens.length - 1;
    const minGap = fontSize * MIN_WORD_GAP_EM;
    const justifiedGap = (lineWidth - inkWidth - 2) / Math.max(1, gaps);
    const gap = line.centered || justifiedGap > fontSize * MAX_JUSTIFIED_GAP_EM
      ? minGap
      : Math.max(minGap, justifiedGap);
    const occupied = inkWidth + gaps * gap;
    let x = left + lineWidth - (line.centered ? (lineWidth - occupied) / 2 : 1);

    for (const token of line.tokens) {
      const wordWidth = token.advance * fontSize / 1000;
      words.push({ token, left: x - wordWidth, top: top + row * rowHeight, width: wordWidth });
      x -= wordWidth + gap;
    }
  });

  return { left, top, lineWidth, rowHeight, fontSize, words };
}
