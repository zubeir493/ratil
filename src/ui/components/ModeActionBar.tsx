import React, { useEffect, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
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
  X,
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
import { ReciteFab, SegmentedControl } from '@/components/ui';
import {
  type AlternatePhase,
  type AlternateStarter,
  type AlternateTurn,
  type AlternateTurnUnit,
} from '@/hifdh/alternateEngine';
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
import type { TestPromptType, TestViewPhase } from '@/hifdh/testEngine';
import {
  APP_MODE_META,
  type AppMode,
  type ReciteSubMode,
} from '@/state/appMode';
import type { QariPlaybackStatus } from '@/state/useQariPlayer';
import { useI18n } from '@/i18n/useI18n';
import { triggerRatilHaptic } from '@/theme/motion';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';
import { AlternateSetupPanel } from './AlternateSetupPanel';
import { ListenSetupPanel } from './ListenSetupPanel';
import { TargetRangeSection } from './TargetRangeSection';

export const COLLAPSED_BAR_ROW_HEIGHT = 68;

export function getCollapsedModeBarHeight(bottomInset: number): number {
  return COLLAPSED_BAR_ROW_HEIGHT + Math.max(bottomInset, 8) + 1;
}

export interface ModeActionBarProps {
  theme: ThemePalette;
  bottomInset: number;
  topInset?: number;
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
  onChangeRevealUnit: (unit: RevealUnit) => void;
  onChangeRevealIntervalMs: (ms: number) => void;
  onPlaceholderAction: (mode: AppMode) => void;
}

const TAKRAR_GOALS = [3, 5, 10, 20] as const;

export function ModeActionBar({
  theme,
  bottomInset,
  topInset = 0,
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
  onChangeRevealUnit,
  onChangeRevealIntervalMs,
  onPlaceholderAction,
}: ModeActionBarProps) {
  const t = getRatilTokens(theme);
  const { language, isRTL, dirStyle, textAlign, t: localize, formatSurahName } = useI18n();
  const [revealPaceOpen, setRevealPaceOpen] = useState(false);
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

  // Keep Recite, Listen & Alternate FABs solid filled burgundy (never outline when paused)
  const fabState =
    (activeMode === 'recite' && listening) ||
    (activeMode === 'test' && testViewPhase === 'active' && listening) ||
    listenActive ||
    (activeMode === 'alternate' && altIsUserMicActive) ||
    (activeMode === 'reveal' && autoReveal.playing)
      ? 'listening'
      : activeMode === 'reveal' &&
          !autoReveal.playing &&
          autoReveal.revealedWordCount > 0 &&
          autoReveal.revealedWordCount < autoReveal.totalWords
        ? 'paused'
        : 'idle';

  const subModeOptions = [
    { id: 'free' as const, label: localize('modeBar.subModes.free') },
    { id: 'memorize' as const, label: localize('modeBar.subModes.memorize') },
    { id: 'takrar' as const, label: localize('modeBar.subModes.takrar') },
  ];

  const localizedListenQari = language === 'ar' ? listenQari.nameAr : listenQari.shortName;
  const localizedActiveTargetShort =
    activeTarget.scope === 'surah'
      ? formatSurahName(activeTarget.primaryPassage.surah)
      : activeTarget.scope === 'page'
        ? localize('common.pageNum', { page: activeTarget.startPage })
        : activeTarget.shortLabel;
  const localizedActiveTargetDesc = `${formatSurahName(activeTarget.primaryPassage.surah)} ${activeTarget.primaryPassage.surah}:${activeTarget.primaryPassage.fromAyah}–${activeTarget.primaryPassage.toAyah}`;

  const BlindIcon = masked ? EyeOff : Eye;
  const meta = APP_MODE_META[activeMode];
  const activeModeLabel = localize(`modes.${activeMode}` as const);
  const trayOpen =
    (activeMode === 'recite' && reciteOptionsOpen && !listening) ||
    (activeMode === 'listen' && listenOptionsOpen) ||
    (activeMode === 'alternate' && alternateOptionsOpen && !altIsSessionActive) ||
    (activeMode === 'reveal' && revealPaceOpen);

  const stylePillLabel =
    reciteSubMode === 'free'
      ? localize('modeBar.subModes.free')
      : reciteSubMode === 'memorize'
        ? localizedActiveTargetShort
        : listening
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
      <View pointerEvents="box-none" style={styles.overlayCollapsed}>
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
                        <Text
                          numberOfLines={1}
                          style={[styles.contextRangeText, { color: t.accentText }]}
                        >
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
                      <Text style={[styles.contextText, { color: t.mushafInk }]}>
                        {localize('modeBar.reveal.hideAyah')}
                      </Text>
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={localize('modeBar.reveal.showAyah')}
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
                      <Text style={[styles.contextText, { color: t.mushafInk }]}>
                        {localize('modeBar.reveal.showAyah')}
                      </Text>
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
                      : 'play'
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
      </View>

      <Modal
        visible={trayOpen}
        animationType="slide"
        statusBarTranslucent
        onRequestClose={closeAllTrays}
      >
        <View
          style={[
            styles.modalRoot,
            dirStyle,
            {
              backgroundColor: t.surfaceChrome,
              paddingTop: Math.max(topInset, 16),
              paddingBottom: Math.max(bottomInset, 12),
            },
          ]}
        >
          <View style={[styles.modalTopBar, { borderBottomColor: t.hairline }]}>
            <Text style={[styles.sheetTitle, { color: t.mushafInk, textAlign }]}>
              {trayHeading}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={localize('common.close')}
              onPress={closeAllTrays}
              style={({ pressed }) => [
                styles.modalCloseBtn,
                { backgroundColor: t.mushafPaper, borderColor: t.hairline },
                pressed && { opacity: 0.75 },
              ]}
            >
              <X size={18} strokeWidth={2} color={t.mushafInk} />
            </Pressable>
          </View>

          <ScrollView
            bounces={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.sheetScrollContent}
          >
            {activeMode === 'recite' ? (
              <View style={styles.sheetSection}>
                <SegmentedControl
                  options={subModeOptions}
                  selectedId={reciteSubMode}
                  theme={theme}
                  disabled={preparing}
                  onSelect={onChangeReciteSubMode}
                />

                {reciteSubMode !== 'free' && (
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
                        <Text style={[styles.rangeNum, { color: t.accentText }]}>
                          {takrarGoal}×
                        </Text>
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
                              {unit === 'word'
                                ? localize('modeBar.reveal.word')
                                : localize('modeBar.reveal.ayah')}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <View style={styles.intervalControl}>
                      <Pressable
                        accessibilityLabel={localize('modeBar.reveal.fasterA11y')}
                        onPress={() =>
                          onChangeRevealIntervalMs(
                            Math.max(intervalMin, currentInterval - intervalStep)
                          )
                        }
                        style={[styles.nudgeBtn, { borderColor: t.borderStrong }]}
                      >
                        <Minus size={14} strokeWidth={1.75} color={t.brandPrimary} />
                      </Pressable>
                      <Text style={[styles.intervalText, { color: t.mushafInk }]}>
                        {(currentInterval / 1000).toFixed(1)}s
                      </Text>
                      <Pressable
                        accessibilityLabel={localize('modeBar.reveal.slowerA11y')}
                      onPress={() =>
                        onChangeRevealIntervalMs(
                          Math.min(intervalMax, currentInterval + intervalStep)
                        )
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
      </Modal>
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
  modalRoot: {
    flex: 1,
  },
  modalTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetScrollContent: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 640,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 32,
    gap: 16,
  },
  sheetTitle: {
    fontFamily: FONT_FAMILIES.displayMedium,
    fontSize: 21,
    lineHeight: 26,
    letterSpacing: -0.35,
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
  rangeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rangeNum: {
    minWidth: 28,
    textAlign: 'center',
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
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
