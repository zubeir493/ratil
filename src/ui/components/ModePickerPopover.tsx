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
import { RatilSwitch } from '@/components/ui';
import type { PronunciationFeedbackMode } from '@/engine/pronunciation';
import { useI18n, type TranslationKey } from '@/i18n/useI18n';
import { APP_MODE_ORDER, type AppMode } from '@/state/appMode';
import { FONT_FAMILIES, getRatilTokens, type ThemePalette } from '@/theme/tokens';

export interface ModePickerPopoverProps {
  visible: boolean;
  activeMode: AppMode;
  theme: ThemePalette;
  listening?: boolean;
  pronunciationFeedback?: PronunciationFeedbackMode;
  onClose: () => void;
  onSelectMode: (mode: AppMode) => void;
  onToggleTajweedCheck?: () => void;
  onOpenTajweedSettings?: () => void;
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
  listening = false,
  pronunciationFeedback = 'off',
  onClose,
  onSelectMode,
  onToggleTajweedCheck,
  onOpenTajweedSettings,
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

          {onToggleTajweedCheck ? (
            <View style={[styles.tajweedFooterBlock, { borderTopColor: theme.border }]}>
              <View style={[styles.tajweedFooter, listening && { opacity: 0.55 }]}>
                <Pressable
                  disabled={listening}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: listening }}
                  accessibilityLabel={t('tajweed.modePopupTitle')}
                  onPress={() => {
                    void Haptics.selectionAsync().catch(() => {});
                    onClose();
                    onOpenTajweedSettings?.();
                  }}
                  style={styles.tajweedFooterLeft}
                >
                  <Text
                    numberOfLines={1}
                    style={[styles.tajweedFooterTitle, { color: theme.textPrimary, textAlign }]}
                  >
                    {t('tajweed.modePopupTitle')}
                  </Text>
                  <View
                    style={[
                      styles.tajweedStateBadge,
                      {
                        backgroundColor:
                          pronunciationFeedback === 'off' ? tok.surfaceChrome : tok.goldTintBg,
                        borderColor:
                          pronunciationFeedback === 'off' ? tok.hairline : tok.goldTintBorder,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tajweedStateBadgeText,
                        {
                          color:
                            pronunciationFeedback === 'off' ? tok.textMuted : tok.brandGoldText,
                        },
                      ]}
                    >
                      {t(
                        pronunciationFeedback === 'off'
                          ? 'tajweed.modeOff'
                          : pronunciationFeedback === 'review'
                            ? 'tajweed.modeReview'
                            : 'tajweed.modeLive'
                      )}
                    </Text>
                  </View>
                </Pressable>
                <RatilSwitch
                  value={pronunciationFeedback !== 'off'}
                  theme={theme}
                  disabled={listening}
                  accessibilityLabel={t('tajweed.modePopupTitle')}
                  onValueChange={() => onToggleTajweedCheck()}
                />
              </View>
              {listening ? (
                <Text
                  style={[styles.tajweedHelperNote, { color: tok.textMuted, textAlign }]}
                >
                  {t('tajweed.appliesNextRecitation')}
                </Text>
              ) : null}
            </View>
          ) : null}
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
  tajweedFooterBlock: {
    marginTop: 4,
    paddingTop: 10,
    paddingHorizontal: 10,
    paddingBottom: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  tajweedFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  tajweedHelperNote: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11,
    lineHeight: 15,
  },
  tajweedFooterLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
  },
  tajweedFooterTitle: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13.5,
    flexShrink: 1,
  },
  tajweedStateBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  tajweedStateBadgeText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11,
    lineHeight: 15,
  },
});
