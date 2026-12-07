import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowLeft, Flame, LayoutGrid, SlidersHorizontal, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SegmentedControl } from '@/components/ui';
import { useI18n, type TranslationKey } from '@/i18n/useI18n';
import { FONT_FAMILIES, getRatilTokens } from '@/theme/tokens';
import { DashboardScreen } from '@/ui/screens/DashboardScreen';
import { HeatmapScreen } from '@/ui/screens/HeatmapScreen';
import type { RecitationMode } from '@/ui/components/OverlayBarTypes';
import { SettingsContent, type SettingsContentProps } from '@/ui/components/SettingsSheet';

export type HubSection = 'dashboard' | 'heatmap' | 'settings';

interface MenuHubModalProps {
  visible: boolean;
  initialSection: HubSection;
  refreshSignal: number;
  settings: SettingsContentProps;
  onClose: () => void;
  onJumpToMushaf: (opts: {
    page: number;
    mode?: RecitationMode;
    blindMode?: boolean;
  }) => void;
  onDatabaseChanged: () => void;
}

const SECTIONS: {
  id: HubSection;
  labelKey: TranslationKey;
  Icon: typeof LayoutGrid;
}[] = [
  { id: 'dashboard', labelKey: 'menuHub.tabHifdh', Icon: LayoutGrid },
  { id: 'heatmap', labelKey: 'menuHub.tabReview', Icon: Flame },
  { id: 'settings', labelKey: 'menuHub.tabSettings', Icon: SlidersHorizontal },
];

export function MenuHubModal({
  visible,
  initialSection,
  refreshSignal,
  settings,
  onClose,
  onJumpToMushaf,
  onDatabaseChanged,
}: MenuHubModalProps) {
  const insets = useSafeAreaInsets();
  const { isRTL, dirStyle, t } = useI18n();
  const [section, setSection] = useState<HubSection>(initialSection);

  useEffect(() => {
    if (visible) {
      setSection(initialSection);
    }
  }, [initialSection, visible]);

  const { theme } = settings;
  const tok = getRatilTokens(theme);

  const headerTitle =
    section === 'settings'
      ? t('menuHub.titleSettings')
      : section === 'heatmap'
        ? t('menuHub.titleReview')
        : t('menuHub.titleHifdh');

  return (
    <Modal
      visible={visible}
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
      supportedOrientations={['portrait', 'landscape']}
    >
      <View
        style={[
          styles.root,
          dirStyle,
          {
            backgroundColor: tok.surfaceChrome,
            paddingLeft: insets.left,
            paddingRight: insets.right,
          },
        ]}
      >
        <View
          style={[
            styles.header,
            {
              paddingTop: Math.max(12, insets.top + 6),
              borderBottomColor: tok.hairline,
              backgroundColor: tok.surfaceChrome,
            },
          ]}
        >
          <View style={styles.topRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('menuHub.backToMushaf')}
              onPress={onClose}
              style={({ pressed }) => [
                styles.iconBtn,
                { backgroundColor: pressed ? tok.roseVeil : tok.surfaceElevated },
              ]}
            >
              <ArrowLeft
                size={19}
                strokeWidth={1.75}
                color={tok.mushafInk}
                style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined}
              />
            </Pressable>

            <Text style={[styles.title, { color: tok.mushafInk }]}>{headerTitle}</Text>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('menuHub.closeMenu')}
              onPress={onClose}
              style={({ pressed }) => [
                styles.iconBtn,
                { backgroundColor: pressed ? tok.roseVeil : tok.surfaceElevated },
              ]}
            >
              <X size={19} strokeWidth={1.75} color={tok.mushafInk} />
            </Pressable>
          </View>

          <SegmentedControl
            selectedId={section}
            theme={theme}
            onSelect={setSection}
            style={styles.segments}
            options={SECTIONS.map(({ id, labelKey, Icon }) => ({
              id,
              label: t(labelKey),
              icon: (color) => <Icon size={15} strokeWidth={1.75} color={color} />,
            }))}
          />
        </View>

        <View style={styles.body}>
          {section === 'dashboard' && (
            <DashboardScreen
              theme={theme}
              refreshSignal={refreshSignal}
              embedded
              onDatabaseChanged={onDatabaseChanged}
              onJumpToMushaf={(opts) => {
                onClose();
                onJumpToMushaf(opts);
              }}
            />
          )}

          {section === 'heatmap' && (
            <HeatmapScreen
              theme={theme}
              refreshSignal={refreshSignal}
              embedded
              onJumpToMushaf={(opts) => {
                onClose();
                onJumpToMushaf(opts);
              }}
              onDatabaseChanged={onDatabaseChanged}
              onResetHeatmap={settings.onResetStabilityHeatmap}
            />
          )}

          {section === 'settings' && (
            <View
              style={[
                styles.settingsWrap,
                { paddingBottom: Math.max(18, insets.bottom + 8) },
              ]}
            >
              <SettingsContent
                {...settings}
                onOpenOnboarding={
                  settings.onOpenOnboarding
                    ? () => {
                        onClose();
                        settings.onOpenOnboarding?.();
                      }
                    : undefined
                }
                onOpenPhase1Diagnostics={
                  __DEV__ && settings.onOpenPhase1Diagnostics
                    ? () => {
                        onClose();
                        settings.onOpenPhase1Diagnostics?.();
                      }
                    : undefined
                }
              />
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontFamily: FONT_FAMILIES.displayMedium,
    fontSize: 22,
    lineHeight: 26,
    letterSpacing: -0.35,
  },
  segments: {
    maxWidth: 680,
    alignSelf: 'center',
    width: '100%',
  },
  body: {
    flex: 1,
    minHeight: 0,
  },
  settingsWrap: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 14,
    maxWidth: 680,
    alignSelf: 'center',
    width: '100%',
  },
});
