import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronDown, Menu, Search } from 'lucide-react-native';
import { TOTAL_MUSHAF_PAGES } from '@/data/mushafRepository';
import type { AppMode } from '@/state/appMode';
import type { ThemePalette } from '@/ui/theme';

export interface TopBarProps {
  theme: ThemePalette;
  topInset: number;
  activeMode: AppMode;
  activePage: number;
  destination: number | null;
  surahName: string;
  juz: number;
  onRequestPage: (page: number) => void;
  onOpenContents: () => void;
  onOpenSearch: () => void;
  onOpenMenu: () => void;
}

export function TopBar({
  theme,
  topInset,
  activeMode,
  activePage,
  destination,
  surahName,
  juz,
  onRequestPage,
  onOpenContents,
  onOpenSearch,
  onOpenMenu,
}: TopBarProps) {
  const openingPage = destination !== null && Math.abs(destination - activePage) > 1;
  const isTestMode = activeMode === 'test';

  return (
    <View
      style={[
        styles.header,
        {
          paddingTop: topInset,
          backgroundColor: theme.background,
          borderBottomColor: theme.border,
        },
      ]}
    >
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            isTestMode
              ? 'Test mode, open contents'
              : `${surahName}, page ${activePage}. Open contents`
          }
          accessibilityActions={[
            ...(activePage < TOTAL_MUSHAF_PAGES ? [{ name: 'next', label: 'Next page' }] : []),
            ...(activePage > 1 ? [{ name: 'previous', label: 'Previous page' }] : []),
          ]}
          onAccessibilityAction={({ nativeEvent }) => {
            if (nativeEvent.actionName === 'next') onRequestPage(activePage + 1);
            if (nativeEvent.actionName === 'previous') onRequestPage(activePage - 1);
          }}
          onPress={onOpenContents}
          style={({ pressed }) => [styles.selector, pressed && styles.pressed]}
        >
          <View style={styles.titleRow}>
            <Text numberOfLines={1} style={[styles.surah, { color: theme.textPrimary }]}>
              {isTestMode ? 'Test Mode' : surahName}
            </Text>
            <ChevronDown size={14} strokeWidth={1.6} color={theme.textMuted} />
          </View>
          <Text
            accessibilityLiveRegion="polite"
            numberOfLines={1}
            style={[styles.meta, { color: theme.textMuted }]}
          >
            {isTestMode
              ? 'الاختبار · Quiz Preview'
              : openingPage
                ? `Opening page ${destination}…`
                : `Juz ${juz} · Page ${activePage}`}
          </Text>
        </Pressable>

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Search ayahs"
            onPress={onOpenSearch}
            style={({ pressed }) => [
              styles.iconButton,
              pressed && { backgroundColor: theme.accentSoft },
            ]}
          >
            <Search size={19} strokeWidth={1.6} color={theme.textPrimary} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open Hifdh, Heatmap & Settings menu"
            onPress={onOpenMenu}
            style={({ pressed }) => [
              styles.iconButton,
              pressed && { backgroundColor: theme.accentSoft },
            ]}
          >
            <Menu size={19} strokeWidth={1.6} color={theme.textPrimary} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    width: '100%',
    maxWidth: 660,
    minHeight: 50,
    paddingHorizontal: 14,
    paddingVertical: 4,
    gap: 10,
  },
  selector: {
    flex: 1,
    minHeight: 42,
    justifyContent: 'center',
    gap: 1,
  },
  pressed: {
    opacity: 0.65,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  surah: {
    fontSize: 17,
    lineHeight: 21,
    fontWeight: '700',
    letterSpacing: -0.35,
    flexShrink: 1,
  },
  meta: {
    fontSize: 11.5,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
