import React from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { BookOpenCheck, Minus, Pause, Play, Plus, ScanLine, Timer } from 'lucide-react-native';
import {
  AYAH_INTERVAL_MAX_MS, AYAH_INTERVAL_MIN_MS, WORD_INTERVAL_MAX_MS, WORD_INTERVAL_MIN_MS,
  type AutoRevealState, type RevealUnit,
} from '@/hifdh/autoRevealController';
import type { ThemePalette } from '@/ui/theme';
import type { RecitationMode } from './OverlayBarTypes';
import { ReaderSheet } from './ReaderSheet';

interface PracticeSheetProps {
  visible: boolean;
  theme: ThemePalette;
  mode: RecitationMode;
  listening: boolean;
  state: AutoRevealState;
  onClose: () => void;
  onChangeMode: (mode: RecitationMode) => void;
  onToggleAutoReveal: (enabled: boolean) => void;
  onTogglePlay: () => void;
  onStepNextAyah: () => void;
  onStepPrevAyah: () => void;
  onRevealAllPage: () => void;
  onHideAllPage: () => void;
  onChangeUnit: (unit: RevealUnit) => void;
  onChangeIntervalMs: (ms: number) => void;
}

const MODES = [
  { id: 'free', title: 'Follow recitation', description: 'Detect your surah or ayah & check errors', Icon: ScanLine },
  { id: 'memorize', title: 'This passage', description: 'Strictly check from start of current page', Icon: BookOpenCheck },
] as const;

export function PracticeSheet({
  visible, theme, mode, listening, state, onClose, onChangeMode, onToggleAutoReveal,
  onTogglePlay, onStepNextAyah, onStepPrevAyah, onRevealAllPage, onHideAllPage,
  onChangeUnit, onChangeIntervalMs,
}: PracticeSheetProps) {
  const isWord = state.unit === 'word';
  const interval = isWord ? state.wordIntervalMs : state.ayahIntervalMs;
  const step = isWord ? 200 : 500;
  const min = isWord ? WORD_INTERVAL_MIN_MS : AYAH_INTERVAL_MIN_MS;
  const max = isWord ? WORD_INTERVAL_MAX_MS : AYAH_INTERVAL_MAX_MS;
  const progress = state.totalWords > 0 ? state.revealedWordCount / state.totalWords : 0;
  const PlayIcon = state.playing ? Pause : Play;

  return (
    <ReaderSheet visible={visible} title="Practice" theme={theme} onClose={onClose}>
      <ScrollView bounces={false} contentContainerStyle={styles.content}>
        <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>Recitation</Text>
        <View style={styles.choices}>
          {MODES.map(({ id, title, description, Icon }) => {
            const active = id === mode;
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityState={{ selected: active, disabled: listening }}
                disabled={listening}
                onPress={() => onChangeMode(id)}
                style={[styles.choice, {
                  backgroundColor: active ? theme.accentSoft : theme.background,
                  borderColor: active ? theme.accent : theme.border,
                }]}
              >
                <Icon size={21} strokeWidth={1.65} color={theme.accent} />
                <Text style={[styles.choiceTitle, { color: theme.textPrimary }]}>{title}</Text>
                <Text style={[styles.detail, { color: theme.textMuted }]}>{description}</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={[styles.timerHeader, { borderTopColor: theme.border }]}>
          <Timer size={23} strokeWidth={1.65} color={theme.accent} />
          <View style={styles.fill}>
            <Text style={[styles.choiceTitle, { color: theme.textPrimary }]}>Auto-reveal</Text>
            <Text style={[styles.detail, { color: theme.textMuted }]}>Reveal words or ayahs at your pace</Text>
          </View>
          <Switch
            accessibilityLabel="Enable auto-reveal"
            value={state.active}
            onValueChange={onToggleAutoReveal}
            trackColor={{ false: theme.border, true: theme.accent }}
          />
        </View>

        {state.active && (
          <View style={styles.timerControls}>
            <View style={styles.config}>
              <View style={[styles.segments, { backgroundColor: theme.surfaceElevated }]}>
                {(['word', 'ayah'] as const).map((unit) => (
                  <Pressable
                    key={unit}
                    accessibilityRole="button"
                    accessibilityState={{ selected: state.unit === unit }}
                    onPress={() => onChangeUnit(unit)}
                    style={[
                      styles.segment, state.unit === unit && { backgroundColor: theme.accentSoft },
                    ]}
                  >
                    <Text style={[styles.segmentText, { color: state.unit === unit ? theme.accent : theme.textMuted }]}>
                      {unit === 'word' ? 'Word' : 'Ayah'}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <View style={styles.nudge}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Reveal faster"
                  style={styles.iconButton}
                  onPress={() => onChangeIntervalMs(Math.max(min, interval - step))}
                >
                  <Minus size={18} color={theme.accent} />
                </Pressable>
                <Text style={[styles.segmentText, { color: theme.textPrimary }]}>{(interval / 1000).toFixed(1)}s</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Reveal slower"
                  style={styles.iconButton}
                  onPress={() => onChangeIntervalMs(Math.min(max, interval + step))}
                >
                  <Plus size={18} color={theme.accent} />
                </Pressable>
              </View>
            </View>

            <View style={[styles.track, { backgroundColor: theme.surfaceElevated }]}>
              <View style={{ width: `${Math.min(1, progress) * 100}%`, height: 3, backgroundColor: theme.accent }} />
            </View>

            <View style={styles.config}>
              <Pressable accessibilityRole="button" onPress={onStepPrevAyah} style={[styles.secondary, { borderColor: theme.border }]}>
                <Text style={[styles.segmentText, { color: theme.textPrimary }]}>− Ayah</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={onStepNextAyah} style={[styles.secondary, { borderColor: theme.border }]}>
                <Text style={[styles.segmentText, { color: theme.textPrimary }]}>+ Ayah</Text>
              </Pressable>
            </View>
            <View style={styles.config}>
              <Pressable accessibilityRole="button" onPress={onHideAllPage} style={styles.secondary}>
                <Text style={[styles.segmentText, { color: theme.textMuted }]}>Hide all</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={onRevealAllPage} style={styles.secondary}>
                <Text style={[styles.segmentText, { color: theme.textMuted }]}>Show all</Text>
              </Pressable>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                onTogglePlay();
                if (!state.playing) onClose();
              }}
              style={({ pressed }) => [
                styles.primary, { backgroundColor: theme.accent }, pressed && { opacity: 0.82 },
              ]}
            >
              <PlayIcon size={18} color={theme.onAccent} />
              <Text style={[styles.segmentText, { color: theme.onAccent }]}>{state.playing ? 'Pause timer' : 'Start timer'}</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </ReaderSheet>
  );
}

const styles = StyleSheet.create({
  content: { gap: 12, paddingBottom: 4 },
  sectionLabel: { fontSize: 13, fontWeight: '700' },
  choices: { flexDirection: 'row', gap: 10 },
  choice: { flex: 1, padding: 12, borderRadius: 16, borderWidth: 1, gap: 5 },
  choiceTitle: { fontSize: 14, fontWeight: '700' },
  detail: { fontSize: 12, lineHeight: 17 },
  fill: { flex: 1 },
  timerHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  timerControls: { gap: 8 },
  config: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  segments: { flex: 1, flexDirection: 'row', borderRadius: 12, padding: 3 },
  segment: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  segmentText: { fontSize: 13, fontWeight: '700' },
  nudge: { flexDirection: 'row', alignItems: 'center' },
  iconButton: { width: 43, height: 44, alignItems: 'center', justifyContent: 'center' },
  track: { height: 3, borderRadius: 3, overflow: 'hidden', marginVertical: 3 },
  secondary: { flex: 1, minHeight: 44, borderWidth: 1, borderColor: 'transparent', borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  primary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 46, borderRadius: 14 },
});
