import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';
import { triggerRatilHaptic } from '@/theme/motion';

export type RatilButtonVariant = 'primary' | 'tonal' | 'outline' | 'danger' | 'disabled';

export interface RatilButtonProps {
  label: string;
  theme: ThemePalette;
  variant?: RatilButtonVariant;
  onPress?: () => void;
  disabled?: boolean;
  loading?: boolean;
  icon?: React.ReactNode;
  fullWidth?: boolean;
  style?: ViewStyle;
  accessibilityLabel?: string;
}

export function RatilButton({
  label,
  theme,
  variant = 'primary',
  onPress,
  disabled = false,
  loading = false,
  icon,
  fullWidth = false,
  style,
  accessibilityLabel,
}: RatilButtonProps) {
  const t = getRatilTokens(theme);
  const resolvedVariant: RatilButtonVariant = disabled ? 'disabled' : variant;
  const isDisabled = disabled || resolvedVariant === 'disabled' || loading;

  const palette = (() => {
    switch (resolvedVariant) {
      case 'primary':
        return {
          bg: t.brandPrimary,
          text: t.onBrand,
          border: t.brandPrimary,
          pressedBg: t.brandPressed,
        };
      case 'tonal':
        return {
          bg: t.roseVeil,
          text: t.accentText,
          border: t.roseVeilBorder,
          pressedBg: t.roseVeilStrong,
        };
      case 'outline':
        return {
          bg: t.surfaceChrome,
          text: t.mushafInk,
          border: t.borderStrong,
          pressedBg: t.surfaceElevated,
        };
      case 'danger':
        return {
          bg: t.dangerBg,
          text: t.dangerText,
          border: t.dangerBorder,
          pressedBg: t.mistakeSoft,
        };
      case 'disabled':
        return {
          bg: t.disabledBg,
          text: t.disabledText,
          border: 'transparent',
          pressedBg: t.disabledBg,
        };
    }
  })();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={() => {
        triggerRatilHaptic('selection');
        onPress?.();
      }}
      style={({ pressed }) => [
        styles.button,
        fullWidth && styles.fullWidth,
        {
          backgroundColor: pressed && !isDisabled ? palette.pressedBg : palette.bg,
          borderColor: palette.border,
          borderWidth: resolvedVariant === 'primary' || resolvedVariant === 'disabled' ? 0 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={palette.text} />
      ) : (
        <View style={styles.inner}>
          {icon}
          <Text numberOfLines={1} style={[styles.label, { color: palette.text }]}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    height: 44,
    paddingHorizontal: 22,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  fullWidth: {
    width: '100%',
  },
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  label: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 14,
    lineHeight: 18,
    letterSpacing: 0.14,
  },
});
