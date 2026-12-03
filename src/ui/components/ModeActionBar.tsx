import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeClosed,
  GraduationCap,
  Headphones,
  Mic,
  Minus,
  Pause,
  Play,
  Plus,
  Square,
} from 'lucide-react-native';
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
import type { ThemePalette } from '@/ui/theme';
import { useReducedMotion } from '@/ui/useReducedMotion';

export interface ModeActionBarProps {
  theme: ThemePalette;
  bottomInset: number;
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

const WAVE = [0.34, 0.72, 1, 0.62, 0.42];
const SUB_MODE_ORDER: readonly ReciteSubMode[] = ['free', 'memorize', 'takrar'];
const SUB_MODE_LABEL: Record<ReciteSubMode, string> = {
  free: 'Follow',
  memorize: 'Memorize',
  takrar: 'Takrar',
};
const SUB_MODE_HINT: Record<ReciteSubMode, string> = {
  free: 'Follows openly across ayahs and auto-turns pages.',
  memorize: 'Strictly checks your chosen target range and tracks completion.',
  takrar: 'Follows live and counts each clean repetition toward your goal.',
};
const SCOPE_OPTIONS: readonly { id: ReciteTargetScope; label: string }[] = [
  { id: 'ayah-range', label: 'Ayah Range' },
  { id: 'page', label: 'Full Page' },
  { id: 'surah', label: 'Full Surah' },
];
const TAKRAR_GOALS = [3, 5, 10, 20] as const;

export function ModeActionBar({
  theme,
  bottomInset,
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
  const reduced = useReducedMotion();
  const amplitude = useRef(new Animated.Value(0)).current;
  const [revealPaceOpen, setRevealPaceOpen] = useState(false);
  const [reciteOptionsOpen, setReciteOptionsOpen] = useState(false);

  useEffect(() => {
    if (activeMode !== 'reveal') {
      setRevealPaceOpen(false);
    }
    if (activeMode !== 'recite') {
      setReciteOptionsOpen(false);
    }
  }, [activeMode]);

  useEffect(() => {
    if (listening) {
      setReciteOptionsOpen(false);
    }
  }, [listening]);

  useEffect(() => {
    if (!listening || reduced || !subscribeAudioLevel) return;
    return subscribeAudioLevel((lvl) => {
      Animated.timing(amplitude, {
        toValue: lvl,
        duration: 110,
        useNativeDriver: true,
      }).start();
    });
  }, [amplitude, listening, reduced, subscribeAudioLevel]);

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
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    onDismissModeHint();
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
  const fabActiveRecite = activeMode === 'recite' && listening;
  const fabActiveReveal = activeMode === 'reveal' && autoReveal.playing;
  const fabIsActive = fabActiveRecite || fabActiveReveal;
  const fabPrimaryFilled = activeMode === 'recite' || activeMode === 'reveal';

  const BlindIcon = masked ? EyeClosed : Eye;
  const meta = APP_MODE_META[activeMode];

  const stylePillLabel =
    reciteSubMode === 'free'
      ? 'Follow'
      : reciteSubMode === 'memorize'
        ? `Memorize · ${activeTarget.shortLabel}`
        : listening
          ? `Takrar · ${takrarCount}/${takrarGoal}`
          : `Takrar ${takrarGoal}× · ${activeTarget.shortLabel}`;

  const showLiveStrip =
    activeMode === 'recite' &&
    listening &&
    (reciteSubMode === 'takrar' || reciteSubMode === 'memorize' || liveStatus !== null);

  return (
    <View
      style={[
        styles.wrapper,
        {
          backgroundColor: theme.surface,
          borderTopColor: theme.border,
          paddingBottom: Math.max(bottomInset, 6),
        },
      ]}
    >
      {topProgress !== null && (
        <View style={[styles.progressTrack, { backgroundColor: theme.surfaceElevated }]}>
          <View
            style={{
              width: `${Math.min(1, Math.max(0, topProgress)) * 100}%`,
              height: '100%',
              backgroundColor: theme.accent,
            }}
          />
        </View>
      )}

      {showModeHint && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss mode switcher hint"
          onPress={onDismissModeHint}
          style={[styles.hintPill, { backgroundColor: theme.textPrimary }]}
        >
          <Text style={[styles.hintText, { color: theme.background }]}>
            Hold to switch mode
          </Text>
        </Pressable>
      )}

      {showLiveStrip && (
        <View
          style={[
            styles.liveStrip,
            { backgroundColor: theme.background, borderBottomColor: theme.border },
          ]}
        >
          <Text
            numberOfLines={1}
            style={[
              styles.liveStripText,
              { color: liveStatus ? theme.accent : theme.textPrimary },
            ]}
          >
            {liveStatus
              ? liveStatus
              : reciteSubMode === 'takrar'
                ? `Takrar ${takrarCount}/${takrarGoal} · ${activeTarget.description}`
                : `Memorize · ${activeTarget.description}`}
          </Text>
          <Text style={[styles.liveStripCount, { color: theme.textMuted }]}>
            {targetProgress.completedAyahs}/{targetProgress.totalAyahs} ayahs
          </Text>
        </View>
      )}

      {activeMode === 'recite' && reciteOptionsOpen && !listening && (
        <View
          style={[
            styles.setupTray,
            { backgroundColor: theme.background, borderBottomColor: theme.border },
          ]}
        >
          <View style={[styles.segmentedRow, { backgroundColor: theme.surfaceElevated }]}>
            {SUB_MODE_ORDER.map((mode) => {
              const selected = reciteSubMode === mode;
              return (
                <Pressable
                  key={mode}
                  disabled={preparing}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => onChangeReciteSubMode(mode)}
                  style={[
                    styles.segmentBtn,
                    selected && {
                      backgroundColor: theme.surface,
                      borderColor: theme.accent,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      { color: selected ? theme.accent : theme.textMuted },
                    ]}
                  >
                    {SUB_MODE_LABEL[mode]}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={[styles.trayHint, { color: theme.textMuted }]}>
            {SUB_MODE_HINT[reciteSubMode]}
          </Text>

          {reciteSubMode !== 'free' && (
            <>
              <View style={[styles.segmentedRow, { backgroundColor: theme.surfaceElevated }]}>
                {SCOPE_OPTIONS.map((opt) => {
                  const selected = targetScope === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      disabled={preparing}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => onChangeTargetScope(opt.id)}
                      style={[
                        styles.segmentBtn,
                        selected && {
                          backgroundColor: theme.surface,
                          borderColor: theme.accent,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.segmentText,
                          { color: selected ? theme.accent : theme.textMuted },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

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
                              backgroundColor: selected ? theme.accentSoft : theme.surface,
                              borderColor: selected ? theme.accent : theme.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.miniChipText,
                              { color: selected ? theme.accent : theme.textPrimary },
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
                <View style={styles.rangeRow}>
                  <View style={styles.rangeGroup}>
                    <Text style={[styles.rangeLabel, { color: theme.textMuted }]}>From</Text>
                    <Pressable
                      accessibilityLabel="Decrease start ayah"
                      onPress={() => nudgeFromAyah(-1)}
                      style={[styles.nudgeBtn, { borderColor: theme.border }]}
                    >
                      <Minus size={13} strokeWidth={1.8} color={theme.accent} />
                    </Pressable>
                    <Text style={[styles.rangeNum, { color: theme.textPrimary }]}>
                      {ayahRange.fromAyah}
                    </Text>
                    <Pressable
                      accessibilityLabel="Increase start ayah"
                      onPress={() => nudgeFromAyah(1)}
                      style={[styles.nudgeBtn, { borderColor: theme.border }]}
                    >
                      <Plus size={13} strokeWidth={1.8} color={theme.accent} />
                    </Pressable>
                  </View>

                  <View style={styles.rangeGroup}>
                    <Text style={[styles.rangeLabel, { color: theme.textMuted }]}>To</Text>
                    <Pressable
                      accessibilityLabel="Decrease end ayah"
                      onPress={() => nudgeToAyah(-1)}
                      style={[styles.nudgeBtn, { borderColor: theme.border }]}
                    >
                      <Minus size={13} strokeWidth={1.8} color={theme.accent} />
                    </Pressable>
                    <Text style={[styles.rangeNum, { color: theme.textPrimary }]}>
                      {ayahRange.toAyah}
                    </Text>
                    <Pressable
                      accessibilityLabel="Increase end ayah"
                      onPress={() => nudgeToAyah(1)}
                      style={[styles.nudgeBtn, { borderColor: theme.border }]}
                    >
                      <Plus size={13} strokeWidth={1.8} color={theme.accent} />
                    </Pressable>
                  </View>
                </View>
              )}

              <Text style={[styles.targetSummary, { color: theme.textPrimary }]}>
                Target: {activeTarget.description}
              </Text>
            </>
          )}

          {reciteSubMode === 'takrar' && (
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
                          backgroundColor: selected ? theme.accentSoft : theme.surface,
                          borderColor: selected ? theme.accent : theme.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.miniChipText,
                          { color: selected ? theme.accent : theme.textPrimary },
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
                  style={[styles.nudgeBtn, { borderColor: theme.border }]}
                >
                  <Minus size={13} strokeWidth={1.8} color={theme.accent} />
                </Pressable>
                <Text style={[styles.rangeNum, { color: theme.accent }]}>{takrarGoal}×</Text>
                <Pressable
                  accessibilityLabel="Increase repeat goal"
                  onPress={() => onChangeTakrarGoal(Math.min(99, takrarGoal + 1))}
                  style={[styles.nudgeBtn, { borderColor: theme.border }]}
                >
                  <Plus size={13} strokeWidth={1.8} color={theme.accent} />
                </Pressable>
              </View>
            </View>
          )}
        </View>
      )}

      {activeMode === 'reveal' && revealPaceOpen && (
        <View
          style={[
            styles.subTray,
            { backgroundColor: theme.background, borderColor: theme.border },
          ]}
        >
          <View style={[styles.unitSegments, { backgroundColor: theme.surfaceElevated }]}>
            {(['word', 'ayah'] as const).map((unit) => {
              const selected = autoReveal.unit === unit;
              return (
                <Pressable
                  key={unit}
                  onPress={() => onChangeRevealUnit(unit)}
                  style={[
                    styles.unitSegment,
                    selected && { backgroundColor: theme.accentSoft },
                  ]}
                >
                  <Text
                    style={[
                      styles.miniChipText,
                      { color: selected ? theme.accent : theme.textMuted },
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
              style={[styles.nudgeBtn, { borderColor: theme.border }]}
            >
              <Minus size={14} strokeWidth={1.8} color={theme.accent} />
            </Pressable>
            <Text style={[styles.intervalText, { color: theme.textPrimary }]}>
              {(currentInterval / 1000).toFixed(1)}s
            </Text>
            <Pressable
              accessibilityLabel="Slower reveal pace"
              onPress={() =>
                onChangeRevealIntervalMs(Math.min(intervalMax, currentInterval + intervalStep))
              }
              style={[styles.nudgeBtn, { borderColor: theme.border }]}
            >
              <Plus size={14} strokeWidth={1.8} color={theme.accent} />
            </Pressable>
          </View>
        </View>
      )}

      <View style={styles.barRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${meta.labelEn} mode button. Tap for primary action, hold to switch mode`}
          accessibilityHint="Double-tap and hold to open the 5-mode picker"
          accessibilityState={{ busy: fabBusy, disabled: fabBusy }}
          disabled={fabBusy}
          delayLongPress={300}
          onPress={handlePrimaryTap}
          onLongPress={handleFabLongPress}
          style={({ pressed }) => [
            styles.fab,
            {
              backgroundColor: fabIsActive
                ? theme.accentSoft
                : fabPrimaryFilled
                  ? theme.accent
                  : theme.surfaceElevated,
              borderColor: fabIsActive
                ? theme.accent
                : fabPrimaryFilled
                  ? 'transparent'
                  : theme.border,
            },
            pressed && { opacity: 0.85 },
          ]}
        >
          {fabBusy ? (
            <ActivityIndicator size="small" color={theme.onAccent} />
          ) : fabActiveRecite ? (
            <>
              <View style={styles.wave} importantForAccessibility="no">
                {WAVE.map((strength) => (
                  <Animated.View
                    key={strength}
                    style={[
                      styles.waveBar,
                      {
                        backgroundColor: theme.accent,
                        transform: [
                          {
                            scaleY: reduced
                              ? strength
                              : amplitude.interpolate({
                                  inputRange: [0, 1],
                                  outputRange: [0.22, strength],
                                }),
                          },
                        ],
                      },
                    ]}
                  />
                ))}
              </View>
              <Text style={[styles.fabLabel, { color: theme.accent }]}>
                {reciteSubMode === 'takrar'
                  ? `${takrarCount}/${takrarGoal}`
                  : reciteSubMode === 'memorize'
                    ? `${targetProgress.completedAyahs}/${targetProgress.totalAyahs}`
                    : 'Stop'}
              </Text>
              <Square size={11} fill={theme.accent} color={theme.accent} />
            </>
          ) : (
            <>
              {activeMode === 'recite' && (
                <Mic size={17} strokeWidth={1.8} color={theme.onAccent} />
              )}
              {activeMode === 'reveal' &&
                (autoReveal.playing ? (
                  <Pause size={16} strokeWidth={1.8} color={theme.accent} />
                ) : (
                  <Play size={16} strokeWidth={1.8} color={theme.onAccent} />
                ))}
              {activeMode === 'listen' && (
                <Headphones size={17} strokeWidth={1.7} color={theme.textPrimary} />
              )}
              {activeMode === 'test' && (
                <GraduationCap size={17} strokeWidth={1.7} color={theme.textPrimary} />
              )}
              {activeMode === 'alternate' && (
                <ArrowLeftRight size={17} strokeWidth={1.7} color={theme.textPrimary} />
              )}

              <Text
                style={[
                  styles.fabLabel,
                  {
                    color: fabActiveReveal
                      ? theme.accent
                      : fabPrimaryFilled
                        ? theme.onAccent
                        : theme.textPrimary,
                  },
                ]}
              >
                {activeMode === 'reveal'
                  ? autoReveal.playing
                    ? 'Pause'
                    : 'Reveal'
                  : meta.labelEn}
              </Text>

              <ChevronUp
                size={12}
                strokeWidth={2}
                color={
                  fabActiveReveal
                    ? theme.accent
                    : fabPrimaryFilled
                      ? theme.onAccent
                      : theme.textMuted
                }
                style={styles.fabChevron}
              />
            </>
          )}
        </Pressable>

        <View style={styles.contextRow}>
          {activeMode === 'recite' && (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={masked ? 'Show words' : 'Hide words for recall'}
                accessibilityState={{ selected: masked }}
                onPress={onToggleBlindMode}
                style={({ pressed }) => [
                  styles.contextPill,
                  {
                    backgroundColor: masked ? theme.accentSoft : theme.background,
                    borderColor: masked ? theme.accent : theme.border,
                  },
                  pressed && { opacity: 0.78 },
                ]}
              >
                <BlindIcon
                  size={16}
                  strokeWidth={1.65}
                  color={masked ? theme.accent : theme.textPrimary}
                />
                <Text
                  style={[
                    styles.contextText,
                    { color: masked ? theme.accent : theme.textPrimary },
                  ]}
                >
                  {masked ? 'Hidden' : 'Blind'}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Recitation options: ${stylePillLabel}. Tap to configure`}
                accessibilityState={{ expanded: reciteOptionsOpen }}
                disabled={listening || preparing}
                onPress={() => setReciteOptionsOpen((open) => !open)}
                style={({ pressed }) => [
                  styles.contextPill,
                  {
                    backgroundColor:
                      reciteOptionsOpen || reciteSubMode !== 'free'
                        ? theme.accentSoft
                        : theme.background,
                    borderColor:
                      reciteOptionsOpen || reciteSubMode !== 'free'
                        ? theme.accent
                        : theme.border,
                    opacity: listening || preparing ? 0.6 : 1,
                  },
                  pressed && { opacity: 0.78 },
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    styles.contextText,
                    {
                      color:
                        reciteOptionsOpen || reciteSubMode !== 'free'
                          ? theme.accent
                          : theme.textPrimary,
                    },
                  ]}
                >
                  {stylePillLabel}
                </Text>
                {!listening &&
                  (reciteOptionsOpen ? (
                    <ChevronDown size={14} strokeWidth={1.8} color={theme.accent} />
                  ) : (
                    <ChevronUp
                      size={14}
                      strokeWidth={1.8}
                      color={reciteSubMode !== 'free' ? theme.accent : theme.textMuted}
                    />
                  ))}
              </Pressable>

              {mistakeCount > 0 && (
                <View
                  style={[
                    styles.statusDotPill,
                    {
                      backgroundColor: theme.errorConfirmedSoft,
                      borderColor: theme.errorConfirmed,
                    },
                  ]}
                >
                  <Text style={[styles.statusDotText, { color: theme.errorConfirmed }]}>
                    {mistakeCount}
                  </Text>
                </View>
              )}
            </>
          )}

          {activeMode === 'reveal' && (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Hide previous ayah. Hold to hide entire page"
                delayLongPress={320}
                onPress={onStepPrevAyah}
                onLongPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                  onHideAllPage();
                }}
                style={({ pressed }) => [
                  styles.stepperPill,
                  { backgroundColor: theme.background, borderColor: theme.border },
                  pressed && { backgroundColor: theme.accentSoft },
                ]}
              >
                <Text style={[styles.contextText, { color: theme.textPrimary }]}>− Ayah</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Reveal next ayah. Hold to show entire page"
                delayLongPress={320}
                onPress={onStepNextAyah}
                onLongPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                  onRevealAllPage();
                }}
                style={({ pressed }) => [
                  styles.stepperPill,
                  { backgroundColor: theme.background, borderColor: theme.border },
                  pressed && { backgroundColor: theme.accentSoft },
                ]}
              >
                <Text style={[styles.contextText, { color: theme.textPrimary }]}>+ Ayah</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Pace ${isWordUnit ? 'Word' : 'Ayah'} ${(currentInterval / 1000).toFixed(1)} seconds. Tap to adjust`}
                onPress={() => setRevealPaceOpen((open) => !open)}
                style={({ pressed }) => [
                  styles.contextPill,
                  {
                    backgroundColor: revealPaceOpen ? theme.accentSoft : theme.background,
                    borderColor: revealPaceOpen ? theme.accent : theme.border,
                  },
                  pressed && { opacity: 0.78 },
                ]}
              >
                <Text
                  style={[
                    styles.contextText,
                    { color: revealPaceOpen ? theme.accent : theme.textPrimary },
                  ]}
                >
                  {isWordUnit ? 'Word' : 'Ayah'} · {(currentInterval / 1000).toFixed(1)}s
                </Text>
              </Pressable>
            </>
          )}

          {!meta.available && (
            <Pressable
              accessibilityRole="button"
              onPress={() => onSelectMode('recite')}
              style={[
                styles.contextPill,
                { backgroundColor: theme.background, borderColor: theme.border },
              ]}
            >
              <Text numberOfLines={1} style={[styles.placeholderText, { color: theme.textMuted }]}>
                {meta.comingPhaseLabel} · Use Recite
              </Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  progressTrack: {
    height: 2,
    width: '100%',
  },
  hintPill: {
    position: 'absolute',
    left: 16,
    top: -36,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 10,
    zIndex: 30,
  },
  hintText: {
    fontSize: 11,
    fontWeight: '700',
  },
  liveStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'center',
    width: '100%',
    maxWidth: 620,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  liveStripText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  liveStripCount: {
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  setupTray: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 620,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  segmentedRow: {
    flexDirection: 'row',
    borderRadius: 11,
    padding: 3,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentText: {
    fontSize: 12,
    fontWeight: '700',
  },
  trayHint: {
    fontSize: 11.5,
    lineHeight: 16,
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
    fontSize: 12,
    fontWeight: '600',
    marginRight: 2,
  },
  rangeNum: {
    minWidth: 28,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  targetSummary: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  goalBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  subTray: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'center',
    width: '100%',
    maxWidth: 620,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  miniChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9,
    borderWidth: 1,
  },
  miniChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  unitSegments: {
    flexDirection: 'row',
    borderRadius: 10,
    padding: 2,
    gap: 2,
  },
  unitSegment: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 8,
  },
  intervalControl: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  nudgeBtn: {
    width: 30,
    height: 30,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  intervalText: {
    minWidth: 38,
    textAlign: 'center',
    fontSize: 12.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  barRow: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    minHeight: 62,
    paddingHorizontal: 12,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  fab: {
    minHeight: 46,
    paddingHorizontal: 13,
    borderRadius: 23,
    borderWidth: 1.25,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  fabLabel: {
    fontSize: 13.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  fabChevron: {
    opacity: 0.78,
    marginLeft: -1,
  },
  wave: {
    flexDirection: 'row',
    height: 20,
    alignItems: 'center',
    gap: 2,
  },
  waveBar: {
    width: 2,
    height: 15,
    borderRadius: 2,
  },
  contextRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
    flexShrink: 1,
  },
  contextPill: {
    minHeight: 40,
    paddingHorizontal: 11,
    borderRadius: 13,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    flexShrink: 1,
  },
  stepperPill: {
    minHeight: 40,
    paddingHorizontal: 10,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contextText: {
    fontSize: 12.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  placeholderText: {
    fontSize: 12,
    fontWeight: '600',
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
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
