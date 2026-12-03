import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Bookmark, Search } from 'lucide-react-native';
import Svg, { Path } from 'react-native-svg';
import { TOTAL_MUSHAF_PAGES } from '@/data/mushafRepository';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';

const RATIL_ARABIC_LOGO = require('../../../assets/images/ratil-arabic-logo.png');

function WideHamburgerIcon({ color }: { color: string }) {
  return (
    <Svg width={24} height={20} viewBox="0 0 24 20">
      <Path
        d="M1.5 5 H22.5 M1.5 10 H22.5 M1.5 15 H22.5"
        stroke={color}
        strokeWidth={1.85}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export interface MushafReaderTopBarProps {
  theme: ThemePalette;
  topInset: number;
  surahName: string;
  activePage: number;
  juz: number;
  hizb: number;
  destination?: number | null;
  hasBookmarks?: boolean;
  onRequestPage: (page: number) => void;
  onOpenMenu: () => void;
  onOpenContents: () => void;
  onOpenSearch: () => void;
  onOpenSettings?: () => void;
}

export function MushafReaderTopBar({
  theme,
  topInset,
  surahName,
  activePage,
  juz,
  hizb,
  destination = null,
  hasBookmarks = false,
  onRequestPage,
  onOpenMenu,
  onOpenContents,
  onOpenSearch,
}: MushafReaderTopBarProps) {
  const t = getRatilTokens(theme);
  const openingPage = destination !== null && Math.abs(destination - activePage) > 1;

  return (
    <View
      style={[
        styles.header,
        {
          paddingTop: topInset,
          backgroundColor: t.mushafPaper,
        },
      ]}
    >
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${surahName}, page ${activePage}, Juz ${juz}, Hizb ${hizb}. Open contents`}
          accessibilityActions={[
            ...(activePage < TOTAL_MUSHAF_PAGES ? [{ name: 'next', label: 'Next page' }] : []),
            ...(activePage > 1 ? [{ name: 'previous', label: 'Previous page' }] : []),
          ]}
          onAccessibilityAction={({ nativeEvent }) => {
            if (nativeEvent.actionName === 'next') onRequestPage(activePage + 1);
            if (nativeEvent.actionName === 'previous') onRequestPage(activePage - 1);
          }}
          onPress={onOpenContents}
          style={({ pressed }) => [
            styles.surahPill,
            {
              backgroundColor: t.surfaceElevated,
              borderColor: t.pillBorder,
            },
            pressed && { opacity: 0.78 },
          ]}
        >
          <View style={styles.pillTextCol}>
            <Text numberOfLines={1} style={[styles.surahPillTitle, { color: t.mushafInk }]}>
              {surahName}
            </Text>
            <Text
              accessibilityLiveRegion="polite"
              numberOfLines={1}
              style={[styles.surahPillSub, { color: t.textMuted }]}
            >
              {openingPage
                ? `Opening page ${destination}…`
                : `Page ${activePage} · Juz ${juz} · Hizb ${hizb}`}
            </Text>
          </View>
          <Bookmark
            size={16}
            strokeWidth={1.75}
            color={t.brandPrimary}
            fill={hasBookmarks ? t.brandPrimary : t.brandPrimary}
          />
        </Pressable>

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Search Qur'an"
            onPress={onOpenSearch}
            style={({ pressed }) => [
              styles.iconButton,
              pressed && { backgroundColor: t.roseVeil },
            ]}
          >
            <Search size={19} strokeWidth={1.75} color={t.mushafInk} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open Hifdh, Heatmap & Settings menu"
            onPress={onOpenMenu}
            style={({ pressed }) => [
              styles.menuButton,
              pressed && { backgroundColor: t.roseVeil },
            ]}
          >
            <WideHamburgerIcon color={t.mushafInk} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export interface AppHubTopBarProps {
  theme: ThemePalette;
  topInset: number;
  onOpenMenu: () => void;
  onOpenSettings?: () => void;
  rightAccessory?: React.ReactNode;
}

export function AppHubTopBar({
  theme,
  topInset,
  onOpenMenu,
  rightAccessory,
}: AppHubTopBarProps) {
  const t = getRatilTokens(theme);

  return (
    <View
      style={[
        styles.header,
        {
          paddingTop: topInset,
          backgroundColor: t.surfaceChrome,
        },
      ]}
    >
      <View style={styles.row}>
        <View style={styles.hubLeft}>
          <Image
            source={RATIL_ARABIC_LOGO}
            resizeMode="contain"
            accessibilityRole="image"
            accessibilityLabel="Ratil"
            style={[styles.arabicLogo, { tintColor: t.brandPrimary }]}
          />
        </View>

        <View style={styles.actions}>
          {rightAccessory}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open navigation menu"
            onPress={onOpenMenu}
            style={({ pressed }) => [
              styles.menuButton,
              pressed && { backgroundColor: t.roseVeil },
            ]}
          >
            <WideHamburgerIcon color={t.mushafInk} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    borderBottomWidth: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'center',
    width: '100%',
    maxWidth: 680,
    minHeight: 58,
    paddingHorizontal: 14,
    paddingVertical: 5,
    gap: 10,
  },
  hubLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  arabicLogo: {
    width: 46,
    height: 36,
  },
  surahPill: {
    flex: 1,
    minHeight: 42,
    borderWidth: 1,
    borderRadius: RADII.segmented,
    paddingHorizontal: 12,
    paddingVertical: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pillTextCol: {
    flex: 1,
    gap: 1,
  },
  surahPillTitle: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 15,
    lineHeight: 18,
  },
  surahPillSub: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12,
    lineHeight: 15,
    fontVariant: ['tabular-nums'],
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
