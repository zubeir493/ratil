import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Mic, Search, Square, X } from 'lucide-react-native';
import type { PositionEvent } from '@tilawa/core';
import { useI18n } from '@/i18n/useI18n';
import {
  normalizeArabicSearchForms,
  resolveVoiceSearchResults,
  searchQuranAyahs,
  warmQuranSearchIndex,
  type QuranSearchResult,
} from '@/state/quranSearch';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';
import { ReaderSheet } from './ReaderSheet';

const EMPTY_TOKENS: readonly string[] = [];
const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

function toArabicIndicDigits(value: number): string {
  return String(value).replace(/\d/g, (d) => ARABIC_INDIC_DIGITS[Number(d)] ?? d);
}

function AyahSearchText({
  text,
  ayahNumber,
  queryTokens,
  inkColor,
  accentColor,
  highlightBg,
  highlightText,
}: {
  text: string;
  ayahNumber: number;
  queryTokens: readonly string[];
  inkColor: string;
  accentColor: string;
  highlightBg: string;
  highlightText: string;
}) {
  const words = useMemo(() => text.split(' '), [text]);
  const marker = ` \u06DD${toArabicIndicDigits(ayahNumber)}`;

  if (queryTokens.length === 0) {
    return (
      <Text numberOfLines={3} style={[styles.ayahText, { color: inkColor }]}>
        {text}
        <Text style={{ color: accentColor }}>{marker}</Text>
      </Text>
    );
  }

  return (
    <Text numberOfLines={3} style={[styles.ayahText, { color: inkColor }]}>
      {words.map((word, idx) => {
        const forms = normalizeArabicSearchForms(word);
        const isHit = queryTokens.some(
          (tok) =>
            (forms.stripped && forms.stripped.includes(tok)) ||
            (forms.expanded && forms.expanded.includes(tok))
        );
        return (
          <React.Fragment key={`${idx}:${word}`}>
            {idx > 0 ? ' ' : null}
            {isHit ? (
              <Text style={{ backgroundColor: highlightBg, color: highlightText }}>{word}</Text>
            ) : (
              word
            )}
          </React.Fragment>
        );
      })}
      <Text style={{ color: accentColor }}>{marker}</Text>
    </Text>
  );
}

export interface SearchSheetProps {
  visible: boolean;
  theme: ThemePalette;
  isVoiceSearching: boolean;
  isPreparingModel: boolean;
  recentSearches?: readonly string[];
  onRecordSearch?: (query: string) => void;
  onClose: () => void;
  onJumpToPage: (page: number) => void;
  onStartVoiceSearch: (
    onPosition: (event: PositionEvent) => void,
    onError?: (message: string) => void
  ) => Promise<boolean>;
  onStopVoiceSearch: () => Promise<void>;
}

export function SearchSheet({
  visible,
  theme,
  isVoiceSearching,
  isPreparingModel,
  recentSearches = [],
  onRecordSearch,
  onClose,
  onJumpToPage,
  onStartVoiceSearch,
  onStopVoiceSearch,
}: SearchSheetProps) {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [voiceResults, setVoiceResults] = useState<QuranSearchResult[]>([]);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [startingVoice, setStartingVoice] = useState(false);

  useEffect(() => {
    if (!visible) {
      setQuery('');
      setVoiceResults([]);
      setVoiceError(null);
      setStartingVoice(false);
      return;
    }
    const warmTimer = setTimeout(() => {
      warmQuranSearchIndex();
    }, 60);
    const focusTimer = setTimeout(() => {
      inputRef.current?.focus();
    }, 150);
    return () => {
      clearTimeout(warmTimer);
      clearTimeout(focusTimer);
    };
  }, [visible]);

  const effectiveQuery = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return '';
    if (/^[\d:\/\s٠-٩۰-۹]+$/.test(trimmed)) return query;
    return deferredQuery;
  }, [deferredQuery, query]);

  const textResults = useMemo(() => {
    if (!visible || !effectiveQuery.trim()) return [];
    return searchQuranAyahs(effectiveQuery, 40);
  }, [effectiveQuery, visible]);

  const highlightTokens = useMemo(() => {
    const trimmed = effectiveQuery.trim();
    if (!trimmed || /^[\d:\/\sa-zA-Z'-]+$/.test(trimmed)) return [];
    const forms = normalizeArabicSearchForms(trimmed);
    const set = new Set<string>();
    for (const tok of forms.stripped.split(' ')) {
      if (tok.length >= 2) set.add(tok);
    }
    for (const tok of forms.expanded.split(' ')) {
      if (tok.length >= 2) set.add(tok);
    }
    return Array.from(set);
  }, [effectiveQuery]);

  const activeResults = isVoiceSearching || voiceResults.length > 0 ? voiceResults : textResults;

  const handleClose = () => {
    Keyboard.dismiss();
    setQuery('');
    if (isVoiceSearching || startingVoice) {
      void onStopVoiceSearch();
    }
    onClose();
  };

  const handleToggleVoice = async () => {
    Keyboard.dismiss();
    setVoiceError(null);
    if (isVoiceSearching) {
      await onStopVoiceSearch();
      return;
    }
    if (startingVoice || isPreparingModel) return;
    setStartingVoice(true);
    setVoiceResults([]);
    setQuery('');
    try {
      await onStartVoiceSearch(
        (event) => {
          const matches = resolveVoiceSearchResults(event, 6);
          if (matches.length > 0) {
            setVoiceResults(matches);
          }
        },
        (msg) => {
          setVoiceError(msg);
        }
      );
    } finally {
      setStartingVoice(false);
    }
  };

  const handleSelectResult = (item: QuranSearchResult) => {
    const trimmed = query.trim();
    if (trimmed) {
      onRecordSearch?.(trimmed);
    }
    Keyboard.dismiss();
    setQuery('');
    if (isVoiceSearching || startingVoice) {
      void onStopVoiceSearch();
    }
    onJumpToPage(item.page);
    onClose();
  };

  const voiceBusy = startingVoice || isPreparingModel;
  const tok = getRatilTokens(theme);
  const { dirStyle, textAlign, writingDirection, t, formatSurahName } = useI18n();

  return (
    <ReaderSheet visible={visible} title={t('searchSheet.title')} theme={theme} onClose={handleClose} large>
      <View style={[styles.searchBarRow, dirStyle]}>
        <View
          style={[
            styles.inputWrap,
            { backgroundColor: theme.background, borderColor: theme.border },
          ]}
        >
          <Search size={18} strokeWidth={1.75} color={theme.textMuted} />
          <TextInput
            ref={inputRef}
            accessibilityLabel={t('searchSheet.placeholder')}
            value={query}
            onChangeText={(text) => {
              setQuery(text);
              if (text.trim() && voiceResults.length > 0) {
                setVoiceResults([]);
              }
              if (isVoiceSearching) {
                void onStopVoiceSearch();
              }
            }}
            placeholder={t('searchSheet.placeholder')}
            placeholderTextColor={theme.textMuted}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            onSubmitEditing={() => {
              const trimmed = query.trim();
              if (trimmed && textResults.length > 0) {
                onRecordSearch?.(trimmed);
                if (textResults.length === 1) {
                  handleSelectResult(textResults[0]!);
                } else {
                  Keyboard.dismiss();
                }
              }
            }}
            style={[styles.input, { color: theme.textPrimary, textAlign, writingDirection }]}
          />
          {query.length > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('common.clear')}
              onPress={() => setQuery('')}
              hitSlop={8}
            >
              <X size={16} strokeWidth={1.75} color={theme.textMuted} />
            </Pressable>
          )}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            isVoiceSearching ? t('searchSheet.micStopA11y') : t('searchSheet.micStartA11y')
          }
          accessibilityState={{ busy: voiceBusy, selected: isVoiceSearching }}
          disabled={voiceBusy}
          onPress={() => void handleToggleVoice()}
          style={({ pressed }) => [
            styles.micButton,
            {
              backgroundColor: isVoiceSearching ? theme.accentSoft : theme.accent,
              borderColor: isVoiceSearching ? theme.accent : 'transparent',
            },
            pressed && { opacity: 0.8 },
          ]}
        >
          {voiceBusy ? (
            <ActivityIndicator size="small" color={theme.onAccent} />
          ) : isVoiceSearching ? (
            <Square size={15} fill={theme.accent} color={theme.accent} />
          ) : (
            <Mic size={19} strokeWidth={1.75} color={theme.onAccent} />
          )}
        </Pressable>
      </View>

      {(isVoiceSearching || voiceError) && (
        <View
          style={[
            styles.voiceBanner,
            {
              backgroundColor: voiceError ? theme.errorConfirmedSoft : theme.accentSoft,
              borderColor: voiceError ? theme.errorConfirmed : theme.accent,
            },
          ]}
        >
          <Text
            style={[
              styles.voiceBannerText,
              { color: voiceError ? theme.errorConfirmed : tok.accentText, textAlign },
            ]}
          >
            {voiceError ?? t('searchSheet.listeningBanner')}
          </Text>
        </View>
      )}

      {!query.trim() && activeResults.length === 0 && !isVoiceSearching ? (
        <View style={[styles.emptyState, dirStyle]}>
          <Text style={[styles.hintBody, { color: theme.textMuted, textAlign }]}>
            {t('searchSheet.hintBody')}
          </Text>
          {recentSearches.length > 0 && (
            <View style={styles.recentSection}>
              <Text style={[styles.recentLabel, { color: theme.textMuted, textAlign }]}>
                {t('searchSheet.recent')}
              </Text>
              <View style={styles.quickRow}>
                {recentSearches.map((recent) => (
                  <Pressable
                    key={recent}
                    onPress={() => setQuery(recent)}
                    style={[
                      styles.quickChip,
                      { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
                    ]}
                  >
                    <Text style={[styles.recentChipText, { color: theme.textPrimary }]}>
                      {recent}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}
        </View>
      ) : (
        <FlatList
          style={styles.list}
          data={activeResults}
          keyExtractor={(item) => item.key}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          initialNumToRender={10}
          maxToRenderPerBatch={10}
          windowSize={5}
          removeClippedSubviews={Platform.OS === 'android'}
          ListEmptyComponent={
            <Text style={[styles.emptyText, { color: theme.textMuted, textAlign }]}>
              {isVoiceSearching
                ? t('searchSheet.waitingVoice')
                : t('searchSheet.noResults')}
            </Text>
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${formatSurahName(item.surah)} ${item.surah}:${item.ayah}, ${t('common.pageNum', { page: item.page })}`}
              onPress={() => handleSelectResult(item)}
              style={({ pressed }) => [
                styles.resultCard,
                dirStyle,
                { borderBottomColor: theme.border },
                pressed && { backgroundColor: theme.accentSoft },
              ]}
            >
              <View style={styles.resultTop}>
                <Text style={[styles.resultMeta, { color: tok.accentText, textAlign }]}>
                  {item.matchedBy === 'page'
                    ? `${t('common.pageNum', { page: item.page })} · ${formatSurahName(item.surah)} ${item.surah}:${item.ayah}`
                    : `${formatSurahName(item.surah)} · ${item.surah}:${item.ayah}`}
                </Text>
                <View style={styles.resultBadges}>
                  {item.matchedBy === 'voice' && item.confidence !== undefined && (
                    <View style={[styles.badge, { backgroundColor: theme.accentSoft }]}>
                      <Text style={[styles.badgeText, { color: tok.accentText }]}>
                        {Math.round(item.confidence * 100)}%
                      </Text>
                    </View>
                  )}
                  <View style={[styles.badge, { backgroundColor: theme.surfaceElevated }]}>
                    <Text style={[styles.badgeText, { color: theme.textMuted }]}>
                      {t('common.pageNum', { page: item.page })}
                    </Text>
                  </View>
                </View>
              </View>
              <AyahSearchText
                text={item.text}
                ayahNumber={item.ayah}
                queryTokens={item.matchedBy === 'text' ? highlightTokens : EMPTY_TOKENS}
                inkColor={tok.mushafInk}
                accentColor={tok.brandPrimary}
                highlightBg={theme.accentSoft}
                highlightText={tok.accentText}
              />
            </Pressable>
          )}
        />
      )}
    </ReaderSheet>
  );
}

const styles = StyleSheet.create({
  searchBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  inputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 14,
  },
  input: {
    flex: 1,
    minHeight: 46,
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 15,
  },
  micButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1.25,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voiceBanner: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  voiceBannerText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
  },
  emptyState: {
    paddingVertical: 16,
    gap: 10,
  },
  hintTitle: {
    fontFamily: FONT_FAMILIES.displayMedium,
    fontSize: 18,
    letterSpacing: -0.2,
  },
  hintBody: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 13.5,
    lineHeight: 20,
  },
  quickRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 4,
  },
  quickChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  quickChipText: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
  },
  recentSection: {
    paddingTop: 8,
    gap: 6,
  },
  recentLabel: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11.5,
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  recentChipText: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 12.5,
  },
  list: {
    flex: 1,
    minHeight: 0,
  },
  emptyText: {
    paddingVertical: 20,
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 13,
    textAlign: 'center',
  },
  resultCard: {
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  resultTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  resultMeta: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
  },
  resultBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  badge: {
    borderRadius: RADII.chip,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  ayahText: {
    fontFamily: FONT_FAMILIES.uthmanicHafs,
    fontSize: 22,
    lineHeight: 38,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
});
