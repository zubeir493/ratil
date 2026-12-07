import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { WebView } from 'react-native-webview';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { AyahCommentaryKind } from '@/data/ayahContent';
import decorations from '@/data/mushafDecoration.json';
import { loadMushafPageFont } from '@/data/QcfFontManager';
import type { QpcPageWordToken } from '@/data/mushafRepository';
import { RATIL_LOGO_CONTOURS, RATIL_LOGO_VIEWBOX } from '@/data/ratilLogoPaths';
import { useI18n } from '@/i18n/useI18n';
import { FONT_FAMILIES, RADII, THEMES } from '@/theme/tokens';
import { QpcGlyphText } from './QpcGlyphText';

export type AyahShareCardTheme = 'ivory' | 'night';

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function decodeBase64ToBytes(rawBase64: string): Uint8Array {
  const clean = rawBase64.replace(/[^A-Za-z0-9+/=]/g, '');
  let pad = 0;
  if (clean.endsWith('==')) pad = 2;
  else if (clean.endsWith('=')) pad = 1;
  const outLen = Math.floor((clean.length * 3) / 4) - pad;
  const out = new Uint8Array(Math.max(0, outLen));
  let idx = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = BASE64_ALPHABET.indexOf(clean[i] ?? 'A');
    const b = BASE64_ALPHABET.indexOf(clean[i + 1] ?? 'A');
    const c = clean[i + 2] === '=' ? 0 : BASE64_ALPHABET.indexOf(clean[i + 2] ?? 'A');
    const d = clean[i + 3] === '=' ? 0 : BASE64_ALPHABET.indexOf(clean[i + 3] ?? 'A');
    const combined = (a << 18) | (b << 12) | (c << 6) | d;
    if (idx < outLen) out[idx++] = (combined >> 16) & 255;
    if (idx < outLen) out[idx++] = (combined >> 8) & 255;
    if (idx < outLen) out[idx++] = combined & 255;
  }
  return out;
}

function parseTitleViewBox(vb: string): { minX: number; minY: number; vbW: number; vbH: number } {
  const parts = vb.trim().split(/\s+/).map(Number);
  return {
    minX: Number.isFinite(parts[0]) ? parts[0]! : 0,
    minY: Number.isFinite(parts[1]) ? parts[1]! : 0,
    vbW: parts[2] && Number.isFinite(parts[2]) && parts[2]! > 0 ? parts[2]! : 1200,
    vbH: parts[3] && Number.isFinite(parts[3]) && parts[3]! > 0 ? parts[3]! : 740,
  };
}

interface AyahSharePreviewProps {
  surah: number;
  ayah: number;
  cardTheme: AyahShareCardTheme;
  qpcTokens: readonly QpcPageWordToken[];
  commentaryText?: string | null;
  commentaryKind?: AyahCommentaryKind | null;
  surahName: string;
}

export function AyahSharePreview({
  surah,
  ayah,
  cardTheme,
  qpcTokens,
  commentaryText,
  commentaryKind,
  surahName,
}: AyahSharePreviewProps) {
  const { language, t } = useI18n();
  const palette = THEMES[cardTheme];
  const tok = palette.tokens;
  const titleArt = decorations.titles[surah - 1];
  const artPath = titleArt?.[0];
  const artViewBox = titleArt?.[1];
  const parsedVb = artViewBox ? parseTitleViewBox(artViewBox) : null;
  const logoPaths = useMemo(() => RATIL_LOGO_CONTOURS.map((c) => c.d), []);
  const commentaryRtl = commentaryKind ? commentaryKind === 'tafsir' : language === 'ar';

  return (
    <View
      style={[
        styles.cardShell,
        {
          backgroundColor: tok.mushafPaper,
          borderColor: tok.hairline,
        },
      ]}
    >
      {/* Simple Mushaf Surah Banner matching the Mushaf reader header */}
      <View style={styles.bannerMushaf}>
        <View style={[styles.bannerRule, { backgroundColor: tok.hairline }]} />
        {artPath && artViewBox && parsedVb ? (
          <Svg
            width={Math.min(138, 26 * (parsedVb.vbW / parsedVb.vbH))}
            height={26}
            viewBox={artViewBox}
            preserveAspectRatio="xMidYMid meet"
          >
            <Path d={artPath} fill={tok.brandPrimary} />
          </Svg>
        ) : (
          <Text style={[styles.fallbackTitleText, { color: tok.brandPrimary }]}>
            {surahName}
          </Text>
        )}
        <View style={[styles.bannerRule, { backgroundColor: tok.hairline }]} />
      </View>

      {/* Authentic QUL Verse Calligraphy */}
      <View style={styles.verseBody}>
        {qpcTokens.length > 0 ? (
          <QpcGlyphText
            items={qpcTokens}
            theme={palette}
            fontSize={20}
            lineHeight={36}
            maxLines={6}
            align="center"
          />
        ) : null}
      </View>

      {/* Optional Translation / Tafseer Caption */}
      {commentaryText ? (
        <View style={styles.commentaryWrap}>
          <View style={[styles.commentaryRule, { backgroundColor: tok.hairline }]} />
          <Text
            numberOfLines={4}
            style={[
              styles.commentaryCaption,
              commentaryRtl
                ? { fontFamily: FONT_FAMILIES.arabicUiRegular, writingDirection: 'rtl' }
                : { fontFamily: FONT_FAMILIES.uiRegular, writingDirection: 'ltr' },
              { color: tok.textSecondary },
            ]}
          >
            {commentaryText}
          </Text>
          <Text style={[styles.refCaption, { color: tok.textMuted }]}>
            {surahName} · {surah}:{ayah}
          </Text>
        </View>
      ) : null}

      {/* Branded Ratil Badge Footer */}
      <View style={styles.brandFooter}>
        <View
          style={[
            styles.ratilAppBadge,
            { backgroundColor: tok.brandPrimary },
          ]}
        >
          <Svg width={20} height={16} viewBox={RATIL_LOGO_VIEWBOX}>
            {logoPaths.map((d, idx) => (
              <Path key={idx} d={d} fill={tok.onBrand} />
            ))}
          </Svg>
        </View>
        <Text style={[styles.sharedWithLabel, { color: tok.textMuted }]}>
          {t('ayahSheet.sharedWithRatil')}
        </Text>
      </View>
    </View>
  );
}

interface AyahSharePngExporterProps {
  requestKey: number;
  surah: number;
  ayah: number;
  surahName: string;
  cardTheme: AyahShareCardTheme;
  qpcTokens: readonly QpcPageWordToken[];
  commentaryText?: string | null;
  commentaryRtl: boolean;
  footerLabel: string;
  footerRtl?: boolean;
  dialogTitle: string;
  onDone: () => void;
  onError: () => void;
}

export function AyahSharePngExporter({
  requestKey,
  surah,
  ayah,
  surahName,
  cardTheme,
  qpcTokens,
  commentaryText,
  commentaryRtl,
  footerLabel,
  footerRtl = false,
  dialogTitle,
  onDone,
  onError,
}: AyahSharePngExporterProps) {
  const [fontsByPage, setFontsByPage] = useState<Record<number, string> | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settledRef = useRef(false);

  const clearSafetyTimer = () => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  };

  useEffect(() => {
    settledRef.current = false;
    clearSafetyTimer();
    timeoutRef.current = setTimeout(() => {
      if (settledRef.current) return;
      settledRef.current = true;
      onError();
    }, 8000);
    return () => {
      clearSafetyTimer();
    };
  }, [onError, requestKey]);

  const uniquePages = useMemo(() => {
    const set = new Set<number>();
    for (const item of qpcTokens) {
      if (item.page >= 1) set.add(item.page);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [qpcTokens]);

  useEffect(() => {
    let active = true;
    setFontsByPage(null);
    void Promise.all(
      uniquePages.map(async (p) => [p, await loadMushafPageFont(p)] as const)
    ).then(
      (entries) => {
        if (!active) return;
        const map: Record<number, string> = {};
        for (const [p, b64] of entries) map[p] = b64;
        setFontsByPage(map);
      },
      () => {
        if (active && !settledRef.current) {
          settledRef.current = true;
          clearSafetyTimer();
          onError();
        }
      }
    );
    return () => {
      active = false;
    };
  }, [onError, requestKey, uniquePages]);

  const html = useMemo(() => {
    if (!fontsByPage) return null;
    const palette = THEMES[cardTheme];
    const tok = palette.tokens;
    const isDark = cardTheme === 'night';
    const basePalette: 3 | 5 = isDark ? 5 : 3;
    const titleArt = decorations.titles[surah - 1];
    const artPath = titleArt?.[0] ?? '';
    const artViewBox = titleArt?.[1] ?? '0 0 1200 740';
    const parsedVb = parseTitleViewBox(artViewBox);

    const fontFacesCss = uniquePages
      .map(
        (p) =>
          `@font-face{font-family:QpcP${p};src:url(data:font/woff2;base64,${fontsByPage[p]}) format('woff2');}@font-palette-values --share-p${p}{font-family:QpcP${p};base-palette:${basePalette};override-colors:0 ${tok.mushafInk},1 ${tok.mushafInk},2 ${tok.mushafInk},3 ${tok.mushafInk},4 ${tok.mushafInk},5 ${tok.mushafInk},6 ${tok.mushafInk},7 ${tok.mushafInk},8 ${tok.mushafInk},9 ${tok.mushafInk},10 ${tok.brandPrimary},11 ${tok.brandPrimary},12 ${tok.mushafPaper},13 ${tok.brandPrimary},14 ${tok.mushafInk},15 ${tok.mushafInk},16 ${tok.mushafInk},17 ${tok.mushafInk},18 ${tok.mushafInk};}`
      )
      .join('');

    const payload = {
      width: 1200,
      bg: tok.mushafPaper,
      ink: tok.mushafInk,
      muted: tok.textMuted,
      secondary: tok.textSecondary,
      brandPrimary: tok.brandPrimary,
      onBrand: tok.onBrand,
      hairline: tok.hairline,
      artPath,
      vb: parsedVb,
      logoContours: RATIL_LOGO_CONTOURS.map((c) => c.d),
      tokens: qpcTokens.map((item) => ({
        page: item.page,
        // Reverse codepoint order to mirror HTML <bdo dir="rtl"> visual PUA rendering on Canvas
        visualGlyphs: Array.from(item.token.glyphs).reverse().join(''),
      })),
      commentary: commentaryText ?? '',
      commentaryRtl,
      refCaption: `${surahName} · ${surah}:${ayah}`,
      footerLabel,
      footerRtl,
      pages: uniquePages,
    };

    return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';font-src data:;style-src 'unsafe-inline';script-src 'unsafe-inline'"><style>${fontFacesCss}body{margin:0;background:transparent}</style></head><body><canvas id="c"></canvas><script>(async function(){try{const P=${JSON.stringify(payload)};const canvas=document.getElementById('c');const ctx=canvas.getContext('2d');if(!ctx.roundRect){ctx.roundRect=function(x,y,w,h,r){this.moveTo(x+r,y);this.arcTo(x+w,y,x+w,y+h,r);this.arcTo(x+w,y+h,x,y+h,r);this.arcTo(x,y+h,x,y,r);this.arcTo(x,y,x+w,y,r);this.closePath();return this;};}for(const p of P.pages){await document.fonts.load('58px QpcP'+p);}const W=P.width;const padX=92;const maxW=W-padX*2;const vFontSize=58;const vLineH=104;ctx.font=vFontSize+'px QpcP'+(P.pages[0]||1);ctx.direction='ltr';ctx.textAlign='left';const wordGap=14;const lines=[];let cur=[];let curW=0;for(const t of P.tokens){ctx.font=vFontSize+'px QpcP'+t.page;const w=ctx.measureText(t.visualGlyphs).width;if(cur.length>0&&curW+wordGap+w>maxW){lines.push({items:cur,w:curW});cur=[{...t,w}];curW=w;}else{cur.push({...t,w});curW+=(cur.length>1?wordGap:0)+w;}}if(cur.length>0)lines.push({items:cur,w:curW});const commLines=[];const cFontSize=28;const cLineH=44;if(P.commentary){ctx.font=cFontSize+'px -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif';const words=P.commentary.split(/\\s+/).filter(Boolean);let cl='';for(const cw of words){const cand=cl?cl+' '+cw:cw;if(ctx.measureText(cand).width>880){if(cl)commLines.push(cl);cl=cw;}else{cl=cand;}}if(cl)commLines.push(cl);if(commLines.length>8){commLines.length=8;commLines[7]=commLines[7].replace(/\\s+\\S*$/,'')+'…';}}const topY=74;const bannerH=72;const verseTopY=topY+bannerH+72;const verseTotalH=Math.max(110,lines.length*vLineH);const commGap=commLines.length>0?56:0;const commTotalH=commLines.length>0?(commLines.length*cLineH+54):0;const footerTop=verseTopY+verseTotalH+commGap+commTotalH+52;const H=Math.max(675,footerTop+148);canvas.width=W;canvas.height=H;ctx.fillStyle=P.bg;ctx.fillRect(0,0,W,H);const midY=topY+bannerH/2;let titleW=0;if(P.artPath){const scale=Math.min(410/P.vb.vbW,56/P.vb.vbH);const dw=P.vb.vbW*scale;const dh=P.vb.vbH*scale;titleW=dw;ctx.save();ctx.translate(W/2-dw/2-P.vb.minX*scale,midY-dh/2-P.vb.minY*scale);ctx.scale(scale,scale);ctx.fillStyle=P.brandPrimary;ctx.fill(new Path2D(P.artPath));ctx.restore();}const ruleGap=28;ctx.strokeStyle=P.hairline;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(padX,midY);ctx.lineTo(W/2-titleW/2-ruleGap,midY);ctx.moveTo(W/2+titleW/2+ruleGap,midY);ctx.lineTo(W-padX,midY);ctx.stroke();ctx.textBaseline='alphabetic';for(let li=0;li<lines.length;li++){const line=lines[li];const baseY=verseTopY+li*vLineH+68;let xCursor=W/2+line.w/2;for(let wi=0;wi<line.items.length;wi++){const item=line.items[wi];xCursor-=item.w;canvas.style.fontPalette='--share-p'+item.page;ctx.font=vFontSize+'px QpcP'+item.page;ctx.fillStyle=P.ink;ctx.fillText(item.visualGlyphs,xCursor,baseY);xCursor-=wordGap;}}if(commLines.length>0){const divY=verseTopY+verseTotalH+18;ctx.strokeStyle=P.hairline;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(W/2-90,divY);ctx.lineTo(W/2+90,divY);ctx.stroke();ctx.fillStyle=P.secondary;ctx.font=cFontSize+'px -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif';ctx.textAlign='center';ctx.direction=P.commentaryRtl?'rtl':'ltr';for(let ci=0;ci<commLines.length;ci++){ctx.fillText(commLines[ci],W/2,divY+44+ci*cLineH);}ctx.fillStyle=P.muted;ctx.font='600 22px -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif';ctx.direction='ltr';ctx.fillText(P.refCaption,W/2,divY+44+commLines.length*cLineH+16);}const badgeS=66;const badgeX=W/2-badgeS/2;const badgeY=footerTop;ctx.fillStyle=P.brandPrimary;ctx.beginPath();ctx.roundRect(badgeX,badgeY,badgeS,badgeS,16);ctx.fill();const lScale=Math.min(44/456,36/352);ctx.save();ctx.translate(W/2-(456*lScale)/2,badgeY+(badgeS-352*lScale)/2);ctx.scale(lScale,lScale);ctx.fillStyle=P.onBrand;for(const ld of P.logoContours){ctx.fill(new Path2D(ld));}ctx.restore();ctx.fillStyle=P.muted;ctx.textAlign='center';ctx.direction=P.footerRtl?'rtl':'ltr';ctx.font='600 20px -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif';ctx.fillText(P.footerLabel,W/2,badgeY+badgeS+34);const url=canvas.toDataURL('image/png');window.ReactNativeWebView.postMessage(JSON.stringify({type:'png',dataUrl:url}));}catch(e){window.ReactNativeWebView.postMessage(JSON.stringify({type:'error',msg:String(e)}));}})();</script></body></html>`;
  }, [ayah, cardTheme, commentaryRtl, commentaryText, fontsByPage, footerLabel, footerRtl, qpcTokens, surah, surahName, uniquePages]);

  if (!html) return null;

  return (
    <View style={styles.hiddenExporter} pointerEvents="none">
      <WebView
        key={`share-exp-${requestKey}`}
        source={{ html }}
        originWhitelist={['about:blank']}
        scrollEnabled={false}
        onError={() => {
          if (settledRef.current) return;
          settledRef.current = true;
          clearSafetyTimer();
          onError();
        }}
        onMessage={({ nativeEvent }) => {
          if (settledRef.current) return;
          settledRef.current = true;
          clearSafetyTimer();
          void (async () => {
            try {
              const parsed = JSON.parse(nativeEvent.data) as {
                type: 'png' | 'error';
                dataUrl?: string;
              };
              if (parsed.type !== 'png' || !parsed.dataUrl) {
                onError();
                return;
              }
              const prefix = 'data:image/png;base64,';
              const b64 = parsed.dataUrl.startsWith(prefix)
                ? parsed.dataUrl.slice(prefix.length)
                : parsed.dataUrl;
              const bytes = decodeBase64ToBytes(b64);
              const outFile = new File(Paths.cache, 'ratil-ayah-share.png');
              outFile.create({ intermediates: true, overwrite: true });
              outFile.write(bytes);
              await Sharing.shareAsync(outFile.uri, {
                mimeType: 'image/png',
                dialogTitle,
                UTI: 'public.png',
              });
              onDone();
            } catch {
              onError();
            }
          })();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  cardShell: {
    borderRadius: RADII.card,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 16,
    gap: 16,
  },
  bannerMushaf: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  bannerRule: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
  fallbackTitleText: {
    fontFamily: FONT_FAMILIES.arabicDisplayBold,
    fontSize: 16,
    lineHeight: 24,
  },
  verseBody: {
    paddingVertical: 4,
  },
  commentaryWrap: {
    alignItems: 'center',
    gap: 8,
  },
  commentaryRule: {
    width: 64,
    height: StyleSheet.hairlineWidth,
  },
  commentaryCaption: {
    fontSize: 12.5,
    lineHeight: 19,
    textAlign: 'center',
  },
  refCaption: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11,
    lineHeight: 15,
  },
  brandFooter: {
    alignItems: 'center',
    gap: 6,
    paddingTop: 2,
  },
  ratilAppBadge: {
    width: 34,
    height: 34,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sharedWithLabel: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 9.5,
    lineHeight: 13,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
  },
  hiddenExporter: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0.01,
    overflow: 'hidden',
  },
});
