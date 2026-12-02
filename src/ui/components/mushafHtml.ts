import type { ThemePalette } from '@/ui/theme';
import type { MushafWordToken } from '@/data/mushafRepository';
import type { measureMushaf } from './mushafGeometry';
import type { WordErrorTone } from './WordToken';

export interface WordAppearance {
  visible: boolean;
  active: boolean;
  error: WordErrorTone;
  bookmarked: boolean;
}

export function mushafAppearanceScript(theme: ThemePalette, states: readonly WordAppearance[]) {
  const colors = {
    ink: theme.textPrimary,
    mask: theme.textMuted,
    locked: theme.lockedHighlight,
    errorBg: theme.errorConfirmedSoft,
    resolvedBg: theme.errorResolvedSoft,
    hesitationBg: theme.hesitationSoft,
    mark: theme.manualMark,
  };
  let activeIndex = -1;
  const classes = states.map(({ visible, active, error, bookmarked }, idx) => {
    if (active) activeIndex = idx;
    return ['word', !visible && 'masked', active && 'locked', error, bookmarked && 'marked']
      .filter(Boolean).join(' ');
  });
  return `window.paintMushaf(${JSON.stringify(theme.id)}, ${JSON.stringify(colors)}, ${JSON.stringify(classes)}, ${activeIndex}); true;`;
}

export function mushafLayoutScript({ fontSize, rowHeight, words }: ReturnType<typeof measureMushaf>) {
  const positions = words.map(({ left, top, width }) => [left, top, width]);
  return `window.layoutMushaf(${fontSize}, ${rowHeight}, ${JSON.stringify(positions)}); true;`;
}

export function createMushafHtml(font: string, tokens: readonly MushafWordToken[]) {
  const wordHtml = tokens.map((token) => {
    // The V4 glyph stream is visual right-to-left, including attached stand-alone marks.
    const glyphs = Array.from(token.glyphs, (char) => `&#${char.codePointAt(0)};`).join('');
    const marker = token.isMarkerOnly ? ' data-marker' : '';
    return `<div class="word"${marker}><bdo dir="rtl">${glyphs}</bdo></div>`;
  }).join('');

  // The Sepia and Black overrides are the values used by the QUL V4 preview.
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';font-src data:;style-src 'unsafe-inline';script-src 'unsafe-inline'">
<style>
@font-face {font-family:Mushaf;src:url(data:font/woff2;base64,${font}) format('woff2');}
@font-palette-values --p3 {font-family:Mushaf;base-palette:3;}
@font-palette-values --sepia {
  font-family:Mushaf;base-palette:2;
  override-colors:0 #3d2914,1 #5c4033,2 #5c4033,3 #b84000,4 #c65d00,5 #8b6914,
    6 #1e7b1e,7 #2e4a8f,8 #0077a3,9 #c41e3a,10 #a32952,11 #2d6a4f,12 #fff7ea,
    13 #8b0000,14 #3d2914,15 #5c4033,16 #8b6508,17 #1a6b1a;
}
@font-palette-values --black {
  font-family:Mushaf;base-palette:5;
  override-colors:0 white,1 white,2 white,3 white,4 white,5 white,6 white,7 white,
    8 white,9 white,10 white,11 white,12 white,13 white,14 white,15 white,
    16 white,17 white,18 white;
}
@font-palette-values --black-marker {font-family:Mushaf;base-palette:5;override-colors:13 black;}
html,body {margin:0;width:100%;height:100%;overflow:hidden;background:transparent;-webkit-text-size-adjust:none}
#words {visibility:hidden}
#highlights {position:fixed;inset:0;pointer-events:none;z-index:-2}
.hl {position:fixed;border-radius:4px;transition:background-color 140ms ease}
.hl.confirmed {background:var(--errorBg)}
.hl.resolved {background:var(--resolvedBg)}
.hl.hesitation {background:var(--hesitationBg)}
.hl.locked {background:var(--locked)}
#cursor {
  position:fixed; left:0; top:0; width:0; height:0;
  border-radius:5px; opacity:0; pointer-events:none; z-index:-1;
}
#cursor.animate {
  transition:left 190ms cubic-bezier(0.22,1,0.36,1), top 190ms cubic-bezier(0.22,1,0.36,1), width 190ms cubic-bezier(0.22,1,0.36,1), opacity 130ms ease;
}
.word {
  position:absolute; height:var(--row-height); line-height:var(--row-height);
  font-family:Mushaf; font-size:var(--font-size); color:var(--ink);
  font-kerning:normal;
  text-align:right; direction:rtl; white-space:nowrap; isolation:isolate;
}
.p3 .word {font-palette:--p3}
.sepia .word {font-palette:--sepia}
.black .word {font-palette:--black}
.black [data-marker] {font-palette:--black-marker}
@media (prefers-reduced-motion: no-preference) {
  @keyframes ratilAmberPulse {0%,100% {opacity:0.55} 50% {opacity:1}}
  .hl.hesitation {animation:ratilAmberPulse 1.05s ease-in-out infinite}
}
.word.masked:not(.confirmed, .resolved, .hesitation)::before {
  content:"";position:absolute;inset:var(--recall-line-top) 0 auto; height:var(--recall-line-height);
  background:var(--mask); opacity:0.75; z-index:-1;
}
.word.masked bdo {visibility:hidden}
.word.marked:after {content:"";position:absolute;top:3px;right:2px;width:4px;height:4px;border-radius:50%;background:var(--mark)}
</style></head><body><div id="highlights"></div><div id="cursor"></div><div id="words">${wordHtml}</div>
<script>
const container = document.getElementById('words');
const cursor = document.getElementById('cursor');
const highlights = document.getElementById('highlights');
const hasCursor = Boolean(cursor && cursor !== container);
const hasHighlights = Boolean(highlights && highlights !== container && typeof document.createElement === 'function');
const words = container.children;
const TONES = ['confirmed', 'hesitation', 'resolved'];
let hasPainted = false;
let wordBoxes = [];
let cursorTopOffset = 0;
let cursorHeight = 0;
let lastActiveIndex = -1;
let lastClasses = null;
let lastColors = null;
let cursorShown = false;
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
  if (colors && colors.locked) cursor.style.background = colors.locked;
  if (index < 0 || !wordBoxes[index]) {
    cursorShown = false;
    cursor.style.opacity = '0';
    return;
  }
  const box = (lastClasses ? mergedBoxAt(index, (cls) => hasClass(cls, 'locked')) : null) || wordBoxes[index];
  const left = box[0] + 'px';
  const top = (box[1] + cursorTopOffset) + 'px';
  const width = box[2] + 'px';
  if (!cursorShown) {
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
};
const paintHighlights = (classes, activeIndex) => {
  if (!hasHighlights || !classes || !wordBoxes.length) return;
  highlights.textContent = '';
  const activeBoxRow = activeIndex >= 0 && wordBoxes[activeIndex] ? wordBoxes[activeIndex][1] : null;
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
        el.className = 'hl ' + clsName;
        Object.assign(el.style, {
          left: minLeft + 'px',
          top: (rowTop + cursorTopOffset) + 'px',
          width: (maxRight - minLeft) + 'px',
          height: cursorHeight + 'px',
        });
        highlights.appendChild(el);
      }
      i++;
    }
  };
  for (let t = 0; t < TONES.length; t++) {
    const tone = TONES[t];
    emitRun(tone, (cls) => toneOf(cls) === tone, null);
  }
  emitRun('locked', (cls) => hasClass(cls, 'locked'), activeBoxRow);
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
  container.className = palette;
  for (const [key, value] of Object.entries(colors)) {
    container.style.setProperty('--' + key, value);
    if (hasHighlights) highlights.style.setProperty('--' + key, value);
  }
  for (let i = 0; i < words.length; i++) {
    if (words[i].className !== classes[i]) words[i].className = classes[i];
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
document.fonts.load('24px Mushaf', '\\uFC41').then((fonts) => {
  window.ReactNativeWebView.postMessage(fonts[0]?.status === 'loaded' ? 'ready' : 'error');
}, () => window.ReactNativeWebView.postMessage('error'));
</script></body></html>`;
}
