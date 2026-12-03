import React from 'react';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';

export type StatusPillVariant = 'sage' | 'amber' | 'crimson' | 'range';

export interface StatusPillProps {
  label: string;
  theme: ThemePalette;
  variant?: StatusPillVariant;
  mono?: boolean;
  onPress?: () => void;
  style?: ViewStyle;
}

export function StatusPill({
  label,
  theme,
  variant = 'sage',
  mono = false,
  onPress,
  style,
}: StatusPillProps) {
  const t = getRatilTokens(theme);

  const spec = (() => {
    switch (variant) {
      case 'sage':
        return {
          bg: t.correctSoft,
          color: t.correctText,
          border: t.correctBorder,
          borderWidth: 1,
        };
      case 'amber':
        return {
          bg: t.hesitationSoft,
          color: t.hesitationText,
          border: t.hesitationBorder,
          borderWidth: 1,
        };
      case 'crimson':
        return {
          bg: t.mistakeSoft,
          color: t.mistakeText,
          border: t.mistakeBorder,
          borderWidth: 1,
        };
      case 'range':
        return {
          bg: t.rangePillBg,
          color: t.accentText,
          border: t.brandPrimary,
          borderWidth: 1.5,
        };
    }
  })();

  const content = (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: spec.bg,
          borderColor: spec.border,
          borderWidth: spec.borderWidth,
        },
        style,
      ]}
    >
      <Text
        numberOfLines={1}
        style={[
          styles.label,
          {
            color: spec.color,
            fontFamily: mono ? FONT_FAMILIES.monoMedium : FONT_FAMILIES.uiSemiBold,
          },
          mono && styles.tabular,
        ]}
      >
        {label}
      </Text>
    </View>
  );

  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={({ pressed }) => pressed && { opacity: 0.78 }}
      >
        {content}
      </Pressable>
    );
  }

  return content;
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 12.5,
    lineHeight: 16,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
