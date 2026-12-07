import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated, Easing, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, View,
} from 'react-native';
import { X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@/i18n/useI18n';
import { useReducedMotion } from '@/ui/useReducedMotion';
import { FONT_FAMILIES, getRatilTokens, type ThemePalette } from '@/theme/tokens';

interface ReaderSheetProps {
  visible: boolean;
  title: string;
  theme: ThemePalette;
  onClose: () => void;
  large?: boolean;
  children: ReactNode;
}

export function ReaderSheet({ visible, title, theme, onClose, large, children }: ReaderSheetProps) {
  const [mounted, setMounted] = useState(visible);
  const progress = useRef(new Animated.Value(0)).current;
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { dirStyle, textAlign, t } = useI18n();

  useEffect(() => {
    if (visible && !mounted) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    const transition = Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.quad),
      duration: reduced ? 0 : visible ? 230 : 160,
      useNativeDriver: true,
    });
    transition.start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
    return () => transition.stop();
  }, [mounted, progress, reduced, visible]);

  if (!mounted) return null;

  return (
    <Modal
      transparent
      visible
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
      supportedOrientations={['portrait', 'landscape']}
    >
      <View style={styles.layer}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, { opacity: progress }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onClose}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
        </Animated.View>
        <KeyboardAvoidingView
          pointerEvents="box-none"
          style={styles.layer}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Animated.View
            accessibilityViewIsModal
            style={[
              styles.sheet,
              dirStyle,
              large && styles.large,
              {
                backgroundColor: theme.surface,
                borderColor: theme.border,
                paddingBottom: Math.max(18, insets.bottom + 8),
                opacity: progress,
                transform: [{
                  translateY: reduced ? 0 : progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [28, 0],
                  }),
                }],
              },
            ]}
          >
            <View style={styles.header}>
              <Text accessibilityRole="header" style={[styles.title, { color: theme.textPrimary, textAlign }]}>{title}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('common.close')}
                onPress={onClose}
                style={({ pressed }) => [
                  styles.close, { backgroundColor: pressed ? theme.accentSoft : theme.surfaceElevated },
                ]}
              >
                <X size={20} strokeWidth={1.75} color={theme.textPrimary} />
              </Pressable>
            </View>
            {children}
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  layer: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: 'rgba(26, 23, 24, 0.44)' },
  sheet: {
    alignSelf: 'center', width: '100%', maxWidth: 620, maxHeight: '90%',
    borderTopWidth: StyleSheet.hairlineWidth, borderTopLeftRadius: 28, borderTopRightRadius: 28,
    paddingHorizontal: 22, paddingTop: 18, gap: 16,
  },
  large: { height: '82%' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: {
    flexShrink: 1,
    fontFamily: FONT_FAMILIES.displayMedium,
    fontSize: 24,
    lineHeight: 28,
    letterSpacing: -0.45,
  },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
