import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { WordRef } from '@tilawa/core';
import {
  ayahCoordKey,
  getSurahMeta,
  matchesWordRef,
  type MushafLine,
  type MushafPageData,
  type MushafWordToken,
} from '@/data/mushafRepository';
import { BUNDLED_FONTS } from '@/data/QcfFontManager';
import {
  isWordVisibleInMask,
  type AutoRevealState,
} from '@/hifdh/autoRevealController';
import type { ThemePalette } from '@/ui/theme';
import { WordToken, type WordErrorTone } from './WordToken';

export interface MushafPageProps {
  pageData: MushafPageData;
  width: number;
  height: number;
  topInset: number;
  bottomInset: number;
  theme: ThemePalette;
  qcfFontFamily: string | null;
  blindMode: boolean;
  autoReveal: AutoRevealState;
  activeLockedWord: WordRef | null;
  micRevealedWordCount: number;
  wordErrors: Record<string, WordErrorTone>;
  bookmarkedWords: Record<string, true>;
  onTapCanvas: () => void;
  onPeekWord: (wordId: string) => void;
  onDoubleTapWord: (token: MushafWordToken) => void;
  onPressAyahMarker: (surah: number, ayah: number) => void;
}

export const MushafPage = React.memo(function MushafPage({
  pageData,
  width,
  height,
  topInset,
  bottomInset,
  theme,
  qcfFontFamily,
  blindMode,
  autoReveal,
  activeLockedWord,
  micRevealedWordCount,
  wordErrors,
  bookmarkedWords,
  onTapCanvas,
  onPeekWord,
  onDoubleTapWord,
  onPressAyahMarker,
}: MushafPageProps) {
  const isOpeningSpread = pageData.page <= 2;
  const horizontalPad = width >= 600 ? 48 : 18;
  const frameInnerWidth = width - horizontalPad * 2;
  const bodyVerticalBudget = Math.max(
    360,
    height - topInset - bottomInset - 54
  );

  // Scale script size proportionally so 15 Madani lines fill full-bleed height cleanly.
  const fontSize = useMemo(() => {
    const lineBudget = bodyVerticalBudget / (isOpeningSpread ? 11 : 15);
    const fromHeight = lineBudget * 0.56;
    const fromWidth = frameInnerWidth / (isOpeningSpread ? 15.2 : 17.2);
    return Math.max(16, Math.min(28, Math.floor(Math.min(fromHeight, fromWidth))));
  }, [bodyVerticalBudget, frameInnerWidth, isOpeningSpread]);

  const firstSurahMeta = getSurahMeta(pageData.surahs[0] ?? 1);

  const renderLine = (line: MushafLine) => {
    if (line.type === 'surah-header') {
      const surahMeta = getSurahMeta(line.surah);
      return (
        <View
          key={`h-${line.lineNumber}`}
          style={[
            styles.surahOrnamentBand,
            { borderColor: theme.border },
          ]}
        >
          <View style={[styles.hairlineRule, { backgroundColor: theme.border }]} />
          <View style={styles.surahTitleWrap}>
            <Text
              numberOfLines={1}
              style={[
                styles.surahTitleArabic,
                {
                  fontFamily: BUNDLED_FONTS.UthmanicHafs,
                  color: theme.textPrimary,
                  fontSize: Math.min(20, fontSize + 1),
                },
              ]}
            >
              {line.text}
            </Text>
            {surahMeta && (
              <Text
                numberOfLines={1}
                style={[styles.surahTitleSub, { color: theme.accent }]}
              >
                {surahMeta.nameSimple}
              </Text>
            )}
          </View>
          <View style={[styles.hairlineRule, { backgroundColor: theme.border }]} />
        </View>
      );
    }

    if (line.type === 'basmala') {
      return (
        <View key={`b-${line.lineNumber}`} style={styles.basmalaLine}>
          <Text
            allowFontScaling={false}
            style={[
              styles.basmalaText,
              {
                fontFamily: BUNDLED_FONTS.QPC2BSML,
                color: theme.textPrimary,
                fontSize: Math.min(26, fontSize + 3),
              },
            ]}
          >
            {line.qpcV2}
          </Text>
        </View>
      );
    }

    const isShortLine = line.tokens.length <= 3;

    return (
      <View
        key={`x-${line.lineNumber}`}
        style={[
          styles.textLine,
          {
            justifyContent:
              isOpeningSpread || isShortLine ? 'center' : 'space-between',
            gap: isOpeningSpread || isShortLine ? 10 : 2,
          },
        ]}
      >
        {line.tokens.map((token) => {
          const aKey = ayahCoordKey(token.surah, token.ayah);
          const visible = isWordVisibleInMask({
            pageWordIndex: token.pageWordIndex,
            wordId: token.id,
            ayahKey: aKey,
            blindMode,
            autoReveal,
            micRevealedWordCount,
          });
          const isActive =
            activeLockedWord !== null && matchesWordRef(token, activeLockedWord);

          let errorTone: WordErrorTone = wordErrors[token.id] ?? null;
          if (!errorTone && token.wordEnd !== undefined) {
            for (let w = token.word; w <= token.wordEnd; w++) {
              const t = wordErrors[`${token.surah}:${token.ayah}:${w}`];
              if (t) {
                errorTone = t;
                break;
              }
            }
          }

          return (
            <WordToken
              key={token.id}
              token={token}
              theme={theme}
              fontSize={fontSize}
              qcfFontFamily={qcfFontFamily}
              visible={visible}
              isActive={isActive}
              errorTone={errorTone}
              isBookmarked={Boolean(bookmarkedWords[token.id])}
              onPeekWord={onPeekWord}
              onDoubleTapWord={onDoubleTapWord}
              onPressAyahMarker={onPressAyahMarker}
            />
          );
        })}
      </View>
    );
  };

  return (
    <Pressable
      onPress={onTapCanvas}
      style={[
        styles.pageCanvas,
        {
          width,
          height,
          backgroundColor: theme.background,
          paddingTop: topInset + 4,
          paddingBottom: bottomInset + 10,
          paddingHorizontal: horizontalPad,
        },
      ]}
    >
      {/* Ayah-style minimal running header: Surah (left) and Part/Juz (right) */}
      <View style={styles.runningHeader}>
        <Text numberOfLines={1} style={[styles.runningHeaderText, { color: theme.accent }]}>
          {firstSurahMeta?.nameSimple ?? `Surah ${pageData.surahs[0] ?? 1}`}
        </Text>
        <Text style={[styles.runningHeaderText, { color: theme.accent }]}>
          Part {pageData.juz}
        </Text>
      </View>

      {/* Full-bleed manuscript lines */}
      <View
        style={[
          styles.linesColumn,
          isOpeningSpread ? styles.linesColumnCentered : styles.linesColumn15,
        ]}
      >
        {pageData.lines.map(renderLine)}
      </View>

      {/* Slim bottom-left badge matching Ayah layout: [ 304 | Hizb 31 ] */}
      <View style={styles.bottomBadgeRow}>
        <View
          style={[
            styles.pageHizbBadge,
            {
              backgroundColor: theme.surface,
              borderColor: theme.border,
            },
          ]}
        >
          <Text style={[styles.badgePageNum, { color: theme.accent }]}>
            {pageData.page}
          </Text>
          <View style={[styles.badgeDivider, { backgroundColor: theme.border }]} />
          <Text style={[styles.badgeHizbLabel, { color: theme.accent }]}>
            Hizb {pageData.hizb}
          </Text>
        </View>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  pageCanvas: {
    flex: 1,
    justifyContent: 'space-between',
  },
  runningHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 6,
  },
  runningHeaderText: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  linesColumn: {
    flex: 1,
  },
  linesColumn15: {
    justifyContent: 'space-between',
  },
  linesColumnCentered: {
    justifyContent: 'center',
    gap: 12,
  },
  surahOrnamentBand: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 3,
    minHeight: 30,
  },
  hairlineRule: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
  surahTitleWrap: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
  },
  surahTitleArabic: {
    fontWeight: '600',
    includeFontPadding: false,
  },
  surahTitleSub: {
    fontSize: 11,
    fontWeight: '600',
  },
  basmalaLine: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
  },
  basmalaText: {
    textAlign: 'center',
    includeFontPadding: false,
  },
  textLine: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    width: '100%',
  },
  bottomBadgeRow: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    alignItems: 'center',
    paddingTop: 8,
  },
  pageHizbBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 3,
    gap: 7,
  },
  badgePageNum: {
    fontSize: 11,
    fontWeight: '700',
  },
  badgeDivider: {
    width: 1,
    height: 11,
  },
  badgeHizbLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
});
