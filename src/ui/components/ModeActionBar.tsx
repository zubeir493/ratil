import React, { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Minus,
  Plus,
} from 'lucide-react-native';
import { ReciteFab, SegmentedControl } from '@/components/ui';
import { getSurahMeta } from '@/data/mushafRepository';
import {
  AYAH_INTERVAL_MAX_MS,
  AYAH_INTERVAL_MIN_MS,
  WORD_INTERVAL_MAX_MS,
  WORD_INTERVAL_MIN_MS,
  type AutoRevealState,
  type RevealUnit,
} from '@/hifdh/autoRevealController';
import type {
  AyahRangeSelection,
  ReciteTargetScope,
  ResolvedReciteTarget,
} from '@/hifdh/reciteTarget';
import {
  APP_MODE_META,
  type AppMode,
  type ReciteSubMode,
} from '@/state/appMode';
import { triggerRatilHaptic } from '@/theme/motion';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';

export const COLLAPSED_BAR_ROW_HEIGHT = 68;

export function getCollapsedModeBarHeight(bottomInset: number): number {
  return COLLAPSED_BAR_ROW_HEIGHT + Math.max(bottomInset, 8) + 1;
}

export interface ModeActionBarProps {
  theme: ThemePalette;
  bottomInset: number;
  topBarHeight?: number;
  activeMode: AppMode;
  reciteSubMode: ReciteSubMode;
  targetScope: ReciteTargetScope;
  ayahRange: AyahRangeSelection;
  targetSurahId: number;
  pageSurahs: readonly number[];
  activeTarget: ResolvedReciteTarget;
  targetProgress: { completedAyahs: number; totalAyahs: number; fraction: number };
  masked: boolean;
  listening: boolean;
  preparing: boolean;
  takrarCount: number;
  takrarGoal: number;
  liveStatus: string | null;
  mistakeCount: number;
  autoReveal: AutoRevealState;
  showModeHint: boolean;
  subscribeAudioLevel?: (listener: (level: number) => void) => () => void;
  onDismissModeHint: () => void;
  onOpenModePicker: () => void;
  onSelectMode: (mode: AppMode) => void;
  onStartRecite: () => void;
  onStopRecite: () => void;
  onToggleBlindMode: () => void;
  onChangeReciteSubMode: (mode: ReciteSubMode) => void;
  onChangeTargetScope: (scope: ReciteTargetScope) => void;
  onChangeAyahRange: (range: AyahRangeSelection) => void;
  onChangeTargetSurah: (surahId: number) => void;
  onChangeTakrarGoal: (goal: number) => void;
  onToggleRevealPlay: () => void;
  onStepPrevAyah: () => void;
  onStepNextAyah: () => void;
  onHideAllPage: () => void;
  onRevealAllPage: () => void;
  onChangeRevealUnit: (unit: RevealUnit) => void;
  onChangeRevealIntervalMs: (ms: number) => void;
  onPlaceholderAction: (mode: AppMode) => void;
}

const SUB_MODE_OPTIONS = [
  { id: 'free' as const, label: 'Follow' },
  { id: 'memorize' as const, label: 'Memorize' },
  { id: 'takrar' as const, label: 'Takrar' },
];

const SUB_MODE_HINT: Record<ReciteSubMode, string> = {
  free: 'Follows openly across ayahs and auto-turns pages.',
  memorize: 'Strictly checks your chosen target range and tracks completion.',
  takrar: 'Follows live and counts each clean repetition toward your goal.',
};

const SCOPE_OPTIONS = [
  { id: 'ayah-range' as const, label: 'Ayah Range' },
  { id: 'page' as const, label: 'Full Page' },
  { id: 'surah' as const, label: 'Full Surah' },
];

const TAKRAR_GOALS = [3, 5, 10, 20] as const;

export function ModeActionBar({
  theme,
  bottomInset,
  topBarHeight = 0,
  activeMode,
  reciteSubMode,
  targetScope,
  ayahRange,
  targetSurahId,
  pageSurahs,
  activeTarget,
  targetProgress,
  masked,
  listening,
  preparing,
  takrarCount,
  takrarGoal,
  liveStatus,
  mistakeCount,
  autoReveal,
  showModeHint,
  subscribeAudioLevel,
  onDismissModeHint,
  onOpenModePicker,
  onSelectMode,
  onStartRecite,
  onStopRecite,
  onToggleBlindMode,
  onChangeReciteSubMode,
  onChangeTargetScope,
  onChangeAyahRange,
  onChangeTargetSurah,
  onChangeTakrarGoal,
  onToggleRevealPlay,
  onStepPrevAyah,
  onStepNextAyah,
  onHideAllPage,
  onRevealAllPage,
  onChangeRevealUnit,
  onChangeRevealIntervalMs,
  onPlaceholderAction,
}: ModeActionBarProps) {
  const t = getRatilTokens(theme);
  const [revealPaceOpen, setRevealPaceOpen] = useState(false);
  const [reciteOptionsOpen, setReciteOptionsOpen] = useState(false);

  useEffect(() => {
    if (activeMode !== 'reveal') setRevealPaceOpen(false);
    if (activeMode !== 'recite') setReciteOptionsOpen(false);
  }, [activeMode]);

  useEffect(() => {
    if (listening) setReciteOptionsOpen(false);
  }, [listening]);

  if (activeMode === 'test') {
    return null;
  }

  const handlePrimaryTap = () => {
    if (activeMode === 'recite') {
      setReciteOptionsOpen(false);
      if (listening) onStopRecite();
      else onStartRecite();
      return;
    }
    if (activeMode === 'reveal') {
      setRevealPaceOpen(false);
      onToggleRevealPlay();
      return;
    }
    onPlaceholderAction(activeMode);
  };

  const handleFabLongPress = () => {
    triggerRatilHaptic('selection');
    onDismissModeHint();
    onOpenModePicker();
  };

  const handleToggleTray = () => {
    triggerRatilHaptic('selection');
    if (activeMode === 'recite') {
      setReciteOptionsOpen((open) => !open);
      return;
    }
    if (activeMode === 'reveal') {
      setRevealPaceOpen((open) => !open);
      return;
    }
    onOpenModePicker();
  };

  const rangeSurahMax = getSurahMeta(ayahRange.surah)?.versesCount ?? 286;
  const nudgeFromAyah = (delta: number) => {
    const nextFrom = Math.max(1, Math.min(rangeSurahMax, ayahRange.fromAyah + delta));
    const nextTo = Math.max(nextFrom, ayahRange.toAyah);
    onChangeAyahRange({ surah: ayahRange.surah, fromAyah: nextFrom, toAyah: nextTo });
  };
  const nudgeToAyah = (delta: number) => {
    const nextTo = Math.max(1, Math.min(rangeSurahMax, ayahRange.toAyah + delta));
    const nextFrom = Math.min(ayahRange.fromAyah, nextTo);
    onChangeAyahRange({ surah: ayahRange.surah, fromAyah: nextFrom, toAyah: nextTo });
  };
  const selectRangeSurah = (surahId: number) => {
    const meta = getSurahMeta(surahId);
    const maxA = meta?.versesCount ?? 1;
    onChangeAyahRange({
      surah: surahId,
      fromAyah: 1,
      toAyah: Math.min(maxA, 3),
    });
  };

  const isWordUnit = autoReveal.unit === 'word';
  const currentInterval = isWordUnit ? autoReveal.wordIntervalMs : autoReveal.ayahIntervalMs;
  const intervalStep = isWordUnit ? 200 : 500;
  const intervalMin = isWordUnit ? WORD_INTERVAL_MIN_MS : AYAH_INTERVAL_MIN_MS;
  const intervalMax = isWordUnit ? WORD_INTERVAL_MAX_MS : AYAH_INTERVAL_MAX_MS;
  const revealProgress =
    autoReveal.totalWords > 0 ? autoReveal.revealedWordCount / autoReveal.totalWords : 0;

  const takrarProgress = takrarGoal > 0 ? Math.min(1, takrarCount / takrarGoal) : 0;
  const topProgress =
    activeMode === 'reveal'
      ? revealProgress
      : activeMode === 'recite' && listening && reciteSubMode === 'takrar'
        ? takrarProgress
        : activeMode === 'recite' && listening && reciteSubMode === 'memorize'
          ? targetProgress.fraction
          : null;

  const fabBusy = activeMode === 'recite' && preparing;
  const fabState =
    (activeMode === 'recite' && listening) || (activeMode === 'reveal' && autoReveal.playing)
      ? 'listening'
      : activeMode === 'reveal' &&
          !autoReveal.playing &&
          autoReveal.revealedWordCount > 0 &&
          autoReveal.revealedWordCount < autoReveal.totalWords
        ? 'paused'
        : 'idle';

  const BlindIcon = masked ? EyeOff : Eye;
  const meta = APP_MODE_META[activeMode];
  const trayOpen =
    (activeMode === 'recite' && reciteOptionsOpen && !listening) ||
    (activeMode === 'reveal' && revealPaceOpen);

  const stylePillLabel =
    reciteSubMode === 'free'
      ? 'Follow'
      : reciteSubMode === 'memorize'
        ? `${activeTarget.shortLabel}`
        : listening
          ? `Takrar ${takrarCount}/${takrarGoal}`
          : `Takrar ${takrarGoal}×`;

  const showLiveStrip =
    !trayOpen &&
    activeMode === 'recite' &&
    listening &&
    (reciteSubMode === 'takrar' || reciteSubMode === 'memorize' || liveStatus !== null);

  const circleShadow = Platform.select({
    ios: {
      shadowColor: t.mushafInk,
      shadowOpacity: 0.06,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 2 },
    },
    android: { elevation: 2 },
    default: {},
  });

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.overlayRoot,
        trayOpen ? [styles.overlayExpanded, { top: topBarHeight }] : styles.overlayCollapsed,
      ]}
    >
      {/* Full-canvas popup panel up to TopBar — never resizes the Mushaf */}
      {trayOpen && (
        <View
          accessibilityViewIsModal
          style={[
            styles.overlaySheet,
            {
              backgroundColor: t.surfaceChrome,
              borderTopColor: t.hairline,
            },
          ]}
        >
          <ScrollView
            bounces={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.sheetScrollContent}
          >
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: t.mushafInk }]}>
                {activeMode === 'recite' ? 'Recitation Setup' : 'Auto-Reveal Pace'}
              </Text>
              <Text style={[styles.sheetSubtitle, { color: t.textMuted }]}>
                Adjust options below, then tap the play button or downward arrow to return.
              </Text>
            </View>

            {activeMode === 'recite' ? (
              <View style={styles.sheetSection}>
                <SegmentedControl
                  options={SUB_MODE_OPTIONS}
                  selectedId={reciteSubMode}
                  theme={theme}
                  disabled={preparing}
                  onSelect={onChangeReciteSubMode}
                />

                <Text style={[styles.trayHint, { color: t.textMuted }]}>
                  {SUB_MODE_HINT[reciteSubMode]}
                </Text>

                {reciteSubMode !== 'free' && (
                  <View style={styles.sheetSection}>
                    <SegmentedControl
                      options={SCOPE_OPTIONS}
                      selectedId={targetScope}
                      theme={theme}
                      disabled={preparing}
                      onSelect={onChangeTargetScope}
                    />

                    {pageSurahs.length > 1 &&
                      (targetScope === 'ayah-range' || targetScope === 'surah') && (
                        <View style={styles.chipRow}>
                          {pageSurahs.map((sId) => {
                            const activeId =
                              targetScope === 'ayah-range' ? ayahRange.surah : targetSurahId;
                            const selected = activeId === sId;
                            const sName = getSurahMeta(sId)?.nameSimple ?? `Surah ${sId}`;
                            return (
                              <Pressable
                                key={sId}
                                disabled={preparing}
                                onPress={() =>
                                  targetScope === 'ayah-range'
                                    ? selectRangeSurah(sId)
                                    : onChangeTargetSurah(sId)
                                }
                                style={[
                                  styles.miniChip,
                                  {
                                    backgroundColor: selected ? t.roseVeil : t.surfaceChrome,
                                    borderColor: selected ? t.brandPrimary : t.hairline,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.miniChipText,
                                    { color: selected ? t.accentText : t.mushafInk },
                                  ]}
                                >
                                  {sId}. {sName}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      )}

                    {targetScope === 'ayah-range' && (
                      <View
                        style={[
                          styles.rangeCard,
                          { backgroundColor: t.mushafPaper, borderColor: t.hairline },
                        ]}
                      >
                        <View style={styles.rangeRow}>
                          <View style={styles.rangeGroup}>
                            <Text style={[styles.rangeLabel, { color: t.textMuted }]}>From</Text>
                            <Pressable
                              accessibilityLabel="Decrease start ayah"
                              onPress={() => nudgeFromAyah(-1)}
                              style={[styles.nudgeBtn, { borderColor: t.borderStrong }]}
                            >
                              <Minus size={13} strokeWidth={1.75} color={t.brandPrimary} />
                            </Pressable>
                            <Text style={[styles.rangeNum, { color: t.mushafInk }]}>
                              {ayahRange.fromAyah}
                            </Text>
                            <Pressable
                              accessibilityLabel="Increase start ayah"
                              onPress={() => nudgeFromAyah(1)}
                              style={[styles.nudgeBtn, { borderColor: t.borderStrong }]}
                            >
                              <Plus size={13} strokeWidth={1.75} color={t.brandPrimary} />
                            </Pressable>
                          </View>

                          <View style={styles.rangeGroup}>
                            <Text style={[styles.rangeLabel, { color: t.textMuted }]}>To</Text>
                            <Pressable
                              accessibilityLabel="Decrease end ayah"
                              onPress={() => nudgeToAyah(-1)}
                              style={[styles.nudgeBtn, { borderColor: t.borderStrong }]}
                            >
                              <Minus size={13} strokeWidth={1.75} color={t.brandPrimary} />
                            </Pressable>
                            <Text style={[styles.rangeNum, { color: t.mushafInk }]}>
                              {ayahRange.toAyah}
                            </Text>
                            <Pressable
                              accessibilityLabel="Increase end ayah"
                              onPress={() => nudgeToAyah(1)}
                              style={[styles.nudgeBtn, { borderColor: t.borderStrong }]}
                            >
                              <Plus size={13} strokeWidth={1.75} color={t.brandPrimary} />
                            </Pressable>
                          </View>
                        </View>
                      </View>
                    )}

                    <Text style={[styles.targetSummary, { color: t.accentText }]}>
                      Target: {activeTarget.description}
                    </Text>
                  </View>
                )}

                {reciteSubMode === 'takrar' && (
                  <View
                    style={[
                      styles.rangeCard,
                      { backgroundColor: t.mushafPaper, borderColor: t.hairline },
                    ]}
                  >
                    <View style={styles.goalBar}>
                      <View style={styles.chipRow}>
                        {TAKRAR_GOALS.map((g) => {
                          const selected = takrarGoal === g;
                          return (
                            <Pressable
                              key={g}
                              disabled={preparing}
                              onPress={() => onChangeTakrarGoal(g)}
                              style={[
                                styles.miniChip,
                                {
                                  backgroundColor: selected ? t.roseVeil : t.surfaceChrome,
                                  borderColor: selected ? t.brandPrimary : t.hairline,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.miniChipText,
                                  { color: selected ? t.accentText : t.mushafInk },
                                ]}
                              >
                                {g}×
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>

                      <View style={styles.rangeGroup}>
                        <Pressable
                          accessibilityLabel="Decrease repeat goal"
                          onPress={() => onChangeTakrarGoal(Math.max(1, takrarGoal - 1))}
                          style={[styles.nudgeBtn, { borderColor: t.borderStrong }]}
                        >
                          <Minus size={13} strokeWidth={1.75} color={t.brandPrimary} />
                        </Pressable>
                        <Text style={[styles.rangeNum, { color: t.accentText }]}>{takrarGoal}×</Text>
                        <Pressable
                          accessibilityLabel="Increase repeat goal"
                          onPress={() => onChangeTakrarGoal(Math.min(99, takrarGoal + 1))}
                          style={[styles.nudgeBtn, { borderColor: t.borderStrong }]}
                        >
                          <Plus size={13} strokeWidth={1.75} color={t.brandPrimary} />
                        </Pressable>
                      </View>
                    </View>
                  </View>
                )}
              </View>
            ) : (
              <View
                style={[
                  styles.rangeCard,
                  { backgroundColor: t.mushafPaper, borderColor: t.hairline },
                ]}
              >
                <View style={styles.goalBar}>
                  <View style={[styles.unitSegments, { backgroundColor: t.surfaceElevated }]}>
                    {(['word', 'ayah'] as const).map((unit) => {
                      const selected = autoReveal.unit === unit;
                      return (
                        <Pressable
                          key={unit}
                          onPress={() => onChangeRevealUnit(unit)}
                          style={[
                            styles.unitSegment,
                            selected && { backgroundColor: t.surfaceChrome },
                          ]}
                        >
                          <Text
                            style={[
                              styles.miniChipText,
                              { color: selected ? t.accentText : t.textMuted },
                            ]}
                          >
                            {unit === 'word' ? 'Word' : 'Ayah'}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <View style={styles.intervalControl}>
                    <Pressable
                      accessibilityLabel="Faster reveal pace"
                      onPress={() =>
                        onChangeRevealIntervalMs(Math.max(intervalMin, currentInterval - intervalStep))
                      }
                      style={[styles.nudgeBtn, { borderColor: t.borderStrong }]}
                    >
                      <Minus size={14} strokeWidth={1.75} color={t.brandPrimary} />
                    </Pressable>
                    <Text style={[styles.intervalText, { color: t.mushafInk }]}>
                      {(currentInterval / 1000).toFixed(1)}s
                    </Text>
                    <Pressable
                      accessibilityLabel="Slower reveal pace"
                      onPress={() =>
                        onChangeRevealIntervalMs(Math.min(intervalMax, currentInterval + intervalStep))
                      }
                      style={[styles.nudgeBtn, { borderColor: t.borderStrong }]}
                    >
                      <Plus size={14} strokeWidth={1.75} color={t.brandPrimary} />
                    </Pressable>
                  </View>
                </View>
              </View>
            )}
          </ScrollView>
        </View>
      )}

      {/* Persistent Bottom Chrome */}
      <View
        style={[
          styles.wrapper,
          {
            backgroundColor: t.mushafPaper,
            borderTopColor: t.hairline,
            paddingBottom: Math.max(bottomInset, 8),
          },
        ]}
      >
        {topProgress !== null && (
          <View style={[styles.progressTrack, { backgroundColor: t.surfaceElevated }]}>
            <View
              style={{
                width: `${Math.min(1, Math.max(0, topProgress)) * 100}%`,
                height: '100%',
                backgroundColor: t.brandPrimary,
              }}
            />
          </View>
        )}

        {showModeHint && !trayOpen && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss mode switcher hint"
            onPress={onDismissModeHint}
            style={[styles.hintPill, { backgroundColor: t.mushafInk }]}
          >
            <Text style={[styles.hintText, { color: t.mushafPaper }]}>
              Hold FAB to switch mode
            </Text>
          </Pressable>
        )}

        {showLiveStrip && (
          <View
            style={[
              styles.liveStrip,
              { backgroundColor: t.surfaceChrome, borderBottomColor: t.hairline },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.liveStripText,
                { color: liveStatus ? t.accentText : t.mushafInk },
              ]}
            >
              {liveStatus
                ? liveStatus
                : reciteSubMode === 'takrar'
                  ? `Takrar ${takrarCount}/${takrarGoal} · ${activeTarget.description}`
                  : `Memorize · ${activeTarget.description}`}
            </Text>
            <Text style={[styles.liveStripCount, { color: t.textMuted }]}>
              {targetProgress.completedAyahs}/{targetProgress.totalAyahs} ayahs
            </Text>
          </View>
        )}

        {/* Main Reader Bottom Bar: Left 2 circular ivory buttons (chevron + Hifdh veil) | Right glowing burgundy FAB */}
        <View style={styles.barRow}>
          <View style={styles.leftCluster}>
            <View style={styles.miniCircleCluster}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  activeMode === 'recite'
                    ? 'Toggle recitation range and mode options'
                    : activeMode === 'reveal'
                      ? 'Toggle auto-reveal pace'
                      : 'Open mode picker'
                }
                accessibilityState={{ expanded: trayOpen }}
                disabled={listening || preparing}
                onPress={handleToggleTray}
                style={({ pressed }) => [
                  styles.miniCircleBtn,
                  circleShadow,
                  {
                    backgroundColor: trayOpen ? t.roseVeil : t.surfaceChrome,
                    borderColor:
                      trayOpen || (activeMode === 'recite' && reciteSubMode !== 'free')
                        ? t.brandPrimary
                        : t.pillBorder,
                    opacity: listening || preparing ? 0.55 : 1,
                  },
                  pressed && { opacity: 0.78 },
                ]}
              >
                {trayOpen ? (
                  <ChevronDown size={17} strokeWidth={1.85} color={t.brandPrimary} />
                ) : (
                  <ChevronUp
                    size={17}
                    strokeWidth={1.85}
                    color={reciteSubMode !== 'free' ? t.brandPrimary : t.mushafInk}
                  />
                )}
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={masked ? 'Show words' : 'Hide words with Hifdh veil'}
                accessibilityState={{ selected: masked }}
                onPress={() => {
                  triggerRatilHaptic('selection');
                  if (activeMode === 'reveal') {
                    if (autoReveal.revealedWordCount > 0) onHideAllPage();
                    else onRevealAllPage();
                    return;
                  }
                  onToggleBlindMode();
                }}
                style={({ pressed }) => [
                  styles.miniCircleBtn,
                  circleShadow,
                  {
                    backgroundColor: masked ? t.roseVeil : t.surfaceChrome,
                    borderColor: masked ? t.brandPrimary : t.pillBorder,
                  },
                  pressed && { opacity: 0.78 },
                ]}
              >
                <BlindIcon
                  size={16}
                  strokeWidth={1.85}
                  color={t.brandPrimary}
                />
              </Pressable>
            </View>

            {activeMode === 'recite' && (reciteSubMode !== 'free' || mistakeCount > 0) && (
              <View style={styles.contextualBadges}>
                {reciteSubMode !== 'free' && (
                  <Pressable
                    disabled={listening || preparing}
                    onPress={() => setReciteOptionsOpen((open) => !open)}
                    style={[
                      styles.contextRangePill,
                      {
                        backgroundColor: t.rangePillBg,
                        borderColor: t.brandPrimary,
                      },
                    ]}
                  >
                    <Text numberOfLines={1} style={[styles.contextRangeText, { color: t.accentText }]}>
                      {stylePillLabel}
                    </Text>
                  </Pressable>
                )}

                {mistakeCount > 0 && (
                  <View
                    style={[
                      styles.statusDotPill,
                      {
                        backgroundColor: t.mistakeSoft,
                        borderColor: t.mistake,
                      },
                    ]}
                  >
                    <Text style={[styles.statusDotText, { color: t.mistakeText }]}>
                      {mistakeCount}
                    </Text>
                  </View>
                )}
              </View>
            )}

            {activeMode === 'reveal' && (
              <View style={styles.revealPills}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Hide previous ayah. Hold to hide entire page"
                  delayLongPress={320}
                  onPress={onStepPrevAyah}
                  onLongPress={() => {
                    triggerRatilHaptic('selection');
                    onHideAllPage();
                  }}
                  style={({ pressed }) => [
                    styles.stepperPill,
                    { backgroundColor: t.surfaceChrome, borderColor: t.pillBorder },
                    pressed && { backgroundColor: t.roseVeil },
                  ]}
                >
                  <Text style={[styles.contextText, { color: t.mushafInk }]}>− Ayah</Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Reveal next ayah. Hold to show entire page"
                  delayLongPress={320}
                  onPress={onStepNextAyah}
                  onLongPress={() => {
                    triggerRatilHaptic('selection');
                    onRevealAllPage();
                  }}
                  style={({ pressed }) => [
                    styles.stepperPill,
                    { backgroundColor: t.surfaceChrome, borderColor: t.pillBorder },
                    pressed && { backgroundColor: t.roseVeil },
                  ]}
                >
                  <Text style={[styles.contextText, { color: t.mushafInk }]}>+ Ayah</Text>
                </Pressable>
              </View>
            )}

            {!meta.available && (
              <Pressable
                accessibilityRole="button"
                onPress={() => onSelectMode('recite')}
                style={[
                  styles.contextRangePill,
                  { backgroundColor: t.surfaceChrome, borderColor: t.borderStrong },
                ]}
              >
                <Text numberOfLines={1} style={[styles.placeholderText, { color: t.textMuted }]}>
                  {meta.comingPhaseLabel} · Recite
                </Text>
              </Pressable>
            )}
          </View>

          <ReciteFab
            theme={theme}
            size={56}
            state={fabState}
            iconKind={activeMode === 'recite' ? (listening ? 'mic' : 'play') : 'play'}
            busy={fabBusy}
            subscribeAudioLevel={subscribeAudioLevel}
            onPress={handlePrimaryTap}
            onLongPress={handleFabLongPress}
            accessibilityLabel={`${meta.labelEn} mode button. Tap for primary action, hold to switch mode`}
            accessibilityHint="Double-tap and hold to open the 5-mode picker"
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlayRoot: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  overlayCollapsed: {
    zIndex: 18,
  },
  overlayExpanded: {
    zIndex: 30,
  },
  overlaySheet: {
    flex: 1,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sheetScrollContent: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 640,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 24,
    gap: 16,
  },
  sheetHeader: {
    gap: 4,
  },
  sheetTitle: {
    fontFamily: FONT_FAMILIES.displayMedium,
    fontSize: 22,
    lineHeight: 26,
    letterSpacing: -0.35,
  },
  sheetSubtitle: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 13,
    lineHeight: 18,
  },
  sheetSection: {
    gap: 12,
  },
  rangeCard: {
    borderWidth: 1,
    borderRadius: RADII.card,
    padding: 14,
    gap: 10,
  },
  wrapper: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  progressTrack: {
    height: 2,
    width: '100%',
  },
  hintPill: {
    position: 'absolute',
    right: 16,
    top: -36,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    zIndex: 30,
  },
  hintText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11,
  },
  liveStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'center',
    width: '100%',
    maxWidth: 640,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  liveStripText: {
    flex: 1,
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
  },
  liveStripCount: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
  },
  trayHint: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12.5,
    lineHeight: 18,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  rangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  rangeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rangeLabel: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 12,
    marginRight: 2,
  },
  rangeNum: {
    minWidth: 28,
    textAlign: 'center',
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  targetSummary: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
  },
  goalBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  miniChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  miniChipText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
  },
  unitSegments: {
    flexDirection: 'row',
    borderRadius: RADII.segmented,
    padding: 2,
    gap: 2,
  },
  unitSegment: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADII.segmentItem,
  },
  intervalControl: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  nudgeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  intervalText: {
    minWidth: 40,
    textAlign: 'center',
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
  },
  barRow: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    height: COLLAPSED_BAR_ROW_HEIGHT,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  leftCluster: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
  },
  miniCircleCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  miniCircleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contextualBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  contextRangePill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    borderWidth: 1.5,
    flexShrink: 1,
  },
  contextRangeText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  revealPills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepperPill: {
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contextText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  placeholderText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11.5,
  },
  statusDotPill: {
    minWidth: 26,
    height: 26,
    paddingHorizontal: 6,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusDotText: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
});
