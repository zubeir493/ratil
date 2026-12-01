import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { X } from 'lucide-react-native';
import {
  TOTAL_MUSHAF_PAGES,
  getJuzStarts,
  getSurahList,
  type SurahMeta,
} from '@/data/mushafRepository';
import type { ThemePalette } from '@/ui/theme';

export interface JumpSheetProps {
  visible: boolean;
  theme: ThemePalette;
  currentPage: number;
  onClose: () => void;
  onJumpToPage: (page: number) => void;
}

type JumpTab = 'surah' | 'juz' | 'page';

export function JumpSheet({
  visible,
  theme,
  currentPage,
  onClose,
  onJumpToPage,
}: JumpSheetProps) {
  const [tab, setTab] = useState<JumpTab>('surah');
  const [query, setQuery] = useState('');
  const [pageInput, setPageInput] = useState(String(currentPage));

  const surahs = useMemo(() => getSurahList(), []);
  const juzs = useMemo(() => getJuzStarts(), []);

  const filteredSurahs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return surahs;
    return surahs.filter(
      (s) =>
        s.nameSimple.toLowerCase().includes(q) ||
        s.nameArabic.includes(query.trim()) ||
        String(s.id) === q
    );
  }, [query, surahs]);

  const jumpPage = (p: number) => {
    const clamped = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, Math.trunc(p)));
    onJumpToPage(clamped);
    onClose();
  };

  const renderSurah = ({ item }: { item: SurahMeta }) => (
    <Pressable
      onPress={() => jumpPage(item.startPage)}
      style={[
        styles.rowItem,
        { borderBottomColor: theme.border },
      ]}
    >
      <View style={[styles.numBadge, { backgroundColor: theme.surfaceElevated }]}>
        <Text style={[styles.numText, { color: theme.accent }]}>{item.id}</Text>
      </View>
      <View style={styles.rowCenter}>
        <Text style={[styles.rowTitle, { color: theme.textPrimary }]}>
          {item.nameSimple}
        </Text>
        <Text style={[styles.rowSub, { color: theme.textMuted }]}>
          {item.versesCount} ayahs · Page {item.startPage}
        </Text>
      </View>
      <Text style={[styles.arabicName, { color: theme.textPrimary }]}>
        {item.nameArabic}
      </Text>
    </Pressable>
  );

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: theme.textPrimary }]}>
              Navigate Mushaf
            </Text>
            <Pressable onPress={onClose} hitSlop={8}>
              <X size={20} strokeWidth={1.5} color={theme.textMuted} />
            </Pressable>
          </View>

          <View
            style={[
              styles.tabs,
              { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
            ]}
          >
            {(['surah', 'juz', 'page'] as JumpTab[]).map((t) => {
              const active = tab === t;
              return (
                <Pressable
                  key={t}
                  onPress={() => setTab(t)}
                  style={[styles.tabBtn, active && { backgroundColor: theme.accent }]}
                >
                  <Text
                    style={[
                      styles.tabText,
                      { color: active ? theme.onAccent : theme.textMuted },
                    ]}
                  >
                    {t === 'surah' ? 'Surah' : t === 'juz' ? 'Part' : 'Page'}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {tab === 'surah' && (
            <>
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search surah name or number..."
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.surfaceElevated,
                    borderColor: theme.border,
                    color: theme.textPrimary,
                  },
                ]}
              />
              <FlatList
                data={filteredSurahs}
                keyExtractor={(s) => String(s.id)}
                renderItem={renderSurah}
                keyboardShouldPersistTaps="handled"
              />
            </>
          )}

          {tab === 'juz' && (
            <FlatList
              data={juzs}
              keyExtractor={(j) => String(j.juz)}
              renderItem={({ item }) => (
                <Pressable
                  onPress={() => jumpPage(item.page)}
                  style={[styles.rowItem, { borderBottomColor: theme.border }]}
                >
                  <View style={[styles.numBadge, { backgroundColor: theme.surfaceElevated }]}>
                    <Text style={[styles.numText, { color: theme.accent }]}>{item.juz}</Text>
                  </View>
                  <View style={styles.rowCenter}>
                    <Text style={[styles.rowTitle, { color: theme.textPrimary }]}>
                      Juz {item.juz}
                    </Text>
                    <Text style={[styles.rowSub, { color: theme.textMuted }]}>
                      Starts at Surah {item.surah}:{item.ayah}
                    </Text>
                  </View>
                  <Text style={[styles.rowSub, { color: theme.textMuted }]}>
                    Page {item.page}
                  </Text>
                </Pressable>
              )}
            />
          )}

          {tab === 'page' && (
            <View style={styles.pageJumpWrap}>
              <Text style={[styles.rowSub, { color: theme.textMuted }]}>
                Enter a Madani Mushaf page (1 – {TOTAL_MUSHAF_PAGES}):
              </Text>
              <View style={styles.pageInputRow}>
                <TextInput
                  value={pageInput}
                  onChangeText={setPageInput}
                  keyboardType="number-pad"
                  maxLength={3}
                  style={[
                    styles.pageInput,
                    {
                      backgroundColor: theme.surfaceElevated,
                      borderColor: theme.border,
                      color: theme.textPrimary,
                    },
                  ]}
                />
                <Pressable
                  onPress={() => {
                    const parsed = Number(pageInput);
                    if (!Number.isNaN(parsed) && parsed >= 1) {
                      jumpPage(parsed);
                    }
                  }}
                  style={[styles.goBtn, { backgroundColor: theme.accent }]}
                >
                  <Text style={[styles.goBtnText, { color: theme.onAccent }]}>
                    Go to Page
                  </Text>
                </Pressable>
              </View>
              <View style={styles.quickRow}>
                {[1, 2, 293, 496, 582, 604].map((p) => (
                  <Pressable
                    key={p}
                    onPress={() => jumpPage(p)}
                    style={[
                      styles.quickChip,
                      {
                        backgroundColor: theme.surfaceElevated,
                        borderColor: theme.border,
                      },
                    ]}
                  >
                    <Text style={[styles.quickChipText, { color: theme.textPrimary }]}>
                      p.{p}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    height: '76%',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 24,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  tabs: {
    flexDirection: 'row',
    borderRadius: 10,
    borderWidth: 1,
    padding: 3,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center',
  },
  tabText: {
    fontSize: 12,
    fontWeight: '700',
  },
  input: {
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13,
  },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  numBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numText: {
    fontSize: 12,
    fontWeight: '700',
  },
  rowCenter: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  rowSub: {
    fontSize: 12,
  },
  arabicName: {
    fontSize: 17,
    fontWeight: '600',
  },
  pageJumpWrap: {
    gap: 14,
    paddingTop: 8,
  },
  pageInputRow: {
    flexDirection: 'row',
    gap: 10,
  },
  pageInput: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 16,
    fontWeight: '600',
  },
  goBtn: {
    height: 44,
    borderRadius: 10,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goBtnText: {
    color: '#0B0F14',
    fontWeight: '700',
    fontSize: 13,
  },
  quickRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  quickChip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  quickChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
