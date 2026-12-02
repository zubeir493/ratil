import { Platform } from 'react-native';
import { LegacyEventEmitter, type EventSubscription } from 'expo-modules-core';
import {
  AudioStudioModule,
  type RecordingInterruptionEvent,
} from '@siteed/audio-studio';

export interface AudioEventPayload {
  encoded?: string;
  pcmFloat32?: Float32Array | number[];
  buffer?: Float32Array;
  fileUri: string;
  lastEmittedSize: number;
  position: number;
  deltaSize: number;
  totalSize: number;
  mimeType: string;
  streamUuid: string;
}

const emitter = new LegacyEventEmitter(AudioStudioModule);

export interface AudioLevelSample {
  rms: number;
  dbfs: number;
  /** Normalized 0..1 amplitude scaled from -55 dBFS..0 dBFS for UI meters. */
  normalized: number;
}

export interface AudioChunkEvent {
  samples: Float32Array;
  sampleRate: number;
  durationMs: number;
  level: AudioLevelSample;
  sequence: number;
}

export interface AudioCaptureConfig {
  sampleRate: 16000;
  chunkDurationMs: number;
  keepAwake: boolean;
}

export interface AudioCaptureCallbacks {
  onChunk: (chunk: AudioChunkEvent) => void;
  onLevel?: (level: AudioLevelSample) => void;
  onInterruption?: (event: RecordingInterruptionEvent) => void;
  onError?: (error: Error) => void;
}

export interface MicrophonePermissionState {
  granted: boolean;
  canAskAgain: boolean;
  status: string;
}

const DEFAULT_CONFIG: AudioCaptureConfig = {
  sampleRate: 16000,
  chunkDurationMs: 240, // 3,840 samples per chunk at 16 kHz (smooth Zipformer framing within 160–250 ms)
  keepAwake: true,
};

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = (() => {
  const table = new Int16Array(256).fill(-1);
  for (let i = 0; i < BASE64_ALPHABET.length; i++) {
    table[BASE64_ALPHABET.charCodeAt(i)] = i;
  }
  return table;
})();

/**
 * Decodes base64-encoded little-endian signed 16-bit PCM into normalized Float32Array [-1, 1].
 * Works identically in Hermes and Node without relying on Node Buffer globals.
 */
export function decodeBase64Pcm16ToFloat32(base64: string): Float32Array {
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  if (!clean.length) {
    return new Float32Array(0);
  }
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;

  const byteLength = (clean.length / 4) * 3 - padding;
  const bytes = new Uint8Array(Math.max(0, byteLength));
  let byteIndex = 0;

  for (let i = 0; i < clean.length; i += 4) {
    const c0 = BASE64_LOOKUP[clean.charCodeAt(i)] ?? 0;
    const c1 = BASE64_LOOKUP[clean.charCodeAt(i + 1)] ?? 0;
    const c2 = clean.charCodeAt(i + 2) === 61 ? 0 : (BASE64_LOOKUP[clean.charCodeAt(i + 2)] ?? 0);
    const c3 = clean.charCodeAt(i + 3) === 61 ? 0 : (BASE64_LOOKUP[clean.charCodeAt(i + 3)] ?? 0);

    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (byteIndex < bytes.length) bytes[byteIndex++] = (triple >> 16) & 0xff;
    if (byteIndex < bytes.length) bytes[byteIndex++] = (triple >> 8) & 0xff;
    if (byteIndex < bytes.length) bytes[byteIndex++] = triple & 0xff;
  }

  const sampleCount = Math.floor(bytes.length / 2);
  const out = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const lo = bytes[i * 2] ?? 0;
    const hi = bytes[i * 2 + 1] ?? 0;
    const raw = (hi << 8) | lo;
    const signed = raw > 32767 ? raw - 65536 : raw;
    out[i] = signed / 32768;
  }
  return out;
}

export function computeAudioLevel(samples: Float32Array): AudioLevelSample {
  if (samples.length === 0) {
    return { rms: 0, dbfs: -60, normalized: 0 };
  }
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i] ?? 0;
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  const dbfs = Math.max(-60, Math.min(0, 20 * Math.log10(rms + 1e-7)));
  const normalized = Math.max(0, Math.min(1, (dbfs + 55) / 55));
  return { rms, dbfs, normalized };
}

export function extractFloat32Samples(payload: AudioEventPayload): Float32Array | null {
  if (payload.pcmFloat32 != null) {
    if (payload.pcmFloat32 instanceof Float32Array) {
      return payload.pcmFloat32;
    }
    if (Array.isArray(payload.pcmFloat32)) {
      return new Float32Array(payload.pcmFloat32);
    }
  }
  if (payload.buffer instanceof Float32Array) {
    return payload.buffer;
  }
  if (typeof payload.encoded === 'string' && payload.encoded.length > 0) {
    return decodeBase64Pcm16ToFloat32(payload.encoded);
  }
  return null;
}

export class AudioCaptureService {
  private audioSub: EventSubscription | null = null;
  private interruptionSub: EventSubscription | null = null;
  private levelListeners = new Set<(level: AudioLevelSample) => void>();
  private active = false;
  private sequence = 0;

  get isCapturing(): boolean {
    return this.active;
  }

  subscribeLevel(listener: (level: AudioLevelSample) => void): () => void {
    this.levelListeners.add(listener);
    return () => {
      this.levelListeners.delete(listener);
    };
  }

  async getPermissionStatus(): Promise<MicrophonePermissionState> {
    if (Platform.OS === 'web') {
      return { granted: false, canAskAgain: false, status: 'unsupported' };
    }
    const res = await AudioStudioModule.getPermissionsAsync();
    return {
      granted: Boolean(res?.granted),
      canAskAgain: Boolean(res?.canAskAgain),
      status: String(res?.status ?? 'undetermined'),
    };
  }

  async requestPermission(): Promise<MicrophonePermissionState> {
    if (Platform.OS === 'web') {
      return { granted: false, canAskAgain: false, status: 'unsupported' };
    }
    const res = await AudioStudioModule.requestPermissionsAsync();
    return {
      granted: Boolean(res?.granted),
      canAskAgain: Boolean(res?.canAskAgain),
      status: String(res?.status ?? 'denied'),
    };
  }

  async start(
    callbacks: AudioCaptureCallbacks,
    overrides?: Partial<AudioCaptureConfig>
  ): Promise<void> {
    if (this.active) {
      await this.stop();
    }
    if (Platform.OS === 'web') {
      throw new Error('Native AudioCaptureService requires iOS or Android custom dev client');
    }

    const permission = await this.requestPermission();
    if (!permission.granted) {
      throw new Error(`Microphone permission not granted (${permission.status})`);
    }

    const config: AudioCaptureConfig = { ...DEFAULT_CONFIG, ...overrides };
    this.sequence = 0;

    this.audioSub = emitter.addListener<AudioEventPayload>('AudioData', (payload) => {
      try {
        if (payload.deltaSize === 0 && !payload.pcmFloat32 && !payload.encoded) {
          return;
        }
        const samples = extractFloat32Samples(payload);
        if (!samples || samples.length === 0) {
          return;
        }
        const level = computeAudioLevel(samples);
        const durationMs = (samples.length / config.sampleRate) * 1000;
        const seq = ++this.sequence;
        callbacks.onLevel?.(level);
        for (const listener of this.levelListeners) {
          listener(level);
        }
        callbacks.onChunk({
          samples,
          sampleRate: config.sampleRate,
          durationMs,
          level,
          sequence: seq,
        });
      } catch (err) {
        callbacks.onError?.(err instanceof Error ? err : new Error(String(err)));
      }
    });

    this.interruptionSub = emitter.addListener<RecordingInterruptionEvent>(
      'onRecordingInterrupted',
      (event) => {
        callbacks.onInterruption?.(event);
      }
    );

    try {
      await AudioStudioModule.startRecording({
        sampleRate: config.sampleRate,
        channels: 1,
        encoding: 'pcm_16bit',
        streamFormat: 'float32',
        interval: config.chunkDurationMs,
        keepAwake: config.keepAwake,
        showNotification: false,
        enableProcessing: false,
        autoResumeAfterInterruption: false,
        output: {
          primary: { enabled: false, format: 'wav' },
          compressed: { enabled: false },
        },
        android: {
          audioFocusStrategy: 'none',
        },
        bufferDurationSeconds: 0.1,
        ios: {
          audioSession: {
            category: 'PlayAndRecord',
            mode: 'Measurement',
            categoryOptions: ['DefaultToSpeaker', 'AllowBluetooth', 'AllowBluetoothA2DP'],
          },
        },
      });
      this.active = true;
    } catch (error) {
      this.cleanupSubscriptions();
      throw error;
    }
  }

  async stop(): Promise<void> {
    this.cleanupSubscriptions();
    if (!this.active) {
      return;
    }
    this.active = false;
    try {
      await AudioStudioModule.stopRecording();
    } catch {
      // Recorder may already be stopped after an OS audio interruption.
    }
  }

  private cleanupSubscriptions(): void {
    this.audioSub?.remove();
    this.audioSub = null;
    this.interruptionSub?.remove();
    this.interruptionSub = null;
  }
}
