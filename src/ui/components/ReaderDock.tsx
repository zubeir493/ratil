import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Eye, EyeClosed, Mic, Square, Timer } from 'lucide-react-native';
import { useReducedMotion } from '@/ui/useReducedMotion';
import type { ThemePalette } from '@/ui/theme';

interface ReaderDockProps {
  theme: ThemePalette;
  masked: boolean;
  practicing: boolean;
  listening: boolean;
  preparing: boolean;
  takrarCount?: number;
  takrarGoal?: number | null;
  audioLevel?: number;
  subscribeAudioLevel?: (listener: (level: number) => void) => () => void;
  onToggleRecall: () => void;
  onPractice: () => void;
  onRecite: () => void;
  onStop: () => void;
}

const WAVE = [0.32, 0.65, 1, 0.57, 0.4];

export function ReaderDock({
  theme, masked, practicing, listening, preparing, takrarCount = 0, takrarGoal = null,
  audioLevel = 0, subscribeAudioLevel,
  onToggleRecall, onPractice, onRecite, onStop,
}: ReaderDockProps) {
  const reduced = useReducedMotion();
  const amplitude = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!listening || reduced || !subscribeAudioLevel) return;
    return subscribeAudioLevel((lvl) => {
      Animated.timing(amplitude, {
        toValue: lvl,
        duration: 110,
        useNativeDriver: true,
      }).start();
    });
  }, [amplitude, listening, reduced, subscribeAudioLevel]);

  useEffect(() => {
    if (!listening || reduced || subscribeAudioLevel) return;
    const motion = Animated.timing(amplitude, {
      toValue: audioLevel, duration: 110, useNativeDriver: true,
    });
    motion.start();
    return () => motion.stop();
  }, [amplitude, audioLevel, listening, reduced, subscribeAudioLevel]);

  const RecallIcon = masked ? EyeClosed : Eye;
  return (
    <View style={styles.dock}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={masked ? 'Show words' : 'Hide words for recall'}
        accessibilityState={{ selected: masked }}
        onPress={onToggleRecall}
        style={({ pressed }) => [
          styles.tool, pressed && { backgroundColor: theme.accentSoft },
        ]}
      >
        <RecallIcon size={22} strokeWidth={1.65} color={masked ? theme.accent : theme.textPrimary} />
        <Text style={[styles.toolLabel, { color: masked ? theme.accent : theme.textMuted }]}>
          {masked ? 'Show' : 'Recall'}
        </Text>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={listening ? 'Stop recitation' : 'Start recitation'}
        accessibilityState={{ busy: preparing, disabled: preparing }}
        onPress={listening ? onStop : onRecite}
        disabled={preparing}
        style={({ pressed }) => [
          styles.recite,
          { backgroundColor: listening ? theme.accentSoft : theme.accent },
          pressed && styles.pressed,
        ]}
      >
        {preparing ? <ActivityIndicator size="small" color={theme.onAccent} /> : listening ? (
          <>
            <View style={styles.wave} importantForAccessibility="no">
              {WAVE.map((strength) => (
                <Animated.View
                  key={strength}
                  style={[styles.waveBar, {
                    backgroundColor: theme.accent,
                    transform: [{ scaleY: reduced ? strength : amplitude.interpolate({
                      inputRange: [0, 1], outputRange: [0.22, strength],
                    }) }],
                  }]}
                />
              ))}
            </View>
            <Text style={[styles.reciteLabel, { color: theme.accent }]}>
              {takrarGoal
                ? `${takrarCount} / ${takrarGoal}`
                : takrarCount > 0
                  ? `Takrar ${takrarCount}`
                  : 'Listening'}
            </Text>
            <Square size={12} fill={theme.accent} color={theme.accent} />
          </>
        ) : (
          <>
            <Mic size={20} strokeWidth={1.8} color={theme.onAccent} />
            <Text style={[styles.reciteLabel, { color: theme.onAccent }]}>Recite</Text>
          </>
        )}
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Practice settings"
        accessibilityState={{ selected: practicing }}
        onPress={onPractice}
        style={({ pressed }) => [
          styles.tool, pressed && { backgroundColor: theme.accentSoft },
        ]}
      >
        <Timer size={22} strokeWidth={1.65} color={practicing ? theme.accent : theme.textPrimary} />
        <Text style={[styles.toolLabel, { color: practicing ? theme.accent : theme.textMuted }]}>Practice</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  dock: {
    width: '100%', maxWidth: 440, alignSelf: 'center', height: 68,
    paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
  },
  tool: { width: 68, minHeight: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 3 },
  toolLabel: { fontSize: 11, fontWeight: '600' },
  recite: {
    flex: 1, maxWidth: 176, minHeight: 46, paddingHorizontal: 8, borderRadius: 23,
    alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7,
  },
  reciteLabel: { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  pressed: { opacity: 0.82 },
  wave: { flexDirection: 'row', height: 22, alignItems: 'center', gap: 2 },
  waveBar: { width: 2, height: 16, borderRadius: 2 },
});
