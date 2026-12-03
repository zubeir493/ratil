import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AlertCircle, ArrowRightLeft, X } from 'lucide-react-native';
import type { CheckerEvent } from '@tilawa/core';
import { BUNDLED_FONTS } from '@/data/QcfFontManager';
import { getArabicTextForLocation } from '@/data/mushafRepository';
import type { MutashabihatSlip } from '@/hifdh/mutashabihatDetector';
import { FONT_FAMILIES, type ThemePalette } from '@/theme/tokens';

export interface MistakeToastProps {
  theme: ThemePalette;
  mistake: CheckerEvent | null;
  mutashabihatSlip?: MutashabihatSlip | null;
  hideExpectedWord?: boolean;
  topOffset: number;
  onOpenMutashabihat?: (slip: MutashabihatSlip) => void;
  onDismiss: (id: string) => void;
}

const ERROR_LABELS: Record<string, string> = {
  wrong_word: 'Wrong Word',
  omitted_word: 'Missed Word',
  added_word: 'Extra Word',
  skipped_passage: 'Skipped Ayah',
};

export function MistakeToast({
  theme,
  mistake,
  mutashabihatSlip = null,
  hideExpectedWord = false,
  topOffset,
  onOpenMutashabihat,
  onDismiss,
}: MistakeToastProps) {
  if (!mistake) {
    return null;
  }

  const label = mutashabihatSlip
    ? `Mutashabihat (${mutashabihatSlip.sibling.surah}:${mutashabihatSlip.sibling.ayah})`
    : ERROR_LABELS[mistake.errorClass] ?? 'Correction';
  const lookup = getArabicTextForLocation(mistake.location);
  const coordLabel = `${lookup?.surahName ?? `Surah ${mistake.location.surah}`} ${mistake.location.ayah}:${mistake.location.word}`;
  const locLabel = hideExpectedWord
    ? `${coordLabel} · Recite or tap to reveal`
    : mutashabihatSlip
      ? `${coordLabel} · Tap to compare verses`
      : coordLabel;

  return (
    <View style={[styles.wrap, { top: topOffset }]} pointerEvents="box-none">
      <Pressable
        disabled={!mutashabihatSlip || !onOpenMutashabihat}
        onPress={() => {
          if (mutashabihatSlip && onOpenMutashabihat) {
            onOpenMutashabihat(mutashabihatSlip);
          }
        }}
        style={[
          styles.pill,
          {
            backgroundColor: theme.surface,
            borderColor: mutashabihatSlip ? theme.errorResolved : theme.errorConfirmed,
          },
        ]}
      >
        <View
          style={[
            styles.iconCircle,
            {
              backgroundColor: mutashabihatSlip
                ? theme.hesitationSoft
                : theme.errorConfirmedSoft,
            },
          ]}
        >
          {mutashabihatSlip ? (
            <ArrowRightLeft size={15} strokeWidth={1.65} color={theme.errorResolved} />
          ) : (
            <AlertCircle size={16} strokeWidth={1.5} color={theme.errorConfirmed} />
          )}
        </View>

        <View style={styles.metaCol}>
          <Text
            numberOfLines={1}
            style={[
              styles.errorKind,
              { color: mutashabihatSlip ? theme.errorResolved : theme.errorConfirmed },
            ]}
          >
            {label}
          </Text>
          <Text numberOfLines={1} style={[styles.locText, { color: theme.textMuted }]}>
            {locLabel}
          </Text>
        </View>

        {!hideExpectedWord && lookup?.arabic ? (
          <Text
            numberOfLines={1}
            style={[
              styles.arabicWord,
              {
                fontFamily: BUNDLED_FONTS.UthmanicHafs,
                color: theme.textPrimary,
              },
            ]}
          >
            {lookup.arabic}
          </Text>
        ) : null}

        <Pressable
          onPress={() => onDismiss(mistake.id)}
          hitSlop={10}
          style={styles.dismissBtn}
        >
          <X size={15} strokeWidth={1.5} color={theme.textMuted} />
        </Pressable>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 40,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    maxWidth: 420,
    width: '100%',
    borderRadius: 999,
    borderWidth: 1,
    paddingVertical: 7,
    paddingLeft: 9,
    paddingRight: 12,
    shadowColor: '#1A1718',
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  iconCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaCol: {
    flex: 1,
    gap: 1,
  },
  errorKind: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11.5,
    letterSpacing: 0.15,
  },
  locText: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11,
  },
  arabicWord: {
    fontSize: 21,
    lineHeight: 30,
    paddingHorizontal: 6,
    includeFontPadding: false,
  },
  dismissBtn: {
    padding: 4,
  },
});
