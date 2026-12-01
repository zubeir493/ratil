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
  const classes = states.map(({ visible, active, error, bookmarked }) =>
    ['word', !visible && 'masked', active && 'locked', error, bookmarked && 'marked']
      .filter(Boolean).join(' ')
  );
  return `window.paintMushaf(${JSON.stringify(theme.id)}, ${JSON.stringify(colors)}, ${JSON.stringify(classes)}); true;`;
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
html,body {margin:0;overflow:hidden;background:transparent;-webkit-text-size-adjust:none}
#words {visibility:hidden}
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
.word::before {content:"";position:absolute;inset:12% 0;border-radius:4px;z-index:-1}
.word.locked::before {background:var(--locked)}
.word.confirmed::before {background:var(--errorBg)}
.word.resolved::before {background:var(--resolvedBg)}
.word.hesitation::before {background:var(--hesitationBg)}
.word.masked:not(.confirmed, .resolved, .hesitation)::before {
  inset:var(--recall-line-top) 0 auto; height:var(--recall-line-height); border-radius:0;
  background:var(--mask); opacity:0.75;
}
.word.masked bdo {visibility:hidden}
.word.marked:after {content:"";position:absolute;top:3px;right:2px;width:4px;height:4px;border-radius:50%;background:var(--mark)}
</style></head><body><div id="words">${wordHtml}</div>
<script>
const container = document.getElementById('words');
const words = container.children;
let hasPainted = false;
window.layoutMushaf = (fontSize, rowHeight, positions) => {
  const pixelsPerUnit = window.devicePixelRatio || 1;
  container.style.setProperty('--font-size', fontSize + 'px');
  container.style.setProperty('--row-height', rowHeight + 'px');
  container.style.setProperty('--recall-line-height', 1 / pixelsPerUnit + 'px');
  for (let i = 0; i < words.length; i++) {
    const [left, top, width] = positions[i];
    const style = words[i].style;
    Object.assign(style, {left: left + 'px', top: top + 'px', width: width + 'px'});
    // Align each line to a physical pixel so fractional row positions don't blur it.
    const recallLineY = Math.round((top + rowHeight * 0.74) * pixelsPerUnit) / pixelsPerUnit;
    style.setProperty('--recall-line-top', recallLineY - top + 'px');
  }
};
window.paintMushaf = (palette, colors, classes) => {
  container.className = palette;
  for (const [key, value] of Object.entries(colors)) container.style.setProperty('--' + key, value);
  for (let i = 0; i < words.length; i++) {
    if (words[i].className !== classes[i]) words[i].className = classes[i];
  }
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
