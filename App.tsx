import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import {
  loadBundledMushafFonts,
  loadMushafPageFont,
  preloadMushafFontsAround,
} from '@/data/QcfFontManager';
import { RatilOpeningScreen } from '@/components/ui/RatilOpeningScreen';
import { useI18n } from '@/i18n/useI18n';
import { loadUxStateSync } from '@/state/uxPersistence';
import { DEFAULT_THEME, FONT_FAMILIES, THEMES } from '@/theme/tokens';
import { MushafScreen } from '@/ui/screens/MushafScreen';

const DevPhase1DebugScreen = __DEV__
  ? (require('@/ui/screens/Phase1DebugScreen') as typeof import('@/ui/screens/Phase1DebugScreen')).Phase1DebugScreen
  : null;

export default function App() {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <ReaderApp />
    </SafeAreaProvider>
  );
}

function ReaderApp() {
  const [initialUx] = useState(() => loadUxStateSync());
  const { t } = useI18n();
  const initialTheme = THEMES[initialUx.themeId] ?? DEFAULT_THEME;
  const [fontsLoaded, setFontsLoaded] = useState(false);
  const [splashDone, setSplashDone] = useState(false);
  const [fontError, setFontError] = useState<string | null>(null);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const handleSplashComplete = useCallback(() => setSplashDone(true), []);

  useEffect(() => {
    let active = true;
    void Promise.all([
      loadBundledMushafFonts(),
      loadMushafPageFont(initialUx.activePage).catch(() => undefined),
    ])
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
  }, [initialUx.activePage]);

  useEffect(() => {
    if (!splashDone) return;
    const timer = setTimeout(() => {
      void preloadMushafFontsAround(initialUx.activePage, 2);
    }, 150);
    return () => clearTimeout(timer);
  }, [initialUx.activePage, splashDone]);

  if (__DEV__ && showDiagnostics && DevPhase1DebugScreen) {
    return (
      <View style={[styles.root, { backgroundColor: initialTheme.background }]}>
        <DevPhase1DebugScreen />
        <Pressable
          onPress={() => setShowDiagnostics(false)}
          style={[
            styles.backButton,
            {
              backgroundColor: initialTheme.surface,
              borderColor: initialTheme.border,
            },
          ]}
        >
          <Text style={[styles.backText, { color: initialTheme.accentText }]}>
            {t('common.backToMushafReader')}
          </Text>
        </Pressable>
        <StatusBar style={initialTheme.tokens.isDark ? 'light' : 'dark'} />
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: initialTheme.background }]}>
      {fontsLoaded ? (
        <>
          {fontError ? (
            <View style={[styles.fontWarn, { backgroundColor: DEFAULT_THEME.surface }]}>
              <Text style={{ color: DEFAULT_THEME.errorResolved, fontSize: 11, fontFamily: FONT_FAMILIES.uiMedium }}>
                {t('common.fontFallback', { error: fontError })}
              </Text>
            </View>
          ) : null}
          <MushafScreen onOpenPhase1Diagnostics={__DEV__ ? () => setShowDiagnostics(true) : undefined} />
        </>
      ) : null}
      {!splashDone ? (
        <>
          <RatilOpeningScreen readyToExit={fontsLoaded} onComplete={handleSplashComplete} />
          <StatusBar style="light" />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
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
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
  },
  fontWarn: {
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
});
