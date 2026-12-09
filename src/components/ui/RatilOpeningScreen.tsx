import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { ClipPath, Defs, G, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import {
  RATIL_LOGO_CLIP_PATH,
  RATIL_LOGO_STROKES,
  RATIL_LOGO_VIEWBOX,
  type CalligraphyStroke,
} from '@/data/ratilLogoPaths';
import { useReducedMotion } from '@/ui/useReducedMotion';

const AnimatedPath = Animated.createAnimatedComponent(Path);

const BRAND_GOLD = '#D8B16A';
const BRAND_IVORY = '#FAF8F4';
const BURGUNDY_CENTER = '#87263D';
const BURGUNDY_MID = '#6B1D2F';
const BURGUNDY_EDGE = '#4A1120';

export interface RatilOpeningScreenProps {
  /** Whether bundled fonts and initial app setup are ready before fading out. */
  readyToExit: boolean;
  /** Whether the native splash has hidden so the launch draw animation can start cleanly. */
  started?: boolean;
  /** Called when the calligraphy stroke draw completes, right before exit settle/fade. */
  onDrawComplete?: () => void;
  /** Called once the exit fade finishes so the launch overlay unmounts cleanly. */
  onComplete: () => void;
}

interface DrawnStrokeProps {
  stroke: CalligraphyStroke;
  progress: SharedValue<number>;
}

function DrawnStroke({ stroke, progress }: DrawnStrokeProps) {
  const dashSpan = stroke.length + 24;
  const dashArray = useMemo(() => `${dashSpan} ${dashSpan}`, [dashSpan]);
  const span = Math.max(0.01, stroke.t1 - stroke.t0);

  const ivoryBodyProps = useAnimatedProps(() => {
    const local = Math.max(0, Math.min(1, (progress.value - stroke.t0) / span));
    return {
      strokeDashoffset: dashSpan * (1 - local),
      opacity: local <= 0.004 ? 0 : 1,
    };
  });

  return (
    <AnimatedPath
      d={stroke.d}
      fill="none"
      stroke={BRAND_IVORY}
      strokeWidth={stroke.width}
      strokeDasharray={dashArray}
      strokeLinecap="round"
      strokeLinejoin="round"
      animatedProps={ivoryBodyProps}
    />
  );
}

/**
 * Branded burgundy launch screen that draws the Arabic `رَتِّلْ` wordmark
 * sequentially from right to left across each letter and harakah.
 */
export function RatilOpeningScreen({
  readyToExit,
  started = true,
  onDrawComplete,
  onComplete,
}: RatilOpeningScreenProps) {
  const reduced = useReducedMotion();
  const baseId = useId().replace(/:/g, '_');
  const gradId = `bg_${baseId}`;
  const clipId = `clip_${baseId}`;

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const onDrawCompleteRef = useRef(onDrawComplete);
  onDrawCompleteRef.current = onDrawComplete;
  const drawStartedRef = useRef(false);
  const [drawCompleted, setDrawCompleted] = useState(false);

  const drawProgress = useSharedValue(reduced ? 1 : 0);
  const settleOpacity = useSharedValue(reduced ? 1 : 0);
  const logoScale = useSharedValue(reduced ? 1 : 0.96);
  const containerOpacity = useSharedValue(1);

  useEffect(() => {
    if (reduced && !drawStartedRef.current) {
      drawProgress.value = 1;
      settleOpacity.value = 1;
      logoScale.value = 1;
    }
    if (!started || drawStartedRef.current) return;
    drawStartedRef.current = true;

    const notifyDrawComplete = () => {
      setDrawCompleted(true);
      onDrawCompleteRef.current?.();
    };

    if (reduced) {
      drawProgress.value = 1;
      settleOpacity.value = 1;
      logoScale.value = 1;
      notifyDrawComplete();
      return;
    }

    drawProgress.value = withTiming(
      1,
      {
        duration: 1450,
        easing: Easing.bezier(0.24, 0.88, 0.28, 1),
      },
      (finished) => {
        if (finished) runOnJS(notifyDrawComplete)();
      }
    );

    settleOpacity.value = withDelay(
      1260,
      withTiming(1, { duration: 280, easing: Easing.out(Easing.cubic) })
    );

    logoScale.value = withSequence(
      withTiming(1.012, { duration: 1380, easing: Easing.out(Easing.cubic) }),
      withTiming(1, { duration: 280, easing: Easing.inOut(Easing.cubic) })
    );
  }, [drawProgress, logoScale, reduced, settleOpacity, started]);

  useEffect(() => {
    if (!started || !readyToExit || !drawCompleted) return;

    const notifyComplete = () => onCompleteRef.current();
    const minDelayMs = reduced ? 240 : 230;
    const timer = setTimeout(() => {
      containerOpacity.value = withTiming(
        0,
        { duration: reduced ? 180 : 320, easing: Easing.out(Easing.cubic) },
        (finished) => {
          if (finished) runOnJS(notifyComplete)();
        }
      );
    }, minDelayMs);

    return () => clearTimeout(timer);
  }, [containerOpacity, drawCompleted, readyToExit, reduced, started]);

  const containerStyle = useAnimatedStyle(() => ({
    opacity: containerOpacity.value,
  }));

  const logoWrapStyle = useAnimatedStyle(() => ({
    transform: [{ scale: logoScale.value }],
  }));

  const settledFillProps = useAnimatedProps(() => ({
    opacity: settleOpacity.value,
  }));

  const goldOutlineProps = useAnimatedProps(() => ({
    opacity: settleOpacity.value * 0.55,
  }));

  return (
    <Animated.View
      accessibilityLabel="Ratil"
      accessibilityRole="image"
      style={[styles.overlay, containerStyle]}
    >
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
        <Defs>
          <RadialGradient id={gradId} cx="50%" cy="46%" rx="72%" ry="58%">
            <Stop offset="0%" stopColor={BURGUNDY_CENTER} />
            <Stop offset="55%" stopColor={BURGUNDY_MID} />
            <Stop offset="100%" stopColor={BURGUNDY_EDGE} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gradId})`} />
      </Svg>

      <Animated.View renderToHardwareTextureAndroid style={[styles.logoBox, logoWrapStyle]}>
        <Svg width={216} height={167} viewBox={RATIL_LOGO_VIEWBOX}>
          <Defs>
            <ClipPath id={clipId}>
              <Path d={RATIL_LOGO_CLIP_PATH} clipRule="nonzero" />
            </ClipPath>
          </Defs>

          <G clipPath={`url(#${clipId})`}>
            {RATIL_LOGO_STROKES.map((stroke) => (
              <DrawnStroke key={stroke.id} stroke={stroke} progress={drawProgress} />
            ))}
          </G>

          <AnimatedPath
            d={RATIL_LOGO_CLIP_PATH}
            fill={BRAND_IVORY}
            stroke="none"
            animatedProps={settledFillProps}
          />
          <AnimatedPath
            d={RATIL_LOGO_CLIP_PATH}
            fill="none"
            stroke={BRAND_GOLD}
            strokeWidth={1.1}
            animatedProps={goldOutlineProps}
          />
        </Svg>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: BURGUNDY_EDGE,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
  },
  logoBox: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
