import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowLeft, Flame, LayoutGrid, SlidersHorizontal, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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
  label: string;
  Icon: typeof LayoutGrid;
}[] = [
  { id: 'dashboard', label: 'Hifdh', Icon: LayoutGrid },
  { id: 'heatmap', label: 'Heatmap', Icon: Flame },
  { id: 'settings', label: 'Settings', Icon: SlidersHorizontal },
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
  const [section, setSection] = useState<HubSection>(initialSection);

  useEffect(() => {
    if (visible) {
      setSection(initialSection);
    }
  }, [initialSection, visible]);

  const { theme } = settings;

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
          {
            backgroundColor: theme.background,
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
              borderBottomColor: theme.border,
              backgroundColor: theme.surface,
            },
          ]}
        >
          <View style={styles.topRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back to Mushaf"
              onPress={onClose}
              style={({ pressed }) => [
                styles.iconBtn,
                { backgroundColor: pressed ? theme.accentSoft : theme.surfaceElevated },
              ]}
            >
              <ArrowLeft size={19} strokeWidth={1.7} color={theme.textPrimary} />
            </Pressable>

            <Text style={[styles.title, { color: theme.textPrimary }]}>
              Hifdh & Settings
            </Text>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close menu"
              onPress={onClose}
              style={({ pressed }) => [
                styles.iconBtn,
                { backgroundColor: pressed ? theme.accentSoft : theme.surfaceElevated },
              ]}
            >
              <X size={19} strokeWidth={1.7} color={theme.textPrimary} />
            </Pressable>
          </View>

          <View style={[styles.segments, { backgroundColor: theme.surfaceElevated }]}>
            {SECTIONS.map(({ id, label, Icon }) => {
              const active = section === id;
              return (
                <Pressable
                  key={id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => setSection(id)}
                  style={[
                    styles.segment,
                    active && {
                      backgroundColor: theme.surface,
                      borderColor: theme.border,
                      borderWidth: StyleSheet.hairlineWidth,
                    },
                  ]}
                >
                  <Icon
                    size={15}
                    strokeWidth={1.65}
                    color={active ? theme.accent : theme.textMuted}
                  />
                  <Text
                    style={[
                      styles.segmentText,
                      { color: active ? theme.accent : theme.textMuted },
                    ]}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.body}>
          {section === 'dashboard' && (
            <DashboardScreen
              theme={theme}
              refreshSignal={refreshSignal}
              embedded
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
                expandEngineInitially
                onOpenPhase1Diagnostics={() => {
                  onClose();
                  settings.onOpenPhase1Diagnostics();
                }}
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
    borderBottomWidth: StyleSheet.hairlineWidth,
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
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  segments: {
    flexDirection: 'row',
    borderRadius: 14,
    padding: 3,
    gap: 4,
    maxWidth: 680,
    alignSelf: 'center',
    width: '100%',
  },
  segment: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 38,
    borderRadius: 11,
  },
  segmentText: {
    fontSize: 13,
    fontWeight: '700',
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
