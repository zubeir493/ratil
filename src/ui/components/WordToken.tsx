import React, { useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { MushafWordToken } from '@/data/mushafRepository';
import { BUNDLED_FONTS } from '@/data/QcfFontManager';
import type { ThemePalette } from '@/ui/theme';

export type WordErrorTone = 'confirmed' | 'resolved' | 'hesitation' | null;

export interface WordTokenProps {
  token: MushafWordToken;
  theme: ThemePalette;
  fontSize: number;
  qcfFontFamily: string | null;
  visible: boolean;
  isActive: boolean;
  errorTone: WordErrorTone;
  isBookmarked: boolean;
  onPeekWord: (wordId: string) => void;
  onDoubleTapWord: (token: MushafWordToken) => void;
  onPressAyahMarker: (surah: number, ayah: number) => void;
}

const DOUBLE_TAP_WINDOW_MS = 280;

export const WordToken = React.memo(function WordToken({
  token,
  theme,
  fontSize,
  qcfFontFamily,
  visible,
  isActive,
  errorTone,
  isBookmarked,
  onPeekWord,
  onDoubleTapWord,
  onPressAyahMarker,
}: WordTokenProps) {
  const lastTapMsRef = useRef(0);
  const useQcf = qcfFontFamily !== null;
  const wordFontFamily = useQcf ? qcfFontFamily : BUNDLED_FONTS.UthmanicHafs;
  const wordDisplay = useQcf ? token.qpcV2 : token.text;
  const markerDisplay = useQcf
    ? (token.endMarkerQpcV2 ?? token.endMarker ?? token.qpcV2)
    : `\u06DD${token.endMarker ?? token.text}`;

  if (token.isMarkerOnly) {
    return (
      <Pressable
        onPress={() => onPressAyahMarker(token.surah, token.ayah)}
        hitSlop={6}
        style={styles.markerOnlyWrap}
      >
        <Text
          allowFontScaling={false}
          style={[
            styles.markerText,
            {
              fontFamily: wordFontFamily,
              fontSize: useQcf ? fontSize : fontSize * 0.9,
              lineHeight: fontSize * 1.56,
              color: theme.accent,
            },
          ]}
        >
          {useQcf ? token.qpcV2 : `\u06DD${token.text}`}
        </Text>
      </Pressable>
    );
  }

  const handleWordPress = () => {
    const now = Date.now();
    if (now - lastTapMsRef.current < DOUBLE_TAP_WINDOW_MS) {
      lastTapMsRef.current = 0;
      onDoubleTapWord(token);
      return;
    }
    lastTapMsRef.current = now;
    if (!visible) {
      onPeekWord(token.id);
    }
  };

  const isConfirmedError = errorTone === 'confirmed';
  const underlineColor = isConfirmedError
    ? theme.errorConfirmed
    : errorTone === 'resolved'
      ? theme.errorResolved
      : errorTone === 'hesitation'
        ? theme.hesitation
        : isBookmarked
          ? theme.manualMark
          : 'transparent';

  return (
    <View style={styles.tokenGroup}>
      <Pressable
        onPress={handleWordPress}
        hitSlop={2}
        style={[
          styles.wordBox,
          isActive && {
            backgroundColor: theme.lockedHighlight,
            borderRadius: 5,
          },
          isConfirmedError && {
            backgroundColor: theme.errorConfirmedSoft,
            borderRadius: 5,
          },
          !visible && {
            backgroundColor: theme.surface,
            borderRadius: 5,
          },
          underlineColor !== 'transparent' && {
            borderBottomWidth: 1.8,
            borderBottomColor: underlineColor,
            borderStyle: errorTone === 'hesitation' ? 'dotted' : 'solid',
          },
        ]}
      >
        <Text
          allowFontScaling={false}
          style={[
            styles.wordText,
            {
              fontFamily: wordFontFamily,
              fontSize,
              lineHeight: fontSize * 1.56,
              color: isConfirmedError ? theme.errorConfirmed : theme.textPrimary,
              opacity: visible ? 1 : 0,
            },
          ]}
        >
          {wordDisplay}
        </Text>
        {isBookmarked && (
          <View style={[styles.bookmarkDot, { backgroundColor: theme.manualMark }]} />
        )}
      </Pressable>

      {token.endMarker && (
        <Pressable
          onPress={() => onPressAyahMarker(token.surah, token.ayah)}
          hitSlop={6}
          style={styles.ayahEndPressable}
        >
          <Text
            allowFontScaling={false}
            style={[
              styles.markerText,
              {
                fontFamily: wordFontFamily,
                fontSize: useQcf ? fontSize : fontSize * 0.9,
                lineHeight: fontSize * 1.56,
                color: theme.accent,
              },
            ]}
          >
            {markerDisplay}
          </Text>
        </Pressable>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  tokenGroup: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
  },
  wordBox: {
    paddingHorizontal: 1.5,
    position: 'relative',
    justifyContent: 'center',
  },
  wordText: {
    textAlign: 'center',
    includeFontPadding: false,
  },
  ayahEndPressable: {
    paddingHorizontal: 1.5,
  },
  markerOnlyWrap: {
    paddingHorizontal: 2,
    justifyContent: 'center',
  },
  markerText: {
    textAlign: 'center',
    includeFontPadding: false,
  },
  bookmarkDot: {
    position: 'absolute',
    top: 1,
    right: 1,
    width: 4.5,
    height: 4.5,
    borderRadius: 2.25,
  },
});
