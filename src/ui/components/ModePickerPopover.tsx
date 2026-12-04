import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  ArrowLeftRight,
  Check,
  GraduationCap,
  Headphones,
  Mic,
  Timer,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { APP_MODE_META, APP_MODE_ORDER, type AppMode } from '@/state/appMode';
import { FONT_FAMILIES, getRatilTokens, type ThemePalette } from '@/theme/tokens';

export interface ModePickerPopoverProps {
  visible: boolean;
  activeMode: AppMode;
  theme: ThemePalette;
  onClose: () => void;
  onSelectMode: (mode: AppMode) => void;
}

const MODE_ICONS: Record<AppMode, typeof Mic> = {
  listen: Headphones,
  recite: Mic,
  test: GraduationCap,
  reveal: Timer,
  alternate: ArrowLeftRight,
};

export function ModePickerPopover({
  visible,
  activeMode,
  theme,
  onClose,
  onSelectMode,
}: ModePickerPopoverProps) {
  const insets = useSafeAreaInsets();
  if (!visible) return null;

  const t = getRatilTokens(theme);
  const bottomOffset = Math.max(insets.bottom, 10) + 76;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
      supportedOrientations={['portrait', 'landscape']}
    >
      <View style={[styles.layer, { backgroundColor: t.scrimLight }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Close mode picker"
        />

        <View
          accessibilityViewIsModal
          style={[
            styles.card,
            {
              right: Math.max(14, insets.right + 14),
              bottom: bottomOffset,
              backgroundColor: theme.surface,
              borderColor: theme.border,
            },
          ]}
        >
          <Text style={[styles.heading, { color: theme.textMuted }]}>MODES</Text>

          {APP_MODE_ORDER.map((modeId) => {
            const meta = APP_MODE_META[modeId];
            const Icon = MODE_ICONS[modeId];
            const selected = activeMode === modeId;

            return (
              <Pressable
                key={modeId}
                accessibilityRole="menuitem"
                accessibilityState={{ selected }}
                accessibilityLabel={`${meta.labelEn} ${meta.labelAr}. ${meta.subtitle}`}
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {});
                  onSelectMode(modeId);
                  onClose();
                }}
                style={({ pressed }) => [
                  styles.item,
                  selected && { backgroundColor: theme.accentSoft },
                  pressed && !selected && { backgroundColor: theme.surfaceElevated },
                ]}
              >
                <View
                  style={[
                    styles.iconBox,
                    {
                      backgroundColor: selected
                        ? theme.background
                        : theme.surfaceElevated,
                      borderColor: selected ? theme.accent : theme.border,
                    },
                  ]}
                >
                  <Icon
                    size={18}
                    strokeWidth={1.75}
                    color={selected ? theme.accent : theme.textPrimary}
                  />
                </View>

                <View style={styles.textCol}>
                  <View style={styles.titleRow}>
                    <Text
                      style={[
                        styles.titleEn,
                        { color: selected ? t.accentText : theme.textPrimary },
                      ]}
                    >
                      {meta.labelEn}
                    </Text>
                    <Text
                      style={[
                        styles.titleAr,
                        { color: selected ? t.accentText : theme.textMuted },
                      ]}
                    >
                      · {meta.labelAr}
                    </Text>
                    {!meta.available && meta.comingPhaseLabel ? (
                      <View
                        style={[
                          styles.phaseBadge,
                          { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
                        ]}
                      >
                        <Text style={[styles.phaseText, { color: theme.textMuted }]}>
                          {meta.comingPhaseLabel}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text numberOfLines={1} style={[styles.subtitle, { color: theme.textMuted }]}>
                    {meta.subtitle}
                  </Text>
                </View>

                {selected ? (
                  <Check size={16} strokeWidth={2.1} color={theme.accent} />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  layer: {
    flex: 1,
  },
  card: {
    position: 'absolute',
    width: 318,
    maxWidth: '90%',
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 4,
    shadowColor: '#1A1718',
    shadowOpacity: 0.14,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  heading: {
    fontFamily: FONT_FAMILIES.uiBold,
    fontSize: 10.5,
    letterSpacing: 0.9,
    paddingHorizontal: 10,
    paddingTop: 4,
    paddingBottom: 2,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 14,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    gap: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexWrap: 'wrap',
  },
  titleEn: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 14.5,
  },
  titleAr: {
    fontFamily: FONT_FAMILIES.arabicUiSemiBold,
    fontSize: 13.5,
  },
  phaseBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    marginLeft: 2,
  },
  phaseText: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 9.5,
  },
  subtitle: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11.5,
  },
});
