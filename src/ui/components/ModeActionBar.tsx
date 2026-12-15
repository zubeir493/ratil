import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  Check,
  ChevronUp,
  Eye,
  EyeOff,
  History,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipBack,
  SkipForward,
  Square,
} from 'lucide-react-native';
import type {
  QariDownloadProgress,
  QariProfile,
  SurahDownloadStats,
  WholeQuranDownloadStats,
} from '@/audio/qariAudio';
import {
  PLAYBACK_SPEED_OPTIONS,
  formatSpeedLabel,
  type AyahRepeatOption,
  type PlaybackSpeedOption,
} from '@/audio/qariPlaybackEngine';
import { RatilSwitch, ReciteFab } from '@/components/ui';
import {
  type AlternatePhase,
  type AlternateStarter,
  type AlternateTurn,
  type AlternateTurnUnit,
} from '@/hifdh/alternateEngine';
import {
  WORD_INTERVAL_MAX_MS,
  WORD_INTERVAL_MIN_MS,
  WORD_INTERVAL_STEP_MS,
  type AutoRevealState,
} from '@/hifdh/autoRevealController';
import type {
  AyahRangeSelection,
  ReciteTargetScope,
  ResolvedReciteTarget,
} from '@/hifdh/reciteTarget';
import type { TestPromptType, TestViewPhase } from '@/hifdh/testEngine';
import {
  APP_MODE_META,
  type AppMode,
  type ReciteSubMode,
} from '@/state/appMode';
import type { QariPlaybackStatus } from '@/state/useQariPlayer';
import { useI18n } from '@/i18n/useI18n';
import { useReducedMotion } from '@/ui/useReducedMotion';
import { triggerRatilHaptic } from '@/theme/motion';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';
import { AlternateSetupPanel } from './AlternateSetupPanel';
import { ListenSetupPanel } from './ListenSetupPanel';
import { ReaderSheet } from './ReaderSheet';
import { TargetRangeSection } from './TargetRangeSection';

export const COLLAPSED_BAR_ROW_HEIGHT = 68;

export function getCollapsedModeBarHeight(bottomInset: number): number {
  return COLLAPSED_BAR_ROW_HEIGHT + Math.max(bottomInset, 8) + 1;
}

export interface ModeActionBarProps {
  theme: ThemePalette;
  bottomInset: number;
  topInset?: number;
  hidden?: boolean;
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
  revealAutoNextPage: boolean;
  showModeHint: boolean;
  subscribeAudioLevel?: (listener: (level: number) => void) => () => void;
  // Listen mode state & callbacks
  listenStatus: QariPlaybackStatus;
  listenQari: QariProfile;
  listenPlaybackSpeed: PlaybackSpeedOption;
  listenRepeatPerAyah: AyahRepeatOption;
  listenLoopRange: boolean;
  listenEchoPauseEnabled: boolean;
  listenScope: ReciteTargetScope;
  listenAyahRange: AyahRangeSelection;
  listenTargetSurahId: number;
  listenTarget: ResolvedReciteTarget;
  listenProgressFraction: number;
  listenActiveSurahForDownload: number;
  listenSurahDownloadStats: SurahDownloadStats;
  listenWholeQuranDownloadStats: WholeQuranDownloadStats;
  listenDownloadProgress: QariDownloadProgress | null;
  onListenTogglePlayPause: () => void;
  onListenStop: () => void;
  onListenSkipPrev: () => void;
  onListenSkipNext: () => void;
  onListenSelectQari: (id: string) => void;
  onListenChangeSpeed: (speed: PlaybackSpeedOption) => void;
  onListenChangeRepeatPerAyah: (rep: AyahRepeatOption) => void;
  onListenToggleLoopRange: () => void;
  onListenToggleEchoPause: () => void;
  onListenChangeScope: (scope: ReciteTargetScope) => void;
  onListenChangeAyahRange: (range: AyahRangeSelection) => void;
  onListenChangeTargetSurah: (surahId: number) => void;
  onListenDownloadSurah: () => void;
  onListenDownloadWholeQuran: () => void;
  onListenCancelDownload: () => void;
  onListenDeleteDownloads: () => void;
  onListenRefreshStats?: () => void;
  // Alternate mode state & callbacks
  altScope: ReciteTargetScope;
  altAyahRange: AyahRangeSelection;
  altTargetSurahId: number;
  altTarget: ResolvedReciteTarget;
  altAllowPageUnit: boolean;
  altTurnUnit: AlternateTurnUnit;
  altStarter: AlternateStarter;
  altLoopPassage: boolean;
  altPreviewTurns: readonly AlternateTurn[];
  altEffectiveQari: QariProfile;
  altFellBackQari: boolean;
  altPhase: AlternatePhase;
  altCurrentTurn: AlternateTurn | null;
  altIsSessionActive: boolean;
  altIsQariSpeaking: boolean;
  altIsUserMicActive: boolean;
  altProgressFraction: number;
  onAltTogglePlayPause: () => void;
  onAltStop: () => void;
  onAltSkipTurn: () => void;
  onAltCycleTurnUnit: () => void;
  onAltToggleStarter: () => void;
  onAltChangeScope: (scope: ReciteTargetScope) => void;
  onAltChangeAyahRange: (range: AyahRangeSelection) => void;
  onAltChangeTargetSurah: (surahId: number) => void;
  onAltChangeTurnUnit: (unit: AlternateTurnUnit) => void;
  onAltChangeStarter: (starter: AlternateStarter) => void;
  onAltToggleLoopPassage: () => void;
  // Test mode state & callbacks
  testViewPhase: TestViewPhase;
  testScopeLabel: string;
  testQuestionCount: number;
  testPromptType: TestPromptType;
  testPromptCompletedWaitingNext: boolean;
  testIsLastPrompt: boolean;
  onTestStartQuiz: () => void;
  onTestSkipCountdown?: () => void;
  onTestOpenSetup: () => void;
  onTestToggleMic: () => void;
  onTestHint: () => void;
  onTestNextPrompt: () => void;
  onTestExitQuiz: () => void;
  onTestBackToSetup: () => void;
  onTestOpenHistory: () => void;
  // Shared / Recite / Reveal callbacks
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
  onToggleRevealAutoNextPage: (enabled: boolean) => void;
  onChangeRevealIntervalMs: (ms: number) => void;
  onPlaceholderAction: (mode: AppMode) => void;
}

const TAKRAR_GOALS = [3, 5, 10, 20] as const;

export function ModeActionBar({
  theme,
  bottomInset,
  hidden = false,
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
  revealAutoNextPage,
  showModeHint,
  subscribeAudioLevel,
  listenStatus,
  listenQari,
  listenPlaybackSpeed,
  listenRepeatPerAyah,
  listenLoopRange,
  listenEchoPauseEnabled,
  listenScope,
  listenAyahRange,
  listenTargetSurahId,
  listenTarget,
  listenProgressFraction,
  listenActiveSurahForDownload,
  listenSurahDownloadStats,
  listenWholeQuranDownloadStats,
  listenDownloadProgress,
  onListenTogglePlayPause,
  onListenStop,
  onListenSkipPrev,
  onListenSkipNext,
  onListenSelectQari,
  onListenChangeSpeed,
  onListenChangeRepeatPerAyah,
  onListenToggleLoopRange,
  onListenToggleEchoPause,
  onListenChangeScope,
  onListenChangeAyahRange,
  onListenChangeTargetSurah,
  onListenDownloadSurah,
  onListenDownloadWholeQuran,
  onListenCancelDownload,
  onListenDeleteDownloads,
  onListenRefreshStats,
  altScope,
  altAyahRange,
  altTargetSurahId,
  altTarget,
  altAllowPageUnit,
  altTurnUnit,
  altStarter,
  altLoopPassage,
  altPreviewTurns,
  altEffectiveQari,
  altFellBackQari,
  altPhase,
  altCurrentTurn,
  altIsSessionActive,
  altIsQariSpeaking,
  altIsUserMicActive,
  altProgressFraction,
  onAltTogglePlayPause,
  onAltStop,
  onAltSkipTurn,
  onAltCycleTurnUnit,
  onAltToggleStarter,
  onAltChangeScope,
  onAltChangeAyahRange,
  onAltChangeTargetSurah,
  onAltChangeTurnUnit,
  onAltChangeStarter,
  onAltToggleLoopPassage,
  testViewPhase,
  testScopeLabel,
  testQuestionCount,
  testPromptType,
  testPromptCompletedWaitingNext,
  testIsLastPrompt,
  onTestStartQuiz,
  onTestSkipCountdown,
  onTestOpenSetup,
  onTestToggleMic,
  onTestHint,
  onTestNextPrompt,
  onTestExitQuiz,
  onTestBackToSetup,
  onTestOpenHistory,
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
  onToggleRevealAutoNextPage,
  onChangeRevealIntervalMs,
  onPlaceholderAction,
}: ModeActionBarProps) {
  const t = getRatilTokens(theme);
  const optionCardStyle = [
    styles.optionCard,
    { backgroundColor: t.mushafPaper, borderColor: t.hairline },
  ];
  const { language, isRTL, dirStyle, textAlign, t: localize, formatSurahName } = useI18n();
  const [revealPaceOpen, setRevealPaceOpen] = useState(false);
  const reduced = useReducedMotion();
  const chromeProgress = useRef(new Animated.Value(hidden ? 0 : 1)).current;

  useEffect(() => {
    if (hidden) {
      setReciteOptionsOpen(false);
      setListenOptionsOpen(false);
      setAlternateOptionsOpen(false);
      setRevealPaceOpen(false);
    }
    const anim = Animated.timing(chromeProgress, {
      toValue: hidden ? 0 : 1,
      duration: reduced ? 0 : 180,
      easing: hidden ? Easing.in(Easing.quad) : Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [chromeProgress, hidden, reduced]);
  const [reciteOptionsOpen, setReciteOptionsOpen] = useState(false);
  const [listenOptionsOpen, setListenOptionsOpen] = useState(false);
  const [alternateOptionsOpen, setAlternateOptionsOpen] = useState(false);

  useEffect(() => {
    if (activeMode !== 'reveal') setRevealPaceOpen(false);
    if (activeMode !== 'recite') setReciteOptionsOpen(false);
    if (activeMode !== 'listen') setListenOptionsOpen(false);
    if (activeMode !== 'alternate') setAlternateOptionsOpen(false);
  }, [activeMode]);

  useEffect(() => {
    if (listening) setReciteOptionsOpen(false);
  }, [listening]);

  useEffect(() => {
    if (altIsSessionActive) setAlternateOptionsOpen(false);
  }, [altIsSessionActive]);

  const closeAllTrays = () => {
    setRevealPaceOpen(false);
    setReciteOptionsOpen(false);
    setListenOptionsOpen(false);
    setAlternateOptionsOpen(false);
  };

  const handlePrimaryTap = () => {
    if (activeMode === 'test') {
      if (testViewPhase === 'countdown') {
        onTestSkipCountdown?.();
      } else if (testViewPhase === 'active') {
        onTestToggleMic();
      } else {
        onTestStartQuiz();
      }
      return;
    }
    if (activeMode === 'recite') {
      setReciteOptionsOpen(false);
      if (listening) onStopRecite();
      else onStartRecite();
      return;
    }
    if (activeMode === 'listen') {
      setListenOptionsOpen(false);
      onListenTogglePlayPause();
      return;
    }
    if (activeMode === 'alternate') {
      setAlternateOptionsOpen(false);
      onAltTogglePlayPause();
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
    if (activeMode === 'listen') {
      setListenOptionsOpen((open) => !open);
      return;
    }
    if (activeMode === 'alternate') {
      setAlternateOptionsOpen((open) => !open);
      return;
    }
    if (activeMode === 'reveal') {
      setRevealPaceOpen((open) => !open);
      return;
    }
    onOpenModePicker();
  };

  const handleCycleListenSpeed = () => {
    triggerRatilHaptic('selection');
    const idx = PLAYBACK_SPEED_OPTIONS.indexOf(listenPlaybackSpeed);
    const next = PLAYBACK_SPEED_OPTIONS[(idx + 1) % PLAYBACK_SPEED_OPTIONS.length]!;
    onListenChangeSpeed(next);
  };

  const currentInterval = autoReveal.wordIntervalMs;
  const intervalStep = WORD_INTERVAL_STEP_MS;
  const intervalMin = WORD_INTERVAL_MIN_MS;
  const intervalMax = WORD_INTERVAL_MAX_MS;
  const revealProgress =
    autoReveal.totalWords > 0 ? autoReveal.revealedWordCount / autoReveal.totalWords : 0;

  const takrarProgress = takrarGoal > 0 ? Math.min(1, takrarCount / takrarGoal) : 0;
  const topProgress =
    activeMode === 'reveal'
      ? revealProgress
      : activeMode === 'listen' && listenStatus !== 'idle'
        ? listenProgressFraction
        : activeMode === 'alternate' && altIsSessionActive
          ? altProgressFraction
          : activeMode === 'recite' && listening && reciteSubMode === 'takrar'
            ? takrarProgress
            : null;

  const listenActive =
    activeMode === 'listen' && (listenStatus === 'playing' || listenStatus === 'echo_pause');
  const altRunning = activeMode === 'alternate' && altIsSessionActive && altPhase !== 'paused';
  const fabBusy =
    ((activeMode === 'recite' || (activeMode === 'test' && testViewPhase === 'active')) &&
      preparing) ||
    (activeMode === 'listen' && listenStatus === 'loading') ||
    (activeMode === 'alternate' &&
      (altPhase === 'qari_loading' || altPhase === 'user_starting' || preparing));

  // Strict 2-state solid filled FABs across modes (never outline/3rd state)
  const fabState =
    (activeMode === 'recite' && listening) ||
    (activeMode === 'test' && testViewPhase === 'active' && listening) ||
    listenActive ||
    (activeMode === 'alternate' && altIsUserMicActive) ||
    (activeMode === 'reveal' && autoReveal.playing)
      ? 'listening'
      : 'idle';

  const repeatEnabled = reciteSubMode === 'takrar';

  const localizedListenQari = language === 'ar' ? listenQari.nameAr : listenQari.shortName;
  const localizedActiveTargetDesc = `${formatSurahName(activeTarget.primaryPassage.surah)} ${activeTarget.primaryPassage.surah}:${activeTarget.primaryPassage.fromAyah}–${activeTarget.primaryPassage.toAyah}`;

  const BlindIcon = masked ? EyeOff : Eye;
  const meta = APP_MODE_META[activeMode];
  const activeModeLabel = localize(`modes.${activeMode}` as const);
  const trayOpen =
    (activeMode === 'recite' && reciteOptionsOpen && !listening) ||
    (activeMode === 'listen' && listenOptionsOpen) ||
    (activeMode === 'alternate' && alternateOptionsOpen && !altIsSessionActive) ||
    (activeMode === 'reveal' && revealPaceOpen);

  const repeatPillLabel = listening
    ? localize('modeBar.takrarChipActive', { count: takrarCount, goal: takrarGoal })
    : localize('modeBar.takrarChip', { goal: takrarGoal });

  const showReciteLiveStrip =
    !trayOpen &&
    activeMode === 'recite' &&
    listening &&
    (reciteSubMode === 'takrar' || liveStatus !== null);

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

  const fabCustomIcon =
    activeMode === 'listen'
      ? listenActive
        ? <Pause size={20} strokeWidth={2.2} color={t.fabIconColor} fill={t.fabIconColor} />
        : (
          <Play
            size={21}
            strokeWidth={1.9}
            color={t.fabIconColor}
            fill={t.fabIconColor}
            style={{ marginLeft: 2 }}
          />
        )
      : activeMode === 'alternate'
        ? altRunning
          ? <Pause size={20} strokeWidth={2.2} color={t.fabIconColor} fill={t.fabIconColor} />
          : (
            <Play
              size={21}
              strokeWidth={1.9}
              color={t.fabIconColor}
              fill={t.fabIconColor}
              style={{ marginLeft: 2 }}
            />
          )
        : undefined;

  const trayHeading =
    activeMode === 'recite'
      ? localize('modeBar.tray.recite')
      : activeMode === 'listen'
        ? localize('modeBar.tray.listen')
        : activeMode === 'alternate'
          ? localize('modeBar.tray.alternate')
          : localize('modeBar.tray.reveal');

  return (
    <>
      <Animated.View
        pointerEvents={hidden ? 'none' : 'box-none'}
        accessibilityElementsHidden={hidden}
        importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
        style={[
          styles.overlayCollapsed,
          {
            opacity: chromeProgress,
            transform: [
              {
                translateY: reduced
                  ? hidden
                    ? 160
                    : 0
                  : chromeProgress.interpolate({
                      inputRange: [0, 1],
                      outputRange: [110, 0],
                    }),
              },
            ],
          },
        ]}
      >
        <View
          style={[
            styles.wrapper,
            dirStyle,
            {
              backgroundColor: t.mushafPaper,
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
                  backgroundColor:
                    activeMode === 'listen' || (activeMode === 'alternate' && altIsQariSpeaking)
                      ? t.brandGold
                      : t.brandPrimary,
                }}
              />
            </View>
          )}

          {showModeHint && !trayOpen && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={localize('modeBar.holdToSwitchMode')}
              onPress={onDismissModeHint}
              style={[
                styles.hintPill,
                isRTL ? { left: 16 } : { right: 16 },
                { backgroundColor: t.mushafInk },
              ]}
            >
              <Text style={[styles.hintText, { color: t.mushafPaper }]}>
                {localize('modeBar.holdToSwitchMode')}
              </Text>
            </Pressable>
          )}

          {showReciteLiveStrip && (
            <View
              style={[
                styles.liveStrip,
                dirStyle,
                { backgroundColor: t.surfaceChrome, borderBottomColor: t.hairline },
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.liveStripText,
                  { color: liveStatus ? t.accentText : t.mushafInk, textAlign },
                ]}
              >
                {liveStatus
                  ? liveStatus
                  : localize('modeBar.takrarLiveStatus', {
                      count: takrarCount,
                      goal: takrarGoal,
                      target: localizedActiveTargetDesc,
                    })}
              </Text>
              {reciteSubMode === 'takrar' && (
                <Text style={[styles.liveStripCount, { color: t.textMuted }]}>
                  {localize('modeBar.ayahProgress', {
                    completed: targetProgress.completedAyahs,
                    total: targetProgress.totalAyahs,
                  })}
                </Text>
              )}
            </View>
          )}

          <View style={styles.barRow}>
            {activeMode === 'listen' ? (
              <View style={styles.leftCluster}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open Listen settings"
                  accessibilityState={{ expanded: trayOpen }}
                  onPress={handleToggleTray}
                  style={({ pressed }) => [
                    styles.miniCircleBtn,
                    circleShadow,
                    {
                      backgroundColor: t.surfaceChrome,
                      borderColor: trayOpen ? t.brandPrimary : t.pillBorder,
                    },
                    pressed && { opacity: 0.78 },
                  ]}
                >
                  <ChevronUp size={17} strokeWidth={1.85} color={t.mushafInk} />
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Previous ayah"
                  disabled={listenStatus === 'idle'}
                  onPress={() => {
                    triggerRatilHaptic('selection');
                    onListenSkipPrev();
                  }}
                  style={({ pressed }) => [
                    styles.miniCircleBtn,
                    circleShadow,
                    {
                      backgroundColor: t.surfaceChrome,
                      borderColor: t.pillBorder,
                      opacity: listenStatus === 'idle' ? 0.45 : 1,
                    },
                    pressed && { opacity: 0.78 },
                  ]}
                >
                  <SkipBack
                    size={15}
                    strokeWidth={1.9}
                    color={t.mushafInk}
                    style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined}
                  />
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Next ayah"
                  disabled={listenStatus === 'idle'}
                  onPress={() => {
                    triggerRatilHaptic('selection');
                    onListenSkipNext();
                  }}
                  style={({ pressed }) => [
                    styles.miniCircleBtn,
                    circleShadow,
                    {
                      backgroundColor: t.surfaceChrome,
                      borderColor: t.pillBorder,
                      opacity: listenStatus === 'idle' ? 0.45 : 1,
                    },
                    pressed && { opacity: 0.78 },
                  ]}
                >
                  <SkipForward
                    size={15}
                    strokeWidth={1.9}
                    color={t.mushafInk}
                    style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined}
                  />
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Playback speed ${formatSpeedLabel(listenPlaybackSpeed)}. Tap to change`}
                  onPress={handleCycleListenSpeed}
                  style={({ pressed }) => [
                    styles.speedPill,
                    {
                      backgroundColor:
                        listenPlaybackSpeed !== 1 ? t.roseVeil : t.surfaceChrome,
                      borderColor:
                        listenPlaybackSpeed !== 1 ? t.brandPrimary : t.pillBorder,
                    },
                    pressed && { opacity: 0.78 },
                  ]}
                >
                  <Text
                    style={[
                      styles.speedPillText,
                      {
                        color:
                          listenPlaybackSpeed !== 1 ? t.accentText : t.mushafInk,
                      },
                    ]}
                  >
                    {formatSpeedLabel(listenPlaybackSpeed)}
                  </Text>
                </Pressable>

                {listenStatus !== 'idle' ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Stop audio playback"
                    onPress={() => {
                      triggerRatilHaptic('selection');
                      onListenStop();
                    }}
                    style={({ pressed }) => [
                      styles.miniCircleBtn,
                      circleShadow,
                      {
                        backgroundColor: t.surfaceChrome,
                        borderColor: t.pillBorder,
                      },
                      pressed && { opacity: 0.78 },
                    ]}
                  >
                    <Square
                      size={13}
                      strokeWidth={2}
                      color={t.brandPrimary}
                      fill={t.brandPrimary}
                    />
                  </Pressable>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Reciter ${listenQari.shortName}. Tap to change`}
                    onPress={handleToggleTray}
                    style={({ pressed }) => [
                      styles.listenQariPill,
                      {
                        backgroundColor: t.surfaceChrome,
                        borderColor: t.pillBorder,
                      },
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[styles.contextRangeText, { color: t.mushafInk }]}
                    >
                      {localizedListenQari}
                    </Text>
                  </Pressable>
                )}
              </View>
            ) : activeMode === 'alternate' ? (
              <View style={styles.leftCluster}>
                {altIsSessionActive ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Stop alternating session"
                    onPress={() => {
                      triggerRatilHaptic('selection');
                      onAltStop();
                    }}
                    style={({ pressed }) => [
                      styles.miniCircleBtn,
                      circleShadow,
                      {
                        backgroundColor: t.surfaceChrome,
                        borderColor: t.pillBorder,
                      },
                      pressed && { opacity: 0.78 },
                    ]}
                  >
                    <Square
                      size={13}
                      strokeWidth={2}
                      color={t.brandPrimary}
                      fill={t.brandPrimary}
                    />
                  </Pressable>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Open Alternate settings"
                    accessibilityState={{ expanded: trayOpen }}
                    onPress={handleToggleTray}
                    style={({ pressed }) => [
                      styles.miniCircleBtn,
                      circleShadow,
                      {
                        backgroundColor: t.surfaceChrome,
                        borderColor: trayOpen ? t.brandPrimary : t.pillBorder,
                      },
                      pressed && { opacity: 0.78 },
                    ]}
                  >
                    <ChevronUp size={17} strokeWidth={1.85} color={t.mushafInk} />
                  </Pressable>
                )}

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    masked ? 'Show words' : 'Hide your turn words with Hifdh veil'
                  }
                  accessibilityState={{ selected: masked }}
                  onPress={() => {
                    triggerRatilHaptic('selection');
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
                  <BlindIcon size={16} strokeWidth={1.85} color={t.brandPrimary} />
                </Pressable>

                {altIsSessionActive && altCurrentTurn ? (
                  <>
                    <View
                      style={[
                        styles.listenQariPill,
                        {
                          backgroundColor:
                            altPhase === 'paused'
                              ? t.surfaceChrome
                              : altIsQariSpeaking || altPhase === 'handoff_to_qari'
                                ? t.goldTintBg
                                : t.roseVeil,
                          borderColor:
                            altPhase === 'paused'
                              ? t.pillBorder
                              : altIsQariSpeaking || altPhase === 'handoff_to_qari'
                                ? t.goldTintBorder
                                : t.brandPrimary,
                        },
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.contextRangeText,
                          {
                            color:
                              altPhase === 'paused'
                                ? t.textMuted
                                : altIsQariSpeaking || altPhase === 'handoff_to_qari'
                                  ? t.brandGoldText
                                  : t.accentText,
                          },
                        ]}
                      >
                        {altPhase === 'paused'
                          ? localize('modeBar.alternate.pausedLabel', { turn: altCurrentTurn.label })
                          : altPhase === 'qari_loading'
                            ? localize('modeBar.alternate.loadingLabel', { turn: altCurrentTurn.label })
                            : altIsQariSpeaking || altPhase === 'handoff_to_qari'
                              ? localize('modeBar.alternate.qariLabel', { turn: altCurrentTurn.label })
                              : localize('modeBar.alternate.yourTurnLabel', { turn: altCurrentTurn.label })}
                      </Text>
                    </View>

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

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Skip to next turn"
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        onAltSkipTurn();
                      }}
                      style={({ pressed }) => [
                        styles.miniCircleBtn,
                        circleShadow,
                        {
                          backgroundColor: t.surfaceChrome,
                          borderColor: t.pillBorder,
                        },
                        pressed && { opacity: 0.78 },
                      ]}
                    >
                      <SkipForward
                        size={15}
                        strokeWidth={1.9}
                        color={t.mushafInk}
                        style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined}
                      />
                    </Pressable>
                  </>
                ) : (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={localize('alternateSetup.turnSize')}
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        onAltCycleTurnUnit();
                      }}
                      style={({ pressed }) => [
                        styles.speedPill,
                        {
                          backgroundColor: t.surfaceChrome,
                          borderColor: t.pillBorder,
                        },
                        pressed && { backgroundColor: t.roseVeil, borderColor: t.brandPrimary },
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[styles.contextRangeText, { color: t.mushafInk }]}
                      >
                        {altTurnUnit === 'half-page'
                          ? localize('alternateSetup.halfPageCompact')
                          : altTurnUnit === 'page'
                            ? localize('common.page')
                            : altTurnUnit === 1
                              ? localize('alternateSetup.oneAyah')
                              : localize('alternateSetup.nAyahs', { count: altTurnUnit })}
                      </Text>
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={
                        altStarter === 'qari'
                          ? localize('alternateSetup.qariFirst')
                          : localize('alternateSetup.youFirst')
                      }
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        onAltToggleStarter();
                      }}
                      style={({ pressed }) => [
                        styles.listenQariPill,
                        {
                          backgroundColor:
                            altStarter === 'qari' ? t.goldTintBg : t.roseVeil,
                          borderColor:
                            altStarter === 'qari' ? t.goldTintBorder : t.brandPrimary,
                        },
                        pressed && { opacity: 0.82 },
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.contextRangeText,
                          {
                            color: altStarter === 'qari' ? t.brandGoldText : t.accentText,
                          },
                        ]}
                      >
                        {altStarter === 'qari'
                          ? localize('modeBar.alternate.qariFirstShort')
                          : localize('modeBar.alternate.youFirstShort')}
                      </Text>
                    </Pressable>
                  </>
                )}
              </View>
            ) : activeMode === 'test' ? (
              <View style={styles.leftCluster}>
                {testViewPhase === 'countdown' ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Cancel test countdown"
                    onPress={() => {
                      triggerRatilHaptic('selection');
                      onTestExitQuiz();
                    }}
                    style={({ pressed }) => [
                      styles.miniCircleBtn,
                      circleShadow,
                      {
                        backgroundColor: t.surfaceChrome,
                        borderColor: t.pillBorder,
                      },
                      pressed && { opacity: 0.78 },
                    ]}
                  >
                    <Square
                      size={13}
                      strokeWidth={2}
                      color={t.brandPrimary}
                      fill={t.brandPrimary}
                    />
                  </Pressable>
                ) : testViewPhase === 'active' ? (
                  <View style={styles.miniCircleCluster}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Exit test"
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        onTestExitQuiz();
                      }}
                      style={({ pressed }) => [
                        styles.miniCircleBtn,
                        circleShadow,
                        {
                          backgroundColor: t.surfaceChrome,
                          borderColor: t.pillBorder,
                        },
                        pressed && { opacity: 0.78 },
                      ]}
                    >
                      <Square
                        size={13}
                        strokeWidth={2}
                        color={t.brandPrimary}
                        fill={t.brandPrimary}
                      />
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Reveal next word hint"
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        onTestHint();
                      }}
                      style={({ pressed }) => [
                        styles.miniCircleBtn,
                        circleShadow,
                        {
                          backgroundColor: pressed ? t.goldTintBg : t.surfaceChrome,
                          borderColor: t.goldTintBorder,
                        },
                      ]}
                    >
                      <Eye size={16} strokeWidth={1.9} color={t.brandGoldText} />
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={testIsLastPrompt ? 'Finish exam' : 'Next question'}
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        onTestNextPrompt();
                      }}
                      style={({ pressed }) => [
                        styles.miniCircleBtn,
                        circleShadow,
                        {
                          backgroundColor: testPromptCompletedWaitingNext
                            ? t.correctSoft
                            : t.surfaceChrome,
                          borderColor: testPromptCompletedWaitingNext
                            ? t.correctBorder
                            : t.pillBorder,
                        },
                        pressed && { opacity: 0.8 },
                      ]}
                    >
                      {testIsLastPrompt ? (
                        <Check
                          size={16}
                          strokeWidth={2.2}
                          color={
                            testPromptCompletedWaitingNext ? t.correctText : t.brandPrimary
                          }
                        />
                      ) : (
                        <SkipForward
                          size={15}
                          strokeWidth={2}
                          color={
                            testPromptCompletedWaitingNext ? t.correctText : t.brandPrimary
                          }
                        />
                      )}
                    </Pressable>
                  </View>
                ) : testViewPhase === 'summary' ? (
                  <View style={styles.miniCircleCluster}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Return to test setup"
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        onTestBackToSetup();
                      }}
                      style={({ pressed }) => [
                        styles.speedPill,
                        circleShadow,
                        { backgroundColor: t.surfaceChrome, borderColor: t.pillBorder },
                        pressed && { backgroundColor: t.roseVeil },
                      ]}
                    >
                      <Text style={[styles.contextRangeText, { color: t.mushafInk }]}>
                        {localize('common.setup')}
                      </Text>
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={localize('modeBar.test.retake')}
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        onTestStartQuiz();
                      }}
                      style={({ pressed }) => [
                        styles.listenQariPill,
                        circleShadow,
                        { backgroundColor: t.roseVeil, borderColor: t.brandPrimary, flexDirection: 'row', gap: 6 },
                        pressed && { opacity: 0.85 },
                      ]}
                    >
                      <RotateCcw size={13} strokeWidth={2} color={t.accentText} />
                      <Text style={[styles.contextText, { color: t.accentText }]}>
                        {localize('modeBar.test.retake')}
                      </Text>
                    </Pressable>
                  </View>
                ) : (
                  <View style={styles.miniCircleCluster}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={testScopeLabel}
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        onTestOpenSetup();
                      }}
                      style={({ pressed }) => [
                        styles.listenQariPill,
                        circleShadow,
                        { backgroundColor: t.surfaceChrome, borderColor: t.pillBorder },
                        pressed && { backgroundColor: t.roseVeil },
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[styles.contextRangeText, { color: t.mushafInk }]}
                      >
                        {localize('modeBar.test.summaryChip', {
                          scope: testScopeLabel,
                          count: testQuestionCount,
                          prompt:
                            testPromptType === 'audio'
                              ? localize('modeBar.test.audioShort')
                              : localize('modeBar.test.textShort'),
                        })}
                      </Text>
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Open test history and stability heatmap"
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        onTestOpenHistory();
                      }}
                      style={({ pressed }) => [
                        styles.miniCircleBtn,
                        circleShadow,
                        { backgroundColor: t.surfaceChrome, borderColor: t.pillBorder },
                        pressed && { backgroundColor: t.roseVeil },
                      ]}
                    >
                      <History size={16} strokeWidth={1.85} color={t.mushafInk} />
                    </Pressable>
                  </View>
                )}
              </View>
            ) : (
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
                    disabled={activeMode === 'recite' && (listening || preparing)}
                    onPress={handleToggleTray}
                    style={({ pressed }) => [
                      styles.miniCircleBtn,
                      circleShadow,
                      {
                        backgroundColor: t.surfaceChrome,
                        borderColor:
                          activeMode === 'recite' && reciteSubMode !== 'free'
                            ? t.brandPrimary
                            : t.pillBorder,
                        opacity:
                          activeMode === 'recite' && (listening || preparing)
                            ? 0.55
                            : 1,
                      },
                      pressed && { opacity: 0.78 },
                    ]}
                  >
                    <ChevronUp
                      size={17}
                      strokeWidth={1.85}
                      color={
                        activeMode === 'recite' && reciteSubMode !== 'free'
                          ? t.brandPrimary
                          : t.mushafInk
                      }
                    />
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      masked ? 'Show words' : 'Hide words with Hifdh veil'
                    }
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
                    <BlindIcon size={16} strokeWidth={1.85} color={t.brandPrimary} />
                  </Pressable>
                </View>

                {activeMode === 'recite' && (repeatEnabled || mistakeCount > 0) && (
                  <View style={styles.contextualBadges}>
                    {repeatEnabled && (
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
                        <Text
                          numberOfLines={1}
                          style={[styles.contextRangeText, { color: t.accentText }]}
                        >
                          {repeatPillLabel}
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
                  <View style={styles.miniCircleCluster}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={localize('modeBar.reveal.hideAyah')}
                      delayLongPress={320}
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        onStepPrevAyah();
                      }}
                      onLongPress={() => {
                        triggerRatilHaptic('selection');
                        onHideAllPage();
                      }}
                      style={({ pressed }) => [
                        styles.miniCircleBtn,
                        circleShadow,
                        {
                          backgroundColor: pressed ? t.roseVeil : t.surfaceChrome,
                          borderColor: t.pillBorder,
                        },
                      ]}
                    >
                      <Minus size={17} strokeWidth={2} color={t.mushafInk} />
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={localize('modeBar.reveal.showAyah')}
                      delayLongPress={320}
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        onStepNextAyah();
                      }}
                      onLongPress={() => {
                        triggerRatilHaptic('selection');
                        onRevealAllPage();
                      }}
                      style={({ pressed }) => [
                        styles.miniCircleBtn,
                        circleShadow,
                        {
                          backgroundColor: pressed ? t.roseVeil : t.surfaceChrome,
                          borderColor: t.pillBorder,
                        },
                      ]}
                    >
                      <Plus size={17} strokeWidth={2} color={t.mushafInk} />
                    </Pressable>
                  </View>
                )}


              </View>
            )}

            <ReciteFab
              theme={theme}
              size={56}
              state={fabState}
              iconKind={
                activeMode === 'test' && testViewPhase === 'active'
                  ? 'mic'
                  : activeMode === 'recite'
                    ? listening
                      ? 'mic'
                      : 'filled-mic'
                    : 'play'
              }
              customIcon={fabCustomIcon}
              busy={fabBusy}
              subscribeAudioLevel={subscribeAudioLevel}
              onPress={handlePrimaryTap}
              onLongPress={handleFabLongPress}
              accessibilityLabel={activeModeLabel}
              accessibilityHint={localize('modeBar.holdToSwitchMode')}
            />
          </View>
        </View>
      </Animated.View>

      <ReaderSheet
        visible={trayOpen}
        title={trayHeading}
        theme={theme}
        large={activeMode === 'listen' || activeMode === 'alternate'}
        onClose={closeAllTrays}
      >
        <ScrollView
          bounces={false}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.sheetScrollContent}
        >
          {activeMode === 'recite' ? (
            <View style={styles.sheetSection}>
              <View style={optionCardStyle}>
                <View style={styles.optionRow}>
                  <Text style={[styles.optionLabel, { color: t.mushafInk, textAlign }]}>
                    {localize('modeBar.subModes.takrar')}
                  </Text>
                  <RatilSwitch
                    value={repeatEnabled}
                    theme={theme}
                    disabled={preparing}
                    accessibilityLabel={localize('modeBar.subModes.takrar')}
                    onValueChange={(enabled) => onChangeReciteSubMode(enabled ? 'takrar' : 'free')}
                  />
                </View>
              </View>

              {repeatEnabled && (
                <>
                  <View style={styles.reciteSubSection}>
                    <Text style={[styles.reciteSectionLabel, { color: t.textMuted, textAlign }]}>
                      {localize('test.passage')}
                    </Text>
                    <TargetRangeSection
                      theme={theme}
                      scope={targetScope}
                      ayahRange={ayahRange}
                      targetSurahId={targetSurahId}
                      pageSurahs={pageSurahs}
                      target={activeTarget}
                      disabled={preparing}
                      onChangeScope={onChangeTargetScope}
                      onChangeAyahRange={onChangeAyahRange}
                      onChangeTargetSurah={onChangeTargetSurah}
                    />
                  </View>

                  <View style={optionCardStyle}>
                    <View style={styles.optionRow}>
                      <Text style={[styles.optionLabel, styles.optionLabelFlex, { color: t.mushafInk, textAlign }]}>
                        {localize('modeBar.repeatGoalTitle')}
                      </Text>
                      <View style={styles.intervalControl}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Decrease repeat goal"
                          disabled={preparing || takrarGoal <= 1}
                          onPress={() => {
                            triggerRatilHaptic('selection');
                            onChangeTakrarGoal(Math.max(1, takrarGoal - 1));
                          }}
                          style={[
                            styles.nudgeBtn,
                            {
                              borderColor: t.borderStrong,
                              opacity: preparing || takrarGoal <= 1 ? 0.4 : 1,
                            },
                          ]}
                        >
                          <Minus size={14} strokeWidth={1.85} color={t.brandPrimary} />
                        </Pressable>
                        <Text style={[styles.intervalText, { color: t.mushafInk }]}>
                          {takrarGoal}×
                        </Text>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Increase repeat goal"
                          disabled={preparing || takrarGoal >= 99}
                          onPress={() => {
                            triggerRatilHaptic('selection');
                            onChangeTakrarGoal(Math.min(99, takrarGoal + 1));
                          }}
                          style={[
                            styles.nudgeBtn,
                            {
                              borderColor: t.borderStrong,
                              opacity: preparing || takrarGoal >= 99 ? 0.4 : 1,
                            },
                          ]}
                        >
                          <Plus size={14} strokeWidth={1.85} color={t.brandPrimary} />
                        </Pressable>
                      </View>
                    </View>

                    <View style={[styles.revealHairline, { backgroundColor: t.hairline }]} />

                    <View style={styles.goalPresetsRow}>
                      {TAKRAR_GOALS.map((g) => {
                        const selected = takrarGoal === g;
                        return (
                          <Pressable
                            key={g}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            disabled={preparing}
                            onPress={() => {
                              triggerRatilHaptic('selection');
                              onChangeTakrarGoal(g);
                            }}
                            style={({ pressed }) => [
                              styles.goalPresetPill,
                              {
                                backgroundColor: selected ? t.brandPrimary : t.surfaceChrome,
                                borderColor: selected ? t.brandPrimary : t.hairline,
                                opacity: preparing ? 0.55 : pressed ? 0.82 : 1,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.goalPresetText,
                                { color: selected ? t.onBrand : t.textSecondary },
                              ]}
                            >
                              {g}×
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                </>
              )}
            </View>
          ) : activeMode === 'listen' ? (
            <ListenSetupPanel
              theme={theme}
              qariId={listenQari.id}
              playbackSpeed={listenPlaybackSpeed}
              repeatPerAyah={listenRepeatPerAyah}
              loopRange={listenLoopRange}
              echoPauseEnabled={listenEchoPauseEnabled}
              scope={listenScope}
              ayahRange={listenAyahRange}
              targetSurahId={listenTargetSurahId}
              pageSurahs={pageSurahs}
              target={listenTarget}
              activeSurahForDownload={listenActiveSurahForDownload}
              surahDownloadStats={listenSurahDownloadStats}
              wholeQuranDownloadStats={listenWholeQuranDownloadStats}
              downloadProgress={listenDownloadProgress}
              onSelectQari={onListenSelectQari}
              onChangeSpeed={onListenChangeSpeed}
              onChangeRepeatPerAyah={onListenChangeRepeatPerAyah}
              onToggleLoopRange={onListenToggleLoopRange}
              onToggleEchoPause={onListenToggleEchoPause}
              onChangeScope={onListenChangeScope}
              onChangeAyahRange={onListenChangeAyahRange}
              onChangeTargetSurah={onListenChangeTargetSurah}
              onDownloadSurah={onListenDownloadSurah}
              onDownloadWholeQuran={onListenDownloadWholeQuran}
              onCancelDownload={onListenCancelDownload}
              onDeleteDownloads={onListenDeleteDownloads}
              onRefreshStats={onListenRefreshStats}
            />
          ) : activeMode === 'alternate' ? (
            <AlternateSetupPanel
              theme={theme}
              scope={altScope}
              ayahRange={altAyahRange}
              targetSurahId={altTargetSurahId}
              pageSurahs={pageSurahs}
              target={altTarget}
              allowPageUnit={altAllowPageUnit}
              turnUnit={altTurnUnit}
              starter={altStarter}
              loopPassage={altLoopPassage}
              blindMode={masked}
              previewTurns={altPreviewTurns}
              effectiveQari={altEffectiveQari}
              requestedQari={listenQari}
              fellBackFromUnsupportedQari={altFellBackQari}
              playbackSpeed={listenPlaybackSpeed}
              disabled={altIsSessionActive || preparing}
              onChangeScope={onAltChangeScope}
              onChangeAyahRange={onAltChangeAyahRange}
              onChangeTargetSurah={onAltChangeTargetSurah}
              onChangeTurnUnit={onAltChangeTurnUnit}
              onChangeStarter={onAltChangeStarter}
              onToggleLoopPassage={onAltToggleLoopPassage}
              onToggleBlindMode={onToggleBlindMode}
              onSelectQari={onListenSelectQari}
              onChangeSpeed={onListenChangeSpeed}
            />
          ) : (
            <View style={optionCardStyle}>
              <View style={styles.optionRow}>
                <Text style={[styles.optionLabel, { color: t.mushafInk, textAlign }]}>
                  {localize('modeBar.reveal.paceLabel')}
                </Text>
                <View style={styles.intervalControl}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={localize('modeBar.reveal.fasterA11y')}
                    accessibilityState={{ disabled: currentInterval <= intervalMin }}
                    disabled={currentInterval <= intervalMin}
                    onPress={() => {
                      triggerRatilHaptic('selection');
                      onChangeRevealIntervalMs(
                        Math.max(intervalMin, currentInterval - intervalStep)
                      );
                    }}
                    style={[
                      styles.nudgeBtn,
                      {
                        borderColor: t.borderStrong,
                        opacity: currentInterval <= intervalMin ? 0.4 : 1,
                      },
                    ]}
                  >
                    <Minus size={14} strokeWidth={1.75} color={t.brandPrimary} />
                  </Pressable>
                  <Text style={[styles.intervalText, { color: t.mushafInk }]}>
                    {(currentInterval / 1000).toFixed(1)}s
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={localize('modeBar.reveal.slowerA11y')}
                    accessibilityState={{ disabled: currentInterval >= intervalMax }}
                    disabled={currentInterval >= intervalMax}
                    onPress={() => {
                      triggerRatilHaptic('selection');
                      onChangeRevealIntervalMs(
                        Math.min(intervalMax, currentInterval + intervalStep)
                      );
                    }}
                    style={[
                      styles.nudgeBtn,
                      {
                        borderColor: t.borderStrong,
                        opacity: currentInterval >= intervalMax ? 0.4 : 1,
                      },
                    ]}
                  >
                    <Plus size={14} strokeWidth={1.75} color={t.brandPrimary} />
                  </Pressable>
                </View>
              </View>

              <View style={[styles.revealHairline, { backgroundColor: t.hairline }]} />

              <View style={styles.optionRow}>
                <Text style={[styles.optionLabel, { color: t.mushafInk, textAlign }]}>
                  {localize('modeBar.reveal.autoNextPageLabel')}
                </Text>
                <RatilSwitch
                  value={revealAutoNextPage}
                  theme={theme}
                  accessibilityLabel={localize('modeBar.reveal.autoNextPageLabel')}
                  onValueChange={onToggleRevealAutoNextPage}
                />
              </View>
            </View>
          )}
        </ScrollView>
      </ReaderSheet>
    </>
  );
}

const styles = StyleSheet.create({
  overlayCollapsed: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 18,
  },
  wrapper: {},
  sheetScrollContent: {
    paddingTop: 2,
    paddingBottom: 6,
    gap: 14,
  },
  sheetSection: {
    gap: 14,
  },
  optionCard: {
    borderWidth: 1,
    borderRadius: RADII.card,
    overflow: 'hidden',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 15,
    paddingVertical: 13,
    gap: 12,
  },
  optionLabel: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 14.5,
    lineHeight: 20,
  },
  optionLabelFlex: {
    flex: 1,
  },
  reciteSubSection: {
    gap: 8,
  },
  reciteSectionLabel: {
    fontFamily: FONT_FAMILIES.uiBold,
    fontSize: 11.5,
    lineHeight: 16,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    paddingHorizontal: 4,
  },
  revealHairline: {
    height: StyleSheet.hairlineWidth,
    marginStart: 15,
  },
  goalPresetsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 15,
    paddingVertical: 11,
  },
  goalPresetPill: {
    flex: 1,
    height: 34,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goalPresetText: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 2,
    width: '100%',
  },
  hintPill: {
    position: 'absolute',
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
    gap: 7,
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
  speedPill: {
    height: 38,
    minWidth: 44,
    paddingHorizontal: 10,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  speedPillText: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  listenQariPill: {
    height: 38,
    paddingHorizontal: 11,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 1,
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
