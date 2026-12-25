import type { ThemePalette } from '@/ui/theme';
import type { MushafWordToken } from '@/data/mushafRepository';
import { HIZB_MARK_GAP_EM, hasLeadingHizbMark, type measureMushaf } from './mushafGeometry';
import type { WordErrorTone } from './WordToken';

export interface WordAppearance {
  visible: boolean;
  active: boolean;
  error: WordErrorTone;
  bookmarked: boolean;
  qariTurn?: boolean;
  qariActive?: boolean;
  ayahSelected?: boolean;
  searchHighlighted?: boolean;
}

export interface MushafAppearanceOptions {
  burgundyAyahMarks?: boolean;
}

export function mushafAppearanceScript(
  theme: ThemePalette,
  states: readonly WordAppearance[],
  options?: MushafAppearanceOptions
) {
  const t = theme.tokens;
  const burgundyMarks = options?.burgundyAyahMarks !== false;
  const colors = {
    ink: t.mushafInk,
    mask: t.borderStrong,
    locked: theme.lockedHighlight,
    errorBg: theme.errorConfirmedSoft,
    mistake: t.mistake,
    resolvedBg: theme.errorResolvedSoft,
    correct: t.correct,
    hesitationBg: theme.hesitationSoft,
    hesitation: t.hesitation,
    mark: theme.manualMark,
    gold: t.brandGold,
    qariBg: t.goldTintBg,
    qariCursor: t.goldTintBorder,
    ayahSelected: t.roseVeilStrong,
    markerAccent: burgundyMarks ? t.brandPrimary : t.mushafInk,
  };
  let activeIndex = -1;
  const classes = states.map(
    (
      { visible, active, error, bookmarked, qariTurn, qariActive, ayahSelected, searchHighlighted },
      idx
    ) => {
      if (active || qariActive) activeIndex = idx;
      return [
        'word',
        !visible && 'masked',
        active && 'locked',
        qariTurn && 'qari',
        qariActive && 'qari-word',
        ayahSelected && 'ayah-selected',
        searchHighlighted && 'search-highlight',
        error,
        bookmarked && 'marked',
      ]
        .filter(Boolean)
        .join(' ');
    }
  );
  const paletteClass = `${theme.id}${burgundyMarks ? '' : ' neutral-markers'}`;
  return `window.paintMushaf(${JSON.stringify(paletteClass)}, ${JSON.stringify(colors)}, ${JSON.stringify(classes)}, ${activeIndex}); true;`;
}

export function mushafLayoutScript({ fontSize, rowHeight, words }: ReturnType<typeof measureMushaf>) {
  const positions = words.map(({ left, top, width }) => [left, top, width]);
  return `window.layoutMushaf(${fontSize}, ${rowHeight}, ${JSON.stringify(positions)}); true;`;
}

function buildFontAndPaletteCss(family: string, suffix: string, fontData: string): string {
  return `@font-face {font-family:${family};src:url(data:font/woff2;base64,${fontData}) format('woff2');}
@font-palette-values --ratil-ivory${suffix} {
  font-family:${family};base-palette:3;
  override-colors:0 #1A1718,1 #1A1718,2 #1A1718,3 #1A1718,4 #1A1718,5 #1A1718,
    6 #1A1718,7 #1A1718,8 #1A1718,9 #1A1718,10 #6B1D2F,11 #6B1D2F,12 #FAF8F4,
    13 #1A1718,14 #00000000,15 #1A1718,16 #1A1718,17 #1A1718,18 #1A1718;
}
@font-palette-values --ratil-ivory-neutral${suffix} {
  font-family:${family};base-palette:3;
  override-colors:0 #1A1718,1 #1A1718,2 #1A1718,3 #1A1718,4 #1A1718,5 #1A1718,
    6 #1A1718,7 #1A1718,8 #1A1718,9 #1A1718,10 #3A3336,11 #595054,12 #FAF8F4,
    13 #1A1718,14 #00000000,15 #1A1718,16 #1A1718,17 #1A1718,18 #1A1718;
}
@font-palette-values --ratil-night${suffix} {
  font-family:${family};base-palette:5;
  override-colors:0 #EDE8E6,1 #EDE8E6,2 #EDE8E6,3 #EDE8E6,4 #EDE8E6,5 #EDE8E6,
    6 #EDE8E6,7 #EDE8E6,8 #EDE8E6,9 #EDE8E6,10 #932942,11 #932942,12 #121011,
    13 #EDE8E6,14 #00000000,15 #EDE8E6,16 #EDE8E6,17 #EDE8E6,18 #EDE8E6;
}
@font-palette-values --ratil-night-neutral${suffix} {
  font-family:${family};base-palette:5;
  override-colors:0 #EDE8E6,1 #EDE8E6,2 #EDE8E6,3 #EDE8E6,4 #EDE8E6,5 #EDE8E6,
    6 #EDE8E6,7 #EDE8E6,8 #EDE8E6,9 #EDE8E6,10 #C7BCBF,11 #EDE8E6,12 #121011,
    13 #EDE8E6,14 #00000000,15 #EDE8E6,16 #EDE8E6,17 #EDE8E6,18 #EDE8E6;
}`;
}

function encodeMushafTokenGlyphs(token: Pick<MushafWordToken, 'text' | 'glyphs'>): string {
  const encoded = Array.from(token.glyphs, (char) => `&#${char.codePointAt(0)};`);
  if (hasLeadingHizbMark(token)) {
    return `<span class="hizb-mark">${encoded[0]}</span>${encoded.slice(1).join('')}`;
  }
  return encoded.join('');
}

export function createMushafHtml(
  font: string | Readonly<Record<number, string>>,
  tokens: readonly MushafWordToken[]
) {
  const isMultiFont = typeof font !== 'string';
  const pageKeys = isMultiFont
    ? Object.keys(font).map(Number).filter((p) => p >= 1).sort((a, b) => a - b)
    : [];
  const defaultPage = pageKeys[0] ?? 1;

  const wordHtml = tokens
    .map((token) => {
      // The V4 glyph stream is visual right-to-left, including attached stand-alone marks.
      const glyphs = encodeMushafTokenGlyphs(token);
      const marker = token.isMarkerOnly ? ' data-marker' : '';
      const pageAttr = isMultiFont ? ` data-p="${token.fontPage ?? defaultPage}"` : '';
      return `<div class="word"${marker}${pageAttr}><bdo dir="rtl">${glyphs}</bdo></div>`;
    })
    .join('');

  const fontsCss = isMultiFont
    ? pageKeys.map((p) => buildFontAndPaletteCss(`Mushaf${p}`, `-p${p}`, font[p]!)).join('\n')
    : buildFontAndPaletteCss('Mushaf', '', font);

  const paletteSelectors = isMultiFont
    ? pageKeys
        .map(
          (p) => `.ivory .word[data-p="${p}"], .p3 .word[data-p="${p}"], .sepia .word[data-p="${p}"] {font-family:Mushaf${p};font-palette:--ratil-ivory-p${p}}
.ivory.neutral-markers [data-marker][data-p="${p}"], .p3.neutral-markers [data-marker][data-p="${p}"], .sepia.neutral-markers [data-marker][data-p="${p}"] {font-palette:--ratil-ivory-neutral-p${p}}
.night .word[data-p="${p}"], .black .word[data-p="${p}"] {font-family:Mushaf${p};font-palette:--ratil-night-p${p}}
.night.neutral-markers [data-marker][data-p="${p}"], .black.neutral-markers [data-marker][data-p="${p}"] {font-palette:--ratil-night-neutral-p${p}}`
        )
        .join('\n')
    : `.ivory .word, .p3 .word, .sepia .word {font-palette:--ratil-ivory}
.ivory.neutral-markers [data-marker], .p3.neutral-markers [data-marker], .sepia.neutral-markers [data-marker] {font-palette:--ratil-ivory-neutral}
.night .word, .black .word {font-palette:--ratil-night}
.night.neutral-markers [data-marker], .black.neutral-markers [data-marker] {font-palette:--ratil-night-neutral}`;

  const fontsLoadJs = isMultiFont
    ? `Promise.all([${pageKeys.map((p) => `document.fonts.load('24px Mushaf${p}', '\\uFC41')`).join(',')}]).then((groups) => {
  const ok = groups.every((fonts) => fonts[0]?.status === 'loaded');
  window.ReactNativeWebView.postMessage(ok ? 'ready' : 'error');
}, () => window.ReactNativeWebView.postMessage('error'));`
    : `document.fonts.load('24px Mushaf', '\\uFC41').then((fonts) => {
  window.ReactNativeWebView.postMessage(fonts[0]?.status === 'loaded' ? 'ready' : 'error');
}, () => window.ReactNativeWebView.postMessage('error'));`;

  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';font-src data:;style-src 'unsafe-inline';script-src 'unsafe-inline'">
<style>
${fontsCss}
html,body {margin:0;width:100%;height:100%;overflow:hidden;background:transparent;-webkit-text-size-adjust:none}
#words {visibility:hidden}
#highlights {position:fixed;inset:0;pointer-events:none;z-index:-2}
.hl {position:fixed;border-radius:0;box-sizing:border-box;transition:background-color 140ms ease}
.hl.confirmed {background:var(--errorBg);border-bottom:2px dashed var(--mistake)}
.hl.pronunciation {border-bottom:2px dotted var(--gold)}
.hl.resolved {background:var(--resolvedBg)}
.hl.hesitation {background:var(--hesitationBg);border-bottom:2px dotted var(--hesitation);transform-origin:right center}
.hl.qari {background:var(--qariBg)}
.hl.ayah-selected {background:var(--ayahSelected);border-radius:3px}
.hl.search-highlight {background:var(--locked);border-radius:3px}
.hl.locked {background:var(--locked)}
#cursor {
  position:fixed; left:0; top:0; width:0; height:0;
  border-radius:0; opacity:0; pointer-events:none; z-index:-1;
}
#cursor.animate {
  transition:left 190ms cubic-bezier(0.22,1,0.36,1), top 190ms cubic-bezier(0.22,1,0.36,1), width 190ms cubic-bezier(0.22,1,0.36,1), opacity 130ms ease;
}
.word {
  position:absolute; height:var(--row-height); line-height:var(--row-height);
  font-family:${isMultiFont ? `Mushaf${defaultPage}` : 'Mushaf'}; font-size:var(--font-size); color:var(--ink);
  font-kerning:normal;
  text-align:right; direction:rtl; white-space:nowrap; isolation:isolate;
}
${paletteSelectors}
.word bdo {
  display:inline-block;
  opacity:1;
  transform:translateY(0);
  transition:opacity 200ms cubic-bezier(0.22,1,0.36,1), transform 220ms cubic-bezier(0.22,1,0.36,1);
}
.hizb-mark {display:inline-block;margin-left:${HIZB_MARK_GAP_EM}em}
@media (prefers-reduced-motion: no-preference) {
  @keyframes ratilHesitationDraw {from {transform:scaleX(0)} to {transform:scaleX(1)}}
  @keyframes ratilMistakeNudge {
    0% {transform:translateX(0)}
    25% {transform:translateX(-4px)}
    55% {transform:translateX(2.6px)}
    80% {transform:translateX(-1px)}
    100% {transform:translateX(0)}
  }
  @keyframes ratilWordReveal {
    from {opacity:0;transform:translateY(3px)}
    to {opacity:1;transform:translateY(0)}
  }
  @keyframes ratilSearchHighlight {
    0% {opacity:0}
    7% {opacity:1}
    78% {opacity:1}
    100% {opacity:0}
  }
  .hl.hesitation.hl-enter {animation:ratilHesitationDraw 320ms linear 1}
  .hl.search-highlight {animation:ratilSearchHighlight 3000ms cubic-bezier(0.22,1,0.36,1) both}
  .word.mistake-nudge {animation:ratilMistakeNudge 220ms ease-out 1}
  .word.word-reveal bdo {animation:ratilWordReveal 220ms cubic-bezier(0.22,1,0.36,1) 1}
}
@media (prefers-reduced-motion: reduce) {
  .word bdo {transition:none}
}
.word.masked:not(.confirmed, .resolved, .hesitation, .pronunciation)::before {
  content:"";position:absolute;inset:var(--recall-line-top) 0 auto; height:var(--recall-line-height);
  background:var(--mask); opacity:0.65; z-index:-1;
}
.word.masked bdo {visibility:hidden;opacity:0;transform:translateY(3px)}
.word.marked:after {content:"";position:absolute;top:3px;right:2px;width:4.5px;height:4.5px;border-radius:50%;background:var(--mark)}
</style></head><body><div id="highlights"></div><div id="cursor"></div><div id="words">${wordHtml}</div>
<script>
const container = document.getElementById('words');
const cursor = document.getElementById('cursor');
const highlights = document.getElementById('highlights');
const hasCursor = Boolean(cursor && cursor !== container);
const hasHighlights = Boolean(highlights && highlights !== container && typeof document.createElement === 'function');
const words = container.children;
const TONES = ['confirmed', 'pronunciation', 'hesitation', 'resolved'];
let hasPainted = false;
let wordBoxes = [];
let cursorTopOffset = 0;
let cursorHeight = 0;
let lastActiveIndex = -1;
let lastClasses = null;
let lastColors = null;
let cursorShown = false;
let lastCursorTop = -1;
let activeHesitationKeys = new Set();
let activeSearchHighlightStarts = new Map();
const ANIM_DURATION_MS = 240;
let revealUntil = [];
let nudgeUntil = [];
const nowMs = () => (typeof performance !== 'undefined' && performance && typeof performance.now === 'function' ? performance.now() : Date.now());
const hasClass = (cls, name) => Boolean(cls && cls.split(' ').indexOf(name) !== -1);
const toneOf = (cls) => {
  if (!cls) return null;
  const parts = cls.split(' ');
  for (let k = 0; k < TONES.length; k++) {
    if (parts.indexOf(TONES[k]) !== -1) return TONES[k];
  }
  return null;
};
const isMarkerWord = (idx) => Boolean(words[idx] && (words[idx].hasAttribute?.('data-marker') || words[idx].dataset?.marker !== undefined));
const mergedBoxAt = (index, matcher) => {
  const base = wordBoxes[index];
  if (!base) return null;
  const rowTop = base[1];
  let minLeft = base[0];
  let maxRight = base[0] + base[2];
  let expanded = false;
  let i = index - 1;
  while (i >= 0 && wordBoxes[i] && Math.abs(wordBoxes[i][1] - rowTop) < 0.5) {
    if (lastClasses && matcher(lastClasses[i])) {
      minLeft = Math.min(minLeft, wordBoxes[i][0]);
      maxRight = Math.max(maxRight, wordBoxes[i][0] + wordBoxes[i][2]);
      expanded = true;
      i--;
    } else if (isMarkerWord(i)) {
      let k = i - 1;
      while (k >= 0 && wordBoxes[k] && Math.abs(wordBoxes[k][1] - rowTop) < 0.5 && isMarkerWord(k)) k--;
      if (k >= 0 && wordBoxes[k] && Math.abs(wordBoxes[k][1] - rowTop) < 0.5 && lastClasses && matcher(lastClasses[k])) {
        minLeft = Math.min(minLeft, wordBoxes[k][0]);
        maxRight = Math.max(maxRight, wordBoxes[k][0] + wordBoxes[k][2]);
        expanded = true;
        i = k - 1;
      } else break;
    } else break;
  }
  i = index + 1;
  while (i < words.length && wordBoxes[i] && Math.abs(wordBoxes[i][1] - rowTop) < 0.5) {
    if (lastClasses && matcher(lastClasses[i])) {
      minLeft = Math.min(minLeft, wordBoxes[i][0]);
      maxRight = Math.max(maxRight, wordBoxes[i][0] + wordBoxes[i][2]);
      expanded = true;
      i++;
    } else if (isMarkerWord(i)) {
      let k = i + 1;
      while (k < words.length && wordBoxes[k] && Math.abs(wordBoxes[k][1] - rowTop) < 0.5 && isMarkerWord(k)) k++;
      if (k < words.length && wordBoxes[k] && Math.abs(wordBoxes[k][1] - rowTop) < 0.5 && lastClasses && matcher(lastClasses[k])) {
        minLeft = Math.min(minLeft, wordBoxes[k][0]);
        maxRight = Math.max(maxRight, wordBoxes[k][0] + wordBoxes[k][2]);
        expanded = true;
        i = k + 1;
      } else break;
    } else break;
  }
  return expanded ? [minLeft, rowTop, maxRight - minLeft] : base;
};
const moveCursor = (index, colors) => {
  if (!hasCursor) return;
  if (index < 0 || !wordBoxes[index]) {
    cursorShown = false;
    lastCursorTop = -1;
    cursor.style.opacity = '0';
    return;
  }
  const activeCls = lastClasses ? lastClasses[index] : '';
  const isQariWord = hasClass(activeCls, 'qari-word');
  if (colors) {
    cursor.style.background = isQariWord ? (colors.qariCursor || colors.locked) : (colors.locked || '');
  }
  const matchName = isQariWord ? 'qari-word' : 'locked';
  const box = (lastClasses ? mergedBoxAt(index, (cls) => hasClass(cls, matchName)) : null) || wordBoxes[index];
  const left = box[0] + 'px';
  const top = (box[1] + cursorTopOffset) + 'px';
  const width = box[2] + 'px';
  const changedRow = !cursorShown || Math.abs(lastCursorTop - box[1]) > 1;
  if (changedRow) {
    cursor.className = '';
    cursor.style.left = left;
    cursor.style.top = top;
    cursor.style.width = width;
    void cursor.offsetWidth;
    cursor.className = 'animate';
    cursor.style.opacity = '1';
    cursorShown = true;
  } else {
    cursor.className = 'animate';
    cursor.style.left = left;
    cursor.style.top = top;
    cursor.style.width = width;
    cursor.style.opacity = '1';
  }
  lastCursorTop = box[1];
};
const paintHighlights = (classes, activeIndex) => {
  if (!hasHighlights || !classes || !wordBoxes.length) return;
  highlights.textContent = '';
  const activeBoxRow = activeIndex >= 0 && wordBoxes[activeIndex] ? wordBoxes[activeIndex][1] : null;
  const now = nowMs();
  const nextHesitationKeys = new Set();
  const nextSearchHighlightStarts = new Map();
  const emitRun = (clsName, matchFn, skipRow) => {
    let i = 0;
    while (i < words.length) {
      if (!matchFn(classes[i]) || !wordBoxes[i]) { i++; continue; }
      const box = wordBoxes[i];
      const rowTop = box[1];
      let minLeft = box[0];
      let maxRight = box[0] + box[2];
      let j = i + 1;
      while (j < words.length && wordBoxes[j] && Math.abs(wordBoxes[j][1] - rowTop) < 0.5) {
        if (matchFn(classes[j])) {
          const b = wordBoxes[j];
          minLeft = Math.min(minLeft, b[0]);
          maxRight = Math.max(maxRight, b[0] + b[2]);
          i = j;
          j++;
        } else if (isMarkerWord(j)) {
          let k = j + 1;
          while (k < words.length && wordBoxes[k] && Math.abs(wordBoxes[k][1] - rowTop) < 0.5 && isMarkerWord(k)) k++;
          if (k < words.length && wordBoxes[k] && Math.abs(wordBoxes[k][1] - rowTop) < 0.5 && matchFn(classes[k])) {
            const b = wordBoxes[k];
            minLeft = Math.min(minLeft, b[0]);
            maxRight = Math.max(maxRight, b[0] + b[2]);
            i = k;
            j = k + 1;
          } else break;
        } else break;
      }
      if (skipRow === null || Math.abs(rowTop - skipRow) >= 0.5) {
        const el = document.createElement('div');
        let finalCls = 'hl ' + clsName;
        if (clsName === 'hesitation') {
          const spanKey = rowTop + ':' + minLeft + ':' + maxRight;
          nextHesitationKeys.add(spanKey);
          if (!activeHesitationKeys.has(spanKey)) {
            finalCls += ' hl-enter';
          }
        }
        el.className = finalCls;
        Object.assign(el.style, {
          left: minLeft + 'px',
          top: (rowTop + cursorTopOffset) + 'px',
          width: (maxRight - minLeft) + 'px',
          height: cursorHeight + 'px',
        });
        if (clsName === 'search-highlight') {
          const spanKey = rowTop + ':' + minLeft + ':' + maxRight;
          const startedAt = activeSearchHighlightStarts.has(spanKey)
            ? activeSearchHighlightStarts.get(spanKey)
            : now;
          nextSearchHighlightStarts.set(spanKey, startedAt);
          el.style.animationDelay = -Math.max(0, now - startedAt) + 'ms';
        }
        highlights.appendChild(el);
      }
      i++;
    }
  };
  emitRun('ayah-selected', (cls) => hasClass(cls, 'ayah-selected'), null);
  emitRun('search-highlight', (cls) => hasClass(cls, 'search-highlight'), null);
  emitRun('qari', (cls) => hasClass(cls, 'qari'), null);
  for (let t = 0; t < TONES.length; t++) {
    const tone = TONES[t];
    emitRun(tone, (cls) => toneOf(cls) === tone, null);
  }
  emitRun('locked', (cls) => hasClass(cls, 'locked'), activeBoxRow);
  activeHesitationKeys = nextHesitationKeys;
  activeSearchHighlightStarts = nextSearchHighlightStarts;
};
window.layoutMushaf = (fontSize, rowHeight, positions) => {
  const pixelsPerUnit = window.devicePixelRatio || 1;
  wordBoxes = positions;
  cursorTopOffset = Math.round(rowHeight * 0.12);
  cursorHeight = Math.round(rowHeight * 0.76);
  container.style.setProperty('--font-size', fontSize + 'px');
  container.style.setProperty('--row-height', rowHeight + 'px');
  container.style.setProperty('--recall-line-height', 1 / pixelsPerUnit + 'px');
  if (hasCursor) cursor.style.height = cursorHeight + 'px';
  for (let i = 0; i < words.length; i++) {
    const [left, top, width] = positions[i];
    const style = words[i].style;
    Object.assign(style, {left: left + 'px', top: top + 'px', width: width + 'px'});
    // Align each line to a physical pixel so fractional row positions don't blur it.
    const recallLineY = Math.round((top + rowHeight * 0.74) * pixelsPerUnit) / pixelsPerUnit;
    style.setProperty('--recall-line-top', recallLineY - top + 'px');
  }
  if (lastClasses) {
    try { paintHighlights(lastClasses, lastActiveIndex); } catch (_) {}
  }
  if (lastActiveIndex >= 0) {
    try { moveCursor(lastActiveIndex, lastColors); } catch (_) {}
  }
};
window.paintMushaf = (palette, colors, classes, activeIndex = -1) => {
  const prevClasses = lastClasses;
  const now = nowMs();
  container.className = palette;
  for (const [key, value] of Object.entries(colors)) {
    container.style.setProperty('--' + key, value);
    if (hasHighlights) highlights.style.setProperty('--' + key, value);
  }
  for (let i = 0; i < words.length; i++) {
    let nextCls = classes[i];
    const prevCls = prevClasses ? prevClasses[i] : '';
    const newlyConfirmed = hasClass(nextCls, 'confirmed') && !hasClass(prevCls, 'confirmed');
    if (newlyConfirmed) {
      nudgeUntil[i] = now + ANIM_DURATION_MS;
    } else if (!hasClass(nextCls, 'confirmed')) {
      nudgeUntil[i] = 0;
    }
    const newlyRevealed =
      !hasClass(nextCls, 'masked') &&
      Boolean(prevCls) &&
      hasClass(prevCls, 'masked');
    if (newlyRevealed) {
      revealUntil[i] = now + ANIM_DURATION_MS;
    } else if (hasClass(nextCls, 'masked')) {
      revealUntil[i] = 0;
    }
    if ((nudgeUntil[i] || 0) > now) nextCls += ' mistake-nudge';
    if ((revealUntil[i] || 0) > now) nextCls += ' word-reveal';
    if (words[i].className !== nextCls) words[i].className = nextCls;
  }
  lastActiveIndex = activeIndex;
  lastClasses = classes;
  lastColors = colors;
  try { paintHighlights(classes, activeIndex); } catch (_) {}
  try { moveCursor(activeIndex, colors); } catch (_) {}
  container.style.visibility = 'visible';
  if (!hasPainted) {
    hasPainted = true;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      window.ReactNativeWebView.postMessage('painted');
    }));
  }
};
${fontsLoadJs}
</script></body></html>`;
}
