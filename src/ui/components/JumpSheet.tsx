import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Bookmark, Check, Search, X } from 'lucide-react-native';
import { getRatilDatabase, type AyahBookmarkRecord } from '@/data/db';
import decorations from '@/data/mushafDecoration.json';
import {
  getJuzStarts,
  getPageMeta,
  getSurahList,
} from '@/data/mushafRepository';
import { SegmentedControl } from '@/components/ui';
import { useI18n, type AppLanguage } from '@/i18n/useI18n';
import { triggerRatilHaptic } from '@/theme/motion';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';
import { ReaderSheet } from './ReaderSheet';

interface JumpSheetProps {
  visible: boolean;
  theme: ThemePalette;
  currentPage: number;
  bookmarksRevision?: number;
  onClose: () => void;
  onJumpToPage: (page: number) => void;
  onBookmarksChanged?: () => void;
}

const TABS = ['Surah', 'Juz', 'Bookmarks'] as const;

function parseTitleDimensions(viewBox: string): { w: number; h: number } {
  const parts = viewBox.trim().split(/\s+/).map(Number);
  const vbW = parts[2] && Number.isFinite(parts[2]) && parts[2] > 0 ? parts[2] : 1200;
  const vbH = parts[3] && Number.isFinite(parts[3]) && parts[3] > 0 ? parts[3] : 740;
  const maxWidth = 132;
  const targetHeight = 25;
  const aspect = vbW / vbH;
  const w = Math.min(maxWidth, targetHeight * aspect);
  const h = w / aspect;
  return { w, h };
}

function formatBookmarkDate(iso: string, language: AppLanguage): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso.slice(0, 10);
  try {
    return new Intl.DateTimeFormat(language === 'ar' ? 'ar-SA' : 'en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(d);
  } catch {
    return iso.slice(0, 10);
  }
}

export function JumpSheet({
  visible,
  theme,
  currentPage,
  bookmarksRevision = 0,
  onClose,
  onJumpToPage,
  onBookmarksChanged,
}: JumpSheetProps) {
  const { language, dirStyle, textAlign, writingDirection, t, formatSurahName } = useI18n();
  const [tab, setTab] = useState<(typeof TABS)[number]>('Surah');
  const [query, setQuery] = useState('');
  const [bookmarks, setBookmarks] = useState<AyahBookmarkRecord[]>([]);
  const current = getPageMeta(currentPage);
  const tok = getRatilTokens(theme);

  const tabOptions = useMemo(
    () => [
      { id: 'Surah' as const, label: t('jumpSheet.surah') },
      { id: 'Juz' as const, label: t('jumpSheet.juz') },
      { id: 'Bookmarks' as const, label: t('jumpSheet.bookmarks') },
    ],
    [t]
  );

  const loadBookmarks = useCallback(async () => {
    try {
      const db = await getRatilDatabase();
      const list = await db.getAyahBookmarks();
      setBookmarks(list);
    } catch {
      // ignore read failure
    }
  }, []);

  useEffect(() => {
    if (visible) {
      setQuery('');
      void loadBookmarks();
    }
  }, [bookmarksRevision, loadBookmarks, visible]);

  const handleRemoveBookmark = useCallback(
    async (item: AyahBookmarkRecord) => {
      triggerRatilHaptic('selection');
      const db = await getRatilDatabase();
      await db.toggleAyahBookmark({
        surah: item.surah,
        ayah: item.ayah,
        pageNumber: item.pageNumber,
      });
      await loadBookmarks();
      onBookmarksChanged?.();
    },
    [loadBookmarks, onBookmarksChanged]
  );

  const surahs = useMemo(() => {
    const search = query.trim().toLowerCase();
    return getSurahList().filter((surah) =>
      surah.nameSimple.toLowerCase().includes(search) ||
      surah.nameArabic.includes(search) ||
      String(surah.id) === search
    );
  }, [query]);

  function jump(page: number) {
    onJumpToPage(page);
    onClose();
  }

  return (
    <ReaderSheet visible={visible} title={t('jumpSheet.title')} theme={theme} onClose={onClose} large>
      <SegmentedControl
        options={tabOptions}
        selectedId={tab}
        theme={theme}
        onSelect={setTab}
      />

      {tab === 'Surah' && (
        <>
          <View style={[styles.search, dirStyle, { backgroundColor: theme.background, borderColor: theme.border }]}>
            <Search size={18} strokeWidth={1.75} color={theme.textMuted} />
            <TextInput
              accessibilityLabel={t('jumpSheet.searchSurahs')}
              value={query}
              onChangeText={setQuery}
              placeholder={t('jumpSheet.searchSurahs')}
              placeholderTextColor={theme.textMuted}
              autoCorrect={false}
              style={[styles.input, { color: theme.textPrimary, textAlign, writingDirection }]}
            />
          </View>
          <FlatList
            style={styles.list}
            data={surahs}
            keyExtractor={(surah) => String(surah.id)}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <Text style={[styles.detail, { color: theme.textMuted, textAlign }]}>
                {t('jumpSheet.noMatchingSurah')}
              </Text>
            }
            renderItem={({ item }) => {
              const selected = current.surahs.includes(item.id);
              const titleArt = decorations.titles[item.id - 1];
              const artPath = titleArt?.[0];
              const artViewBox = titleArt?.[1];
              const dims = artViewBox ? parseTitleDimensions(artViewBox) : null;
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => jump(item.startPage)}
                  style={({ pressed }) => [
                    styles.item, dirStyle, { borderBottomColor: theme.border },
                    pressed && { backgroundColor: theme.accentSoft },
                  ]}
                >
                  <View
                    style={[
                      styles.index,
                      { backgroundColor: selected ? tok.brandPrimary : tok.roseVeil },
                    ]}
                  >
                    {selected ? (
                      <Check size={16} strokeWidth={2.35} color={tok.onBrand} />
                    ) : (
                      <Text style={[styles.indexText, { color: tok.accentText }]}>{item.id}</Text>
                    )}
                  </View>
                  <View style={styles.fill}>
                    <Text style={[styles.itemTitle, { color: theme.textPrimary, textAlign }]}>
                      {formatSurahName(item.id)}
                    </Text>
                    <Text style={[styles.detail, { color: theme.textMuted, textAlign }]}>
                      {t('jumpSheet.surahMeta', { page: item.startPage, count: item.versesCount })}
                    </Text>
                  </View>
                  {artPath && artViewBox && dims ? (
                    <View style={styles.surahArtSlot}>
                      <Svg
                        width={dims.w}
                        height={dims.h}
                        viewBox={artViewBox}
                        preserveAspectRatio="xMidYMid meet"
                      >
                        <Path
                          d={artPath}
                          fill={selected ? tok.brandPrimary : theme.textPrimary}
                        />
                      </Svg>
                    </View>
                  ) : null}
                </Pressable>
              );
            }}
          />
        </>
      )}

      {tab === 'Juz' && (
        <FlatList
          style={styles.list}
          data={getJuzStarts()}
          keyExtractor={(juz) => String(juz.juz)}
          renderItem={({ item }) => {
            const selected = item.juz === current.juz;
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => jump(item.page)}
                style={({ pressed }) => [
                  styles.item, dirStyle, { borderBottomColor: theme.border },
                  pressed && { backgroundColor: theme.accentSoft },
                ]}
              >
                <View
                  style={[
                    styles.index,
                    { backgroundColor: selected ? tok.brandPrimary : tok.roseVeil },
                  ]}
                >
                  {selected ? (
                    <Check size={16} strokeWidth={2.35} color={tok.onBrand} />
                  ) : (
                    <Text style={[styles.indexText, { color: tok.accentText }]}>{item.juz}</Text>
                  )}
                </View>
                <View style={styles.fill}>
                  <Text style={[styles.itemTitle, { color: theme.textPrimary, textAlign }]}>
                    {t('common.juzNum', { juz: item.juz })}
                  </Text>
                  <Text style={[styles.detail, { color: theme.textMuted, textAlign }]}>
                    {t('jumpSheet.juzMeta', { surah: formatSurahName(item.surah), ayah: item.ayah })}
                  </Text>
                </View>
                <Text style={[styles.detail, { color: theme.textMuted }]}>
                  {t('common.pageNum', { page: item.page })}
                </Text>
              </Pressable>
            );
          }}
        />
      )}

      {tab === 'Bookmarks' && (
        <FlatList
          style={styles.list}
          data={bookmarks}
          keyExtractor={(bm) => bm.ayahKey}
          ListEmptyComponent={
            <View style={styles.emptyBookmarks}>
              <View style={[styles.emptyBookmarkIcon, { backgroundColor: tok.roseVeil }]}>
                <Bookmark size={20} strokeWidth={1.85} color={tok.brandPrimary} />
              </View>
              <Text style={[styles.emptyBookmarkText, { color: theme.textMuted }]}>
                {t('jumpSheet.bookmarksEmpty')}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const onCurrentPage = item.pageNumber === currentPage;
            const titleArt = decorations.titles[item.surah - 1];
            const artPath = titleArt?.[0];
            const artViewBox = titleArt?.[1];
            const dims = artViewBox ? parseTitleDimensions(artViewBox) : null;
            const artW = dims ? dims.w * 0.82 : 0;
            const artH = dims ? dims.h * 0.82 : 0;

            return (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: onCurrentPage }}
                accessibilityLabel={`${formatSurahName(item.surah)}, ${t('common.ayahNum', { ayah: item.ayah })}, ${t('common.pageNum', { page: item.pageNumber })}`}
                onPress={() => jump(item.pageNumber)}
                style={({ pressed }) => [
                  styles.item,
                  dirStyle,
                  { borderBottomColor: theme.border },
                  pressed && { backgroundColor: theme.accentSoft },
                ]}
              >
                <View
                  style={[
                    styles.index,
                    { backgroundColor: onCurrentPage ? tok.brandPrimary : tok.roseVeil },
                  ]}
                >
                  <Bookmark
                    size={15}
                    strokeWidth={2}
                    color={onCurrentPage ? tok.onBrand : tok.brandPrimary}
                    fill={onCurrentPage ? tok.onBrand : tok.brandPrimary}
                  />
                </View>

                <View style={styles.fill}>
                  <View style={styles.bookmarkTitleRow}>
                    <Text
                      numberOfLines={1}
                      style={[styles.itemTitle, styles.bookmarkTitleText, { color: theme.textPrimary, textAlign }]}
                    >
                      {formatSurahName(item.surah)}
                    </Text>
                    <View
                      style={[
                        styles.bookmarkCoordBadge,
                        { backgroundColor: tok.roseVeil, borderColor: tok.roseVeilBorder },
                      ]}
                    >
                      <Text style={[styles.bookmarkCoordText, { color: tok.accentText }]}>
                        {item.surah}:{item.ayah}
                      </Text>
                    </View>
                  </View>

                  <Text numberOfLines={1} style={[styles.detail, { color: theme.textMuted, textAlign }]}>
                    {t('common.pageNum', { page: item.pageNumber })} · {formatBookmarkDate(item.createdAt, language)}
                  </Text>
                </View>

                {artPath && artViewBox && artW > 0 && artH > 0 ? (
                  <View style={styles.surahArtSlot}>
                    <Svg
                      width={artW}
                      height={artH}
                      viewBox={artViewBox}
                      preserveAspectRatio="xMidYMid meet"
                    >
                      <Path
                        d={artPath}
                        fill={onCurrentPage ? tok.brandPrimary : theme.textPrimary}
                      />
                    </Svg>
                  </View>
                ) : null}

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('jumpSheet.removeBookmark')}
                  hitSlop={10}
                  onPress={(evt) => {
                    evt.stopPropagation?.();
                    void handleRemoveBookmark(item);
                  }}
                  style={({ pressed }) => [
                    styles.removeBmBtn,
                    pressed && { backgroundColor: tok.roseVeilStrong },
                  ]}
                >
                  <X size={15} strokeWidth={1.85} color={theme.textMuted} />
                </Pressable>
              </Pressable>
            );
          }}
        />
      )}
    </ReaderSheet>
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderWidth: 1, borderRadius: 14, marginTop: 4 },
  input: { flex: 1, minHeight: 46, fontFamily: FONT_FAMILIES.uiRegular, fontSize: 15 },
  list: { flex: 1, minHeight: 0 },
  item: { flexDirection: 'row', alignItems: 'center', minHeight: 64, gap: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  index: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  indexText: { fontFamily: FONT_FAMILIES.monoMedium, fontSize: 12, fontVariant: ['tabular-nums'] },
  fill: { flex: 1, minWidth: 0, gap: 3 },
  itemTitle: { fontFamily: FONT_FAMILIES.uiSemiBold, fontSize: 15 },
  detail: { fontFamily: FONT_FAMILIES.uiRegular, fontSize: 12, lineHeight: 17 },
  surahArtSlot: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  emptyBookmarks: {
    paddingVertical: 40,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 12,
  },
  emptyBookmarkIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBookmarkText: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: 'center',
  },
  bookmarkTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  bookmarkTitleText: {
    flexShrink: 1,
  },
  bookmarkCoordBadge: {
    borderRadius: 7,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
  },
  bookmarkCoordText: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 11,
    lineHeight: 14,
    fontVariant: ['tabular-nums'],
  },
  removeBmBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
