import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ArrowLeft, ArrowRight, Check, Search } from 'lucide-react-native';
import {
  TOTAL_MUSHAF_PAGES, getJuzStarts, getPageMeta, getSurahList, getSurahMeta,
} from '@/data/mushafRepository';
import type { ThemePalette } from '@/ui/theme';
import { ReaderSheet } from './ReaderSheet';

interface JumpSheetProps {
  visible: boolean;
  theme: ThemePalette;
  currentPage: number;
  onClose: () => void;
  onJumpToPage: (page: number) => void;
}

const TABS = ['Surah', 'Juz', 'Page'] as const;
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹';

export function JumpSheet({ visible, theme, currentPage, onClose, onJumpToPage }: JumpSheetProps) {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Surah');
  const [query, setQuery] = useState('');
  const [pageInput, setPageInput] = useState(String(currentPage));
  const current = getPageMeta(currentPage);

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
      <View style={[styles.tabs, { backgroundColor: theme.surfaceElevated }]}>
        {TABS.map((name) => {
          const active = tab === name;
          return (
            <Pressable
              key={name}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setTab(name)}
              style={[
                styles.tab, active && { backgroundColor: theme.background },
              ]}
            >
              <Text style={[styles.tabText, { color: active ? theme.accent : theme.textMuted }]}>{name}</Text>
            </Pressable>
          );
        })}
      </View>

      {tab === 'Surah' && (
        <>
          <View style={[styles.search, { backgroundColor: theme.background, borderColor: theme.border }]}>
            <Search size={19} strokeWidth={1.7} color={theme.textMuted} />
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
                  <View style={[styles.index, { backgroundColor: selected ? theme.accentSoft : theme.surfaceElevated }]}>
                    <Text style={[styles.indexText, { color: theme.accent }]}>{item.id}</Text>
                  </View>
                  <View style={styles.fill}>
                    <Text style={[styles.itemTitle, { color: theme.textPrimary }]}>{item.nameSimple}</Text>
                    <Text style={[styles.detail, { color: theme.textMuted }]}>Page {item.startPage} · {item.versesCount} ayahs</Text>
                  </View>
                  <Text style={[styles.arabic, { color: theme.textPrimary }]}>{item.nameArabic}</Text>
                  {selected && <Check size={16} strokeWidth={2} color={theme.accent} />}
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
              <View style={[styles.index, { backgroundColor: theme.accentSoft }]}>
                <Text style={[styles.indexText, { color: theme.accent }]}>{item.juz}</Text>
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
              <ArrowLeft size={17} color={theme.accent} />
              <Text style={[styles.tabText, { color: theme.accent }]}>Next</Text>
            </Pressable>
            <Text style={[styles.detail, { color: theme.textMuted }]}>Page {currentPage}</Text>
            <Pressable
              accessibilityRole="button"
              disabled={currentPage === 1}
              onPress={() => jump(currentPage - 1)}
              style={[styles.step, currentPage === 1 && styles.disabled]}
            >
              <Text style={[styles.tabText, { color: theme.accent }]}>Previous</Text>
              <ArrowRight size={17} color={theme.accent} />
            </Pressable>
          </View>
        </View>
      )}
    </ReaderSheet>
  );
}

const styles = StyleSheet.create({
  tabs: { padding: 4, borderRadius: 15, flexDirection: 'row' },
  tab: { flex: 1, minHeight: 43, alignItems: 'center', justifyContent: 'center', borderRadius: 11 },
  tabText: { fontSize: 14, fontWeight: '700' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderWidth: 1, borderRadius: 14 },
  input: { flex: 1, minHeight: 46, fontSize: 15 },
  list: { flex: 1, minHeight: 0 },
  item: { flexDirection: 'row', alignItems: 'center', minHeight: 64, gap: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  index: { width: 35, height: 35, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  indexText: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  fill: { flex: 1, gap: 3 },
  itemTitle: { fontSize: 15, fontWeight: '700' },
  detail: { fontSize: 12, lineHeight: 17 },
  arabic: { fontSize: 18, maxWidth: '38%' },
  pageForm: { gap: 8 },
  pageControls: { flexDirection: 'row', gap: 10 },
  pageInput: { flex: 1, minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 17 },
  go: { minHeight: 48, borderRadius: 12, paddingHorizontal: 16, justifyContent: 'center' },
  pageStep: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', direction: 'ltr' },
  step: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6 },
  disabled: { opacity: 0.3 },
});
