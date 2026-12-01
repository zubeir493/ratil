import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { CloudDownload, Mic, Square } from 'lucide-react-native';
import type { WordRef } from '@tilawa/core';
import type { AudioLevelSample } from '@/engine/AudioCaptureService';
import type { RecitationMode } from '@/ui/components/OverlayBarTypes';
import type { ThemePalette } from '@/ui/theme';

export type { RecitationMode } from '@/ui/components/OverlayBarTypes';

export interface FloatingMicDockProps {
  theme: ThemePalette;
  bottomOffset: number;
  isListening: boolean;
  isInitializingModel: boolean;
  modelReady: boolean;
  recitationMode: RecitationMode;
  audioLevel: AudioLevelSample;
  lockedWord: WordRef | null;
  cumulativeRtf: number | null;
  onPressMic: () => void;
  onStopListening: () => void;
}

const WAVE_BARS = 9;

export function FloatingMicDock({
  theme,
  bottomOffset,
  isListening,
  isInitializingModel,
  modelReady,
  recitationMode,
  audioLevel,
  lockedWord,
  cumulativeRtf,
  onPressMic,
  onStopListening,
}: FloatingMicDockProps) {
  const [bars, setBars] = useState<number[]>(() => new Array(WAVE_BARS).fill(0.16));

  useEffect(() => {
    if (!isListening) {
      return;
    }
    setBars((prev) => [...prev.slice(1), Math.max(0.14, audioLevel.normalized)]);
  }, [audioLevel, isListening]);

  if (isListening) {
    return (
      <View
        style={[styles.activeDockWrap, { bottom: bottomOffset }]}
        pointerEvents="box-none"
      >
        <View
          style={[
            styles.expandedPill,
            {
              backgroundColor: theme.surface,
              borderColor: theme.accent,
            },
          ]}
        >
          <View style={styles.liveLeft}>
            <View style={[styles.liveDot, { backgroundColor: theme.accent }]} />
            <View>
              <Text style={[styles.liveModeLabel, { color: theme.textPrimary }]}>
                {recitationMode === 'memorize' ? 'Memorize' : 'Live Recitation'}
              </Text>
              <Text style={[styles.liveSubLabel, { color: theme.textMuted }]}>
                {lockedWord
                  ? `${lockedWord.surah}:${lockedWord.ayah}:${lockedWord.word}`
                  : 'Listening...'}
                {cumulativeRtf !== null ? ` · ${cumulativeRtf.toFixed(2)}x` : ''}
              </Text>
            </View>
          </View>

          <View style={styles.waveRow}>
            {bars.map((v, i) => (
              <View
                key={i}
                style={[
                  styles.waveBar,
                  {
                    height: Math.max(5, Math.round(v * 22)),
                    backgroundColor: theme.accent,
                  },
                ]}
              />
            ))}
          </View>

          <Pressable
            onPress={onStopListening}
            style={[styles.stopButton, { backgroundColor: theme.errorConfirmed }]}
            accessibilityLabel="Stop recitation"
          >
            <Square size={15} strokeWidth={1.5} color="#FFFFFF" fill="#FFFFFF" />
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View
      style={[styles.idleCornerWrap, { bottom: bottomOffset }]}
      pointerEvents="box-none"
    >
      <Pressable
        onPress={onPressMic}
        disabled={isInitializingModel}
        style={[
          styles.micButton,
          {
            backgroundColor: theme.accent,
            borderColor: theme.accentGold,
          },
        ]}
        accessibilityLabel="Start recitation listening"
      >
        {isInitializingModel ? (
          <ActivityIndicator color={theme.onAccent} size="small" />
        ) : modelReady ? (
          <Mic size={22} strokeWidth={1.5} color={theme.onAccent} />
        ) : (
          <CloudDownload size={22} strokeWidth={1.5} color={theme.onAccent} />
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  idleCornerWrap: {
    position: 'absolute',
    right: 18,
    zIndex: 30,
  },
  micButton: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  activeDockWrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 30,
  },
  expandedPill: {
    width: '100%',
    maxWidth: 440,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  liveLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  liveModeLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  liveSubLabel: {
    fontSize: 11,
  },
  waveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 24,
  },
  waveBar: {
    width: 2.5,
    borderRadius: 1.5,
  },
  stopButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
