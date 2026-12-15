import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useKeepAwake } from 'expo-keep-awake';
import * as SplashScreen from 'expo-splash-screen';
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

void SplashScreen.preventAutoHideAsync().catch(() => {});

export default function App() {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <ReaderApp />
    </SafeAreaProvider>
  );
}

function ReaderApp() {
  useKeepAwake('ratil-app-always-awake');
  const [initialUx] = useState(() => loadUxStateSync());
  const { t } = useI18n();
  const initialTheme = THEMES[initialUx.themeId] ?? DEFAULT_THEME;
  const [fontsLoaded, setFontsLoaded] = useState(false);
  const [splashHidden, setSplashHidden] = useState(false);
  const [drawFinished, setDrawFinished] = useState(false);
  const [splashDone, setSplashDone] = useState(false);
  const [fontError, setFontError] = useState<string | null>(null);
  const nativeSplashHiddenRef = useRef(false);
  const handleDrawComplete = useCallback(() => setDrawFinished(true), []);
  const handleSplashComplete = useCallback(() => setSplashDone(true), []);
  const handleRootLayout = useCallback(() => {
    if (nativeSplashHiddenRef.current) return;
    nativeSplashHiddenRef.current = true;
    void SplashScreen.hideAsync()
      .catch(() => {})
      .finally(() => setSplashHidden(true));
  }, []);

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

  return (
    <View
      onLayout={handleRootLayout}
      style={[styles.root, { backgroundColor: initialTheme.background }]}
    >
      {fontsLoaded && drawFinished ? (
        <>
          {fontError ? (
            <View style={[styles.fontWarn, { backgroundColor: DEFAULT_THEME.surface }]}>
              <Text style={{ color: DEFAULT_THEME.errorResolved, fontSize: 11, fontFamily: FONT_FAMILIES.uiMedium }}>
                {t('common.fontFallback', { error: fontError })}
              </Text>
            </View>
          ) : null}
          <MushafScreen />
        </>
      ) : null}
      {!splashDone ? (
        <>
          <RatilOpeningScreen
            started={splashHidden}
            readyToExit={fontsLoaded}
            onDrawComplete={handleDrawComplete}
            onComplete={handleSplashComplete}
          />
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
  fontWarn: {
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
});
