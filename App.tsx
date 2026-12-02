import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { StatusBar } from 'expo-status-bar';
import { BookOpen, Flame, LayoutGrid, SlidersHorizontal } from 'lucide-react-native';
import {
  SafeAreaProvider,
  initialWindowMetrics,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { loadBundledMushafFonts } from '@/data/QcfFontManager';
import { DashboardScreen } from '@/ui/screens/DashboardScreen';
import { HeatmapScreen } from '@/ui/screens/HeatmapScreen';
import { MushafScreen, type MushafJumpRequest } from '@/ui/screens/MushafScreen';
import { Phase1DebugScreen } from '@/ui/screens/Phase1DebugScreen';
import type { RecitationMode } from '@/ui/components/OverlayBarTypes';
import { DEFAULT_THEME, THEMES, type MushafThemeId } from '@/ui/theme';

type AppTab = 'dashboard' | 'reader' | 'heatmap';

export default function App() {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <ReaderApp />
    </SafeAreaProvider>
  );
}

function ReaderApp() {
  const insets = useSafeAreaInsets();
  const [fontsLoaded, setFontsLoaded] = useState(false);
  const [fontError, setFontError] = useState<string | null>(null);
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  const [themeId, setThemeId] = useState<MushafThemeId>(() => {
    try {
      const saved = new File(Paths.document, 'mushaf-palette.txt').textSync();
      if (saved === 'p3' || saved === 'sepia' || saved === 'black') return saved;
    } catch {
      // First launch uses default theme.
    }
    return DEFAULT_THEME.id;
  });
  const theme = THEMES[themeId];

  const [activeTab, setActiveTab] = useState<AppTab>('reader');
  const [isListening, setIsListening] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [jumpRequest, setJumpRequest] = useState<MushafJumpRequest | null>(null);
  const [openSettingsSignal, setOpenSettingsSignal] = useState(0);

  const handleSelectTheme = useCallback((id: MushafThemeId) => {
    setThemeId(id);
    try {
      new File(Paths.document, 'mushaf-palette.txt').write(id);
    } catch {
      // Non-fatal if persistence is unavailable
    }
  }, []);

  const handleJumpToMushaf = useCallback(
    (opts: { page: number; mode?: RecitationMode; blindMode?: boolean }) => {
      setJumpRequest({
        page: opts.page,
        mode: opts.mode,
        blindMode: opts.blindMode,
        nonce: Date.now() + Math.random(),
      });
      setActiveTab('reader');
    },
    []
  );

  const bumpRefresh = useCallback(() => {
    setRefreshSignal((s) => s + 1);
  }, []);

  useEffect(() => {
    let active = true;
    void loadBundledMushafFonts()
      .then(() => {
        if (active) setFontsLoaded(true);
      })
      .catch((err) => {
        if (active) {
          setFontError(err instanceof Error ? err.message : String(err));
          setFontsLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  if (!fontsLoaded) {
    return (
      <View style={[styles.splash, { backgroundColor: theme.background }]}>
        <ActivityIndicator color={theme.accent} size="large" />
        <Text style={[styles.splashText, { color: theme.textMuted }]}>
          Opening the Mushaf…
        </Text>
        <StatusBar style={themeId === 'black' ? 'light' : 'dark'} />
      </View>
    );
  }

  if (showDiagnostics) {
    return (
      <View style={[styles.root, { backgroundColor: theme.background }]}>
        <Phase1DebugScreen />
        <Pressable
          onPress={() => setShowDiagnostics(false)}
          style={[
            styles.backButton,
            {
              backgroundColor: theme.surface,
              borderColor: theme.border,
            },
          ]}
        >
          <Text style={[styles.backText, { color: theme.accent }]}>
            ← Back to Mushaf Reader
          </Text>
        </Pressable>
        <StatusBar style="light" />
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <StatusBar style={themeId === 'black' ? 'light' : 'dark'} />
      {fontError ? (
        <View style={[styles.fontWarn, { backgroundColor: theme.surface }]}>
          <Text style={{ color: theme.errorResolved, fontSize: 11 }}>
            Font fallback active: {fontError}
          </Text>
        </View>
      ) : null}

      <View style={styles.screenHost}>
        {/* Keep MushafScreen mounted so switching back is instant without re-rendering WebViews */}
        <View
          style={[
            styles.layer,
            { display: activeTab === 'reader' ? 'flex' : 'none' },
          ]}
        >
          <MushafScreen
            themeId={themeId}
            onSelectTheme={handleSelectTheme}
            externalJumpRequest={jumpRequest}
            openSettingsSignal={openSettingsSignal}
            onListeningChange={setIsListening}
            onSessionPersisted={bumpRefresh}
            heatmapRevision={refreshSignal}
            onOpenPhase1Diagnostics={() => setShowDiagnostics(true)}
          />
        </View>

        {activeTab === 'dashboard' && (
          <View style={styles.layer}>
            <DashboardScreen
              theme={theme}
              refreshSignal={refreshSignal}
              onJumpToMushaf={handleJumpToMushaf}
            />
          </View>
        )}

        {activeTab === 'heatmap' && (
          <View style={styles.layer}>
            <HeatmapScreen
              theme={theme}
              refreshSignal={refreshSignal}
              onJumpToMushaf={handleJumpToMushaf}
              onDatabaseChanged={bumpRefresh}
            />
          </View>
        )}
      </View>

      {!isListening && (
        <View
          style={[
            styles.tabBar,
            {
              backgroundColor: theme.surface,
              borderTopColor: theme.border,
              paddingBottom: Math.max(6, insets.bottom),
            },
          ]}
        >
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'dashboard' }}
            onPress={() => setActiveTab('dashboard')}
            style={styles.tabBtn}
          >
            <LayoutGrid
              size={19}
              strokeWidth={1.6}
              color={activeTab === 'dashboard' ? theme.accent : theme.textMuted}
            />
            <Text
              style={[
                styles.tabLabel,
                { color: activeTab === 'dashboard' ? theme.accent : theme.textMuted },
              ]}
            >
              Home
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'reader' }}
            onPress={() => setActiveTab('reader')}
            style={styles.tabBtn}
          >
            <BookOpen
              size={19}
              strokeWidth={1.6}
              color={activeTab === 'reader' ? theme.accent : theme.textMuted}
            />
            <Text
              style={[
                styles.tabLabel,
                { color: activeTab === 'reader' ? theme.accent : theme.textMuted },
              ]}
            >
              Mushaf
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'heatmap' }}
            onPress={() => setActiveTab('heatmap')}
            style={styles.tabBtn}
          >
            <Flame
              size={19}
              strokeWidth={1.6}
              color={activeTab === 'heatmap' ? theme.accent : theme.textMuted}
            />
            <Text
              style={[
                styles.tabLabel,
                { color: activeTab === 'heatmap' ? theme.accent : theme.textMuted },
              ]}
            >
              Heatmap
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setActiveTab('reader');
              setOpenSettingsSignal((s) => s + 1);
            }}
            style={styles.tabBtn}
          >
            <SlidersHorizontal size={19} strokeWidth={1.6} color={theme.textMuted} />
            <Text style={[styles.tabLabel, { color: theme.textMuted }]}>Settings</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  screenHost: {
    flex: 1,
    minHeight: 0,
  },
  layer: {
    flex: 1,
  },
  splash: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  splashText: {
    fontSize: 13,
  },
  backButton: {
    position: 'absolute',
    top: 42,
    right: 16,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  backText: {
    fontSize: 12,
    fontWeight: '700',
  },
  fontWarn: {
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 7,
    paddingHorizontal: 12,
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    minHeight: 42,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
});
