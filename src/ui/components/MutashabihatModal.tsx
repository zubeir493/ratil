import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ArrowRightLeft, ExternalLink } from 'lucide-react-native';
import { getQpcTokensForAyah } from '@/data/mushafRepository';
import { type MutashabihatSlip } from '@/hifdh/mutashabihatDetector';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';
import { QpcGlyphText, type QpcGlyphItem } from './QpcGlyphText';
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
  const qpcData = useMemo(() => {
    if (!slip) return null;
    const expectedRaw = getQpcTokensForAyah(slip.expected.surah, slip.expected.ayah, {
      includeMarker: true,
      pageHint: slip.expected.page,
    });
    const siblingRaw = getQpcTokensForAyah(slip.sibling.surah, slip.sibling.ayah, {
      includeMarker: true,
      pageHint: slip.sibling.page,
    });
    let focusIdx = -1;
    const expectedItems: QpcGlyphItem[] = expectedRaw.map((entry, idx) => {
      const tok = entry.token;
      const isFocus =
        !tok.isMarkerOnly &&
        (tok.word === slip.expected.word ||
          (tok.wordEnd !== undefined &&
            slip.expected.word >= tok.word &&
            slip.expected.word <= tok.wordEnd));
      if (isFocus && focusIdx === -1) focusIdx = idx;
      return isFocus
        ? { ...entry, highlightBg: theme.errorConfirmedSoft, highlightColor: theme.errorConfirmed }
        : entry;
    });
    const siblingItems: QpcGlyphItem[] = siblingRaw.map((entry) => {
      const tok = entry.token;
      const isFocus =
        !tok.isMarkerOnly &&
        (tok.word === slip.sibling.word ||
          (tok.wordEnd !== undefined &&
            slip.sibling.word >= tok.word &&
            slip.sibling.word <= tok.wordEnd));
      return isFocus
        ? { ...entry, highlightBg: theme.hesitationSoft, highlightColor: theme.errorResolved }
        : entry;
    });

    const ctxWordsCount = Math.max(1, slip.sharedContext.trim().split(/\s+/).filter(Boolean).length);
    const nonMarkerExpected = expectedRaw.filter((e) => !e.token.isMarkerOnly);
    const focusNonMarkerIdx = nonMarkerExpected.findIndex(
      (e) =>
        e.token.word === slip.expected.word ||
        (e.token.wordEnd !== undefined &&
          slip.expected.word >= e.token.word &&
          slip.expected.word <= e.token.wordEnd)
    );
    const sliceEnd = focusNonMarkerIdx > 0 ? focusNonMarkerIdx : Math.min(ctxWordsCount, nonMarkerExpected.length);
    const sliceStart = Math.max(0, sliceEnd - ctxWordsCount);
    const sharedContextItems = nonMarkerExpected.slice(sliceStart, sliceEnd);

    return { expectedItems, siblingItems, sharedContextItems };
  }, [slip, theme.errorConfirmed, theme.errorConfirmedSoft, theme.errorResolved, theme.hesitationSoft]);

  if (!slip || !qpcData) {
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
            {qpcData.sharedContextItems.length > 0 ? (
              <QpcGlyphText
                items={qpcData.sharedContextItems}
                theme={theme}
                fontSize={19}
                lineHeight={32}
                align="right"
              />
            ) : null}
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
          <QpcGlyphText
            items={qpcData.expectedItems}
            theme={theme}
            fontSize={22}
            lineHeight={38}
            align="right"
          />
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
          <QpcGlyphText
            items={qpcData.siblingItems}
            theme={theme}
            fontSize={22}
            lineHeight={38}
            align="right"
          />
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
