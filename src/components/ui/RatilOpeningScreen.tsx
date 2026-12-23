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
  RATIL_LOGO_CONTOURS,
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
  clipId: string;
  progress: SharedValue<number>;
}

function DrawnStroke({ stroke, clipId, progress }: DrawnStrokeProps) {
  const dashSpan = stroke.length + 12;
  const dashArray = useMemo(() => `${dashSpan} ${dashSpan}`, [dashSpan]);
  const span = Math.max(0.01, stroke.t1 - stroke.t0);

  const ivoryBodyProps = useAnimatedProps(() => {
    const raw = Math.max(0, Math.min(1, (progress.value - stroke.t0) / span));
    // Per-stroke quadratic ease-in-out gives each qalam stroke organic nib acceleration.
    const eased = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;
    return {
      strokeDashoffset: dashSpan * (1 - eased),
      opacity: raw <= 0.002 ? 0 : 1,
    };
  });

  return (
    <G clipPath={`url(#${clipId})`}>
      <AnimatedPath
        d={stroke.d}
        fill="none"
        stroke={BRAND_IVORY}
        strokeWidth={stroke.width}
        strokeDasharray={dashArray}
        strokeLinecap="butt"
        strokeLinejoin="round"
        animatedProps={ivoryBodyProps}
      />
    </G>
  );
}

/**
 * Branded burgundy launch screen that writes the Arabic `رَتِّلْ` wordmark
 * right-to-left with a qalam cadence: consonant skeleton (ر → تـ → ل) first,
 * followed by dots, harakat, and ornaments right-to-left.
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

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const onDrawCompleteRef = useRef(onDrawComplete);
  onDrawCompleteRef.current = onDrawComplete;
  const drawStartedRef = useRef(false);
  const [drawCompleted, setDrawCompleted] = useState(false);

  const drawProgress = useSharedValue(reduced ? 1 : 0);
  const settleOpacity = useSharedValue(reduced ? 1 : 0);
  const logoScale = useSharedValue(reduced ? 1 : 0.965);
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

    // Linear master clock so each stroke's own [t0, t1] window and quadratic ease govern rhythm.
    drawProgress.value = withTiming(
      1,
      {
        duration: 1800,
        easing: Easing.linear,
      },
      (finished) => {
        if (finished) runOnJS(notifyDrawComplete)();
      }
    );

    settleOpacity.value = withDelay(
      1660,
      withTiming(1, { duration: 240, easing: Easing.out(Easing.cubic) })
    );

    logoScale.value = withSequence(
      withTiming(1.008, { duration: 1700, easing: Easing.out(Easing.cubic) }),
      withTiming(1, { duration: 260, easing: Easing.inOut(Easing.cubic) })
    );
  }, [drawProgress, logoScale, reduced, settleOpacity, started]);

  useEffect(() => {
    if (!started || !readyToExit || !drawCompleted) return;

    const notifyComplete = () => onCompleteRef.current();
    const minDelayMs = reduced ? 240 : 220;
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
            {RATIL_LOGO_CONTOURS.map((contour, index) => (
              <ClipPath key={index} id={`clip_${baseId}_${index}`}>
                <Path d={contour.d} clipRule="nonzero" />
              </ClipPath>
            ))}
          </Defs>

          {RATIL_LOGO_STROKES.map((stroke) => (
            <DrawnStroke
              key={stroke.id}
              stroke={stroke}
              clipId={`clip_${baseId}_${stroke.contourIndex}`}
              progress={drawProgress}
            />
          ))}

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
