import React, { useEffect, useId } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from 'react-native-svg';
import { Mic, Pause, Play, Square } from 'lucide-react-native';
import { getRatilTokens, type ThemePalette } from '@/theme/tokens';
import { useFabPressMotion } from '@/theme/motion';
import { useReducedMotion } from '@/ui/useReducedMotion';

export type ReciteFabState = 'idle' | 'listening' | 'paused';
export type ReciteFabIconKind = 'play' | 'mic' | 'filled-mic' | 'test';

export interface ReciteFabProps {
  theme: ThemePalette;
  state?: ReciteFabState;
  iconKind?: ReciteFabIconKind;
  size?: number;
  busy?: boolean;
  disabled?: boolean;
  subscribeAudioLevel?: (listener: (level: number) => void) => () => void;
  onPress: () => void;
  onLongPress?: () => void;
  delayLongPress?: number;
  accessibilityLabel: string;
  accessibilityHint?: string;
  style?: ViewStyle;
  customIcon?: React.ReactNode;
}

export function ReciteFab({
  theme,
  state = 'idle',
  iconKind = 'play',
  size = 56,
  busy = false,
  disabled = false,
  subscribeAudioLevel,
  onPress,
  onLongPress,
  delayLongPress = 300,
  accessibilityLabel,
  accessibilityHint,
  style,
  customIcon,
}: ReciteFabProps) {
  const t = getRatilTokens(theme);
  const reduced = useReducedMotion();
  const gradId = useId().replace(/:/g, '_');
  const { animatedStyle, onPressIn, onPressOut, triggerPressHaptic } = useFabPressMotion(reduced);

  const audioLevel = useSharedValue(0);
  const idleBreathing = useSharedValue(0);

  useEffect(() => {
    if (state !== 'listening' || reduced) {
      audioLevel.value = withTiming(0, { duration: 150 });
      return;
    }

    if (subscribeAudioLevel) {
      return subscribeAudioLevel((lvl) => {
        audioLevel.value = withTiming(Math.max(0.08, Math.min(1, lvl)), {
          duration: 95,
          easing: Easing.out(Easing.quad),
        });
      });
    }

    idleBreathing.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 680, easing: Easing.inOut(Easing.sin) }),
        withTiming(0.25, { duration: 680, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      true
    );
    return () => {
      idleBreathing.value = 0;
    };
  }, [audioLevel, idleBreathing, reduced, state, subscribeAudioLevel]);

  const innerRingStyle = useAnimatedStyle(() => {
    const level = subscribeAudioLevel ? audioLevel.value : idleBreathing.value;
    const scale = state === 'listening' ? 1.12 + level * 0.22 : 1.14;
    return {
      transform: [{ scale }],
      opacity: state === 'listening' ? 0.92 : state === 'idle' ? 0.72 : 0,
    };
  });

  const outerRingStyle = useAnimatedStyle(() => {
    const level = subscribeAudioLevel ? audioLevel.value : idleBreathing.value;
    const scale = state === 'listening' ? 1.24 + level * 0.36 : 1.2;
    return {
      transform: [{ scale }],
      opacity: state === 'listening' ? 0.65 + level * 0.35 : 0,
    };
  });

  const isPaused = state === 'paused';
  const gradientStops = state === 'listening' ? t.fabListeningGradient : t.fabGradient;

  const renderGlyph = () => {
    if (busy) {
      return <ActivityIndicator size="small" color={isPaused ? t.brandPrimary : t.fabIconColor} />;
    }
    if (customIcon) {
      return customIcon;
    }
    if (isPaused) {
      return <Pause size={20} strokeWidth={2.2} color={t.brandPrimary} fill={t.brandPrimary} />;
    }
    if (state === 'listening') {
      return <Square size={17} strokeWidth={2} color={t.fabIconColor} fill={t.fabIconColor} />;
    }
    if (iconKind === 'filled-mic') {
      return (
        <Svg width={24} height={24} viewBox="0 0 256 256">
          <Path
            d="M128,176a48.05,48.05,0,0,0,48-48V64a48,48,0,0,0-96,0v64A48.05,48.05,0,0,0,128,176Zm80-48a8,8,0,0,0-16,0,64,64,0,0,1-128,0,8,8,0,0,0-16,0,80,80,0,0,0,72,79.6V232a8,8,0,0,0,16,0V207.6A80,80,0,0,0,208,128Z"
            fill={t.fabIconColor}
          />
        </Svg>
      );
    }
    if (iconKind === 'mic') {
      return <Mic size={22} strokeWidth={1.9} color={t.fabIconColor} />;
    }
    return (
      <Play
        size={21}
        strokeWidth={1.8}
        color={t.fabIconColor}
        fill={t.fabIconColor}
        style={{ marginLeft: 2 }}
      />
    );
  };

  return (
    <View style={[styles.wrap, { width: size + 16, height: size + 16 }, style]}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.auraRing,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: t.fabAuraOuter,
          },
          outerRingStyle,
        ]}
      />
      <Animated.View
        pointerEvents="none"
        style={[
          styles.auraRing,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: t.fabAura,
          },
          innerRingStyle,
        ]}
      />

      <Animated.View style={animatedStyle}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          accessibilityHint={accessibilityHint}
          accessibilityState={{ busy, disabled }}
          disabled={disabled}
          delayLongPress={delayLongPress}
          onPressIn={onPressIn}
          onPressOut={onPressOut}
          onPress={() => {
            if (disabled || busy) return;
            triggerPressHaptic();
            onPress();
          }}
          onLongPress={onLongPress}
          style={[
            styles.circle,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: isPaused ? t.mushafPaper : gradientStops[1],
              borderWidth: isPaused ? 2 : 0,
              borderColor: isPaused ? t.brandPrimary : 'transparent',
              ...(isPaused
                ? {}
                : Platform.select({
                    ios: {
                      shadowColor: t.fabShadow,
                      shadowOpacity: 0.34,
                      shadowRadius: 12,
                      shadowOffset: { width: 0, height: 6 },
                    },
                    android: {
                      elevation: 6,
                    },
                    default: {},
                  })),
            },
          ]}
        >
          {!isPaused && (
            <Svg
              width={size}
              height={size}
              viewBox="0 0 100 100"
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            >
              <Defs>
                <RadialGradient id={gradId} cx="32%" cy="28%" r="72%">
                  <Stop offset="0%" stopColor={gradientStops[0]} />
                  <Stop offset="68%" stopColor={gradientStops[1]} />
                  <Stop offset="100%" stopColor={gradientStops[2]} />
                </RadialGradient>
              </Defs>
              <Circle cx="50" cy="50" r="50" fill={`url(#${gradId})`} />
            </Svg>
          )}
          <View style={styles.iconLayer}>{renderGlyph()}</View>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  auraRing: {
    position: 'absolute',
  },
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  iconLayer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
