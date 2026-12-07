import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Bookmark, Calendar, Check, Search, X } from 'lucide-react-native';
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
          contentContainerStyle={styles.bookmarksListPad}
          ListEmptyComponent={
            <View style={styles.emptyBookmarks}>
              <Text style={[styles.detail, { color: theme.textMuted, textAlign }]}>
                {t('jumpSheet.bookmarksEmpty')}
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${formatSurahName(item.surah)}, ${t('common.ayahNum', { ayah: item.ayah })}, ${t('common.pageNum', { page: item.pageNumber })}`}
              onPress={() => jump(item.pageNumber)}
              style={({ pressed }) => [
                styles.bookmarkCard,
                dirStyle,
                {
                  backgroundColor: pressed ? tok.roseVeil : tok.mushafPaper,
                  borderColor: tok.hairline,
                },
              ]}
            >
              {/* Leading Folio Page Anchor */}
              <View
                style={[
                  styles.bookmarkFolioBadge,
                  { backgroundColor: tok.roseVeil, borderColor: tok.roseVeilBorder },
                ]}
              >
                <View style={styles.bookmarkPinCorner}>
                  <Bookmark
                    size={10}
                    strokeWidth={2}
                    color={tok.brandPrimary}
                    fill={tok.brandPrimary}
                  />
                </View>
                <Text style={[styles.bookmarkPageNum, { color: tok.brandPrimary }]}>
                  {item.pageNumber}
                </Text>
                <Text style={[styles.bookmarkPageCaption, { color: tok.accentText }]}>
                  {t('common.page').toUpperCase()}
                </Text>
              </View>

              {/* Structured Chapter / Ayah / Saved Date Hierarchy */}
              <View style={styles.bookmarkBody}>
                <Text
                  numberOfLines={1}
                  style={[styles.bookmarkSurahTitle, { color: tok.mushafInk, textAlign }]}
                >
                  {formatSurahName(item.surah)}
                </Text>

                <View style={styles.bookmarkMetaChips}>
                  <View
                    style={[
                      styles.bookmarkChip,
                      { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
                    ]}
                  >
                    <Text style={[styles.bookmarkChipText, { color: tok.textSecondary }]}>
                      {t('jumpSheet.bookmarkChapterNum', { surah: item.surah })}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.bookmarkChip,
                      { backgroundColor: tok.goldTintBg, borderColor: tok.goldTintBorder },
                    ]}
                  >
                    <Text style={[styles.bookmarkChipText, { color: tok.brandGoldText }]}>
                      {t('common.ayahNum', { ayah: item.ayah })}
                    </Text>
                  </View>
                </View>

                <View style={styles.bookmarkDateRow}>
                  <Calendar size={11} strokeWidth={1.85} color={tok.textMuted} />
                  <Text style={[styles.bookmarkDateText, { color: tok.textMuted, textAlign }]}>
                    {formatBookmarkDate(item.createdAt, language)}
                  </Text>
                </View>
              </View>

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
                  { backgroundColor: pressed ? tok.roseVeilStrong : tok.surfaceChrome, borderColor: tok.hairline },
                ]}
              >
                <X size={14} strokeWidth={1.85} color={tok.textMuted} />
              </Pressable>
            </Pressable>
          )}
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
  bookmarksListPad: {
    paddingTop: 4,
    paddingBottom: 12,
    gap: 10,
  },
  emptyBookmarks: { paddingVertical: 28, paddingHorizontal: 8 },
  bookmarkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: RADII.card,
    borderWidth: 1,
  },
  bookmarkFolioBadge: {
    width: 56,
    height: 58,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bookmarkPinCorner: {
    position: 'absolute',
    top: 4,
    right: 5,
  },
  bookmarkPageNum: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 20,
    lineHeight: 23,
    fontVariant: ['tabular-nums'],
  },
  bookmarkPageCaption: {
    fontFamily: FONT_FAMILIES.uiBold,
    fontSize: 9,
    lineHeight: 11,
    letterSpacing: 0.6,
  },
  bookmarkBody: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  bookmarkSurahTitle: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 16.5,
    lineHeight: 22,
  },
  bookmarkMetaChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  bookmarkChip: {
    borderRadius: RADII.chip,
    borderWidth: 1,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
  },
  bookmarkChipText: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 11,
    lineHeight: 15,
    fontVariant: ['tabular-nums'],
  },
  bookmarkDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  bookmarkDateText: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11.5,
    lineHeight: 15,
  },
  removeBmBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
