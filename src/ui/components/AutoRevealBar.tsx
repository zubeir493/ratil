import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Clock, Pause, Play, RotateCcw, X } from 'lucide-react-native';
import {
  AYAH_INTERVAL_MAX_MS,
  AYAH_INTERVAL_MIN_MS,
  WORD_INTERVAL_MAX_MS,
  WORD_INTERVAL_MIN_MS,
  type AutoRevealState,
  type RevealUnit,
} from '@/hifdh/autoRevealController';
import type { ThemePalette } from '@/ui/theme';

export interface AutoRevealBarProps {
  theme: ThemePalette;
  state: AutoRevealState;
  onTogglePlay: () => void;
  onReset: () => void;
  onClose: () => void;
  onStepNextAyah: () => void;
  onStepPrevAyah: () => void;
  onRevealAllPage: () => void;
  onHideAllPage: () => void;
  onChangeUnit: (unit: RevealUnit) => void;
  onChangeIntervalMs: (ms: number) => void;
}

export function AutoRevealBar({
  theme,
  state,
  onTogglePlay,
  onReset,
  onClose,
  onStepNextAyah,
  onStepPrevAyah,
  onRevealAllPage,
  onHideAllPage,
  onChangeUnit,
  onChangeIntervalMs,
}: AutoRevealBarProps) {
  const isWord = state.unit === 'word';
  const currentMs = isWord ? state.wordIntervalMs : state.ayahIntervalMs;
  const minMs = isWord ? WORD_INTERVAL_MIN_MS : AYAH_INTERVAL_MIN_MS;
  const maxMs = isWord ? WORD_INTERVAL_MAX_MS : AYAH_INTERVAL_MAX_MS;
  const stepDelta = isWord ? 200 : 500;
  const progressFraction =
    state.totalWords > 0
      ? Math.min(1, state.revealedWordCount / state.totalWords)
      : 0;

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.surface,
          borderColor: theme.border,
        },
      ]}
    >
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Clock size={15} strokeWidth={1.5} color={theme.accent} />
          <Text style={[styles.title, { color: theme.textPrimary }]}>
            Muhaffidh Auto-Reveal
          </Text>
          <Text style={[styles.counter, { color: theme.textMuted }]}>
            {state.revealedWordCount}/{state.totalWords}
          </Text>
        </View>

        <View style={styles.headerActions}>
          <Pressable onPress={onReset} hitSlop={8} style={styles.iconBtn}>
            <RotateCcw size={15} strokeWidth={1.5} color={theme.textMuted} />
          </Pressable>
          <Pressable onPress={onClose} hitSlop={8} style={styles.iconBtn}>
            <X size={17} strokeWidth={1.5} color={theme.textMuted} />
          </Pressable>
        </View>
      </View>

      <View style={[styles.progressTrack, { backgroundColor: theme.surfaceElevated }]}>
        <View
          style={[
            styles.progressFill,
            { backgroundColor: theme.accent, width: `${Math.round(progressFraction * 100)}%` },
          ]}
        />
      </View>

      <View style={styles.controlsRow}>
        <Pressable
          onPress={onStepPrevAyah}
          onLongPress={onHideAllPage}
          style={[styles.stepButton, { borderColor: theme.border, backgroundColor: theme.surfaceElevated }]}
        >
          <Text style={[styles.stepText, { color: theme.textPrimary }]}>− Ayah</Text>
        </Pressable>

        <Pressable
          onPress={onTogglePlay}
          style={[styles.playButton, { backgroundColor: theme.accent }]}
        >
          {state.playing ? (
            <Pause size={15} strokeWidth={1.5} color={theme.onAccent} />
          ) : (
            <Play size={15} strokeWidth={1.5} color={theme.onAccent} />
          )}
          <Text style={[styles.playText, { color: theme.onAccent }]}>
            {state.playing ? 'Pause' : 'Start'}
          </Text>
        </Pressable>

        <Pressable
          onPress={onStepNextAyah}
          onLongPress={onRevealAllPage}
          style={[styles.stepButton, { borderColor: theme.border, backgroundColor: theme.surfaceElevated }]}
        >
          <Text style={[styles.stepText, { color: theme.textPrimary }]}>+ Ayah</Text>
        </Pressable>
      </View>

      <View style={styles.configRow}>
        <View
          style={[
            styles.unitToggle,
            { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
          ]}
        >
          {(['word', 'ayah'] as RevealUnit[]).map((u) => {
            const selected = state.unit === u;
            return (
              <Pressable
                key={u}
                onPress={() => onChangeUnit(u)}
                style={[
                  styles.unitOption,
                  selected && { backgroundColor: theme.accent },
                ]}
              >
                <Text
                  style={[
                    styles.unitText,
                    { color: selected ? theme.onAccent : theme.textMuted },
                  ]}
                >
                  {u === 'word' ? 'Word' : 'Ayah'}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.intervalWrap}>
          <Pressable
            onPress={() => onChangeIntervalMs(Math.max(minMs, currentMs - stepDelta))}
            style={[styles.nudgeBtn, { borderColor: theme.border }]}
          >
            <Text style={[styles.nudgeText, { color: theme.textPrimary }]}>−</Text>
          </Pressable>
          <Text style={[styles.intervalLabel, { color: theme.textPrimary }]}>
            {(currentMs / 1000).toFixed(1)}s / {state.unit}
          </Text>
          <Pressable
            onPress={() => onChangeIntervalMs(Math.min(maxMs, currentMs + stepDelta))}
            style={[styles.nudgeBtn, { borderColor: theme.border }]}
          >
            <Text style={[styles.nudgeText, { color: theme.textPrimary }]}>+</Text>
          </Pressable>
        </View>
      </View>

      <Text style={[styles.hintText, { color: theme.textMuted }]}>
        Long-press − / + to hide or show entire page · Tap hidden word to peek 1.5s
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginHorizontal: 14,
    marginBottom: 8,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
  },
  counter: {
    fontSize: 11,
    fontWeight: '600',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBtn: {
    padding: 4,
  },
  progressTrack: {
    height: 4,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepButton: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: {
    fontSize: 12,
    fontWeight: '700',
  },
  playButton: {
    flex: 1.2,
    height: 36,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  playText: {
    color: '#0B0F14',
    fontSize: 12,
    fontWeight: '800',
  },
  configRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  unitToggle: {
    flexDirection: 'row',
    borderRadius: 8,
    borderWidth: 1,
    padding: 2,
  },
  unitOption: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  unitText: {
    fontSize: 11,
    fontWeight: '700',
  },
  intervalWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  nudgeBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nudgeText: {
    fontSize: 14,
    fontWeight: '700',
  },
  intervalLabel: {
    fontSize: 12,
    fontWeight: '600',
    minWidth: 74,
    textAlign: 'center',
  },
  hintText: {
    fontSize: 10,
    textAlign: 'center',
  },
});
