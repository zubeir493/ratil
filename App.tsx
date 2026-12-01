import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { loadBundledMushafFonts } from '@/data/QcfFontManager';
import { MushafScreen } from '@/ui/screens/MushafScreen';
import { Phase1DebugScreen } from '@/ui/screens/Phase1DebugScreen';
import { DEFAULT_THEME } from '@/ui/theme';

export default function App() {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <ReaderApp />
    </SafeAreaProvider>
  );
}

function ReaderApp() {
  const [fontsLoaded, setFontsLoaded] = useState(false);
  const [fontError, setFontError] = useState<string | null>(null);
  const [showDiagnostics, setShowDiagnostics] = useState(false);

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
      <View style={[styles.splash, { backgroundColor: DEFAULT_THEME.background }]}>
        <ActivityIndicator color={DEFAULT_THEME.accent} size="large" />
        <Text style={[styles.splashText, { color: DEFAULT_THEME.textMuted }]}>
          Opening the Mushaf…
        </Text>
        <StatusBar style="dark" />
      </View>
    );
  }

  if (showDiagnostics) {
    return (
      <View style={[styles.root, { backgroundColor: DEFAULT_THEME.background }]}>
        <Phase1DebugScreen />
        <Pressable
          onPress={() => setShowDiagnostics(false)}
          style={[
            styles.backButton,
            {
              backgroundColor: DEFAULT_THEME.surface,
              borderColor: DEFAULT_THEME.border,
            },
          ]}
        >
          <Text style={[styles.backText, { color: DEFAULT_THEME.accent }]}>
            ← Back to Mushaf Reader
          </Text>
        </Pressable>
        <StatusBar style="light" />
      </View>
    );
  }

  return (
    <>
      {fontError ? (
        <View style={[styles.fontWarn, { backgroundColor: DEFAULT_THEME.surface }]}>
          <Text style={{ color: DEFAULT_THEME.errorResolved, fontSize: 11 }}>
            Font fallback active: {fontError}
          </Text>
        </View>
      ) : null}
      <MushafScreen onOpenPhase1Diagnostics={() => setShowDiagnostics(true)} />
    </>
  );
}

const styles = StyleSheet.create({
  root: {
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
});
