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
import { loadMushafPageFont } from '@/data/QcfFontManager';
import decorations from '@/data/mushafDecoration.json';
import { isWordVisibleInMask, type AutoRevealState } from '@/hifdh/autoRevealController';
import { FONT_FAMILIES, type ThemePalette } from '@/theme/tokens';
import { measureMushaf } from './mushafGeometry';
import { createMushafHtml, mushafAppearanceScript, mushafLayoutScript, type WordAppearance } from './mushafHtml';
import { WordToken, type WordErrorTone } from './WordToken';

export interface MushafPageProps {
  pageData: MushafPageData;
  isCurrent: boolean;
  width: number;
  height: number;
  theme: ThemePalette;
  burgundyAyahMarks?: boolean;
  blindMode: boolean;
  autoReveal: AutoRevealState;
  activeLockedWord: WordRef | null;
  activeListenWord?: WordRef | null;
  activeListenAyah?: { surah: number; ayah: number } | null;
  activeQariTurnAyahs?: ReadonlyArray<{ surah: number; ayah: number }> | null;
  activeQariTurnWord?: WordRef | null;
  alwaysVisibleAyahKeys?: Readonly<Record<string, true>>;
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

export const MushafPage = React.memo(function MushafPage({
  pageData,
  isCurrent,
  width,
  height,
  theme,
  burgundyAyahMarks = true,
  blindMode,
  autoReveal,
  activeLockedWord,
  activeListenWord = null,
  activeListenAyah = null,
  activeQariTurnAyahs = null,
  activeQariTurnWord = null,
  alwaysVisibleAyahKeys,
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
}: MushafPageProps) {
  const [font, setFont] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    let active = true;
    void loadMushafPageFont(pageData.page).then(
      (data) => { if (active) setFont(data); },
      () => { if (active) { setFailed(true); onPaint(false); } }
    );
    return () => { active = false; };
  }, [pageData.page, attempt, onPaint]);

  const geometry = useMemo(() => measureMushaf(pageData, width, height), [pageData, width, height]);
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
    const visible =
      token.isMarkerOnly ||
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
        error ??= tone ?? null;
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
    return {
      visible,
      active:
        (activeLockedWord !== null && matchesWordRef(token, activeLockedWord)) ||
        isListeningCursor,
      error,
      bookmarked: Boolean(bookmarkedWords[token.id]),
      qariTurn: inQariTurn,
      qariActive: isQariCursor,
    };
  }), [words, alwaysVisibleAyahKeys, wordErrors, blindMode, autoReveal, micRevealedWordCount, manuallyRevealedWords, activeBlockedWords, activeLockedWord, activeListenWord, activeListenAyah, activeQariTurnAyahs, activeQariTurnWord, bookmarkedWords]);

  const appearanceScript = useMemo(
    () => mushafAppearanceScript(theme, appearances, { burgundyAyahMarks }),
    [theme, appearances, burgundyAyahMarks]
  );

  return (
    <View collapsable={false} style={{ width, height, direction: 'ltr' }}>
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

      {rendered && !failed ? (
        <View
          collapsable={false}
          pointerEvents={isCurrent ? 'box-none' : 'none'}
          aria-hidden={!isCurrent}
          accessibilityElementsHidden={!isCurrent}
          importantForAccessibility={isCurrent ? 'auto' : 'no-hide-descendants'}
          style={StyleSheet.absoluteFill}
        >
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
                hasError={wordError === 'confirmed'}
                style={wordStyles[index]!}
                onPeekWord={onPeekWord}
                onTapErrorWord={onTapErrorWord}
                onDoubleTapWord={onDoubleTapWord}
                onPressAyahMarker={blindMode || autoReveal.active ? onPressAyahMarker : undefined}
              />
            );
          })}
        </View>
      ) : (
        <View style={styles.status}>
          {failed ? (
            <>
              <Text style={{ color: theme.textPrimary, fontFamily: FONT_FAMILIES.uiRegular }}>
                Couldn’t load page {pageData.page}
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
                  Retry
                </Text>
              </Pressable>
            </>
          ) : <ActivityIndicator accessibilityLabel="Loading Mushaf page" color={theme.accent} />}
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  webView: { flex: 1, backgroundColor: 'transparent' },
  decoration: { position: 'absolute', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  rule: { flex: 1, height: StyleSheet.hairlineWidth },
  status: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 10 },
  retry: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 },
});
