import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { WebView } from 'react-native-webview';
import type { WordRef } from '@tilawa/core';
import {
  ayahCoordKey,
  getSurahMeta,
  matchesWordRef,
  type MushafPageData,
  type MushafWordToken,
} from '@/data/mushafRepository';
import { getCachedMushafPageFontSync, loadMushafPageFont } from '@/data/QcfFontManager';
import decorations from '@/data/mushafDecoration.json';
import { isWordVisibleInMask, type AutoRevealState } from '@/hifdh/autoRevealController';
import { useI18n } from '@/i18n/useI18n';
import { FONT_FAMILIES, getRatilTokens, type ThemePalette } from '@/theme/tokens';
import {
  MUSHAF_PAGE_FOOTER_HEIGHT,
  measureMushaf,
  measureMushafVerticalHeight,
} from './mushafGeometry';
import { createMushafHtml, mushafAppearanceScript, mushafLayoutScript, type WordAppearance } from './mushafHtml';
import { WordToken, type WordErrorTone } from './WordToken';

export interface AlwaysVisibleUpToRef {
  surah: number;
  ayah: number;
  includeAyah: boolean;
}

export interface MushafPageProps {
  pageData: MushafPageData;
  isCurrent: boolean;
  width: number;
  height: number;
  vertical?: boolean;
  showPageFooter?: boolean;
  fontScale?: number;
  theme: ThemePalette;
  burgundyAyahMarks?: boolean;
  blindMode: boolean;
  autoReveal: AutoRevealState;
  activeLockedWord: WordRef | null;
  activeListenWord?: WordRef | null;
  activeListenAyah?: { surah: number; ayah: number } | null;
  activeQariTurnAyahs?: ReadonlyArray<{ surah: number; ayah: number }> | null;
  activeQariTurnWord?: WordRef | null;
  selectedAyah?: { surah: number; ayah: number } | null;
  searchHighlightAyah?: { surah: number; ayah: number } | null;
  alwaysVisibleAyahKeys?: Readonly<Record<string, true>>;
  alwaysVisibleUpToRef?: AlwaysVisibleUpToRef | null;
  micRevealedWordCount: number;
  manuallyRevealedWords?: Readonly<Record<string, true>>;
  blockedWordIds?: Readonly<Record<string, true>>;
  wordErrors: Record<string, WordErrorTone>;
  bookmarkedWords: Record<string, true>;
  onPaint: (ready: boolean) => void;
  onPeekWord: (wordId: string) => void;
  onTapErrorWord?: (token: MushafWordToken) => void;
  onDoubleTapWord: (token: MushafWordToken) => void;
  onPressAyahMarker: (surah: number, ayah: number) => void;
  onLongPressAyah?: (surah: number, ayah: number) => void;
  onTapPage?: () => void;
}

interface GlyphCanvasProps {
  html: string;
  layout: string;
  appearance: string;
  onReady: () => void;
  onError: () => void;
}

function GlyphCanvas({ html, layout, appearance, onReady, onError }: GlyphCanvasProps) {
  const webView = useRef<WebView<Record<never, never>>>(null);
  const ready = useRef(false);
  const lastLayout = useRef('');
  const lastAppearance = useRef('');
  const source = useMemo(() => ({ html }), [html]);

  useEffect(() => {
    if (!ready.current || appearance === lastAppearance.current) return;
    lastAppearance.current = appearance;
    webView.current?.injectJavaScript(appearance);
  }, [appearance]);

  useEffect(() => {
    if (!ready.current || layout === lastLayout.current) return;
    lastLayout.current = layout;
    webView.current?.injectJavaScript(layout);
  }, [layout]);

  return (
    <View
      pointerEvents="none"
      collapsable={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      <WebView<Record<never, never>>
        ref={webView}
        source={source}
        originWhitelist={['about:blank']}
        style={styles.webView}
        containerStyle={styles.webView}
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        textZoom={100}
        onError={onError}
        onContentProcessDidTerminate={onError}
        onRenderProcessGone={onError}
        onMessage={({ nativeEvent }) => {
          if (nativeEvent.data === 'ready') {
            ready.current = true;
            lastLayout.current = layout;
            lastAppearance.current = appearance;
            webView.current?.injectJavaScript(layout + appearance);
          } else if (nativeEvent.data === 'painted') {
            onReady();
          } else if (nativeEvent.data === 'error') {
            onError();
          }
        }}
      />
    </View>
  );
}

export function resolveCachedMushafFontsSync(
  nativePage: number,
  fontPages: readonly number[]
): string | Readonly<Record<number, string>> | null {
  if (fontPages.length === 1 && fontPages[0] === nativePage) {
    return getCachedMushafPageFontSync(nativePage);
  }
  const map: Record<number, string> = {};
  for (const p of fontPages) {
    const cached = getCachedMushafPageFontSync(p);
    if (cached === null) return null;
    map[p] = cached;
  }
  return map;
}

export const MushafPage = React.memo(function MushafPage({
  pageData,
  isCurrent,
  width,
  height,
  vertical = false,
  showPageFooter = false,
  fontScale = 1,
  theme,
  burgundyAyahMarks = true,
  blindMode,
  autoReveal,
  activeLockedWord,
  activeListenWord = null,
  activeListenAyah = null,
  activeQariTurnAyahs = null,
  activeQariTurnWord = null,
  selectedAyah = null,
  searchHighlightAyah = null,
  alwaysVisibleAyahKeys,
  alwaysVisibleUpToRef = null,
  micRevealedWordCount,
  manuallyRevealedWords,
  blockedWordIds,
  wordErrors,
  bookmarkedWords,
  onPaint,
  onPeekWord,
  onTapErrorWord,
  onDoubleTapWord,
  onPressAyahMarker,
  onLongPressAyah,
  onTapPage,
}: MushafPageProps) {
  const { t, dirStyle, isRTL, formatSurahName } = useI18n();
  const tok = getRatilTokens(theme);
  const uniqueFontPages = useMemo(() => {
    const pages = new Set<number>();
    pages.add(pageData.page);
    for (const line of pageData.lines) {
      if (line.type !== 'text') continue;
      for (const tok of line.tokens) {
        if (tok.fontPage && tok.fontPage >= 1) {
          pages.add(tok.fontPage);
        }
      }
    }
    return Array.from(pages).sort((a, b) => a - b);
  }, [pageData]);

  const fontPagesKey = uniqueFontPages.join(',');
  const [font, setFont] = useState<string | Readonly<Record<number, string>> | null>(() =>
    resolveCachedMushafFontsSync(pageData.page, uniqueFontPages)
  );
  const loadedFontSignatureRef = useRef<string | null>(
    font !== null ? `${pageData.page}:${fontPagesKey}:0` : null
  );
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    const signature = `${pageData.page}:${fontPagesKey}:${attempt}`;
    if (loadedFontSignatureRef.current === signature) {
      return;
    }
    if (attempt === 0) {
      const syncFonts = resolveCachedMushafFontsSync(pageData.page, uniqueFontPages);
      if (syncFonts !== null) {
        loadedFontSignatureRef.current = signature;
        setFont(syncFonts);
        return;
      }
    }

    let active = true;
    const isSingleNativePage =
      uniqueFontPages.length === 1 && uniqueFontPages[0] === pageData.page;
    if (isSingleNativePage) {
      void loadMushafPageFont(pageData.page).then(
        (data) => {
          if (!active) return;
          loadedFontSignatureRef.current = signature;
          setFont(data);
        },
        () => {
          if (active) {
            setFailed(true);
            onPaint(false);
          }
        }
      );
    } else {
      void Promise.all(
        uniqueFontPages.map(async (p) => [p, await loadMushafPageFont(p)] as const)
      ).then(
        (entries) => {
          if (!active) return;
          const map: Record<number, string> = {};
          for (const [p, b64] of entries) {
            map[p] = b64;
          }
          loadedFontSignatureRef.current = signature;
          setFont(map);
        },
        () => {
          if (active) {
            setFailed(true);
            onPaint(false);
          }
        }
      );
    }
    return () => {
      active = false;
    };
  }, [pageData.page, fontPagesKey, uniqueFontPages, attempt, onPaint]);

  const pageHeight = useMemo(
    () => (vertical ? measureMushafVerticalHeight(pageData, width, showPageFooter, fontScale) : height),
    [vertical, pageData, width, showPageFooter, fontScale, height]
  );
  const geometry = useMemo(
    () => measureMushaf(pageData, width, pageHeight, vertical, fontScale),
    [pageData, width, pageHeight, vertical, fontScale]
  );
  const { left, top, lineWidth, rowHeight, words } = geometry;
  const wordStyles = useMemo(
    () =>
      words.map(({ left: wordLeft, top: wordTop, width: wordWidth }) => ({
        position: 'absolute' as const,
        left: wordLeft,
        top: wordTop,
        width: wordWidth,
        height: rowHeight,
      })),
    [words, rowHeight]
  );
  const html = useMemo(() => font ? createMushafHtml(font, pageData.lines.flatMap(
    (line) => line.type === 'text' ? line.tokens : []
  )) : null, [font, pageData]);
  const layout = useMemo(() => mushafLayoutScript(geometry), [geometry]);

  const activeBlockedWords = useMemo(() => {
    if (!isCurrent || !blockedWordIds) return null;
    let hit: Record<string, true> | null = null;
    for (const { token } of words) {
      if (blockedWordIds[token.id]) {
        hit ??= {};
        hit[token.id] = true;
      }
    }
    return hit;
  }, [blockedWordIds, isCurrent, words]);

  const appearances: WordAppearance[] = useMemo(() => words.map(({ token }) => {
    const ayahKey = ayahCoordKey(token.surah, token.ayah);
    const visibleBeforeTarget = alwaysVisibleUpToRef
      ? token.surah < alwaysVisibleUpToRef.surah ||
        (token.surah === alwaysVisibleUpToRef.surah &&
          (alwaysVisibleUpToRef.includeAyah
            ? token.ayah <= alwaysVisibleUpToRef.ayah
            : token.ayah < alwaysVisibleUpToRef.ayah))
      : false;
    const visible =
      token.isMarkerOnly ||
      visibleBeforeTarget ||
      Boolean(alwaysVisibleAyahKeys?.[ayahKey]) ||
      isWordVisibleInMask({
        pageWordIndex: token.pageWordIndex,
        wordId: token.id,
        ayahKey,
        blindMode,
        autoReveal,
        micRevealedWordCount,
        manuallyRevealedIds: manuallyRevealedWords,
      });
    const isBlockedSpot = Boolean(activeBlockedWords?.[token.id]);
    let error = visible || isBlockedSpot ? (wordErrors[token.id] ?? null) : null;
    if ((visible || isBlockedSpot) && error !== 'confirmed' && token.wordEnd !== undefined) {
      for (let word = token.word + 1; word <= token.wordEnd; word++) {
        const tone = wordErrors[`${token.surah}:${token.ayah}:${word}`];
        if (tone === 'confirmed') {
          error = tone;
          break;
        }
        if (tone === 'pronunciation') {
          error = tone;
        } else {
          error ??= tone ?? null;
        }
      }
    }
    const isListeningCursor =
      (activeListenWord !== null && matchesWordRef(token, activeListenWord)) ||
      (activeListenWord === null &&
        activeListenAyah !== null &&
        token.surah === activeListenAyah.surah &&
        token.ayah === activeListenAyah.ayah);
    const inQariTurn =
      activeQariTurnAyahs !== null &&
      activeQariTurnAyahs.some((a) => a.surah === token.surah && a.ayah === token.ayah);
    const isQariCursor =
      activeQariTurnWord !== null && matchesWordRef(token, activeQariTurnWord);
    const isAyahSelected =
      selectedAyah !== null &&
      token.surah === selectedAyah.surah &&
      token.ayah === selectedAyah.ayah;
    const isSearchHighlighted =
      searchHighlightAyah !== null &&
      token.surah === searchHighlightAyah.surah &&
      token.ayah === searchHighlightAyah.ayah;
    return {
      visible,
      active:
        (activeLockedWord !== null && matchesWordRef(token, activeLockedWord)) ||
        isListeningCursor,
      error,
      bookmarked: Boolean(bookmarkedWords[token.id]),
      qariTurn: inQariTurn,
      qariActive: isQariCursor,
      ayahSelected: isAyahSelected,
      searchHighlighted: isSearchHighlighted,
    };
  }), [words, alwaysVisibleUpToRef, alwaysVisibleAyahKeys, wordErrors, blindMode, autoReveal, micRevealedWordCount, manuallyRevealedWords, activeBlockedWords, activeLockedWord, activeListenWord, activeListenAyah, activeQariTurnAyahs, activeQariTurnWord, selectedAyah, searchHighlightAyah, bookmarkedWords]);

  const appearanceScript = useMemo(
    () => mushafAppearanceScript(theme, appearances, { burgundyAyahMarks }),
    [theme, appearances, burgundyAyahMarks]
  );

  return (
    <View
      collapsable={false}
      style={[
        { width, height: pageHeight, direction: 'ltr', backgroundColor: theme.background },
        vertical && showPageFooter
          ? { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border }
          : null,
      ]}
    >
      {html && !failed && (
        <GlyphCanvas
          key={attempt}
          html={html}
          layout={layout}
          appearance={appearanceScript}
          onReady={() => {
            setRendered(true);
            onPaint(true);
          }}
          onError={() => {
            setFailed(true);
            onPaint(false);
          }}
        />
      )}

      {!vertical ? (
        <>
          <View
            pointerEvents="none"
            style={[
              styles.printHeader,
              dirStyle,
              { left, width: lineWidth },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.printMetaText,
                { color: tok.textMuted, textAlign: isRTL ? 'right' : 'left' },
              ]}
            >
              {pageData.surahs.length > 1
                ? `${formatSurahName(pageData.surahs[0]!)} – ${formatSurahName(pageData.surahs[pageData.surahs.length - 1]!)}`
                : formatSurahName(pageData.surahs[0] ?? 1)}
            </Text>
            <Text
              numberOfLines={1}
              style={[
                styles.printMetaText,
                { color: tok.textMuted, textAlign: isRTL ? 'left' : 'right' },
              ]}
            >
              {`${t('common.juzNum', { juz: pageData.juz })} · ${t('common.hizbNum', { hizb: pageData.hizb })}`}
            </Text>
          </View>

          <View
            pointerEvents="none"
            style={[
              styles.printFooter,
              { left, width: lineWidth },
            ]}
          >
            <View style={styles.printPageBadge}>
              <View style={[styles.printPageRule, { backgroundColor: tok.hairline }]} />
              <Text style={[styles.printPageText, { color: tok.textMuted }]}>
                {pageData.page}
              </Text>
              <View style={[styles.printPageRule, { backgroundColor: tok.hairline }]} />
            </View>
          </View>
        </>
      ) : null}

      {rendered && !failed ? (
        <View
          collapsable={false}
          pointerEvents={vertical || isCurrent ? 'box-none' : 'none'}
          aria-hidden={!vertical && !isCurrent}
          accessibilityElementsHidden={!vertical && !isCurrent}
          importantForAccessibility={vertical || isCurrent ? 'auto' : 'no-hide-descendants'}
          style={StyleSheet.absoluteFill}
        >
          {!vertical && onTapPage ? (
            <Pressable
              accessibilityElementsHidden
              importantForAccessibility="no"
              onPress={onTapPage}
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          {pageData.lines.map((line, row) => {
            if (line.type === 'text') return null;
            const isTitle = line.type === 'surah-header';
            const art = isTitle ? decorations.titles[line.surah - 1] : decorations.basmala;
            const path = art?.[0];
            const viewBox = art?.[1];
            if (!path || !viewBox) return null;
            return (
              <View
                key={line.lineNumber}
                pointerEvents="none"
                accessibilityRole={isTitle ? 'header' : undefined}
                accessibilityLabel={isTitle ? getSurahMeta(line.surah)?.nameSimple : 'Bismillah'}
                style={[
                  styles.decoration,
                  { left, top: top + row * rowHeight, width: lineWidth, height: rowHeight },
                ]}
              >
                {isTitle && <View style={[styles.rule, { backgroundColor: theme.border }]} />}
                <Svg width={lineWidth * (isTitle ? 0.41 : 0.39)} height={rowHeight * 0.68} viewBox={viewBox}>
                  <Path d={path} fill={isTitle ? theme.accent : theme.textPrimary} />
                </Svg>
                {isTitle && <View style={[styles.rule, { backgroundColor: theme.border }]} />}
              </View>
            );
          })}
          {words.map(({ token }, index) => {
            const wordError = appearances[index]!.error;
            return (
              <WordToken
                key={token.id}
                token={token}
                visible={appearances[index]!.visible}
                hasError={wordError === 'confirmed' || wordError === 'pronunciation'}
                style={wordStyles[index]!}
                onPeekWord={onPeekWord}
                onTapErrorWord={onTapErrorWord}
                onDoubleTapWord={onDoubleTapWord}
                onPressAyahMarker={blindMode || autoReveal.active ? onPressAyahMarker : undefined}
                onLongPressAyah={onLongPressAyah}
                onTapBlank={!vertical ? onTapPage : undefined}
              />
            );
          })}
        </View>
      ) : (
        <View style={styles.status}>
          {failed ? (
            <>
              <Text style={{ color: theme.textPrimary, fontFamily: FONT_FAMILIES.uiRegular }}>
                {t('common.couldNotLoadPage', { page: pageData.page })}
              </Text>
              <Pressable
                accessibilityRole="button"
                style={[styles.retry, { backgroundColor: theme.accentSoft }]}
                onPress={() => {
                  setRendered(false);
                  setFailed(false);
                  setFont(null);
                  setAttempt((value) => value + 1);
                }}
              >
                <Text style={{ color: theme.accentText, fontFamily: FONT_FAMILIES.uiSemiBold }}>
                  {t('common.retry')}
                </Text>
              </Pressable>
            </>
          ) : <ActivityIndicator accessibilityLabel={t('common.loadingPage')} color={theme.accent} />}
        </View>
      )}
      {vertical && showPageFooter ? (
        <View pointerEvents="none" style={styles.pageFooter}>
          <Text style={[styles.pageFooterText, { color: theme.textMuted }]}>
            {pageData.page}
          </Text>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  webView: { flex: 1, backgroundColor: 'transparent' },
  decoration: { position: 'absolute', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  rule: { flex: 1, height: StyleSheet.hairlineWidth },
  status: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 10 },
  retry: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 },
  pageFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: MUSHAF_PAGE_FOOTER_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageFooterText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: FONT_FAMILIES.uiMedium,
    fontVariant: ['tabular-nums'],
  },
  printHeader: {
    position: 'absolute',
    top: 16,
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  printMetaText: {
    fontSize: 11.5,
    lineHeight: 15,
    fontFamily: FONT_FAMILIES.uiMedium,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  printFooter: {
    position: 'absolute',
    bottom: 18,
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  printPageBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  printPageRule: {
    width: 16,
    height: StyleSheet.hairlineWidth,
  },
  printPageText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: FONT_FAMILIES.uiMedium,
    fontVariant: ['tabular-nums'],
  },
});
