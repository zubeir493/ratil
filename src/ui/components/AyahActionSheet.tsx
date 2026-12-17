import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import {
  ArrowLeft,
  ArrowRightLeft,
  BookOpenText,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Image as ImageIcon,
  Languages,
  RefreshCw,
  Share2,
  Sparkles,
  Volume2,
} from 'lucide-react-native';
import { RatilButton, RatilSwitch } from '@/components/ui';
import type { PronunciationNoteSummary } from '@/engine/pronunciation';
import {
  getAyahCommentary,
  type AyahCommentaryKind,
  type AyahCommentaryResult,
} from '@/data/ayahContent';
import { getRatilDatabase } from '@/data/db';
import { getAyahWordsForPreview, getQpcTokensForAyah } from '@/data/mushafRepository';
import {
  getMutashabihatForAyah,
  type MutashabihatCatalogEntry,
  type MutashabihatSlip,
} from '@/hifdh/mutashabihatDetector';
import { formatTajweedRuleLabel, useI18n } from '@/i18n/useI18n';
import { triggerRatilHaptic } from '@/theme/motion';
import { FONT_FAMILIES, RADII, getRatilTokens, normalizeThemeId, type ThemePalette } from '@/theme/tokens';
import {
  AyahSharePngExporter,
  AyahSharePreview,
  type AyahShareCardTheme,
} from './AyahShareCard';
import { QpcGlyphText } from './QpcGlyphText';
import { ReaderSheet } from './ReaderSheet';

export interface AyahSelectionTarget {
  surah: number;
  ayah: number;
  page: number;
}

interface AyahActionSheetProps {
  visible: boolean;
  theme: ThemePalette;
  target: AyahSelectionTarget | null;
  tajweedNote?: PronunciationNoteSummary | null;
  onPlayAyahAudio?: (target: AyahSelectionTarget) => void;
  onClose: () => void;
  onBookmarksChanged: () => void;
  onOpenMutashabihat: (slip: MutashabihatSlip) => void;
}

function toMutashabihatSlip(entry: MutashabihatCatalogEntry): MutashabihatSlip {
  return {
    pairId: entry.pairId,
    sharedContext: entry.sharedContext,
    expected: entry.sideA,
    sibling: entry.sideB,
    matchSource: 'checker_observed',
  };
}

const COMMENTARY_KINDS: readonly AyahCommentaryKind[] = ['translation', 'tafsir'];

function makeInitialFlags(): Record<AyahCommentaryKind, boolean> {
  return { translation: false, tafsir: false };
}

export function AyahActionSheet({
  visible,
  theme,
  target,
  tajweedNote = null,
  onPlayAyahAudio,
  onClose,
  onBookmarksChanged,
  onOpenMutashabihat,
}: AyahActionSheetProps) {
  const tok = getRatilTokens(theme);
  const { language, isRTL, dirStyle, textAlign, t, formatSurahName } = useI18n();

  const [isBookmarked, setIsBookmarked] = useState(false);
  const [togglingBookmark, setTogglingBookmark] = useState(false);
  const [openByKind, setOpenByKind] = useState<Record<AyahCommentaryKind, boolean>>(makeInitialFlags);
  const [loadingByKind, setLoadingByKind] = useState<Record<AyahCommentaryKind, boolean>>(makeInitialFlags);
  const [errorByKind, setErrorByKind] = useState<Record<AyahCommentaryKind, boolean>>(makeInitialFlags);
  const [commentaryByKind, setCommentaryByKind] = useState<
    Partial<Record<AyahCommentaryKind, AyahCommentaryResult>>
  >({});
  const [copiedToast, setCopiedToast] = useState(false);
  const [shareView, setShareView] = useState(false);
  const [shareCardTheme, setShareCardTheme] = useState<AyahShareCardTheme>(() =>
    normalizeThemeId(theme.id)
  );
  const [includeTranslation, setIncludeTranslation] = useState(false);
  const [exportingImageKey, setExportingImageKey] = useState<number | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const surah = target?.surah ?? 1;
  const ayah = target?.ayah ?? 1;

  useEffect(() => {
    if (!visible || !target) return;
    setOpenByKind(makeInitialFlags());
    setLoadingByKind(makeInitialFlags());
    setErrorByKind(makeInitialFlags());
    setCommentaryByKind({});
    setCopiedToast(false);
    setShareView(false);
    setIncludeTranslation(false);
    setExportingImageKey(null);
    setShareCardTheme(normalizeThemeId(theme.id));

    let active = true;
    void (async () => {
      try {
        const db = await getRatilDatabase();
        const saved = await db.isAyahBookmarked(target.surah, target.ayah);
        if (active) setIsBookmarked(saved);
      } catch {
        // ignore prefill failure
      }
    })();

    return () => {
      active = false;
    };
  }, [target, theme.id, visible]);

  const qpcTokens = useMemo(() => {
    if (!target) return [];
    return getQpcTokensForAyah(target.surah, target.ayah, {
      includeMarker: true,
      pageHint: target.page,
    });
  }, [target]);

  const plainArabicText = useMemo(() => {
    if (!target) return '';
    return getAyahWordsForPreview(target.surah, target.ayah, target.page)
      .words.map((w) => w.text)
      .join(' ');
  }, [target]);

  const similarEntries = useMemo(() => {
    if (!target) return [];
    return getMutashabihatForAyah(target.surah, target.ayah);
  }, [target]);

  const loadCommentary = useCallback(
    async (kind: AyahCommentaryKind) => {
      if (!target || loadingByKind[kind]) return null;
      setLoadingByKind((prev) => ({ ...prev, [kind]: true }));
      setErrorByKind((prev) => ({ ...prev, [kind]: false }));
      try {
        const res = await getAyahCommentary({
          surah: target.surah,
          ayah: target.ayah,
          kind,
        });
        setCommentaryByKind((prev) => ({ ...prev, [kind]: res }));
        return res;
      } catch {
        setErrorByKind((prev) => ({ ...prev, [kind]: true }));
        return null;
      } finally {
        setLoadingByKind((prev) => ({ ...prev, [kind]: false }));
      }
    },
    [loadingByKind, target]
  );

  const handleToggleCommentary = useCallback(
    (kind: AyahCommentaryKind) => {
      triggerRatilHaptic('selection');
      const nextOpen = !openByKind[kind];
      setOpenByKind((prev) => ({ ...prev, [kind]: nextOpen }));
      if (nextOpen && !commentaryByKind[kind] && !loadingByKind[kind]) {
        void loadCommentary(kind);
      }
    },
    [commentaryByKind, loadCommentary, loadingByKind, openByKind]
  );

  const handleToggleBookmark = useCallback(async () => {
    if (!target || togglingBookmark) return;
    setTogglingBookmark(true);
    try {
      triggerRatilHaptic('selection');
      const db = await getRatilDatabase();
      const next = await db.toggleAyahBookmark({
        surah: target.surah,
        ayah: target.ayah,
        pageNumber: target.page,
      });
      setIsBookmarked(next);
      onBookmarksChanged();
    } finally {
      setTogglingBookmark(false);
    }
  }, [onBookmarksChanged, target, togglingBookmark]);

  const handleCopy = useCallback(async () => {
    if (!target) return;
    const surahName = formatSurahName(target.surah);
    const payload = `${plainArabicText}\n(${surahName} ${target.surah}:${target.ayah})`;
    try {
      await Clipboard.setStringAsync(payload);
    } catch {
      // Fallback cleanly if clipboard native bridge is unavailable
    }
    triggerRatilHaptic('success');
    setCopiedToast(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedToast(false), 1800);
  }, [formatSurahName, plainArabicText, target]);

  const resolveCommentaryForShare = useCallback(
    async (kind: AyahCommentaryKind): Promise<string | null> => {
      const existing = commentaryByKind[kind]?.text;
      if (existing) return existing;
      const commentary = await loadCommentary(kind);
      return commentary?.text ?? null;
    },
    [commentaryByKind, loadCommentary]
  );

  const handleToggleShareTranslation = useCallback(
    async (enabled: boolean) => {
      setIncludeTranslation(enabled);
      if (enabled && !commentaryByKind.translation && !loadingByKind.translation) {
        await loadCommentary('translation');
      }
    },
    [commentaryByKind, loadCommentary, loadingByKind]
  );

  const activeShareKind: AyahCommentaryKind | null = includeTranslation ? 'translation' : null;
  const activeShareText = activeShareKind ? commentaryByKind.translation?.text ?? null : null;

  const handleShareAsText = useCallback(async () => {
    if (!target) return;
    triggerRatilHaptic('selection');
    const surahName = formatSurahName(target.surah);
    const extra = activeShareKind ? await resolveCommentaryForShare(activeShareKind) : null;
    const parts = [plainArabicText];
    if (extra) {
      parts.push('', extra);
    }
    parts.push('', `(${surahName} ${target.surah}:${target.ayah})`);
    try {
      await Share.share({ message: parts.join('\n') });
    } catch {
      // ignore cancelled share sheet
    }
  }, [activeShareKind, formatSurahName, plainArabicText, resolveCommentaryForShare, target]);

  const handleShareAsImage = useCallback(async () => {
    if (!target || exportingImageKey !== null) return;
    triggerRatilHaptic('selection');
    if (activeShareKind && !commentaryByKind[activeShareKind] && !loadingByKind[activeShareKind]) {
      await loadCommentary(activeShareKind);
    }
    setExportingImageKey(Date.now());
  }, [
    activeShareKind,
    commentaryByKind,
    exportingImageKey,
    loadCommentary,
    loadingByKind,
    target,
  ]);

  const surahLabel = formatSurahName(surah);
  const title = shareView
    ? t('ayahSheet.shareCardTitle')
    : t('ayahSheet.title', { surah: surahLabel, ayah });

  return (
    <ReaderSheet visible={visible && target !== null} title={title} theme={theme} onClose={onClose}>
      <ScrollView
        bounces={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollBody}
      >
        {shareView ? (
          <View style={[styles.stack, dirStyle]}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerRatilHaptic('selection');
                setShareView(false);
              }}
              style={styles.backToActionsRow}
            >
              <ArrowLeft
                size={15}
                strokeWidth={2}
                color={tok.accentText}
                style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined}
              />
              <Text style={[styles.backToActionsText, { color: tok.accentText }]}>
                {t('ayahSheet.title', { surah: surahLabel, ayah })}
              </Text>
            </Pressable>

            <AyahSharePreview
              surah={surah}
              ayah={ayah}
              cardTheme={shareCardTheme}
              qpcTokens={qpcTokens}
              commentaryText={activeShareText}
              commentaryKind={activeShareKind}
              surahName={surahLabel}
            />

            <View
              style={[
                styles.insetGroupCard,
                { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
              ]}
            >
              <View style={styles.shareOptRow}>
                <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                  {t('ayahSheet.cardStyleLabel')}
                </Text>
                <View style={styles.pillGroup}>
                  {(['ivory', 'night'] as const).map((mode) => {
                    const active = shareCardTheme === mode;
                    return (
                      <Pressable
                        key={mode}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        onPress={() => {
                          triggerRatilHaptic('selection');
                          setShareCardTheme(mode);
                        }}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? tok.brandPrimary : tok.surfaceChrome,
                            borderColor: active ? tok.brandPrimary : tok.hairline,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            { color: active ? tok.onBrand : tok.textSecondary },
                          ]}
                        >
                          {mode === 'night' ? t('settings.themeNight') : t('settings.themeIvory')}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={[styles.shareOptHairline, { backgroundColor: tok.hairline }]} />

              <View style={styles.shareOptRow}>
                <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                  {t('ayahSheet.includeTranslationLabel')}
                </Text>
                <RatilSwitch
                  value={includeTranslation}
                  theme={theme}
                  accessibilityLabel={t('ayahSheet.includeTranslationLabel')}
                  onValueChange={(enabled) => void handleToggleShareTranslation(enabled)}
                />
              </View>
            </View>

            <View style={styles.shareBtnStack}>
              <RatilButton
                label={
                  exportingImageKey !== null
                    ? t('ayahSheet.preparingImage')
                    : t('ayahSheet.shareAsImage')
                }
                theme={theme}
                variant="primary"
                disabled={exportingImageKey !== null}
                icon={
                  exportingImageKey !== null ? (
                    <ActivityIndicator size="small" color={tok.onBrand} />
                  ) : (
                    <ImageIcon size={16} strokeWidth={2} color={tok.onBrand} />
                  )
                }
                onPress={() => void handleShareAsImage()}
                fullWidth
              />
              <RatilButton
                label={t('ayahSheet.shareAsText')}
                theme={theme}
                variant="outline"
                onPress={() => void handleShareAsText()}
                fullWidth
              />
            </View>

            {exportingImageKey !== null && target ? (
              <AyahSharePngExporter
                requestKey={exportingImageKey}
                surah={target.surah}
                ayah={target.ayah}
                surahName={surahLabel}
                cardTheme={shareCardTheme}
                qpcTokens={qpcTokens}
                commentaryText={activeShareText}
                commentaryRtl={false}
                footerLabel={t('ayahSheet.sharedWithRatil')}
                footerRtl={isRTL}
                dialogTitle={t('ayahSheet.title', { surah: surahLabel, ayah: target.ayah })}
                onDone={() => setExportingImageKey(null)}
                onError={() => {
                  setExportingImageKey(null);
                  void handleShareAsText();
                }}
              />
            ) : null}
          </View>
        ) : (
          <View style={[styles.stack, dirStyle]}>
            {tajweedNote && target && tajweedNote.surah === surah && tajweedNote.ayah === ayah ? (
              <View
                style={[
                  styles.tajweedCard,
                  { backgroundColor: tok.goldTintBg, borderColor: tok.goldTintBorder },
                ]}
              >
                <View style={styles.tajweedCardHeader}>
                  <View style={styles.tajweedBadgeRow}>
                    <Sparkles size={14} strokeWidth={1.9} color={tok.brandGold} />
                    <Text style={[styles.tajweedCardTitle, { color: tok.brandGoldText }]}>
                      {t('tajweed.noteCardTitle')} ·{' '}
                      {formatTajweedRuleLabel(tajweedNote.ruleGroup, language)}
                    </Text>
                  </View>
                </View>
                <Text style={[styles.tajweedCardBody, { color: tok.mushafInk, textAlign }]}>
                  {tajweedNote.ruleGroup === 'madd' && tajweedNote.madd
                    ? t('tajweed.descMaddMeasured', {
                        held: tajweedNote.madd.held.toFixed(1).replace(/\.0$/, ''),
                        min: tajweedNote.madd.expected.min,
                      })
                    : t(
                        tajweedNote.ruleGroup === 'makharij'
                          ? 'tajweed.descMakharij'
                          : tajweedNote.ruleGroup === 'harakat'
                            ? 'tajweed.descHarakat'
                            : tajweedNote.ruleGroup === 'shadda'
                              ? 'tajweed.descShadda'
                              : tajweedNote.ruleGroup === 'madd'
                                ? 'tajweed.descMadd'
                                : tajweedNote.ruleGroup === 'tafkheem'
                                  ? 'tajweed.descTafkheem'
                                  : tajweedNote.ruleGroup === 'ghunna'
                                    ? 'tajweed.descGhunna'
                                    : 'tajweed.descQalqalah'
                      )}
                </Text>
                {onPlayAyahAudio ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('tajweed.playAyahAudio')}
                    onPress={() => {
                      triggerRatilHaptic('selection');
                      onPlayAyahAudio(target);
                    }}
                    style={({ pressed }) => [
                      styles.tajweedPlayBtn,
                      { backgroundColor: tok.brandPrimary },
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Volume2 size={15} strokeWidth={2} color={tok.onBrand} />
                    <Text style={[styles.tajweedPlayBtnText, { color: tok.onBrand }]}>
                      {t('tajweed.playAyahAudio')}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {/* Arabic Ayah Preview in authentic QUL Mushaf Glyph Font */}
            <View
              style={[
                styles.previewCard,
                { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
              ]}
            >
              {qpcTokens.length > 0 ? (
                <QpcGlyphText
                  items={qpcTokens}
                  theme={theme}
                  fontSize={22}
                  lineHeight={40}
                  maxLines={6}
                  align="right"
                />
              ) : (
                <Text style={[styles.fallbackArabic, { color: tok.mushafInk }]}>
                  {plainArabicText}
                </Text>
              )}
            </View>

            {/* Primary Action Strip: Bookmark | Copy | Share */}
            <View style={styles.quickActionsRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isBookmarked ? t('ayahSheet.bookmarked') : t('ayahSheet.bookmark')}
                onPress={() => void handleToggleBookmark()}
                style={({ pressed }) => [
                  styles.quickActionTile,
                  {
                    backgroundColor: isBookmarked ? tok.roseVeilStrong : tok.mushafPaper,
                    borderColor: isBookmarked ? tok.brandPrimary : tok.hairline,
                  },
                  pressed && { opacity: 0.8 },
                ]}
              >
                <Bookmark
                  size={18}
                  strokeWidth={1.85}
                  color={isBookmarked ? tok.brandPrimary : tok.mushafInk}
                  fill={isBookmarked ? tok.brandPrimary : 'none'}
                />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={[
                    styles.quickActionLabel,
                    { color: isBookmarked ? tok.accentText : tok.mushafInk },
                  ]}
                >
                  {isBookmarked ? t('ayahSheet.bookmarked') : t('ayahSheet.bookmark')}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={copiedToast ? t('ayahSheet.copied') : t('ayahSheet.copy')}
                onPress={() => void handleCopy()}
                style={({ pressed }) => [
                  styles.quickActionTile,
                  {
                    backgroundColor: copiedToast ? tok.correctSoft : tok.mushafPaper,
                    borderColor: copiedToast ? tok.correctBorder : tok.hairline,
                  },
                  pressed && { opacity: 0.8 },
                ]}
              >
                {copiedToast ? (
                  <Check size={18} strokeWidth={2.1} color={tok.correctText} />
                ) : (
                  <Copy size={18} strokeWidth={1.85} color={tok.mushafInk} />
                )}
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={[
                    styles.quickActionLabel,
                    { color: copiedToast ? tok.correctText : tok.mushafInk },
                  ]}
                >
                  {copiedToast ? t('ayahSheet.copied') : t('ayahSheet.copy')}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('ayahSheet.share')}
                onPress={() => {
                  triggerRatilHaptic('selection');
                  setShareView(true);
                }}
                style={({ pressed }) => [
                  styles.quickActionTile,
                  { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
                  pressed && { backgroundColor: tok.roseVeil },
                ]}
              >
                <Share2 size={18} strokeWidth={1.85} color={tok.mushafInk} />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={[styles.quickActionLabel, { color: tok.mushafInk }]}
                >
                  {t('ayahSheet.share')}
                </Text>
              </Pressable>
            </View>

            {copiedToast && (
              <View
                style={[
                  styles.toastBanner,
                  { backgroundColor: tok.correctSoft, borderColor: tok.correctBorder },
                ]}
              >
                <Check size={14} strokeWidth={2.2} color={tok.correctText} />
                <Text style={[styles.toastText, { color: tok.correctText }]}>
                  {t('ayahSheet.copiedToast', {
                    surah: surahLabel,
                    ref: `${surah}:${ayah}`,
                  })}
                </Text>
              </View>
            )}

            {/* Inset-Grouped Depth Actions: Translation, Tafseer & Similar Verses */}
            <View
              style={[
                styles.insetGroupCard,
                { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
              ]}
            >
              {COMMENTARY_KINDS.map((kind, kindIdx) => {
                const isOpen = openByKind[kind];
                const isLoading = loadingByKind[kind];
                const isError = errorByKind[kind];
                const entry = commentaryByKind[kind];
                const isTafsir = kind === 'tafsir';
                const rowTitleKey = isTafsir
                  ? 'ayahSheet.tafsirTitle'
                  : 'ayahSheet.translationTitle';
                const rowAuthorKey = isTafsir
                  ? 'ayahSheet.tafsirAuthor'
                  : 'ayahSheet.translationAuthor';
                const RowIcon = isTafsir ? BookOpenText : Languages;

                return (
                  <React.Fragment key={kind}>
                    {kindIdx > 0 && (
                      <View style={[styles.alignedHairline, { backgroundColor: tok.hairline }]} />
                    )}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded: isOpen }}
                      onPress={() => handleToggleCommentary(kind)}
                      style={({ pressed }) => [
                        styles.insetRow,
                        pressed && { backgroundColor: tok.roseVeil },
                      ]}
                    >
                      <View style={[styles.rowIconBadge, { backgroundColor: tok.roseVeil }]}>
                        <RowIcon size={16} strokeWidth={1.85} color={tok.accentText} />
                      </View>
                      <View style={styles.rowTextCol}>
                        <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                          {t(rowTitleKey)}
                        </Text>
                        <Text style={[styles.rowSub, { color: tok.textMuted, textAlign }]}>
                          {t(rowAuthorKey)}
                        </Text>
                      </View>
                      <ChevronDown
                        size={16}
                        strokeWidth={1.9}
                        color={tok.textMuted}
                        style={{ transform: [{ rotate: isOpen ? '180deg' : '0deg' }] }}
                      />
                    </Pressable>

                    {isOpen && (
                      <View
                        style={[
                          styles.commentaryBody,
                          { borderTopColor: tok.hairline, backgroundColor: tok.surfaceChrome },
                        ]}
                      >
                        {isLoading ? (
                          <View style={styles.loadingRow}>
                            <ActivityIndicator size="small" color={tok.brandPrimary} />
                            <Text style={[styles.rowSub, { color: tok.textMuted }]}>
                              {t('ayahSheet.loadingCommentary')}
                            </Text>
                          </View>
                        ) : isError ? (
                          <View style={styles.offlineBox}>
                            <Text style={[styles.offlineText, { color: tok.textMuted, textAlign }]}>
                              {t(isTafsir ? 'ayahSheet.unavailableTafsir' : 'ayahSheet.unavailableTranslation')}
                            </Text>
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => void loadCommentary(kind)}
                              style={({ pressed }) => [
                                styles.retryBtn,
                                { backgroundColor: tok.roseVeil, borderColor: tok.roseVeilBorder },
                                pressed && { opacity: 0.78 },
                              ]}
                            >
                              <RefreshCw size={13} strokeWidth={1.9} color={tok.accentText} />
                              <Text style={[styles.retryBtnText, { color: tok.accentText }]}>
                                {t('common.retry')}
                              </Text>
                            </Pressable>
                          </View>
                        ) : entry ? (
                          <View style={styles.commentaryTextStack}>
                            {entry.resolvedFromAyah !== undefined && (
                              <Text style={[styles.groupedNote, { color: tok.brandGoldText, textAlign }]}>
                                {t('ayahSheet.groupedAyahNote', { ayah: entry.resolvedFromAyah })}
                              </Text>
                            )}
                            <Text
                              selectable
                              style={[
                                styles.commentaryText,
                                isTafsir
                                  ? {
                                      fontFamily: FONT_FAMILIES.arabicUiRegular,
                                      fontSize: 15.5,
                                      lineHeight: 28,
                                      writingDirection: 'rtl',
                                      textAlign: 'right',
                                    }
                                  : {
                                      fontFamily: FONT_FAMILIES.uiRegular,
                                      fontSize: 14.5,
                                      lineHeight: 22.5,
                                      writingDirection: 'ltr',
                                      textAlign: 'left',
                                    },
                                { color: tok.mushafInk },
                              ]}
                            >
                              {entry.text}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    )}
                  </React.Fragment>
                );
              })}

              <View style={[styles.alignedHairline, { backgroundColor: tok.hairline }]} />

              {/* Row 2: Similar Verses (Mutashabihat) */}
              {similarEntries.length > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('ayahSheet.similarVerses')}
                  onPress={() => {
                    triggerRatilHaptic('selection');
                    onOpenMutashabihat(toMutashabihatSlip(similarEntries[0]!));
                  }}
                  style={({ pressed }) => [
                    styles.insetRow,
                    pressed && { backgroundColor: tok.roseVeil },
                  ]}
                >
                  <View style={[styles.rowIconBadge, { backgroundColor: tok.goldTintBg }]}>
                    <ArrowRightLeft size={16} strokeWidth={1.85} color={tok.brandGoldText} />
                  </View>
                  <View style={styles.rowTextCol}>
                    <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                      {t('ayahSheet.similarVerses')}
                    </Text>
                    <Text style={[styles.rowSub, { color: tok.textMuted, textAlign }]}>
                      {formatSurahName(similarEntries[0]!.sideB.surah)}{' '}
                      {similarEntries[0]!.sideB.surah}:{similarEntries[0]!.sideB.ayah}
                    </Text>
                  </View>
                  <ChevronRight
                    size={16}
                    strokeWidth={1.85}
                    color={tok.textMuted}
                    style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined}
                  />
                </Pressable>
              ) : (
                <View style={styles.insetRow}>
                  <View style={[styles.rowIconBadge, { backgroundColor: tok.surfaceElevated }]}>
                    <ArrowRightLeft size={16} strokeWidth={1.75} color={tok.textMuted} />
                  </View>
                  <View style={styles.rowTextCol}>
                    <Text style={[styles.rowTitle, { color: tok.mushafInk, textAlign }]}>
                      {t('ayahSheet.similarVerses')}
                    </Text>
                    <Text style={[styles.rowSub, { color: tok.textMuted, textAlign }]}>
                      {t('ayahSheet.noSimilarRecorded')}
                    </Text>
                  </View>
                </View>
              )}
            </View>
          </View>
        )}
      </ScrollView>
    </ReaderSheet>
  );
}

const styles = StyleSheet.create({
  scrollBody: {
    paddingBottom: 6,
  },
  stack: {
    gap: 14,
  },
  previewCard: {
    borderRadius: RADII.card,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  fallbackArabic: {
    fontFamily: FONT_FAMILIES.uthmanicHafs,
    fontSize: 21,
    lineHeight: 38,
    writingDirection: 'rtl',
    textAlign: 'right',
  },
  quickActionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  quickActionTile: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 11,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  quickActionLabel: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
    lineHeight: 16,
  },
  toastBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
    paddingVertical: 7,
    paddingHorizontal: 14,
    alignSelf: 'center',
  },
  toastText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
    lineHeight: 17,
  },
  insetGroupCard: {
    borderRadius: RADII.card,
    borderWidth: 1,
    overflow: 'hidden',
  },
  insetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 12,
  },
  rowIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowTitle: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 14.5,
    lineHeight: 20,
  },
  rowSub: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12.5,
    lineHeight: 17.5,
  },
  alignedHairline: {
    height: StyleSheet.hairlineWidth,
    marginStart: 60,
  },
  commentaryBody: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 15,
    paddingVertical: 14,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  offlineBox: {
    gap: 10,
    alignItems: 'flex-start',
  },
  offlineText: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 13,
    lineHeight: 20,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  retryBtnText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
    lineHeight: 17,
  },
  commentaryTextStack: {
    gap: 6,
  },
  groupedNote: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 11.5,
    lineHeight: 16,
  },
  commentaryText: {
    width: '100%',
  },
  backToActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingVertical: 2,
  },
  backToActionsText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13,
    lineHeight: 18,
  },
  shareOptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 15,
    paddingVertical: 12,
    gap: 12,
  },
  shareOptHairline: {
    height: StyleSheet.hairlineWidth,
    marginStart: 15,
  },
  pillGroup: {
    flexDirection: 'row',
    gap: 6,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADII.chip,
    borderWidth: 1,
  },
  chipText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
    lineHeight: 18,
  },
  shareBtnStack: {
    gap: 8,
  },
  tajweedCard: {
    borderWidth: 1,
    borderRadius: RADII.card,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
  },
  tajweedCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  tajweedBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tajweedCardTitle: {
    fontFamily: FONT_FAMILIES.uiBold,
    fontSize: 12.5,
    lineHeight: 18,
  },
  tajweedCardBody: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 13,
    lineHeight: 19,
  },
  tajweedPlayBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: RADII.pill,
  },
  tajweedPlayBtnText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
    lineHeight: 18,
  },
});
