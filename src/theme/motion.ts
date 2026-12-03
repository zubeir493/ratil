import { useCallback, useEffect } from 'react';
import * as Haptics from 'expo-haptics';
import {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

/**
 * Ratil Motion & Micro-Interaction Presets (v1.2 Brand Guide)
 * Zero bouncy overshoot on reading elements so Arabic diacritics remain razor-sharp.
 */
export const MOTION_SPRINGS = {
  wordReveal: {
    stiffness: 280,
    damping: 26,
    mass: 1,
    overshootClamping: true,
  },
  fabPress: {
    stiffness: 220,
    damping: 22,
    mass: 1,
    overshootClamping: true,
  },
  toggleSwitch: {
    stiffness: 260,
    damping: 24,
    mass: 1,
    overshootClamping: true,
  },
} as const;

export const MOTION_TIMINGS = {
  wordRevealRisePx: 3,
  fabPressedScale: 0.94,
  ayahCompletePeakScale: 1.14,
  ayahCompleteDurationMs: 260,
  hesitationUnderlineDurationMs: 320,
  mistakeNudgePx: 4,
  mistakeNudgeDurationMs: 220,
  bannerStrokeDurationMs: 420,
  bannerTitleDelayMs: 80,
  bannerTitleDurationMs: 260,
} as const;

export type RatilHapticKind =
  | 'fabPress'
  | 'ayahComplete'
  | 'hesitation'
  | 'mistake'
  | 'success'
  | 'selection';

export function triggerRatilHaptic(kind: RatilHapticKind): void {
  try {
    switch (kind) {
      case 'fabPress':
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        return;
      case 'ayahComplete':
      case 'selection':
        void Haptics.selectionAsync().catch(() => {});
        return;
      case 'hesitation':
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        return;
      case 'mistake':
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        return;
      case 'success':
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        return;
    }
  } catch {
    // Safe no-op in non-native test environments
  }
}

/**
 * Play / Mic FAB press feedback: scale 0.94 -> 1.0 with spring(220, 22) + medium haptic.
 */
export function useFabPressMotion(reducedMotion: boolean) {
  const scale = useSharedValue(1);

  const onPressIn = useCallback(() => {
    if (reducedMotion) return;
    scale.value = withSpring(MOTION_TIMINGS.fabPressedScale, MOTION_SPRINGS.fabPress);
  }, [reducedMotion, scale]);

  const onPressOut = useCallback(() => {
    if (reducedMotion) {
      scale.value = 1;
      return;
    }
    scale.value = withSpring(1, MOTION_SPRINGS.fabPress);
  }, [reducedMotion, scale]);

  const triggerPressHaptic = useCallback(() => {
    triggerRatilHaptic('fabPress');
  }, []);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return { animatedStyle, onPressIn, onPressOut, triggerPressHaptic };
}

/**
 * Word Auto-Reveal: veil opacity 1 -> 0 + 3px rise with spring(280, 26), silent.
 */
export function useWordRevealMotion(revealed: boolean, reducedMotion: boolean) {
  const progress = useSharedValue(revealed ? 1 : 0);

  useEffect(() => {
    if (reducedMotion) {
      progress.value = revealed ? 1 : 0;
      return;
    }
    progress.value = withSpring(revealed ? 1 : 0, MOTION_SPRINGS.wordReveal);
  }, [progress, reducedMotion, revealed]);

  const veilStyle = useAnimatedStyle(() => ({
    opacity: 1 - progress.value,
  }));

  const glyphStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [
      { translateY: (1 - progress.value) * MOTION_TIMINGS.wordRevealRisePx },
    ],
  }));

  return { veilStyle, glyphStyle };
}

/**
 * Ayah Complete: medallion scale 1.0 -> 1.14 -> 1.0 (260ms ease-out) + light selection haptic.
 */
export function useAyahCompleteMotion(reducedMotion: boolean) {
  const scale = useSharedValue(1);

  const pulse = useCallback(() => {
    triggerRatilHaptic('ayahComplete');
    if (reducedMotion) return;
    const half = Math.round(MOTION_TIMINGS.ayahCompleteDurationMs / 2);
    scale.value = withSequence(
      withTiming(MOTION_TIMINGS.ayahCompletePeakScale, {
        duration: half,
        easing: Easing.out(Easing.cubic),
      }),
      withTiming(1, {
        duration: half,
        easing: Easing.out(Easing.cubic),
      })
    );
  }, [reducedMotion, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return { animatedStyle, pulse };
}

/**
 * Hesitation Signal: right-to-left amber dotted underline (320ms linear) + soft warning haptic.
 */
export function useHesitationMotion(active: boolean, reducedMotion: boolean) {
  const widthProgress = useSharedValue(active ? 1 : 0);

  useEffect(() => {
    if (active) {
      triggerRatilHaptic('hesitation');
    }
    if (reducedMotion) {
      widthProgress.value = active ? 1 : 0;
      return;
    }
    widthProgress.value = withTiming(active ? 1 : 0, {
      duration: MOTION_TIMINGS.hesitationUnderlineDurationMs,
      easing: Easing.linear,
    });
  }, [active, reducedMotion, widthProgress]);

  const underlineStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: widthProgress.value }],
    opacity: widthProgress.value > 0.01 ? 1 : 0,
  }));

  return { underlineStyle };
}

/**
 * Mistake Feedback: terracotta highlight + 4px damped horizontal nudge (220ms) + error notification haptic.
 */
export function useMistakeNudgeMotion(reducedMotion: boolean) {
  const translateX = useSharedValue(0);

  const nudge = useCallback(() => {
    triggerRatilHaptic('mistake');
    if (reducedMotion) return;
    const amp = MOTION_TIMINGS.mistakeNudgePx;
    const step = Math.round(MOTION_TIMINGS.mistakeNudgeDurationMs / 4);
    cancelAnimation(translateX);
    translateX.value = withSequence(
      withTiming(-amp, { duration: step, easing: Easing.out(Easing.quad) }),
      withTiming(amp * 0.65, { duration: step, easing: Easing.inOut(Easing.quad) }),
      withTiming(-amp * 0.25, { duration: step, easing: Easing.inOut(Easing.quad) }),
      withTiming(0, { duration: step, easing: Easing.out(Easing.quad) })
    );
  }, [reducedMotion, translateX]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  return { animatedStyle, nudge };
}

/**
 * Surah Banner Entry: outward gold hairline stroke draw (420ms cubic ease-out) + 80ms delayed title fade-in.
 */
export function useSurahBannerMotion(reducedMotion: boolean) {
  const strokeProgress = useSharedValue(reducedMotion ? 1 : 0);
  const titleOpacity = useSharedValue(reducedMotion ? 1 : 0);

  useEffect(() => {
    if (reducedMotion) {
      strokeProgress.value = 1;
      titleOpacity.value = 1;
      return;
    }
    strokeProgress.value = 0;
    titleOpacity.value = 0;
    strokeProgress.value = withTiming(1, {
      duration: MOTION_TIMINGS.bannerStrokeDurationMs,
      easing: Easing.out(Easing.cubic),
    });
    titleOpacity.value = withDelay(
      MOTION_TIMINGS.bannerTitleDelayMs,
      withTiming(1, {
        duration: MOTION_TIMINGS.bannerTitleDurationMs,
        easing: Easing.out(Easing.cubic),
      })
    );
  }, [reducedMotion, strokeProgress, titleOpacity]);

  const hairlineStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: strokeProgress.value }],
    opacity: strokeProgress.value,
  }));

  const titleStyle = useAnimatedStyle(() => ({
    opacity: titleOpacity.value,
  }));

  return { hairlineStyle, titleStyle };
}
