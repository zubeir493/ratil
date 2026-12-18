import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { WebView } from 'react-native-webview';
import { loadMushafPageFont } from '@/data/QcfFontManager';
import type { QpcPageWordToken } from '@/data/mushafRepository';
import type { ThemePalette } from '@/theme/tokens';

export interface QpcGlyphItem extends QpcPageWordToken {
  highlightBg?: string;
  highlightColor?: string;
}

export interface QpcGlyphTextProps {
  items: readonly QpcGlyphItem[];
  theme: ThemePalette;
  fontSize?: number;
  lineHeight?: number;
  align?: 'right' | 'center' | 'left';
  singleLine?: boolean;
  maxLines?: number;
  maxSingleLineWidth?: number;
  style?: StyleProp<ViewStyle>;
}

function encodeTokenGlyphs(glyphs: string, text?: string): string {
  const encoded = Array.from(glyphs, (char) => `&#${char.codePointAt(0)};`);
  if (text && text.trimStart().startsWith('۞') && encoded.length >= 2) {
    return `<span class="hizb-mark">${encoded[0]}</span>${encoded.slice(1).join('')}`;
  }
  return encoded.join('');
}

function buildPaletteOverrideCss(
  paletteName: string,
  fontFamily: string,
  basePalette: 3 | 5,
  inkHex: string,
  markerAccentHex: string,
  paperBgHex: string
): string {
  return `@font-palette-values ${paletteName}{font-family:${fontFamily};base-palette:${basePalette};override-colors:0 ${inkHex},1 ${inkHex},2 ${inkHex},3 ${inkHex},4 ${inkHex},5 ${inkHex},6 ${inkHex},7 ${inkHex},8 ${inkHex},9 ${inkHex},10 ${markerAccentHex},11 ${markerAccentHex},12 ${paperBgHex},13 ${inkHex},14 #00000000,15 ${inkHex},16 ${inkHex},17 ${inkHex},18 ${inkHex};}`;
}

export const QpcGlyphText = React.memo(function QpcGlyphText({
  items,
  theme,
  fontSize = 22,
  lineHeight,
  align = 'right',
  singleLine = false,
  maxLines,
  maxSingleLineWidth = 170,
  style,
}: QpcGlyphTextProps) {
  const uniquePages = useMemo(() => {
    const set = new Set<number>();
    for (const item of items) {
      if (item.page >= 1) set.add(item.page);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [items]);

  const pageKey = uniquePages.join(',');
  const [fontsByPage, setFontsByPage] = useState<Record<number, string> | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const resolvedLineHeight = lineHeight ?? Math.ceil(fontSize * 1.72);

  useEffect(() => {
    let active = true;
    if (uniquePages.length === 0) {
      setFontsByPage(null);
      return;
    }
    void Promise.all(
      uniquePages.map(async (page) => [page, await loadMushafPageFont(page)] as const)
    ).then(
      (entries) => {
        if (!active) return;
        const map: Record<number, string> = {};
        for (const [p, b64] of entries) {
          map[p] = b64;
        }
        setFontsByPage(map);
      },
      () => {
        if (active) setFontsByPage(null);
      }
    );
    return () => {
      active = false;
    };
  }, [pageKey, uniquePages]);

  const singleLineWidthPx = useMemo(() => {
    if (!singleLine) return 0;
    const gapPx = fontSize * 0.2;
    const total = items.reduce(
      (sum, item) => sum + ((item.token.advance || 900) * fontSize) / 1000 + gapPx,
      fontSize * 0.35
    );
    return Math.min(maxSingleLineWidth, Math.max(fontSize * 1.4, Math.ceil(total)));
  }, [fontSize, items, maxSingleLineWidth, singleLine]);

  const estimatedMultiLineHeight = useMemo(() => {
    if (singleLine) return resolvedLineHeight;
    const widthToUse = Math.max(180, containerWidth || 280);
    const totalAdvanceWidth = items.reduce(
      (sum, item) => sum + ((item.token.advance || 900) * fontSize) / 1000 + fontSize * 0.22,
      fontSize * 0.4
    );
    const estLines = Math.max(1, Math.ceil(totalAdvanceWidth / Math.max(120, widthToUse - 4)));
    const clampedLines = maxLines ? Math.min(maxLines, estLines) : estLines;
    return Math.ceil(clampedLines * resolvedLineHeight + 4);
  }, [containerWidth, fontSize, items, maxLines, resolvedLineHeight, singleLine]);

  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null);
  const itemsSig = useMemo(
    () =>
      items
        .map((it) => `${it.page}:${it.token.id}:${it.highlightBg ?? ''}:${it.highlightColor ?? ''}`)
        .join('|'),
    [items]
  );

  useEffect(() => {
    setMeasuredHeight(null);
  }, [itemsSig, fontSize, containerWidth]);

  const html = useMemo(() => {
    if (!fontsByPage || items.length === 0) return null;
    const isDark = theme.id === 'night' || theme.id === 'black';
    const basePalette: 3 | 5 = isDark ? 5 : 3;
    const defaultInk = theme.tokens.mushafInk;
    const defaultAccent = theme.tokens.brandPrimary;
    const paperBg = theme.tokens.mushafPaper;

    const fontFacesCss: string[] = [];
    const paletteCss: string[] = [];
    for (const p of uniquePages) {
      const b64 = fontsByPage[p];
      if (!b64) return null;
      const family = `QpcP${p}`;
      fontFacesCss.push(
        `@font-face{font-family:${family};src:url(data:font/woff2;base64,${b64}) format('woff2');}`
      );
      paletteCss.push(
        buildPaletteOverrideCss(`--base-${p}`, family, basePalette, defaultInk, defaultAccent, paperBg)
      );
    }

    const customPalettes: string[] = [];
    const gapPx = Math.max(2, Math.round(fontSize * 0.2));
    const spans = items
      .map((item, idx) => {
        const glyphs = encodeTokenGlyphs(item.token.glyphs, item.token.text);
        let paletteRef = `--base-${item.page}`;
        if (item.highlightColor) {
          paletteRef = `--hl-${idx}`;
          customPalettes.push(
            buildPaletteOverrideCss(
              paletteRef,
              `QpcP${item.page}`,
              basePalette,
              item.highlightColor,
              item.highlightColor,
              paperBg
            )
          );
        }
        const bgStyle = item.highlightBg
          ? `background:${item.highlightBg};border-radius:6px;padding:0 4px;`
          : '';
        return `<span class="w" style="font-family:QpcP${item.page};font-palette:${paletteRef};${bgStyle}"><bdo dir="rtl">${glyphs}</bdo></span>`;
      })
      .join('');

    const containerStyle = singleLine
      ? `display:flex;align-items:center;justify-content:${align === 'center' ? 'center' : align === 'left' ? 'flex-end' : 'flex-start'};direction:rtl;white-space:nowrap;overflow:hidden;height:${resolvedLineHeight}px;`
      : `direction:rtl;text-align:${align};word-wrap:break-word;${maxLines ? `max-height:${maxLines * resolvedLineHeight}px;overflow:hidden;` : ''}`;

    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><meta http-equiv="Content-Security-Policy" content="default-src 'none';font-src data:;style-src 'unsafe-inline';script-src 'unsafe-inline'"><style>${fontFacesCss.join('')}${paletteCss.join('')}${customPalettes.join('')}html,body{margin:0;padding:0;background:transparent;-webkit-text-size-adjust:none;overflow:hidden}#q{${containerStyle}}.w{display:inline-block;font-size:${fontSize}px;line-height:${resolvedLineHeight}px;white-space:nowrap;margin-inline-end:${gapPx}px}.w:last-child{margin-inline-end:0}.w bdo{display:inline-block}.hizb-mark{display:inline-block;margin-left:0.22em}</style></head><body><div id="q">${spans}</div><script>(function(){function s(){var e=document.getElementById('q');if(!e||!window.ReactNativeWebView)return;var h=Math.ceil(e.getBoundingClientRect().height);if(h>0)window.ReactNativeWebView.postMessage(String(h));}if(document.fonts&&document.fonts.ready){document.fonts.ready.then(function(){requestAnimationFrame(s);});}else{setTimeout(s,40);}})();</script></body></html>`;
  }, [align, fontSize, fontsByPage, items, maxLines, resolvedLineHeight, singleLine, theme.id, theme.tokens.brandPrimary, theme.tokens.mushafInk, theme.tokens.mushafPaper, uniquePages]);

  const source = useMemo(() => (html ? { html } : null), [html]);
  const finalHeight = singleLine
    ? resolvedLineHeight
    : Math.max(resolvedLineHeight, measuredHeight ?? estimatedMultiLineHeight);

  if (items.length === 0) return null;

  return (
    <View
      onLayout={
        singleLine
          ? undefined
          : ({ nativeEvent }) => {
              const nextW = Math.round(nativeEvent.layout.width);
              if (nextW > 0 && Math.abs(nextW - containerWidth) > 2) {
                setContainerWidth(nextW);
              }
            }
      }
      style={[
        singleLine
          ? { width: singleLineWidthPx, height: finalHeight, overflow: 'hidden' }
          : { width: '100%', height: finalHeight, overflow: 'hidden' },
        style,
      ]}
    >
      {source ? (
        <View
          pointerEvents="none"
          collapsable={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={StyleSheet.absoluteFill}
        >
          <WebView
            key={`${pageKey}:${theme.id}`}
            source={source}
            originWhitelist={['about:blank']}
            scrollEnabled={false}
            bounces={false}
            overScrollMode="never"
            textZoom={100}
            style={styles.webView}
            containerStyle={styles.webView}
            onMessage={({ nativeEvent }) => {
              if (singleLine) return;
              const parsed = Number(nativeEvent.data);
              if (Number.isFinite(parsed) && parsed > 0) {
                const capped = maxLines ? Math.min(maxLines * resolvedLineHeight, parsed) : parsed;
                setMeasuredHeight((prev) => (prev === capped ? prev : capped));
              }
            }}
          />
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  webView: {
    flex: 1,
    backgroundColor: 'transparent',
  },
});
