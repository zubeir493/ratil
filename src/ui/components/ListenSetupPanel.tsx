import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Check, ChevronDown, Download, Trash2 } from 'lucide-react-native';
import {
  QARI_CATALOG,
  getQariById,
  type QariDownloadProgress,
  type SurahDownloadStats,
  type WholeQuranDownloadStats,
} from '@/audio/qariAudio';
import {
  AYAH_REPEAT_OPTIONS,
  PLAYBACK_SPEED_OPTIONS,
  formatAyahRepeatLabel,
  formatSpeedLabel,
  type AyahRepeatOption,
  type PlaybackSpeedOption,
} from '@/audio/qariPlaybackEngine';
import { RatilSwitch, SegmentedControl } from '@/components/ui';
import type {
  AyahRangeSelection,
  ReciteTargetScope,
  ResolvedReciteTarget,
} from '@/hifdh/reciteTarget';
import { useI18n } from '@/i18n/useI18n';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';
import { TargetRangeSection } from './TargetRangeSection';

export interface ListenSetupPanelProps {
  theme: ThemePalette;
  qariId: string;
  playbackSpeed: PlaybackSpeedOption;
  repeatPerAyah: AyahRepeatOption;
  loopRange: boolean;
  echoPauseEnabled: boolean;
  scope: ReciteTargetScope;
  ayahRange: AyahRangeSelection;
  targetSurahId: number;
  pageSurahs: readonly number[];
  target: ResolvedReciteTarget;
  activeSurahForDownload: number;
  surahDownloadStats: SurahDownloadStats;
  wholeQuranDownloadStats: WholeQuranDownloadStats;
  downloadProgress: QariDownloadProgress | null;
  onSelectQari: (id: string) => void;
  onChangeSpeed: (speed: PlaybackSpeedOption) => void;
  onChangeRepeatPerAyah: (repeat: AyahRepeatOption) => void;
  onToggleLoopRange: () => void;
  onToggleEchoPause: () => void;
  onChangeScope: (scope: ReciteTargetScope) => void;
  onChangeAyahRange: (range: AyahRangeSelection) => void;
  onChangeTargetSurah: (surahId: number) => void;
  onDownloadSurah: () => void;
  onDownloadWholeQuran: () => void;
  onCancelDownload: () => void;
  onDeleteDownloads: () => void;
  onRefreshStats?: () => void;
}

const SPEED_SEGMENTS = PLAYBACK_SPEED_OPTIONS.map((s) => ({
  id: String(s),
  label: formatSpeedLabel(s),
}));

const REPEAT_SEGMENTS = AYAH_REPEAT_OPTIONS.map((r) => ({
  id: String(r),
  label: formatAyahRepeatLabel(r),
}));

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (mb >= 100) return `${Math.round(mb)} MB`;
  return `${mb.toFixed(1)} MB`;
}

export function ListenSetupPanel({
  theme,
  qariId,
  playbackSpeed,
  repeatPerAyah,
  loopRange,
  echoPauseEnabled,
  scope,
  ayahRange,
  targetSurahId,
  pageSurahs,
  target,
  activeSurahForDownload,
  surahDownloadStats,
  wholeQuranDownloadStats,
  downloadProgress,
  onSelectQari,
  onChangeSpeed,
  onChangeRepeatPerAyah,
  onToggleLoopRange,
  onToggleEchoPause,
  onChangeScope,
  onChangeAyahRange,
  onChangeTargetSurah,
  onDownloadSurah,
  onDownloadWholeQuran,
  onCancelDownload,
  onDeleteDownloads,
  onRefreshStats,
}: ListenSetupPanelProps) {
  const tok = getRatilTokens(theme);
  const { language, dirStyle, textAlign, t, formatSurahName } = useI18n();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const selectedQari = getQariById(qariId);
  const selectedQariName = language === 'ar' ? selectedQari.nameAr : selectedQari.shortName;
  const activeSurahLabel = formatSurahName(activeSurahForDownload);

  useEffect(() => {
    setConfirmClear(false);
  }, [qariId]);

  useEffect(() => {
    if (!onRefreshStats) return;
    const timer = setTimeout(() => {
      onRefreshStats();
    }, 0);
    return () => clearTimeout(timer);
  }, [activeSurahForDownload, onRefreshStats, qariId]);

  const isDownloadingThisQari =
    downloadProgress?.active === true && downloadProgress.reciterId === qariId;
  const downloadPercent =
    isDownloadingThisQari && downloadProgress.total > 0
      ? Math.round((downloadProgress.completed / downloadProgress.total) * 100)
      : 0;

  return (
    <View style={[styles.container, dirStyle]}>
      <TargetRangeSection
        theme={theme}
        scope={scope}
        ayahRange={ayahRange}
        targetSurahId={targetSurahId}
        pageSurahs={pageSurahs}
        target={target}
        onChangeScope={onChangeScope}
        onChangeAyahRange={onChangeAyahRange}
        onChangeTargetSurah={onChangeTargetSurah}
      />

      <View
        style={[
          styles.card,
          { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
        ]}
      >
        <View style={styles.controlBlock}>
          <Text style={[styles.blockLabel, { color: tok.textMuted, textAlign }]}>
            {t('listenSetup.reciter')}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={selectedQariName}
            accessibilityState={{ expanded: pickerOpen }}
            onPress={() => setPickerOpen((open) => !open)}
            style={({ pressed }) => [
              styles.selectTrigger,
              {
                backgroundColor: tok.surfaceChrome,
                borderColor: pickerOpen ? tok.brandPrimary : tok.borderStrong,
              },
              pressed && { backgroundColor: tok.roseVeil, borderColor: tok.brandPrimary },
            ]}
          >
            <Text style={[styles.selectPrimary, { color: tok.mushafInk, textAlign }]}>
              {selectedQariName}
            </Text>
            <ChevronDown
              size={18}
              strokeWidth={1.9}
              color={tok.brandPrimary}
              style={{ transform: [{ rotate: pickerOpen ? '180deg' : '0deg' }] }}
            />
          </Pressable>

          {pickerOpen ? (
            <View style={styles.dropdownList}>
              {QARI_CATALOG.map((reciter) => {
                const selected = reciter.id === qariId;
                const displayName = language === 'ar' ? reciter.nameAr : reciter.shortName;
                return (
                  <Pressable
                    key={reciter.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    onPress={() => {
                      setPickerOpen(false);
                      onSelectQari(reciter.id);
                    }}
                    style={({ pressed }) => [
                      styles.qariRow,
                      {
                        backgroundColor: selected ? tok.roseVeil : tok.surfaceChrome,
                        borderColor: selected ? tok.brandPrimary : tok.hairline,
                      },
                      pressed && !selected && { opacity: 0.85 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.qariEn,
                        { color: selected ? tok.accentText : tok.mushafInk, textAlign },
                      ]}
                    >
                      {displayName}
                    </Text>
                    {selected ? (
                      <Check size={17} strokeWidth={2.2} color={tok.brandPrimary} />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {selectedQari.supportsAyahTiming === false ? (
            <Text style={[styles.qariNote, { color: tok.textMuted, textAlign }]}>
              {t('listenSetup.fullSurahNote')}
            </Text>
          ) : null}
        </View>

        <View style={[styles.downloadSection, { borderTopColor: tok.hairline }]}>
          <View style={styles.downloadHeaderRow}>
            <Text style={[styles.blockLabel, { color: tok.textMuted, textAlign }]}>
              {t('listenSetup.offlineDownloads', { reciter: selectedQariName })}
            </Text>
            {wholeQuranDownloadStats.bytes > 0 ? (
              <Text style={[styles.storageBadge, { color: tok.accentText }]}>
                {t('listenSetup.savedBadge', {
                  size: formatBytes(wholeQuranDownloadStats.bytes),
                })}
              </Text>
            ) : null}
          </View>

          {isDownloadingThisQari ? (
            <View
              style={[
                styles.progressCard,
                { backgroundColor: tok.surfaceChrome, borderColor: tok.brandPrimary },
              ]}
            >
              <View style={styles.progressTopRow}>
                <Text style={[styles.progressLabel, { color: tok.mushafInk, textAlign }]}>
                  {downloadProgress.scope === 'surah'
                    ? t('listenSetup.downloadingSurah', { surah: activeSurahLabel })
                    : t('listenSetup.downloadingAll')}
                </Text>
                <Text style={[styles.progressCount, { color: tok.accentText }]}>
                  {downloadProgress.completed}/{downloadProgress.total} · {downloadPercent}%
                </Text>
              </View>
              <View style={[styles.progressBarBg, { backgroundColor: tok.surfaceElevated }]}>
                <View
                  style={[
                    styles.progressBarFill,
                    {
                      backgroundColor: tok.brandPrimary,
                      width: `${Math.min(100, Math.max(2, downloadPercent))}%`,
                    },
                  ]}
                />
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={onCancelDownload}
                style={({ pressed }) => [
                  styles.cancelBtn,
                  { borderColor: tok.borderStrong },
                  pressed && { opacity: 0.75 },
                ]}
              >
                <Text style={[styles.cancelBtnText, { color: tok.mushafInk }]}>
                  {t('listenSetup.cancelDownload')}
                </Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.downloadGrid}>
              <Pressable
                accessibilityRole="button"
                disabled={!surahDownloadStats.supported || surahDownloadStats.isComplete}
                onPress={onDownloadSurah}
                style={({ pressed }) => [
                  styles.downloadCard,
                  {
                    backgroundColor: surahDownloadStats.isComplete
                      ? tok.roseVeil
                      : tok.surfaceChrome,
                    borderColor: surahDownloadStats.isComplete
                      ? tok.brandPrimary
                      : tok.borderStrong,
                    opacity: !surahDownloadStats.supported ? 0.5 : 1,
                  },
                  pressed && !surahDownloadStats.isComplete && { opacity: 0.85 },
                ]}
              >
                <View style={styles.downloadCardHead}>
                  {surahDownloadStats.isComplete ? (
                    <Check size={15} strokeWidth={2.2} color={tok.brandPrimary} />
                  ) : (
                    <Download size={15} strokeWidth={2} color={tok.brandPrimary} />
                  )}
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.downloadTitle,
                      { color: surahDownloadStats.isComplete ? tok.accentText : tok.mushafInk },
                    ]}
                  >
                    {surahDownloadStats.isComplete
                      ? t('listenSetup.surahReady')
                      : t('listenSetup.downloadSurah')}
                  </Text>
                </View>
                <Text numberOfLines={1} style={[styles.downloadSub, { color: tok.textMuted, textAlign }]}>
                  {!surahDownloadStats.supported
                    ? t('listenSetup.notAvailable', { surah: activeSurahLabel })
                    : `${activeSurahLabel} · ${surahDownloadStats.cachedTracks}/${surahDownloadStats.totalTracks}`}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                disabled={wholeQuranDownloadStats.isComplete}
                onPress={onDownloadWholeQuran}
                style={({ pressed }) => [
                  styles.downloadCard,
                  {
                    backgroundColor: wholeQuranDownloadStats.isComplete
                      ? tok.roseVeil
                      : tok.surfaceChrome,
                    borderColor: wholeQuranDownloadStats.isComplete
                      ? tok.brandPrimary
                      : tok.borderStrong,
                  },
                  pressed && !wholeQuranDownloadStats.isComplete && { opacity: 0.85 },
                ]}
              >
                <View style={styles.downloadCardHead}>
                  {wholeQuranDownloadStats.isComplete ? (
                    <Check size={15} strokeWidth={2.2} color={tok.brandPrimary} />
                  ) : (
                    <Download size={15} strokeWidth={2} color={tok.brandPrimary} />
                  )}
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.downloadTitle,
                      {
                        color: wholeQuranDownloadStats.isComplete
                          ? tok.accentText
                          : tok.mushafInk,
                      },
                    ]}
                  >
                    {wholeQuranDownloadStats.isComplete
                      ? t('listenSetup.quranReady')
                      : t('listenSetup.wholeQuran')}
                  </Text>
                </View>
                <Text numberOfLines={1} style={[styles.downloadSub, { color: tok.textMuted, textAlign }]}>
                  {t('listenSetup.surahsOffline', {
                    cached: wholeQuranDownloadStats.cachedSurahs,
                    total: wholeQuranDownloadStats.totalSurahs,
                  })}
                </Text>
              </Pressable>
            </View>
          )}

          {!isDownloadingThisQari &&
          downloadProgress &&
          downloadProgress.reciterId === qariId &&
          !downloadProgress.active &&
          downloadProgress.failed > 0 ? (
            <Text style={[styles.warnText, { color: tok.mistakeText, textAlign }]}>
              {t('listenSetup.downloadFailed', { count: downloadProgress.failed })}
            </Text>
          ) : null}

          {!isDownloadingThisQari && wholeQuranDownloadStats.bytes > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if (!confirmClear) {
                  setConfirmClear(true);
                  return;
                }
                setConfirmClear(false);
                onDeleteDownloads();
              }}
              style={({ pressed }) => [
                styles.clearBtn,
                {
                  borderColor: confirmClear ? tok.mistake : tok.hairline,
                  backgroundColor: confirmClear ? tok.mistakeSoft : 'transparent',
                },
                pressed && { opacity: 0.8 },
              ]}
            >
              <Trash2
                size={13}
                strokeWidth={1.9}
                color={confirmClear ? tok.mistakeText : tok.textMuted}
              />
              <Text
                style={[
                  styles.clearBtnText,
                  { color: confirmClear ? tok.mistakeText : tok.textMuted },
                ]}
              >
                {confirmClear
                  ? t('listenSetup.confirmDeleteAudio', { reciter: selectedQariName })
                  : t('listenSetup.removeOfflineAudio', {
                      size: formatBytes(wholeQuranDownloadStats.bytes),
                    })}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <View
        style={[
          styles.card,
          { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
        ]}
      >
        <View style={styles.controlBlock}>
          <Text style={[styles.blockLabel, { color: tok.textMuted, textAlign }]}>
            {t('listenSetup.playbackSpeed')}
          </Text>
          <SegmentedControl
            options={SPEED_SEGMENTS}
            selectedId={String(playbackSpeed)}
            theme={theme}
            onSelect={(id) => onChangeSpeed(Number(id) as PlaybackSpeedOption)}
          />
        </View>

        <View style={styles.controlBlock}>
          <Text style={[styles.blockLabel, { color: tok.textMuted, textAlign }]}>
            {t('listenSetup.repeatEachAyah')}
          </Text>
          <SegmentedControl
            options={REPEAT_SEGMENTS}
            selectedId={String(repeatPerAyah)}
            theme={theme}
            onSelect={(id) => onChangeRepeatPerAyah(Number(id) as AyahRepeatOption)}
          />
        </View>

        <View style={[styles.toggleRow, { borderTopColor: tok.hairline }]}>
          <Text style={[styles.toggleTitle, { color: tok.mushafInk, textAlign }]}>
            {t('listenSetup.loopPassage')}
          </Text>
          <RatilSwitch
            value={loopRange}
            onValueChange={() => onToggleLoopRange()}
            theme={theme}
            accessibilityLabel={t('listenSetup.loopPassage')}
          />
        </View>

        <View style={[styles.toggleRow, { borderTopColor: tok.hairline }]}>
          <Text style={[styles.toggleTitle, { color: tok.mushafInk, textAlign }]}>
            {t('listenSetup.echoPause')}
          </Text>
          <RatilSwitch
            value={echoPauseEnabled}
            onValueChange={() => onToggleEchoPause()}
            theme={theme}
            accessibilityLabel={t('listenSetup.echoPause')}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 14,
  },
  card: {
    borderWidth: 1,
    borderRadius: RADII.card,
    padding: 14,
    gap: 14,
  },
  controlBlock: {
    gap: 7,
  },
  blockLabel: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11.5,
  },
  selectTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: RADII.control,
    borderWidth: 1,
  },
  selectPrimary: {
    flex: 1,
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 14,
  },
  qariNote: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11.5,
    lineHeight: 16,
  },
  downloadSection: {
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  downloadHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  storageBadge: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  downloadGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  downloadCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 11,
    paddingVertical: 10,
    gap: 4,
  },
  downloadCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  downloadTitle: {
    flexShrink: 1,
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
  },
  downloadSub: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  progressCard: {
    borderWidth: 1,
    borderRadius: RADII.control,
    padding: 12,
    gap: 8,
  },
  progressTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  progressLabel: {
    flex: 1,
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
  },
  progressCount: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
  },
  progressBarBg: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  cancelBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  cancelBtnText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11.5,
  },
  warnText: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11.5,
    lineHeight: 16,
  },
  clearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: RADII.control,
    borderWidth: 1,
  },
  clearBtnText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11.5,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  toggleTitle: {
    flex: 1,
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13.5,
  },
  dropdownList: {
    gap: 6,
    marginTop: 4,
  },
  qariRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: RADII.control,
    borderWidth: 1,
    gap: 10,
  },
  qariEn: {
    flex: 1,
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13.5,
  },
});
