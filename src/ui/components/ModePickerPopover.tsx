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
import { useI18n, type TranslationKey } from '@/i18n/useI18n';
import { APP_MODE_ORDER, type AppMode } from '@/state/appMode';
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

const MODE_LABEL_KEYS: Record<AppMode, TranslationKey> = {
  listen: 'modes.listen',
  recite: 'modes.recite',
  test: 'modes.test',
  reveal: 'modes.reveal',
  alternate: 'modes.alternate',
};

export function ModePickerPopover({
  visible,
  activeMode,
  theme,
  onClose,
  onSelectMode,
}: ModePickerPopoverProps) {
  const insets = useSafeAreaInsets();
  const { isRTL, dirStyle, textAlign, t } = useI18n();
  if (!visible) return null;

  const tok = getRatilTokens(theme);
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
      <View style={[styles.layer, { backgroundColor: tok.scrimLight }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel={t('common.close')}
        />

        <View
          accessibilityViewIsModal
          style={[
            styles.card,
            dirStyle,
            {
              ...(isRTL
                ? { left: Math.max(14, insets.left + 14) }
                : { right: Math.max(14, insets.right + 14) }),
              bottom: bottomOffset,
              backgroundColor: theme.surface,
              borderColor: theme.border,
            },
          ]}
        >
          <Text style={[styles.heading, { color: theme.textMuted, textAlign }]}>
            {t('modes.title').toUpperCase()}
          </Text>

          {APP_MODE_ORDER.map((modeId) => {
            const label = t(MODE_LABEL_KEYS[modeId]);
            const Icon = MODE_ICONS[modeId];
            const selected = activeMode === modeId;

            return (
              <Pressable
                key={modeId}
                accessibilityRole="menuitem"
                accessibilityState={{ selected }}
                accessibilityLabel={label}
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

                <Text
                  numberOfLines={1}
                  style={[
                    styles.title,
                    { color: selected ? tok.accentText : theme.textPrimary, textAlign },
                  ]}
                >
                  {label}
                </Text>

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
    width: 248,
    maxWidth: '84%',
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
    gap: 12,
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
  title: {
    flex: 1,
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 15,
  },
});
