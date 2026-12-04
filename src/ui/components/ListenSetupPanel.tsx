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
import { getSurahMeta } from '@/data/mushafRepository';
import type {
  AyahRangeSelection,
  ReciteTargetScope,
  ResolvedReciteTarget,
} from '@/hifdh/reciteTarget';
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
  const t = getRatilTokens(theme);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const selectedQari = getQariById(qariId);
  const activeSurahMeta = getSurahMeta(activeSurahForDownload);
  const activeSurahLabel = activeSurahMeta
    ? `${activeSurahMeta.nameSimple} (${activeSurahMeta.id})`
    : `Surah ${activeSurahForDownload}`;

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
    <View style={styles.container}>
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
          { backgroundColor: t.mushafPaper, borderColor: t.hairline },
        ]}
      >
        <View style={styles.controlBlock}>
          <Text style={[styles.blockLabel, { color: t.textMuted }]}>Reciter</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Select reciter, currently ${selectedQari.shortName}`}
            accessibilityState={{ expanded: pickerOpen }}
            onPress={() => setPickerOpen((open) => !open)}
            style={({ pressed }) => [
              styles.selectTrigger,
              {
                backgroundColor: t.surfaceChrome,
                borderColor: pickerOpen ? t.brandPrimary : t.borderStrong,
              },
              pressed && { backgroundColor: t.roseVeil, borderColor: t.brandPrimary },
            ]}
          >
            <View style={styles.selectTextCol}>
              <View style={styles.qariNameRow}>
                <Text style={[styles.selectPrimary, { color: t.mushafInk }]}>
                  {selectedQari.shortName}
                </Text>
                <Text style={[styles.qariAr, { color: t.textMuted }]}>
                  · {selectedQari.nameAr}
                </Text>
              </View>
              <Text numberOfLines={1} style={[styles.selectSub, { color: t.textMuted }]}>
                {selectedQari.style}
              </Text>
            </View>
            <ChevronDown
              size={18}
              strokeWidth={1.9}
              color={t.brandPrimary}
              style={{ transform: [{ rotate: pickerOpen ? '180deg' : '0deg' }] }}
            />
          </Pressable>

          {pickerOpen ? (
            <View style={styles.dropdownList}>
              {QARI_CATALOG.map((reciter) => {
                const selected = reciter.id === qariId;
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
                        backgroundColor: selected ? t.roseVeil : t.surfaceChrome,
                        borderColor: selected ? t.brandPrimary : t.hairline,
                      },
                      pressed && !selected && { opacity: 0.85 },
                    ]}
                  >
                    <View style={styles.qariTextCol}>
                      <View style={styles.qariNameRow}>
                        <Text
                          style={[
                            styles.qariEn,
                            { color: selected ? t.accentText : t.mushafInk },
                          ]}
                        >
                          {reciter.shortName}
                        </Text>
                        <Text
                          style={[
                            styles.qariAr,
                            { color: selected ? t.accentText : t.textMuted },
                          ]}
                        >
                          · {reciter.nameAr}
                        </Text>
                      </View>
                      <Text style={[styles.qariStyle, { color: t.textMuted }]}>
                        {reciter.style}
                      </Text>
                    </View>
                    {selected ? (
                      <Check size={17} strokeWidth={2.2} color={t.brandPrimary} />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {selectedQari.supportsAyahTiming === false ? (
            <Text style={[styles.qariNote, { color: t.textMuted }]}>
              Plays full surah continuous audio without word/ayah cursor tracking.
            </Text>
          ) : null}
        </View>

        <View style={[styles.downloadSection, { borderTopColor: t.hairline }]}>
          <View style={styles.downloadHeaderRow}>
            <Text style={[styles.blockLabel, { color: t.textMuted }]}>
              Offline Downloads · {selectedQari.shortName}
            </Text>
            {wholeQuranDownloadStats.bytes > 0 ? (
              <Text style={[styles.storageBadge, { color: t.accentText }]}>
                {formatBytes(wholeQuranDownloadStats.bytes)} saved
              </Text>
            ) : null}
          </View>

          {isDownloadingThisQari ? (
            <View
              style={[
                styles.progressCard,
                { backgroundColor: t.surfaceChrome, borderColor: t.brandPrimary },
              ]}
            >
              <View style={styles.progressTopRow}>
                <Text style={[styles.progressLabel, { color: t.mushafInk }]}>
                  {downloadProgress.scope === 'surah'
                    ? `Downloading ${activeSurahLabel}…`
                    : 'Downloading Whole Qur’an…'}
                </Text>
                <Text style={[styles.progressCount, { color: t.accentText }]}>
                  {downloadProgress.completed}/{downloadProgress.total} · {downloadPercent}%
                </Text>
              </View>
              <View style={[styles.progressBarBg, { backgroundColor: t.surfaceElevated }]}>
                <View
                  style={[
                    styles.progressBarFill,
                    {
                      backgroundColor: t.brandPrimary,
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
                  { borderColor: t.borderStrong },
                  pressed && { opacity: 0.75 },
                ]}
              >
                <Text style={[styles.cancelBtnText, { color: t.mushafInk }]}>
                  Cancel Download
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
                      ? t.roseVeil
                      : t.surfaceChrome,
                    borderColor: surahDownloadStats.isComplete
                      ? t.brandPrimary
                      : t.borderStrong,
                    opacity: !surahDownloadStats.supported ? 0.5 : 1,
                  },
                  pressed && !surahDownloadStats.isComplete && { opacity: 0.85 },
                ]}
              >
                <View style={styles.downloadCardHead}>
                  {surahDownloadStats.isComplete ? (
                    <Check size={15} strokeWidth={2.2} color={t.brandPrimary} />
                  ) : (
                    <Download size={15} strokeWidth={2} color={t.brandPrimary} />
                  )}
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.downloadTitle,
                      { color: surahDownloadStats.isComplete ? t.accentText : t.mushafInk },
                    ]}
                  >
                    {surahDownloadStats.isComplete ? 'Surah Ready' : 'Download Surah'}
                  </Text>
                </View>
                <Text numberOfLines={1} style={[styles.downloadSub, { color: t.textMuted }]}>
                  {!surahDownloadStats.supported
                    ? `Not available for ${activeSurahLabel}`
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
                      ? t.roseVeil
                      : t.surfaceChrome,
                    borderColor: wholeQuranDownloadStats.isComplete
                      ? t.brandPrimary
                      : t.borderStrong,
                  },
                  pressed && !wholeQuranDownloadStats.isComplete && { opacity: 0.85 },
                ]}
              >
                <View style={styles.downloadCardHead}>
                  {wholeQuranDownloadStats.isComplete ? (
                    <Check size={15} strokeWidth={2.2} color={t.brandPrimary} />
                  ) : (
                    <Download size={15} strokeWidth={2} color={t.brandPrimary} />
                  )}
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.downloadTitle,
                      {
                        color: wholeQuranDownloadStats.isComplete
                          ? t.accentText
                          : t.mushafInk,
                      },
                    ]}
                  >
                    {wholeQuranDownloadStats.isComplete ? 'Qur’an Ready' : 'Whole Qur’an'}
                  </Text>
                </View>
                <Text numberOfLines={1} style={[styles.downloadSub, { color: t.textMuted }]}>
                  {wholeQuranDownloadStats.cachedSurahs}/{wholeQuranDownloadStats.totalSurahs}{' '}
                  surahs offline
                </Text>
              </Pressable>
            </View>
          )}

          {!isDownloadingThisQari &&
          downloadProgress &&
          downloadProgress.reciterId === qariId &&
          !downloadProgress.active &&
          downloadProgress.failed > 0 ? (
            <Text style={[styles.warnText, { color: t.mistakeText }]}>
              {downloadProgress.failed} file{downloadProgress.failed === 1 ? '' : 's'} couldn’t
              download — tap again while online to resume.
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
                  borderColor: confirmClear ? t.mistake : t.hairline,
                  backgroundColor: confirmClear ? t.mistakeSoft : 'transparent',
                },
                pressed && { opacity: 0.8 },
              ]}
            >
              <Trash2
                size={13}
                strokeWidth={1.9}
                color={confirmClear ? t.mistakeText : t.textMuted}
              />
              <Text
                style={[
                  styles.clearBtnText,
                  { color: confirmClear ? t.mistakeText : t.textMuted },
                ]}
              >
                {confirmClear
                  ? `Tap again to delete ${selectedQari.shortName} offline audio`
                  : `Remove offline audio (${formatBytes(wholeQuranDownloadStats.bytes)})`}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <View
        style={[
          styles.card,
          { backgroundColor: t.mushafPaper, borderColor: t.hairline },
        ]}
      >
        <View style={styles.controlBlock}>
          <Text style={[styles.blockLabel, { color: t.textMuted }]}>Playback Speed</Text>
          <SegmentedControl
            options={SPEED_SEGMENTS}
            selectedId={String(playbackSpeed)}
            theme={theme}
            onSelect={(id) => onChangeSpeed(Number(id) as PlaybackSpeedOption)}
          />
        </View>

        <View style={styles.controlBlock}>
          <Text style={[styles.blockLabel, { color: t.textMuted }]}>Repeat Each Ayah</Text>
          <SegmentedControl
            options={REPEAT_SEGMENTS}
            selectedId={String(repeatPerAyah)}
            theme={theme}
            onSelect={(id) => onChangeRepeatPerAyah(Number(id) as AyahRepeatOption)}
          />
        </View>

        <View style={[styles.toggleRow, { borderTopColor: t.hairline }]}>
          <View style={styles.toggleTextCol}>
            <Text style={[styles.toggleTitle, { color: t.mushafInk }]}>Loop Passage</Text>
            <Text style={[styles.toggleSub, { color: t.textMuted }]}>
              Restart selected range continuously after the final ayah.
            </Text>
          </View>
          <RatilSwitch
            value={loopRange}
            onValueChange={() => onToggleLoopRange()}
            theme={theme}
            accessibilityLabel="Loop selected passage continuously"
          />
        </View>

        <View style={[styles.toggleRow, { borderTopColor: t.hairline }]}>
          <View style={styles.toggleTextCol}>
            <Text style={[styles.toggleTitle, { color: t.mushafInk }]}>Echo Pause</Text>
            <Text style={[styles.toggleSub, { color: t.textMuted }]}>
              Pause cleanly after each ayah so you can repeat aloud.
            </Text>
          </View>
          <RatilSwitch
            value={echoPauseEnabled}
            onValueChange={() => onToggleEchoPause()}
            theme={theme}
            accessibilityLabel="Echo pause after each ayah"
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
  selectTextCol: {
    flex: 1,
    gap: 2,
  },
  selectPrimary: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 14,
  },
  selectSub: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11.5,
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
  toggleTextCol: {
    flex: 1,
    gap: 2,
  },
  toggleTitle: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13.5,
  },
  toggleSub: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11.5,
    lineHeight: 16,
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
  qariTextCol: {
    flex: 1,
    gap: 2,
  },
  qariNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
  },
  qariEn: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13.5,
  },
  qariAr: {
    fontFamily: FONT_FAMILIES.arabicUiRegular,
    fontSize: 12.5,
  },
  qariStyle: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11.5,
  },
});
