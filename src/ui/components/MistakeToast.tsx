import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AlertCircle, ArrowRightLeft, X } from 'lucide-react-native';
import type { CheckerEvent } from '@tilawa/core';
import { getQpcTokenForWord } from '@/data/mushafRepository';
import type { MutashabihatSlip } from '@/hifdh/mutashabihatDetector';
import { useI18n } from '@/i18n/useI18n';
import { FONT_FAMILIES, type ThemePalette } from '@/theme/tokens';
import { QpcGlyphText } from './QpcGlyphText';

export interface MistakeToastProps {
  theme: ThemePalette;
  mistake: CheckerEvent | null;
  mutashabihatSlip?: MutashabihatSlip | null;
  hideExpectedWord?: boolean;
  topOffset: number;
  onOpenMutashabihat?: (slip: MutashabihatSlip) => void;
  onDismiss: (id: string) => void;
}

export function MistakeToast({
  theme,
  mistake,
  mutashabihatSlip = null,
  hideExpectedWord = false,
  topOffset,
  onOpenMutashabihat,
  onDismiss,
}: MistakeToastProps) {
  const { dirStyle, textAlign, t, formatSurahName, formatErrorClassLabel } = useI18n();

  if (!mistake) {
    return null;
  }

  const label = mutashabihatSlip
    ? t('mistakes.similarVerse', {
        surah: mutashabihatSlip.sibling.surah,
        ayah: mutashabihatSlip.sibling.ayah,
      })
    : formatErrorClassLabel(mistake.errorClass);
  const qpcToken = hideExpectedWord ? null : getQpcTokenForWord(mistake.location);
  const surahLabel = formatSurahName(mistake.location.surah);
  const coordLabel = `${surahLabel} ${mistake.location.ayah}:${mistake.location.word}`;
  const locLabel = hideExpectedWord
    ? t('mistakes.reciteOrTapReveal', { coord: coordLabel })
    : mutashabihatSlip
      ? t('mistakes.tapToCompare', { coord: coordLabel })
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
          dirStyle,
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
              { color: mutashabihatSlip ? theme.errorResolved : theme.errorConfirmed, textAlign },
            ]}
          >
            {label}
          </Text>
          <Text numberOfLines={1} style={[styles.locText, { color: theme.textMuted, textAlign }]}>
            {locLabel}
          </Text>
        </View>

        {!hideExpectedWord && qpcToken ? (
          <QpcGlyphText
            items={[qpcToken]}
            theme={theme}
            fontSize={21}
            lineHeight={30}
            singleLine
            maxSingleLineWidth={136}
            align="center"
          />
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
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
    paddingStart: 9,
    paddingEnd: 12,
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
  dismissBtn: {
    padding: 4,
  },
});
