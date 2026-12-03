import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ArrowRightLeft, ExternalLink } from 'lucide-react-native';
import { BUNDLED_FONTS } from '@/data/QcfFontManager';
import {
  buildMutashabihatComparison,
  type MutashabihatSlip,
} from '@/hifdh/mutashabihatDetector';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';
import { ReaderSheet } from './ReaderSheet';

interface MutashabihatModalProps {
  visible: boolean;
  theme: ThemePalette;
  slip: MutashabihatSlip | null;
  onClose: () => void;
  onJumpToPage?: (page: number) => void;
}

export function MutashabihatModal({
  visible,
  theme,
  slip,
  onClose,
  onJumpToPage,
}: MutashabihatModalProps) {
  const comparison = useMemo(() => {
    if (!slip) return null;
    return buildMutashabihatComparison({
      expected: slip.expected,
      sibling: slip.sibling,
    });
  }, [slip]);

  if (!slip || !comparison) {
    return null;
  }

  const t = getRatilTokens(theme);

  return (
    <ReaderSheet
      visible={visible}
      title="Similar verse (Mutashabihat)"
      theme={theme}
      large
      onClose={onClose}
    >
      <ScrollView bounces={false} contentContainerStyle={styles.content}>
        <View style={[styles.contextBanner, { backgroundColor: t.roseVeil, borderColor: t.hairline }]}>
          <ArrowRightLeft size={16} strokeWidth={1.75} color={t.brandPrimary} />
          <View style={styles.contextCol}>
            <Text style={[styles.contextLabel, { color: t.accentText }]}>
              Shared phrase context
            </Text>
            <Text
              style={[
                styles.arabicSnippet,
                { fontFamily: BUNDLED_FONTS.UthmanicHafs, color: theme.textPrimary },
              ]}
            >
              {slip.sharedContext}
            </Text>
          </View>
        </View>

        <View
          style={[
            styles.card,
            { backgroundColor: theme.background, borderColor: theme.errorConfirmed },
          ]}
        >
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: theme.errorConfirmed }]}>
              Expected · {slip.expected.surahName} ({slip.expected.surah}:{slip.expected.ayah})
            </Text>
            <Text style={[styles.pageTag, { color: theme.textMuted }]}>
              Page {slip.expected.page}
            </Text>
          </View>
          <Text style={[styles.verseLine, { color: theme.textPrimary }]}>
            {comparison.expectedTokens.map((tok, i) => {
              const isFocus =
                tok.word === slip.expected.word ||
                (tok.wordEnd !== undefined &&
                  slip.expected.word >= tok.word &&
                  slip.expected.word <= tok.wordEnd);
              return (
                <Text
                  key={`${tok.id}:${i}`}
                  style={[
                    styles.arabicWord,
                    { fontFamily: BUNDLED_FONTS.UthmanicHafs },
                    isFocus && {
                      backgroundColor: theme.errorConfirmedSoft,
                      color: theme.errorConfirmed,
                    },
                  ]}
                >
                  {tok.text.replace(/^۞\s*/, '')}
                  {' '}
                </Text>
              );
            })}
          </Text>
        </View>

        <View
          style={[
            styles.card,
            { backgroundColor: theme.background, borderColor: theme.errorResolved },
          ]}
        >
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: theme.errorResolved }]}>
              Confused with · {slip.sibling.surahName} ({slip.sibling.surah}:{slip.sibling.ayah})
            </Text>
            <Text style={[styles.pageTag, { color: theme.textMuted }]}>
              Page {slip.sibling.page}
            </Text>
          </View>
          <Text style={[styles.verseLine, { color: theme.textPrimary }]}>
            {comparison.siblingTokens.map((tok, i) => {
              const isFocus =
                tok.word === slip.sibling.word ||
                (tok.wordEnd !== undefined &&
                  slip.sibling.word >= tok.word &&
                  slip.sibling.word <= tok.wordEnd);
              return (
                <Text
                  key={`${tok.id}:${i}`}
                  style={[
                    styles.arabicWord,
                    { fontFamily: BUNDLED_FONTS.UthmanicHafs },
                    isFocus && {
                      backgroundColor: theme.hesitationSoft,
                      color: theme.errorResolved,
                    },
                  ]}
                >
                  {tok.text.replace(/^۞\s*/, '')}
                  {' '}
                </Text>
              );
            })}
          </Text>
          {onJumpToPage && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                onClose();
                onJumpToPage(slip.sibling.page);
              }}
              style={[
                styles.jumpBtn,
                { backgroundColor: t.roseVeil, borderColor: t.roseVeilBorder },
              ]}
            >
              <ExternalLink size={15} strokeWidth={1.75} color={t.accentText} />
              <Text style={[styles.jumpText, { color: t.accentText }]}>
                Open sibling page {slip.sibling.page}
              </Text>
            </Pressable>
          )}
        </View>
      </ScrollView>
    </ReaderSheet>
  );
}

const styles = StyleSheet.create({
  content: { gap: 12, paddingBottom: 8 },
  contextBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  contextCol: { flex: 1, gap: 3 },
  contextLabel: { fontFamily: FONT_FAMILIES.uiBold, fontSize: 11, letterSpacing: 0.25 },
  arabicSnippet: {
    fontSize: 18,
    lineHeight: 28,
    writingDirection: 'rtl',
    textAlign: 'right',
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 13,
    gap: 8,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: { fontFamily: FONT_FAMILIES.uiBold, fontSize: 13, flex: 1 },
  pageTag: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  verseLine: {
    writingDirection: 'rtl',
    textAlign: 'right',
    lineHeight: 36,
  },
  arabicWord: {
    fontSize: 21,
  },
  jumpBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    borderRadius: RADII.pill,
    borderWidth: 1,
    marginTop: 4,
  },
  jumpText: { fontFamily: FONT_FAMILIES.uiSemiBold, fontSize: 13.5 },
});
