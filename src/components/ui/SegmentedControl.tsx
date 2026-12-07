import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';
import { triggerRatilHaptic } from '@/theme/motion';

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
  icon?: (color: string) => React.ReactNode;
}

export interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  selectedId: T;
  theme: ThemePalette;
  onSelect: (id: T) => void;
  disabled?: boolean;
  style?: ViewStyle;
}

export function SegmentedControl<T extends string>({
  options,
  selectedId,
  theme,
  onSelect,
  disabled = false,
  style,
}: SegmentedControlProps<T>) {
  const t = getRatilTokens(theme);

  return (
    <View
      style={[
        styles.track,
        {
          backgroundColor: t.isDark ? t.surfaceElevated : '#F4EFF1',
          borderColor: t.hairline,
        },
        style,
      ]}
    >
      {options.map((opt) => {
        const active = opt.id === selectedId;
        const textColor = active ? t.accentText : t.textMuted;
        return (
          <Pressable
            key={opt.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: active, disabled }}
            disabled={disabled}
            onPress={() => {
              if (!active) {
                triggerRatilHaptic('selection');
              }
              onSelect(opt.id);
            }}
            style={[
              styles.item,
              active && [
                styles.activeItem,
                {
                  backgroundColor: t.surfaceChrome,
                  borderColor: t.hairline,
                },
                Platform.select({
                  ios: {
                    shadowColor: '#1A1718',
                    shadowOpacity: 0.08,
                    shadowRadius: 3,
                    shadowOffset: { width: 0, height: 1 },
                  },
                  android: {
                    elevation: 1,
                  },
                  default: {},
                }),
              ],
            ]}
          >
            {opt.icon?.(textColor)}
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.78}
              style={[
                styles.label,
                {
                  color: textColor,
                  fontFamily: active ? FONT_FAMILIES.uiSemiBold : FONT_FAMILIES.uiMedium,
                },
              ]}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: RADII.segmented,
    padding: 3,
    gap: 2,
  },
  item: {
    flex: 1,
    minHeight: 36,
    borderRadius: RADII.segmentItem,
    paddingHorizontal: 6,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  activeItem: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  label: {
    fontSize: 13.5,
    lineHeight: 21,
    flexShrink: 1,
  },
});
