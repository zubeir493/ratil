import { Platform } from 'react-native';
import {
  createEngine,
  createV6Verifier,
  loadReferenceIndex,
  MODEL_REGISTRY,
  ortBackend,
  type CapabilityEvent,
  type CheckerEvent,
  type Engine,
  type EngineEvent,
  type LoadedModel,
  type MemorizationPassage,
  type OrtModule,
  type PhraseAsset,
  type ReferenceAsset,
  type ReferenceAssetV6,
  type ReferenceIndex,
  type SessionPolicy,
  type SessionState,
  type TilawaModelInfo,
  type TilawaSession,
  type V6GateConfig,
  type WordRef,
} from '@tilawa/core';
import phrasesAsset from '@tilawa/core/assets/phrases-v1.json';
import referenceV6Asset from '@tilawa/core/assets/ref-v6-45.json';
import type { ModelDescriptor, ModelTierId, VerifierDescriptor } from './ModelManager';

export type AnyReferenceAsset = ReferenceAsset | ReferenceAssetV6;
const REF_V6: AnyReferenceAsset = referenceV6Asset as unknown as ReferenceAssetV6;

export type EngineRuntimeKind =
  | 'onnxruntime-react-native'
  | 'webview-ort'
  | 'custom-jsi';

export interface EngineInitConfig {
  modelPath: string;
  descriptor: ModelDescriptor;
  sha256: string;
  verifierPath: string;
  verifierDescriptor: VerifierDescriptor;
  verifierSha256: string;
  gate?: V6GateConfig;
  threads?: number;
  providers?: string[];
  recordEvidence?: boolean;
  /** Pre-warms ORT kernels and Tilawa tracker/checker caches during initialize. Default true. */
  warmup?: boolean;
}

export interface EnginePerformanceMetrics {
  totalAudioMs: number;
  totalInferenceMs: number;
  lastChunkDurationMs: number | null;
  lastPushAudioMs: number | null;
  lastOrtMs: number | null;
  lastJsMs: number | null;
  lastOrtCalls: number;
  lastChunkRtf: number | null;
  cumulativeRtf: number | null;
  chunksProcessed: number;
  fallingBehindChunks: number;
  maxQueueDepth: number;
  threads: number;
  backend: string;
  providers: string[];
}

export interface PushAudioResult {
  events: EngineEvent[];
  audioDurationMs: number;
  inferenceTimeMs: number;
  ortTimeMs: number;
  jsTimeMs: number;
  ortCalls: number;
  chunkRtf: number;
  cumulativeRtf: number;
}

export interface RecitationSessionHandle {
  readonly id: string;
  readonly mode: 'free' | 'memorization';
  readonly state: SessionState;
  now(): number;
  subscribe(listener: (event: EngineEvent) => void): () => void;
  pushAudio(samples: Float32Array, sampleRate: number): Promise<PushAudioResult>;
  end(): Promise<EngineEvent[]>;
  dispose(): void;
  mistakes(): CheckerEvent[];
  getMetrics(): EnginePerformanceMetrics;
}

/**
 * Runtime-agnostic recitation engine contract.
 * Keeps UI and Hifdh logic isolated from onnxruntime-react-native so we can swap
 * to a headless WebView (onnxruntime-web) or custom JSI backend if ever needed.
 */
export interface RecitationEngineAdapter {
  readonly runtimeKind: EngineRuntimeKind;
  readonly isReady: boolean;
  readonly modelInfo: TilawaModelInfo | null;
  readonly capabilities: CapabilityEvent | null;
  initialize(config: EngineInitConfig): Promise<TilawaModelInfo>;
  startFreeRecitation(policy?: SessionPolicy): RecitationSessionHandle;
  startMemorization(
    passage: MemorizationPassage,
    policy?: SessionPolicy
  ): RecitationSessionHandle;
  dispose(): Promise<void>;
}

/** Match Tilawa Zipformer 320 ms shift so evidenceGrid emits once per step instead of 8×40 ms. */
export const DEFAULT_EVIDENCE_MS = 320;
export const DEFAULT_ACQUIRE_MS = 640;

/**
 * Lightweight adaptive noise-floor voice-activity detector (16 kHz / 20 ms frames).
 * Subtracts per-frame DC offset, continuously calibrates to room/mic noise without
 * freezing below real phone ambient levels, and requires sustained speech onset so
 * ambient noise/DC bias/clicks never trigger the Off-Track Speech Watchdog.
 * Never clips or drops raw audio chunks before Tilawa inference.
 */
export class SpeechGate {
  private floorDb = Infinity;
  private speaking = false;
  private loudMs = 0;
  private silentMs = 0;
  private rest = new Float32Array(0);
  private readonly marginDb: number;
  private readonly minSpeechDb: number;
  private readonly hangMs: number;
  private readonly onsetMs: number;
  private readonly frameSamples = 320;

  constructor(options?: {
    marginDb?: number;
    minSpeechDb?: number;
    hangMs?: number;
    onsetMs?: number;
    preRollMs?: number;
  }) {
    this.marginDb = options?.marginDb ?? 12;
    this.minSpeechDb = options?.minSpeechDb ?? -28;
    this.hangMs = options?.hangMs ?? 320;
    this.onsetMs = options?.onsetMs ?? 80;
  }

  get isSpeaking(): boolean {
    return this.speaking;
  }

  reset(): void {
    this.floorDb = Infinity;
    this.speaking = false;
    this.loudMs = 0;
    this.silentMs = 0;
    this.rest = new Float32Array(0);
  }

  /**
   * Evaluates speech activity across 20 ms windows without modifying or clipping PCM samples.
   */
  observe(samples: Float32Array, sampleRate = 16000): boolean {
    if (samples.length === 0) return this.speaking;
    const frameSamples =
      sampleRate === 16000
        ? this.frameSamples
        : Math.max(1, Math.round(sampleRate * 0.02));
    const frameMs = (frameSamples / sampleRate) * 1000;
    const buf =
      this.rest.length === 0
        ? samples
        : (() => {
            const merged = new Float32Array(this.rest.length + samples.length);
            merged.set(this.rest);
            merged.set(samples, this.rest.length);
            return merged;
          })();

    let off = 0;
    for (; off + frameSamples <= buf.length; off += frameSamples) {
      const f = buf.subarray(off, off + frameSamples);
      // Remove per-frame DC bias so Measurement-mode ADC offsets never trigger false speech.
      let mean = 0;
      for (let i = 0; i < f.length; i++) {
        mean += f[i]!;
      }
      mean /= f.length;

      let e = 0;
      for (let i = 0; i < f.length; i++) {
        const s = f[i]! - mean;
        e += s * s;
      }
      const db = 10 * Math.log10(e / f.length + 1e-12);
      if (!Number.isFinite(this.floorDb)) {
        // Calibrate directly from initial room noise while capping against frame-0 speech bursts.
        this.floorDb = Math.max(-65, Math.min(db, -34));
      }
      const thresholdDb = Math.max(this.floorDb + this.marginDb, this.minSpeechDb);
      const loud = db > thresholdDb;

      // Adapt continuously (SnrEstimator-style) so steady room/fan noise never locks speaking=true.
      if (db < this.floorDb) {
        this.floorDb = Math.max(-65, this.floorDb + (db - this.floorDb) * 0.25);
      } else {
        const maxRiseDb = this.speaking ? 0.015 : 0.08;
        this.floorDb = Math.min(db, this.floorDb + maxRiseDb);
      }

      if (loud) {
        this.loudMs += frameMs;
        this.silentMs = 0;
        if (this.loudMs >= this.onsetMs) {
          this.speaking = true;
        }
      } else {
        this.loudMs = 0;
        if (this.speaking) {
          this.silentMs += frameMs;
          if (this.silentMs > this.hangMs) {
            this.speaking = false;
          }
        }
      }
    }
    this.rest = buf.slice(off);
    return this.speaking;
  }

  /**
   * Updates `isSpeaking` and streams the untouched raw PCM chunk through without dropping frames.
   */
  push(samples: Float32Array): Float32Array {
    this.observe(samples);
    return samples;
  }
}

/**
 * Coalesces rapid PCM chunks so at most one `pushAudio` inference runs in flight,
 * keeping batched chunks bounded and yielding between catch-up bursts without dropping speech.
 */
export class AudioCoalescingPump {
  private pending: Float32Array[] = [];
  private pendingSamples = 0;
  private inFlight = false;
  private drainPromise: Promise<void> | null = null;
  private disposed = false;
  private readonly maxBacklogSamples: number;
  private readonly maxBatchSamples: number;
  private readonly sampleRate: number;
  private readonly deliver: (samples: Float32Array, sampleRate: number) => Promise<void>;
  private readonly onError?: (err: unknown) => void;

  constructor(options: {
    sampleRate?: number;
    maxBacklogMs?: number;
    maxBatchMs?: number;
    deliver: (samples: Float32Array, sampleRate: number) => Promise<void>;
    onError?: (err: unknown) => void;
  }) {
    this.sampleRate = options.sampleRate ?? 16000;
    this.maxBacklogSamples =
      options.maxBacklogMs !== undefined && Number.isFinite(options.maxBacklogMs)
        ? Math.round((options.maxBacklogMs / 1000) * this.sampleRate)
        : Number.POSITIVE_INFINITY;
    this.maxBatchSamples = Math.max(
      Math.round(0.32 * this.sampleRate),
      Math.round(((options.maxBatchMs ?? 800) / 1000) * this.sampleRate)
    );
    this.deliver = options.deliver;
    this.onError = options.onError;
  }

  enqueue(samples: Float32Array): void {
    if (this.disposed || samples.length === 0) return;
    this.pending.push(samples);
    this.pendingSamples += samples.length;

    while (this.pendingSamples > this.maxBacklogSamples && this.pending.length > 1) {
      const dropped = this.pending.shift()!;
      this.pendingSamples -= dropped.length;
    }

    if (!this.inFlight) {
      void this.drain();
    }
  }

  private drain(): Promise<void> {
    if (this.drainPromise) return this.drainPromise;
    if (this.disposed || this.pending.length === 0) return Promise.resolve();
    this.inFlight = true;
    const run = (async () => {
      try {
        while (!this.disposed && this.pending.length > 0) {
          let takeCount = 0;
          let takeSamples = 0;
          while (takeCount < this.pending.length) {
            const partLen = this.pending[takeCount]!.length;
            if (takeCount > 0 && takeSamples + partLen > this.maxBatchSamples) break;
            takeSamples += partLen;
            takeCount += 1;
          }

          let batch: Float32Array;
          if (takeCount === 1) {
            batch = this.pending.shift()!;
          } else {
            const parts = this.pending.splice(0, takeCount);
            batch = new Float32Array(takeSamples);
            let offset = 0;
            for (const part of parts) {
              batch.set(part, offset);
              offset += part.length;
            }
          }
          this.pendingSamples = Math.max(0, this.pendingSamples - batch.length);

          await this.deliver(batch, this.sampleRate);

          // Yield to the event loop between catch-up bursts so UI touches & scrolling stay responsive.
          if (!this.disposed && this.pending.length > 0) {
            await new Promise<void>((resolve) => setTimeout(resolve, 0));
          }
        }
      } catch (err) {
        if (!this.disposed) {
          this.onError?.(err);
        }
      } finally {
        this.inFlight = false;
        this.drainPromise = null;
        if (!this.disposed && this.pending.length > 0) {
          void this.drain();
        }
      }
    })();
    this.drainPromise = run;
    return run;
  }

  async flushAndDispose(): Promise<void> {
    while (!this.disposed && (this.inFlight || this.pending.length > 0)) {
      if (this.drainPromise) {
        await this.drainPromise;
      } else if (this.pending.length > 0) {
        await this.drain();
      } else {
        break;
      }
    }
    this.dispose();
  }

  dispose(): void {
    this.disposed = true;
    this.pending = [];
    this.pendingSamples = 0;
  }
}

export const DEFAULT_LIVE_MIN_CONFIDENCE = 0.54;

export const LIVE_CONFIRM_POLICY = {
  confirm: { after: 'next-word' as const },
  minConfidence: DEFAULT_LIVE_MIN_CONFIDENCE,
  countSelfCorrections: false,
  evidenceMs: DEFAULT_EVIDENCE_MS,
  lockSessionSurah: true as const,
  acquireMs: DEFAULT_ACQUIRE_MS,
  pronunciation: false as const,
} satisfies SessionPolicy;

export function resolveLiveSessionPolicy(policy?: SessionPolicy): SessionPolicy {
  return {
    ...LIVE_CONFIRM_POLICY,
    ...policy,
    confirm: policy?.confirm ?? LIVE_CONFIRM_POLICY.confirm,
    evidenceMs: policy?.evidenceMs ?? LIVE_CONFIRM_POLICY.evidenceMs,
    lockSessionSurah: policy?.lockSessionSurah ?? LIVE_CONFIRM_POLICY.lockSessionSurah,
    acquireMs: policy?.acquireMs ?? LIVE_CONFIRM_POLICY.acquireMs,
    pronunciation: policy?.pronunciation ?? false,
  };
}

export const DEFAULT_INTRA_OP_THREADS = 2;

export function computeRtf(inferenceTimeMs: number, audioDurationMs: number): number {
  if (audioDurationMs <= 0 || !Number.isFinite(inferenceTimeMs)) {
    return 0;
  }
  return Math.max(0, inferenceTimeMs / audioDurationMs);
}

export function defaultProvidersForPlatform(): string[] {
  if (Platform.OS === 'ios') {
    return ['cpu'];
  }
  if (Platform.OS === 'android') {
    return ['xnnpack', 'cpu'];
  }
  return ['cpu'];
}

export function defaultProviderCandidatesForPlatform(): string[][] {
  if (Platform.OS === 'ios') {
    return [['cpu'], ['coreml', 'cpu']];
  }
  if (Platform.OS === 'android') {
    return [['xnnpack', 'cpu'], ['cpu']];
  }
  return [['cpu']];
}

export function defaultThreadsForPlatform(): number {
  if (Platform.OS === 'ios' || Platform.OS === 'android') {
    return DEFAULT_INTRA_OP_THREADS;
  }
  return 2;
}

export function referenceAssetForInventory(_inventoryId?: string): AnyReferenceAsset {
  return REF_V6;
}

export interface NativeOrtLoaderDeps {
  loadOrtModule?: () => Promise<OrtModule>;
  reference?: AnyReferenceAsset;
  phrases?: PhraseAsset;
  nowMs?: () => number;
}

async function defaultLoadOrtModule(): Promise<OrtModule> {
  // Dynamic import prevents eager native module access during pure Node unit tests.
  const ort = await import('onnxruntime-react-native');
  return ort as unknown as OrtModule;
}

interface OrtRunTracker {
  snapshot(): { runMs: number; calls: number };
}

class TilawaSessionWrapper implements RecitationSessionHandle {
  private readonly inner: TilawaSession;
  private readonly backend: string;
  private readonly providers: string[];
  private readonly threads: number;
  private readonly nowMs: () => number;
  private readonly ortTracker?: OrtRunTracker;

  private totalAudioMs = 0;
  private totalInferenceMs = 0;
  private lastChunkDurationMs: number | null = null;
  private lastPushAudioMs: number | null = null;
  private lastOrtMs: number | null = null;
  private lastJsMs: number | null = null;
  private lastOrtCalls = 0;
  private lastChunkRtf: number | null = null;
  private chunksProcessed = 0;
  private fallingBehindChunks = 0;
  private pendingChunks = 0;
  private maxQueueDepth = 0;

  constructor(
    inner: TilawaSession,
    backend: string,
    providers: string[],
    threads: number,
    nowMs: () => number,
    ortTracker?: OrtRunTracker
  ) {
    this.inner = inner;
    this.backend = backend;
    this.providers = providers;
    this.threads = threads;
    this.nowMs = nowMs;
    this.ortTracker = ortTracker;
  }

  get id(): string {
    return this.inner.id;
  }

  get mode(): 'free' | 'memorization' {
    return this.inner.mode;
  }

  get state(): SessionState {
    return this.inner.state;
  }

  now(): number {
    return this.inner.now();
  }

  subscribe(listener: (event: EngineEvent) => void): () => void {
    return this.inner.subscribe(listener);
  }

  async pushAudio(samples: Float32Array, sampleRate: number): Promise<PushAudioResult> {
    const audioDurationMs = sampleRate > 0 ? (samples.length / sampleRate) * 1000 : 0;
    this.pendingChunks += 1;
    const queueDepth = this.pendingChunks;
    if (queueDepth > this.maxQueueDepth) {
      this.maxQueueDepth = queueDepth;
    }

    const ortBefore = this.ortTracker?.snapshot();
    const t0 = this.nowMs();
    let events: EngineEvent[];
    try {
      events = await this.inner.pushAudio(samples, sampleRate);
    } finally {
      this.pendingChunks = Math.max(0, this.pendingChunks - 1);
    }
    const inferenceTimeMs = Math.max(0, this.nowMs() - t0);
    const ortAfter = this.ortTracker?.snapshot();
    const rawOrtMs =
      ortBefore && ortAfter ? Math.max(0, ortAfter.runMs - ortBefore.runMs) : 0;
    const ortCalls =
      ortBefore && ortAfter ? Math.max(0, ortAfter.calls - ortBefore.calls) : 0;
    const ortTimeMs = Math.min(inferenceTimeMs, rawOrtMs);
    const jsTimeMs = Math.max(0, inferenceTimeMs - ortTimeMs);

    this.totalAudioMs += audioDurationMs;
    this.totalInferenceMs += inferenceTimeMs;
    this.chunksProcessed += 1;
    this.lastChunkDurationMs = audioDurationMs;
    this.lastPushAudioMs = inferenceTimeMs;
    this.lastOrtMs = ortTimeMs;
    this.lastJsMs = jsTimeMs;
    this.lastOrtCalls = ortCalls;
    const chunkRtf = computeRtf(inferenceTimeMs, audioDurationMs);
    const cumulativeRtf = computeRtf(this.totalInferenceMs, this.totalAudioMs);
    this.lastChunkRtf = chunkRtf;

    if (audioDurationMs > 0) {
      const behind = inferenceTimeMs > audioDurationMs;
      if (behind) {
        this.fallingBehindChunks += 1;
      }
      // Log only at chunk #1 or every 50 chunks in dev; frequent console.warn calls capture stack traces and stall Hermes.
      if (
        typeof __DEV__ !== 'undefined' &&
        __DEV__ &&
        (this.chunksProcessed === 1 || this.chunksProcessed % 50 === 0)
      ) {
        console.info(
          `[Tilawa][Latency] chunk=#${this.chunksProcessed} chunkDurationMs=${audioDurationMs.toFixed(1)} pushAudioMs=${inferenceTimeMs.toFixed(1)} rtf=${chunkRtf.toFixed(2)}x cumRtf=${cumulativeRtf.toFixed(2)}x behind=${this.fallingBehindChunks} queue=${queueDepth}`
        );
      }
    }

    return {
      events,
      audioDurationMs,
      inferenceTimeMs,
      ortTimeMs,
      jsTimeMs,
      ortCalls,
      chunkRtf,
      cumulativeRtf,
    };
  }

  end(): Promise<EngineEvent[]> {
    return this.inner.end();
  }

  dispose(): void {
    this.inner.dispose();
  }

  mistakes(): CheckerEvent[] {
    return this.inner.mistakes();
  }

  getMetrics(): EnginePerformanceMetrics {
    return {
      totalAudioMs: this.totalAudioMs,
      totalInferenceMs: this.totalInferenceMs,
      lastChunkDurationMs: this.lastChunkDurationMs,
      lastPushAudioMs: this.lastPushAudioMs,
      lastOrtMs: this.lastOrtMs,
      lastJsMs: this.lastJsMs,
      lastOrtCalls: this.lastOrtCalls,
      lastChunkRtf: this.lastChunkRtf,
      cumulativeRtf:
        this.totalAudioMs > 0
          ? computeRtf(this.totalInferenceMs, this.totalAudioMs)
          : null,
      chunksProcessed: this.chunksProcessed,
      fallingBehindChunks: this.fallingBehindChunks,
      maxQueueDepth: this.maxQueueDepth,
      threads: this.threads,
      backend: this.backend,
      providers: [...this.providers],
    };
  }
}

const referenceIndexCache = new WeakMap<AnyReferenceAsset, ReferenceIndex>();
let activeReferenceAsset: AnyReferenceAsset = REF_V6;

function getOrLoadReferenceIndex(rawReference: AnyReferenceAsset): ReferenceIndex {
  const existing = referenceIndexCache.get(rawReference);
  if (existing) {
    return existing;
  }
  const loaded = loadReferenceIndex(rawReference);
  referenceIndexCache.set(rawReference, loaded);
  return loaded;
}

/**
 * Pre-parses and caches the 2.3 MB Tilawa v6 reference index in idle time so pressing Recite
 * has zero cold-start JSON indexing hitch.
 */
export function warmReferenceIndex(inventoryId?: string): void {
  getOrLoadReferenceIndex(referenceAssetForInventory(inventoryId));
}

export function getCheckerHighlightWords(
  event: CheckerEvent,
  overrideReference?: AnyReferenceAsset
): readonly WordRef[] {
  const { errorClass, expected, location } = event;
  if (!expected || (errorClass !== 'skipped_passage' && errorClass !== 'omitted_word')) {
    return [location];
  }

  const candidates = overrideReference
    ? [overrideReference]
    : [REF_V6];

  for (const candidateRef of candidates) {
    const { phonemes, words, wordAt } = getOrLoadReferenceIndex(candidateRef);
    const first = words.findIndex((word) =>
      word.surah === location.surah && word.ayah === location.ayah && word.word === location.word
    );
    if (first === -1) continue;

    const start = words[first]!.start;
    if (!phonemes.startsWith(expected, start)) continue;
    const end = start + expected.length;
    const last = wordAt(end - 1);
    if (words[last]?.end === end) {
      return words.slice(first, last + 1);
    }
  }

  return [location];
}

export class OnnxRuntimeNativeAdapter implements RecitationEngineAdapter {
  readonly runtimeKind: EngineRuntimeKind = 'onnxruntime-react-native';

  private readonly loadOrtModule: () => Promise<OrtModule>;
  private readonly overrideReference: AnyReferenceAsset | undefined;
  private readonly rawPhrases: PhraseAsset;
  private readonly nowMs: () => number;

  private engine: Engine | null = null;
  private loadedModel: LoadedModel | null = null;
  private info: TilawaModelInfo | null = null;
  private activeProviders: string[] = [];
  private activeThreads = DEFAULT_INTRA_OP_THREADS;
  private activeSessions = new Set<TilawaSessionWrapper>();
  private ortTracker?: OrtRunTracker;
  private initEpoch = 0;

  constructor(deps?: NativeOrtLoaderDeps) {
    this.loadOrtModule = deps?.loadOrtModule ?? defaultLoadOrtModule;
    this.overrideReference = deps?.reference;
    this.rawPhrases = deps?.phrases ?? (phrasesAsset as PhraseAsset);
    this.nowMs =
      deps?.nowMs ??
      (() =>
        typeof globalThis.performance?.now === 'function'
          ? globalThis.performance.now()
          : Date.now());
  }

  get isReady(): boolean {
    return this.engine !== null;
  }

  get modelInfo(): TilawaModelInfo | null {
    return this.info;
  }

  get capabilities(): CapabilityEvent | null {
    return this.engine?.capabilities ?? null;
  }

  async initialize(config: EngineInitConfig): Promise<TilawaModelInfo> {
    await this.dispose();
    const myEpoch = ++this.initEpoch;

    const ort = await this.loadOrtModule();
    if (this.initEpoch !== myEpoch) {
      throw new Error('Initialization superseded');
    }
    const providerCandidates = config.providers
      ? [config.providers, ['cpu']]
      : defaultProviderCandidatesForPlatform();
    const threads = config.threads ?? defaultThreadsForPlatform();
    const fallbacks: string[] = [];

    let backend: LoadedModel['backend'] | null = null;
    let resolvedProviders = providerCandidates[0] ?? ['cpu'];

    const ortSessionExtras = {
      intraOpNumThreads: threads,
      interOpNumThreads: 1,
      executionMode: 'sequential',
      enableCpuMemArena: true,
      enableMemPattern: true,
    };

    const chosenReference =
      this.overrideReference ?? referenceAssetForInventory(config.descriptor.manifest.inventory);
    activeReferenceAsset = chosenReference;
    const needReferenceBuild = !this.overrideReference && !referenceIndexCache.has(chosenReference);

    let lastError: unknown = null;
    const backendPromise = (async () => {
      for (const candidate of providerCandidates) {
        try {
          const candidateBackend = await ortBackend(ort, config.modelPath, 'onnxruntime-react-native', {
            ...ortSessionExtras,
            executionProviders: candidate,
          } as Record<string, unknown>);
          resolvedProviders = candidate;
          return candidateBackend;
        } catch (err) {
          lastError = err;
          const msg = err instanceof Error ? err.message : String(err);
          fallbacks.push(`${candidate.join('+')}: ${msg}`);
        }
      }
      return null;
    })();

    // Overlap native C++ InferenceSession compilation with building the 8.5 MB ReferenceIndex on JS.
    if (needReferenceBuild) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    const referenceIndex = getOrLoadReferenceIndex(chosenReference);
    backend = await backendPromise;
    if (this.initEpoch !== myEpoch) {
      await backend?.release().catch(() => {});
      throw new Error('Initialization superseded');
    }

    if (!backend) {
      throw lastError instanceof Error ? lastError : new Error('Failed to initialize ONNX Runtime backend');
    }

    let ortRunMs = 0;
    let ortRunCalls = 0;
    const rawBackend = backend;
    const rawVerifierBackend = await ortBackend(ort, config.verifierPath, 'onnxruntime-react-native', {
      ...ortSessionExtras,
      executionProviders: resolvedProviders,
    } as Record<string, unknown>);
    if (this.initEpoch !== myEpoch) {
      await rawVerifierBackend.release().catch(() => {});
      await rawBackend.release().catch(() => {});
      throw new Error('Initialization superseded');
    }

    const wrapBackend = (b: LoadedModel['backend'], onRelease?: () => Promise<void>): LoadedModel['backend'] => ({
      name: b.name,
      run: async (inputs) => {
        const tOrt = this.nowMs();
        try {
          return await b.run(inputs);
        } finally {
          ortRunMs += Math.max(0, this.nowMs() - tOrt);
          ortRunCalls += 1;
        }
      },
      release: onRelease ?? (() => b.release()),
    });

    const instrumentedVerifierBackend = wrapBackend(rawVerifierBackend);
    const instrumentedBackend = wrapBackend(rawBackend, async () => {
      await rawVerifierBackend.release().catch(() => {});
      await rawBackend.release();
    });
    const ortTracker: OrtRunTracker = {
      snapshot: () => ({ runMs: ortRunMs, calls: ortRunCalls }),
    };

    const verifier = createV6Verifier(
      config.verifierDescriptor.manifest,
      instrumentedVerifierBackend
    );
    const loadedModel: LoadedModel = {
      manifest: config.descriptor.manifest,
      backend: instrumentedBackend,
      supported: config.descriptor.supported,
      verifier,
      gate: config.gate ?? MODEL_REGISTRY.gate,
      shift10ms: config.descriptor.manifest.shift10ms,
    };

    const engine = createEngine({
      reference: referenceIndex,
      phrases: this.rawPhrases,
      model: loadedModel,
      recordEvidence: config.recordEvidence ?? false,
      requireVerifier: true,
      info: {
        tier: config.descriptor.tier,
        backend: rawBackend.name,
        modelSha256: config.sha256,
        modelRelease: config.descriptor.version,
      },
    });

    let warmupMs = 0;
    if (config.warmup !== false) {
      const tWarm = this.nowMs();
      const warmupSession = engine.startFreeRecitation(LIVE_CONFIRM_POLICY);
      // Run one full 450ms Zipformer window so XNNPACK/CoreML kernels & ORT arenas pre-allocate before Recite.
      const warmupWindowSamples = Math.max(
        4800,
        Math.round(config.descriptor.manifest.sampleRate * 0.48)
      );
      await warmupSession.pushAudio(
        new Float32Array(warmupWindowSamples),
        config.descriptor.manifest.sampleRate
      );
      warmupSession.dispose();
      warmupMs = Math.max(0, this.nowMs() - tWarm);
    }

    if (this.initEpoch !== myEpoch) {
      await rawBackend.release().catch(() => {});
      throw new Error('Initialization superseded');
    }

    this.loadedModel = loadedModel;
    this.engine = engine;
    this.activeProviders = resolvedProviders;
    this.activeThreads = threads;
    this.ortTracker = ortTracker;
    this.info = {
      id: config.descriptor.id,
      version: config.descriptor.version,
      sha256: config.sha256,
      tier: config.descriptor.tier as ModelTierId,
      backend: `${rawBackend.name} (${resolvedProviders.join(', ')}, t=${threads})`,
      fallbacks,
    };

    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      console.info(
        `[Tilawa][Init] model=${config.descriptor.id}@${config.descriptor.version} inventory=${config.descriptor.manifest.inventory} providers=${resolvedProviders.join('+')} threads=${threads} warmupMs=${warmupMs.toFixed(1)} fallbacks=${fallbacks.length}`
      );
    }

    return this.info;
  }

  private wrapSession(raw: TilawaSession): RecitationSessionHandle {
    const wrapped = new TilawaSessionWrapper(
      raw,
      this.info?.backend ?? 'onnxruntime-react-native',
      this.activeProviders,
      this.activeThreads,
      this.nowMs,
      this.ortTracker
    );
    this.activeSessions.add(wrapped);
    return wrapped;
  }

  startFreeRecitation(policy?: SessionPolicy): RecitationSessionHandle {
    if (!this.engine) {
      throw new Error('RecitationEngineAdapter is not initialized. Call initialize() first.');
    }
    const raw = this.engine.startFreeRecitation(resolveLiveSessionPolicy(policy));
    return this.wrapSession(raw);
  }

  startMemorization(
    passage: MemorizationPassage,
    policy?: SessionPolicy
  ): RecitationSessionHandle {
    if (!this.engine) {
      throw new Error('RecitationEngineAdapter is not initialized. Call initialize() first.');
    }
    const raw = this.engine.startMemorization(passage, resolveLiveSessionPolicy(policy));
    return this.wrapSession(raw);
  }

  async dispose(): Promise<void> {
    this.initEpoch += 1;
    for (const session of this.activeSessions) {
      session.dispose();
    }
    this.activeSessions.clear();
    if (this.loadedModel) {
      await this.loadedModel.backend.release().catch(() => {});
      this.loadedModel = null;
    }
    this.engine = null;
    this.info = null;
    this.activeProviders = [];
    this.activeThreads = DEFAULT_INTRA_OP_THREADS;
    this.ortTracker = undefined;
  }
}
