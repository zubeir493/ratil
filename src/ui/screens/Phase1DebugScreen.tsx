import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import type {
  CapabilityEvent,
  CheckerEvent,
  EngineEvent,
  PositionEvent,
  TilawaModelInfo,
} from '@tilawa/core';
import {
  AudioCaptureService,
  type AudioLevelSample,
} from '@/engine/AudioCaptureService';
import {
  ModelDownloadPausedError,
  ModelManager,
  getRecommendedModelTier,
  type LocalModelState,
  type ModelDownloadProgress,
  type ModelTierId,
} from '@/engine/ModelManager';
import {
  LIVE_CONFIRM_POLICY,
  OnnxRuntimeNativeAdapter,
  type EnginePerformanceMetrics,
  type RecitationEngineAdapter,
  type RecitationSessionHandle,
} from '@/engine/RecitationEngineAdapter';
import { DEFAULT_THEME, FONT_FAMILIES, getRatilTokens } from '@/theme/tokens';

interface LoggedEventItem {
  key: string;
  timeMs: number;
  kind: EngineEvent['type'];
  summary: string;
  tone: 'accent' | 'error' | 'warn' | 'muted';
}

const MAX_EVENT_LOG = 40;
const WAVEFORM_BARS = 18;
const KEEP_AWAKE_TAG = 'ratil-phase1-spike';

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatRtf(rtf: number | null): string {
  if (rtf === null) return '—';
  return `${rtf.toFixed(3)}x`;
}

function summarizeEvent(event: EngineEvent): Omit<LoggedEventItem, 'key'> {
  if (event.type === 'capabilities') {
    const cap = event as CapabilityEvent;
    return {
      timeMs: 0,
      kind: 'capabilities',
      summary: `model=${cap.modelVersion} (${cap.modelRelease ?? 'n/a'}) backend=${cap.backend ?? 'n/a'} classes=[${cap.supported.join(', ')}]`,
      tone: 'accent',
    };
  }
  if (event.type === 'position') {
    const pos = event as PositionEvent;
    const top = pos.observed[0];
    const loc = top
      ? `${top.word.surah}:${top.word.ayah}:${top.word.word} (${(top.confidence * 100).toFixed(0)}%, per=${top.per.toFixed(2)})`
      : 'no candidate';
    return {
      timeMs: pos.timeMs,
      kind: 'position',
      summary: `${pos.state.toUpperCase()} -> ${loc}`,
      tone: pos.state === 'locked' ? 'accent' : 'muted',
    };
  }
  const chk = event as CheckerEvent;
  const tone =
    chk.state === 'confirmed'
      ? 'error'
      : chk.state === 'resolved'
        ? 'warn'
        : 'muted';
  return {
    timeMs: chk.timeMs,
    kind: 'checker',
    summary: `${chk.state.toUpperCase()} ${chk.errorClass} @ ${chk.location.surah}:${chk.location.ayah}:${chk.location.word} exp="${chk.expected ?? ''}" obs="${chk.observed ?? ''}" (${(chk.confidence * 100).toFixed(0)}%)`,
    tone,
  };
}

export function Phase1DebugScreen() {
  const theme = DEFAULT_THEME;
  const recommendedTier = useMemo(() => getRecommendedModelTier(), []);

  const modelManagerRef = useRef<ModelManager | null>(null);
  if (!modelManagerRef.current) {
    modelManagerRef.current = new ModelManager();
  }
  const audioServiceRef = useRef<AudioCaptureService | null>(null);
  if (!audioServiceRef.current) {
    audioServiceRef.current = new AudioCaptureService();
  }
  const engineAdapterRef = useRef<RecitationEngineAdapter | null>(null);
  if (!engineAdapterRef.current) {
    engineAdapterRef.current = new OnnxRuntimeNativeAdapter();
  }
  const sessionRef = useRef<RecitationSessionHandle | null>(null);
  const eventSeqRef = useRef(0);
  const unmountedRef = useRef(false);

  const [selectedTier, setSelectedTier] = useState<ModelTierId>('lite');
  const [modelState, setModelState] = useState<LocalModelState | null>(null);
  const [downloadProgress, setDownloadProgress] =
    useState<ModelDownloadProgress | null>(null);
  const [isPreparingModel, setIsPreparingModel] = useState(false);
  const [engineInfo, setEngineInfo] = useState<TilawaModelInfo | null>(null);
  const [statusMessage, setStatusMessage] = useState(
    'Ready. Download tilawa-v2-lite-c16-l128-int8 (23.5 MB) to initialize Tilawa v2.'
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [isStreaming, setIsStreaming] = useState(false);
  const [permissionLabel, setPermissionLabel] = useState('unknown');
  const [levelSample, setLevelSample] = useState<AudioLevelSample>({
    rms: 0,
    dbfs: -60,
    normalized: 0,
  });
  const [waveformHistory, setWaveformHistory] = useState<number[]>(() =>
    new Array(WAVEFORM_BARS).fill(0.05)
  );
  const [latestPosition, setLatestPosition] = useState<PositionEvent | null>(null);
  const [metrics, setMetrics] = useState<EnginePerformanceMetrics | null>(null);
  const [eventLog, setEventLog] = useState<LoggedEventItem[]>([]);

  const refreshModelState = useCallback(async (tier: ModelTierId) => {
    try {
      const state = await modelManagerRef.current!.getModelState(tier);
      if (!unmountedRef.current) {
        setModelState(state);
      }
    } catch (err) {
      if (!unmountedRef.current) {
        setErrorMessage(err instanceof Error ? err.message : String(err));
      }
    }
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    void refreshModelState(selectedTier);
    void audioServiceRef.current!.getPermissionStatus().then((p) => {
      if (!unmountedRef.current) setPermissionLabel(p.status);
    });
    return () => {
      unmountedRef.current = true;
      void audioServiceRef.current?.stop();
      sessionRef.current?.dispose();
      sessionRef.current = null;
      void engineAdapterRef.current?.dispose();
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [refreshModelState, selectedTier]);

  const appendEvent = useCallback((event: EngineEvent) => {
    const summary = summarizeEvent(event);
    const key = `${++eventSeqRef.current}`;
    if (event.type === 'position') {
      setLatestPosition(event);
    }
    setEventLog((prev) => [{ key, ...summary }, ...prev].slice(0, MAX_EVENT_LOG));
  }, []);

  const handleDownloadAndInit = useCallback(async () => {
    if (isPreparingModel || isStreaming) return;
    setErrorMessage(null);
    setIsPreparingModel(true);
    setStatusMessage(`Checking ${selectedTier} model on device...`);

    try {
      const ensured = await modelManagerRef.current!.ensureModel(selectedTier, {
        onProgress: (p) => {
          if (unmountedRef.current) return;
          setDownloadProgress(p);
          if (p.phase === 'downloading') {
            setStatusMessage(
              `Downloading ${selectedTier}: ${formatBytes(p.bytesWritten)} / ${formatBytes(p.totalBytes)} (${(p.fraction * 100).toFixed(0)}%)`
            );
          } else if (p.phase === 'verifying') {
            setStatusMessage('Verifying SHA-256 checksum on disk...');
          } else if (p.phase === 'ready') {
            setStatusMessage('Model verified. Initializing ONNX Runtime session...');
          }
        },
      });

      await refreshModelState(selectedTier);
      const info = await engineAdapterRef.current!.initialize({
        modelPath: ensured.localPath,
        descriptor: ensured.descriptor,
        sha256: ensured.sha256,
      });

      if (!unmountedRef.current) {
        setEngineInfo(info);
        setStatusMessage(
          `Engine ready (${ensured.fromCache ? 'cached' : 'fresh download'}): ${info.id}@${info.version} on ${info.backend}`
        );
      }
    } catch (err) {
      if (err instanceof ModelDownloadPausedError) {
        setStatusMessage('Download paused. Tap Download / Resume to continue.');
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMessage(msg);
        setStatusMessage('Initialization failed.');
      }
      await refreshModelState(selectedTier);
    } finally {
      if (!unmountedRef.current) {
        setIsPreparingModel(false);
      }
    }
  }, [isPreparingModel, isStreaming, refreshModelState, selectedTier]);

  const handlePauseDownload = useCallback(async () => {
    const paused = await modelManagerRef.current!.pauseDownload(selectedTier);
    if (paused) {
      setStatusMessage('Pausing download and saving resume state...');
    }
  }, [selectedTier]);

  const handleVerifyModel = useCallback(async () => {
    setErrorMessage(null);
    setStatusMessage('Running native SHA-256 verification...');
    const res = await modelManagerRef.current!.verifyModel(selectedTier);
    await refreshModelState(selectedTier);
    if (res.valid) {
      setStatusMessage(`SHA-256 verified: ${res.sha256?.slice(0, 16)}...`);
    } else {
      setErrorMessage('SHA-256 verification failed or model missing.');
    }
  }, [refreshModelState, selectedTier]);

  const handleDeleteModel = useCallback(async () => {
    if (isStreaming) return;
    await engineAdapterRef.current!.dispose();
    setEngineInfo(null);
    await modelManagerRef.current!.deleteModel(selectedTier);
    setDownloadProgress(null);
    await refreshModelState(selectedTier);
    setStatusMessage(`Cleared cached ${selectedTier} model.`);
  }, [isStreaming, refreshModelState, selectedTier]);

  const handleStartStreaming = useCallback(async () => {
    if (isStreaming || isPreparingModel) return;
    setErrorMessage(null);

    if (!engineAdapterRef.current!.isReady) {
      setErrorMessage('Initialize the Tilawa ONNX engine first.');
      return;
    }

    try {
      const session = engineAdapterRef.current!.startFreeRecitation(LIVE_CONFIRM_POLICY);
      sessionRef.current = session;
      setEventLog([]);
      setLatestPosition(null);
      setMetrics(session.getMetrics());

      session.subscribe((ev) => {
        if (!unmountedRef.current) {
          appendEvent(ev);
        }
      });

      await activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});

      await audioServiceRef.current!.start(
        {
          onLevel: (level) => {
            if (unmountedRef.current) return;
            setLevelSample(level);
            setWaveformHistory((prev) => [
              ...prev.slice(1),
              Math.max(0.06, level.normalized),
            ]);
          },
          onChunk: (chunk) => {
            const activeSession = sessionRef.current;
            if (!activeSession || activeSession.state !== 'active') return;
            void activeSession
              .pushAudio(chunk.samples, chunk.sampleRate)
              .then(() => {
                if (!unmountedRef.current && sessionRef.current === activeSession) {
                  setMetrics(activeSession.getMetrics());
                }
              })
              .catch((err) => {
                if (!unmountedRef.current) {
                  setErrorMessage(err instanceof Error ? err.message : String(err));
                }
              });
          },
          onInterruption: (ev) => {
            if (!unmountedRef.current) {
              setStatusMessage(`Audio interruption: ${ev.reason} (paused=${ev.isPaused})`);
            }
          },
          onError: (err) => {
            if (!unmountedRef.current) {
              setErrorMessage(err.message);
            }
          },
        },
        { chunkDurationMs: 200 }
      );

      const perm = await audioServiceRef.current!.getPermissionStatus();
      if (!unmountedRef.current) {
        setPermissionLabel(perm.status);
        setIsStreaming(true);
        setStatusMessage('Streaming 16 kHz mono PCM into startFreeRecitation()...');
      }
    } catch (err) {
      sessionRef.current?.dispose();
      sessionRef.current = null;
      await audioServiceRef.current?.stop();
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMessage(msg);
      setStatusMessage('Unable to start microphone streaming.');
    }
  }, [appendEvent, isPreparingModel, isStreaming]);

  const handleStopStreaming = useCallback(async () => {
    if (!isStreaming) return;
    setIsStreaming(false);
    setStatusMessage('Draining final Tilawa audio buffer...');

    try {
      await audioServiceRef.current!.stop();
      const activeSession = sessionRef.current;
      if (activeSession) {
        await activeSession.end();
        setMetrics(activeSession.getMetrics());
        const mistakeCount = activeSession.mistakes().length;
        setStatusMessage(`Session ended. Confirmed mistakes logged: ${mistakeCount}`);
        activeSession.dispose();
        sessionRef.current = null;
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    }
  }, [isStreaming]);

  const topCandidate = latestPosition?.observed[0] ?? null;
  const rtfColor =
    metrics?.cumulativeRtf == null
      ? theme.textMuted
      : metrics.cumulativeRtf < 0.5
        ? theme.accent
        : metrics.cumulativeRtf < 1.0
          ? theme.errorResolved
          : theme.errorConfirmed;

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: theme.background }]}
      contentContainerStyle={styles.content}
    >
      <View style={styles.header}>
        <Text style={[styles.eyebrow, { color: theme.accent }]}>
          RATIL · PHASE 1 SPIKE
        </Text>
        <Text style={[styles.title, { color: theme.textPrimary }]}>
          On-Device Tilawa ONNX + 16 kHz PCM
        </Text>
        <Text style={[styles.subtitle, { color: theme.textMuted }]}>
          Runtime: {engineAdapterRef.current.runtimeKind} · Platform: {Platform.OS} ·
          Recommended tier: {recommendedTier}
        </Text>
      </View>

      <View
        style={[
          styles.card,
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}
      >
        <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>
          1. Model Tier & Integrity
        </Text>

        <View style={styles.tierRow}>
          {(['lite', 'full'] as ModelTierId[]).map((tier) => {
            const active = selectedTier === tier;
            return (
              <Pressable
                key={tier}
                disabled={isPreparingModel || isStreaming}
                onPress={() => {
                  setSelectedTier(tier);
                  setEngineInfo(null);
                }}
                style={[
                  styles.tierButton,
                  {
                    borderColor: active ? theme.accent : theme.border,
                    backgroundColor: active ? theme.accentSoft : theme.surfaceElevated,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.tierTitle,
                    { color: active ? theme.accent : theme.textPrimary },
                  ]}
                >
                  {tier === 'lite' ? 'Lite v2 · 23.5 MB' : 'Full v2 · 64.7 MB'}
                </Text>
                <Text style={[styles.tierSub, { color: theme.textMuted }]}>
                  {tier === 'lite' ? 'tilawa-v2-lite-c16' : 'tilawa-v2-full-c16'}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.metaGrid}>
          <Text style={[styles.metaText, { color: theme.textMuted }]}>
            Status: <Text style={{ color: theme.textPrimary }}>{modelState?.status ?? 'checking'}</Text>
          </Text>
          <Text style={[styles.metaText, { color: theme.textMuted }]}>
            Disk: <Text style={{ color: theme.textPrimary }}>{formatBytes(modelState?.bytesOnDisk ?? 0)} / {formatBytes(modelState?.expectedBytes ?? 0)}</Text>
          </Text>
          <Text style={[styles.metaText, { color: theme.textMuted }]}>
            SHA-256: <Text style={{ color: theme.textPrimary }}>{modelState?.descriptor.sha256.slice(0, 16)}...</Text>
          </Text>
        </View>

        {downloadProgress && downloadProgress.phase === 'downloading' && (
          <View style={[styles.progressTrack, { backgroundColor: theme.surfaceElevated }]}>
            <View
              style={[
                styles.progressFill,
                {
                  backgroundColor: theme.accent,
                  width: `${Math.round(downloadProgress.fraction * 100)}%`,
                },
              ]}
            />
          </View>
        )}

        <View style={styles.buttonRow}>
          <Pressable
            disabled={isPreparingModel || isStreaming}
            onPress={handleDownloadAndInit}
            style={[
              styles.primaryButton,
              {
                backgroundColor:
                  isPreparingModel || isStreaming ? theme.tokens.disabledBg : theme.accent,
              },
            ]}
          >
            {isPreparingModel ? (
              <ActivityIndicator color={theme.tokens.disabledText} size="small" />
            ) : (
              <Text
                style={[
                  styles.primaryButtonText,
                  {
                    color:
                      isPreparingModel || isStreaming
                        ? theme.tokens.disabledText
                        : theme.onAccent,
                  },
                ]}
              >
                {modelState?.canResume
                  ? 'Resume & Init'
                  : modelState?.status === 'verified'
                    ? 'Load & Init Engine'
                    : 'Download & Init'}
              </Text>
            )}
          </Pressable>

          {isPreparingModel && (
            <Pressable
              onPress={handlePauseDownload}
              style={[styles.secondaryButton, { borderColor: theme.border }]}
            >
              <Text style={[styles.secondaryButtonText, { color: theme.textPrimary }]}>
                Pause
              </Text>
            </Pressable>
          )}

          {!isPreparingModel && modelState?.status !== 'missing' && (
            <>
              <Pressable
                onPress={handleVerifyModel}
                style={[styles.secondaryButton, { borderColor: theme.border }]}
              >
                <Text style={[styles.secondaryButtonText, { color: theme.textPrimary }]}>
                  Verify
                </Text>
              </Pressable>
              <Pressable
                disabled={isStreaming}
                onPress={handleDeleteModel}
                style={[styles.secondaryButton, { borderColor: theme.border }]}
              >
                <Text style={[styles.secondaryButtonText, { color: theme.errorConfirmed }]}>
                  Delete
                </Text>
              </Pressable>
            </>
          )}
        </View>

        <Text style={[styles.statusLine, { color: theme.textMuted }]}>{statusMessage}</Text>
        {engineInfo && (
          <Text style={[styles.statusLine, { color: theme.accent }]}>
            Backend: {engineInfo.backend}
            {engineInfo.fallbacks.length > 0
              ? ` (fallback: ${engineInfo.fallbacks.join('; ')})`
              : ''}
          </Text>
        )}
        {errorMessage && (
          <Text style={[styles.errorLine, { color: theme.errorConfirmed }]}>
            Error: {errorMessage}
          </Text>
        )}
      </View>

      <View
        style={[
          styles.card,
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}
      >
        <View style={styles.rowBetween}>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>
            2. Live Microphone & RTF
          </Text>
          <Text style={[styles.metaText, { color: theme.textMuted }]}>
            Mic: {permissionLabel}
          </Text>
        </View>

        <View style={styles.waveformRow}>
          {waveformHistory.map((val, idx) => (
            <View
              key={idx}
              style={[
                styles.waveBar,
                {
                  height: Math.max(4, Math.round(val * 36)),
                  backgroundColor: isStreaming ? theme.accent : theme.border,
                },
              ]}
            />
          ))}
        </View>

        <View style={styles.telemetryGrid}>
          <View style={[styles.metricBox, { backgroundColor: theme.surfaceElevated }]}>
            <Text style={[styles.metricLabel, { color: theme.textMuted }]}>Cumulative RTF</Text>
            <Text style={[styles.metricValue, { color: rtfColor }]}>
              {formatRtf(metrics?.cumulativeRtf ?? null)}
            </Text>
          </View>
          <View style={[styles.metricBox, { backgroundColor: theme.surfaceElevated }]}>
            <Text style={[styles.metricLabel, { color: theme.textMuted }]}>pushAudio / chunk</Text>
            <Text
              style={[
                styles.metricValue,
                {
                  color:
                    metrics?.lastPushAudioMs != null &&
                    metrics?.lastChunkDurationMs != null &&
                    metrics.lastPushAudioMs > metrics.lastChunkDurationMs
                      ? theme.errorConfirmed
                      : theme.textPrimary,
                },
              ]}
            >
              {metrics?.lastPushAudioMs != null && metrics?.lastChunkDurationMs != null
                ? `${metrics.lastPushAudioMs.toFixed(0)}/${metrics.lastChunkDurationMs.toFixed(0)} ms${
                    metrics.lastOrtMs != null && metrics.lastJsMs != null
                      ? ` (ORT ${metrics.lastOrtMs.toFixed(0)} · JS ${metrics.lastJsMs.toFixed(0)})`
                      : ''
                  }`
                : formatRtf(metrics?.lastChunkRtf ?? null)}
            </Text>
          </View>
          <View style={[styles.metricBox, { backgroundColor: theme.surfaceElevated }]}>
            <Text style={[styles.metricLabel, { color: theme.textMuted }]}>Input Level</Text>
            <Text style={[styles.metricValue, { color: theme.textPrimary }]}>
              {levelSample.dbfs.toFixed(1)} dBFS
            </Text>
          </View>
          <View style={[styles.metricBox, { backgroundColor: theme.surfaceElevated }]}>
            <Text style={[styles.metricLabel, { color: theme.textMuted }]}>
              Chunks / Lag ({metrics?.fallingBehindChunks ?? 0})
            </Text>
            <Text style={[styles.metricValue, { color: theme.textPrimary }]}>
              {metrics?.chunksProcessed ?? 0} · {((metrics?.totalAudioMs ?? 0) / 1000).toFixed(1)}s
            </Text>
          </View>
        </View>

        <Pressable
          onPress={isStreaming ? handleStopStreaming : handleStartStreaming}
          disabled={!isStreaming && (!engineInfo || isPreparingModel)}
          style={[
            styles.micButton,
            {
              backgroundColor: isStreaming
                ? theme.errorConfirmed
                : engineInfo
                  ? theme.accent
                  : theme.tokens.disabledBg,
            },
          ]}
        >
          <Text
            style={[
              styles.micButtonText,
              {
                color:
                  isStreaming || engineInfo
                    ? theme.onAccent
                    : theme.tokens.disabledText,
              },
            ]}
          >
            {isStreaming ? 'Stop Free Recitation' : 'Start Free Recitation (16 kHz PCM)'}
          </Text>
        </Pressable>
      </View>

      <View
        style={[
          styles.card,
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}
      >
        <View style={styles.rowBetween}>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>
            3. Live Tracker & Checker Events
          </Text>
          <Text style={[styles.metaText, { color: theme.accent }]}>
            {latestPosition?.state.toUpperCase() ?? 'IDLE'}
          </Text>
        </View>

        <View style={[styles.positionBanner, { backgroundColor: theme.surfaceElevated }]}>
          <Text style={[styles.positionMain, { color: theme.textPrimary }]}>
            {topCandidate
              ? `Surah ${topCandidate.word.surah} · Ayah ${topCandidate.word.ayah} · Word ${topCandidate.word.word}`
              : 'Waiting for recitation lock...'}
          </Text>
          {topCandidate && (
            <Text style={[styles.metaText, { color: theme.textMuted }]}>
              Confidence {(topCandidate.confidence * 100).toFixed(0)}% · PER{' '}
              {topCandidate.per.toFixed(2)} · Span {topCandidate.span.start.surah}:
              {topCandidate.span.start.ayah}:{topCandidate.span.start.word} →{' '}
              {topCandidate.span.end.surah}:{topCandidate.span.end.ayah}:
              {topCandidate.span.end.word}
            </Text>
          )}
        </View>

        <View style={styles.logContainer}>
          {eventLog.length === 0 ? (
            <Text style={[styles.logEmpty, { color: theme.textMuted }]}>
              No events emitted yet. Start recitation after initializing the model.
            </Text>
          ) : (
            eventLog.map((item) => {
              const color =
                item.tone === 'accent'
                  ? theme.accent
                  : item.tone === 'error'
                    ? theme.errorConfirmed
                    : item.tone === 'warn'
                      ? theme.errorResolved
                      : theme.textMuted;
              return (
                <Text key={item.key} style={[styles.logLine, { color }]}>
                  [{item.timeMs.toFixed(0)}ms] [{item.kind}] {item.summary}
                </Text>
              );
            })
          )}
        </View>
      </View>

      <Text style={[styles.footerNote, { color: theme.textMuted }]}>
        100% on-device inference (audio never leaves device). Tilawa V1 flags word-level
        memorization mistakes (wrong, omitted, added, skipped passage) without tajweed
        grading; fast hadr and children&apos;s voices are unsupported.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    paddingTop: Platform.OS === 'ios' ? 58 : 42,
    paddingHorizontal: 16,
    paddingBottom: 36,
    gap: 14,
  },
  header: {
    gap: 4,
  },
  eyebrow: {
    fontFamily: FONT_FAMILIES.uiBold,
    fontSize: 12,
    letterSpacing: 1.1,
  },
  title: {
    fontFamily: FONT_FAMILIES.displayMedium,
    fontSize: 24,
  },
  subtitle: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  cardTitle: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 15,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  tierRow: {
    flexDirection: 'row',
    gap: 10,
  },
  tierButton: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    gap: 2,
  },
  tierTitle: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13,
  },
  tierSub: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11,
  },
  metaGrid: {
    gap: 3,
  },
  metaText: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12,
  },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  buttonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  primaryButton: {
    flex: 1,
    minWidth: 150,
    height: 44,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  primaryButtonText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13.5,
  },
  secondaryButton: {
    height: 44,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  secondaryButtonText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 13,
  },
  statusLine: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12,
  },
  errorLine: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
  },
  waveformRow: {
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    paddingHorizontal: 4,
  },
  waveBar: {
    flex: 1,
    borderRadius: 4,
  },
  telemetryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  metricBox: {
    width: '48%',
    borderRadius: 12,
    padding: 10,
    gap: 2,
  },
  metricLabel: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11,
  },
  metricValue: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
  micButton: {
    height: 46,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micButtonText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 14,
  },
  positionBanner: {
    borderRadius: 12,
    padding: 10,
    gap: 4,
  },
  positionMain: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 14,
  },
  logContainer: {
    gap: 4,
  },
  logEmpty: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12,
  },
  logLine: {
    fontSize: 11,
    fontFamily: FONT_FAMILIES.monoRegular,
  },
  footerNote: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
    paddingHorizontal: 8,
  },
});
