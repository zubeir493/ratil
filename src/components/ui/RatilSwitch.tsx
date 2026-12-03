import React, { useEffect } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { getRatilTokens, type ThemePalette } from '@/theme/tokens';
import { MOTION_SPRINGS, triggerRatilHaptic } from '@/theme/motion';
import { useReducedMotion } from '@/ui/useReducedMotion';

export interface RatilSwitchProps {
  value: boolean;
  theme: ThemePalette;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  accessibilityLabel: string;
}

const TRACK_W = 44;
const TRACK_H = 24;
const THUMB_SIZE = 18;
const PADDING = 3;
const TRAVEL = TRACK_W - THUMB_SIZE - PADDING * 2;

export function RatilSwitch({
  value,
  theme,
  onValueChange,
  disabled = false,
  accessibilityLabel,
}: RatilSwitchProps) {
  const t = getRatilTokens(theme);
  const reduced = useReducedMotion();
  const progress = useSharedValue(value ? 1 : 0);

  useEffect(() => {
    if (reduced) {
      progress.value = value ? 1 : 0;
      return;
    }
    progress.value = withSpring(value ? 1 : 0, MOTION_SPRINGS.toggleSwitch);
  }, [progress, reduced, value]);

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.value * TRAVEL }],
  }));

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      hitSlop={8}
      onPress={() => {
        triggerRatilHaptic('selection');
        onValueChange(!value);
      }}
      style={[
        styles.track,
        {
          backgroundColor: value ? t.brandPrimary : t.toggleOff,
          opacity: disabled ? 0.55 : 1,
        },
      ]}
    >
      <Animated.View
        style={[
          styles.thumb,
          { backgroundColor: '#FFFFFF' },
          thumbStyle,
        ]}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: {
    width: TRACK_W,
    height: TRACK_H,
    borderRadius: 999,
    padding: PADDING,
    justifyContent: 'center',
  },
  thumb: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    shadowColor: '#1A1718',
    shadowOpacity: 0.14,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
});
