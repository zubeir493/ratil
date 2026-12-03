import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ArrowLeft, ArrowRight, Check, Search } from 'lucide-react-native';
import {
  TOTAL_MUSHAF_PAGES, getJuzStarts, getPageMeta, getSurahList, getSurahMeta,
} from '@/data/mushafRepository';
import { SegmentedControl } from '@/components/ui';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';
import { ReaderSheet } from './ReaderSheet';

interface JumpSheetProps {
  visible: boolean;
  theme: ThemePalette;
  currentPage: number;
  onClose: () => void;
  onJumpToPage: (page: number) => void;
}

const TABS = ['Surah', 'Juz', 'Page'] as const;
const TAB_OPTIONS = TABS.map((id) => ({ id, label: id }));
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹';

export function JumpSheet({ visible, theme, currentPage, onClose, onJumpToPage }: JumpSheetProps) {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Surah');
  const [query, setQuery] = useState('');
  const [pageInput, setPageInput] = useState(String(currentPage));
  const current = getPageMeta(currentPage);
  const t = getRatilTokens(theme);

  useEffect(() => {
    if (visible) {
      setPageInput(String(currentPage));
      setQuery('');
    }
  }, [currentPage, visible]);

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

  const target = Number(pageInput);
  const validPage = Number.isInteger(target) && target >= 1 && target <= TOTAL_MUSHAF_PAGES;

  return (
    <ReaderSheet visible={visible} title="Contents" theme={theme} onClose={onClose} large>
      <SegmentedControl
        options={TAB_OPTIONS}
        selectedId={tab}
        theme={theme}
        onSelect={setTab}
      />

      {tab === 'Surah' && (
        <>
          <View style={[styles.search, { backgroundColor: theme.background, borderColor: theme.border }]}>
            <Search size={18} strokeWidth={1.75} color={theme.textMuted} />
            <TextInput
              accessibilityLabel="Search surahs"
              value={query}
              onChangeText={setQuery}
              placeholder="Search surahs"
              placeholderTextColor={theme.textMuted}
              autoCorrect={false}
              style={[styles.input, { color: theme.textPrimary }]}
            />
          </View>
          <FlatList
            style={styles.list}
            data={surahs}
            keyExtractor={(surah) => String(surah.id)}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={<Text style={[styles.detail, { color: theme.textMuted }]}>No matching surah</Text>}
            renderItem={({ item }) => {
              const selected = current.surahs.includes(item.id);
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => jump(item.startPage)}
                  style={({ pressed }) => [
                    styles.item, { borderBottomColor: theme.border },
                    pressed && { backgroundColor: theme.accentSoft },
                  ]}
                >
                  <View style={[styles.index, { backgroundColor: selected ? t.roseVeil : theme.surfaceElevated }]}>
                    <Text style={[styles.indexText, { color: t.accentText }]}>{item.id}</Text>
                  </View>
                  <View style={styles.fill}>
                    <Text style={[styles.itemTitle, { color: theme.textPrimary }]}>{item.nameSimple}</Text>
                    <Text style={[styles.detail, { color: theme.textMuted }]}>Page {item.startPage} · {item.versesCount} ayahs</Text>
                  </View>
                  <Text style={[styles.arabic, { color: theme.textPrimary }]}>{item.nameArabic}</Text>
                  {selected && <Check size={16} strokeWidth={1.75} color={theme.accent} />}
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
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: item.juz === current.juz }}
              onPress={() => jump(item.page)}
              style={({ pressed }) => [
                styles.item, { borderBottomColor: theme.border },
                pressed && { backgroundColor: theme.accentSoft },
              ]}
            >
              <View style={[styles.index, { backgroundColor: t.roseVeil }]}>
                <Text style={[styles.indexText, { color: t.accentText }]}>{item.juz}</Text>
              </View>
              <View style={styles.fill}>
                <Text style={[styles.itemTitle, { color: theme.textPrimary }]}>Juz {item.juz}</Text>
                <Text style={[styles.detail, { color: theme.textMuted }]}>{getSurahMeta(item.surah)?.nameSimple} · Ayah {item.ayah}</Text>
              </View>
              <Text style={[styles.detail, { color: theme.textMuted }]}>Page {item.page}</Text>
            </Pressable>
          )}
        />
      )}

      {tab === 'Page' && (
        <View style={styles.pageForm}>
          <Text style={[styles.itemTitle, { color: theme.textPrimary }]}>Page number</Text>
          <View style={styles.pageControls}>
            <TextInput
              accessibilityLabel={`Page number, 1 to ${TOTAL_MUSHAF_PAGES}`}
              value={pageInput}
              onChangeText={(text) => setPageInput(text
                .replace(/[٠-٩۰-۹]/g, (digit) => String(ARABIC_DIGITS.indexOf(digit) % 10))
                .replace(/[^0-9]/g, ''))}
              onSubmitEditing={() => { if (validPage) jump(target); }}
              keyboardType="number-pad"
              returnKeyType="go"
              maxLength={3}
              selectTextOnFocus
              style={[styles.pageInput, {
                backgroundColor: theme.background, borderColor: theme.border, color: theme.textPrimary,
              }]}
            />
            <Pressable
              accessibilityRole="button"
              disabled={!validPage}
              onPress={() => jump(target)}
              style={[styles.go, { backgroundColor: validPage ? theme.accent : theme.surfaceElevated }]}
            >
              <Text style={[styles.tabText, { color: validPage ? theme.onAccent : theme.textMuted }]}>Go to page</Text>
            </Pressable>
          </View>
          <Text style={[styles.detail, { color: theme.textMuted }]}>Pages 1–{TOTAL_MUSHAF_PAGES}</Text>
          <View style={[styles.pageStep, { borderTopColor: theme.border }]}>
            <Pressable
              accessibilityRole="button"
              disabled={currentPage === TOTAL_MUSHAF_PAGES}
              onPress={() => jump(currentPage + 1)}
              style={[styles.step, currentPage === TOTAL_MUSHAF_PAGES && styles.disabled]}
            >
              <ArrowLeft size={17} strokeWidth={1.75} color={t.accentText} />
              <Text style={[styles.tabText, { color: t.accentText }]}>Next</Text>
            </Pressable>
            <Text style={[styles.detail, { color: theme.textMuted }]}>Page {currentPage}</Text>
            <Pressable
              accessibilityRole="button"
              disabled={currentPage === 1}
              onPress={() => jump(currentPage - 1)}
              style={[styles.step, currentPage === 1 && styles.disabled]}
            >
              <Text style={[styles.tabText, { color: t.accentText }]}>Previous</Text>
              <ArrowRight size={17} strokeWidth={1.75} color={t.accentText} />
            </Pressable>
          </View>
        </View>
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
  fill: { flex: 1, gap: 3 },
  itemTitle: { fontFamily: FONT_FAMILIES.uiSemiBold, fontSize: 15 },
  detail: { fontFamily: FONT_FAMILIES.uiRegular, fontSize: 12, lineHeight: 17 },
  arabic: { fontFamily: FONT_FAMILIES.arabicUiMedium, fontSize: 18, maxWidth: '38%' },
  pageForm: { gap: 10, paddingTop: 6 },
  pageControls: { flexDirection: 'row', gap: 10 },
  pageInput: {
    flex: 1,
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 17,
    fontVariant: ['tabular-nums'],
  },
  go: { minHeight: 46, borderRadius: RADII.pill, paddingHorizontal: 20, justifyContent: 'center' },
  tabText: { fontFamily: FONT_FAMILIES.uiSemiBold, fontSize: 14 },
  pageStep: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', direction: 'ltr' },
  step: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6 },
  disabled: { opacity: 0.3 },
});
