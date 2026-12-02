import { Platform } from 'react-native';
import {
  createEngine,
  loadReferenceIndex,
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
  type ReferenceAssetV3,
  type ReferenceIndex,
  type SessionPolicy,
  type SessionState,
  type TilawaModelInfo,
  type TilawaSession,
  type WordRef,
} from '@tilawa/core';
import phrasesAsset from '@tilawa/core/assets/phrases-v1.json';
import referenceV2Asset from '@tilawa/core/assets/ref-v2.json';
import referenceV3Asset from '@tilawa/core/assets/ref-v3.json';
import type { ModelDescriptor, ModelTierId } from './ModelManager';

export type AnyReferenceAsset = ReferenceAsset | ReferenceAssetV3;
const REF_V2: AnyReferenceAsset = referenceV2Asset as ReferenceAsset;
const REF_V3: AnyReferenceAsset = referenceV3Asset as ReferenceAssetV3;

export type EngineRuntimeKind =
  | 'onnxruntime-react-native'
  | 'webview-ort'
  | 'custom-jsi';

export interface EngineInitConfig {
  modelPath: string;
  descriptor: ModelDescriptor;
  sha256: string;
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
export const DEFAULT_ACQUIRE_MS = 320;

export const LIVE_CONFIRM_POLICY: SessionPolicy = {
  confirm: { after: 'next-word' },
  minConfidence: 0.6,
  countSelfCorrections: false,
  evidenceMs: DEFAULT_EVIDENCE_MS,
  lockSessionSurah: true,
  acquireMs: DEFAULT_ACQUIRE_MS,
};

export function resolveLiveSessionPolicy(policy?: SessionPolicy): SessionPolicy {
  return {
    ...LIVE_CONFIRM_POLICY,
    ...policy,
    confirm: policy?.confirm ?? LIVE_CONFIRM_POLICY.confirm,
    evidenceMs: policy?.evidenceMs ?? LIVE_CONFIRM_POLICY.evidenceMs,
    lockSessionSurah: policy?.lockSessionSurah ?? LIVE_CONFIRM_POLICY.lockSessionSurah,
    acquireMs: policy?.acquireMs ?? LIVE_CONFIRM_POLICY.acquireMs,
  };
}

export const DEFAULT_INTRA_OP_THREADS = 4;

export function computeRtf(inferenceTimeMs: number, audioDurationMs: number): number {
  if (audioDurationMs <= 0 || !Number.isFinite(inferenceTimeMs)) {
    return 0;
  }
  return Math.max(0, inferenceTimeMs / audioDurationMs);
}

export function defaultProvidersForPlatform(): string[] {
  if (Platform.OS === 'ios') {
    return ['coreml', 'cpu'];
  }
  if (Platform.OS === 'android') {
    return ['xnnpack', 'cpu'];
  }
  return ['cpu'];
}

export function defaultProviderCandidatesForPlatform(): string[][] {
  if (Platform.OS === 'ios') {
    return [['coreml', 'cpu'], ['cpu']];
  }
  if (Platform.OS === 'android') {
    return [['xnnpack', 'cpu'], ['nnapi', 'cpu'], ['cpu']];
  }
  return [['cpu']];
}

export function defaultThreadsForPlatform(): number {
  if (Platform.OS === 'ios' || Platform.OS === 'android') {
    return DEFAULT_INTRA_OP_THREADS;
  }
  return 2;
}

export function referenceAssetForInventory(inventoryId?: string): AnyReferenceAsset {
  if (inventoryId === 'muaalem-v3_2-phonemes') {
    return REF_V2;
  }
  return REF_V3;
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
      const breakdown = `ortMs=${ortTimeMs.toFixed(1)} calls=${ortCalls} jsMs=${jsTimeMs.toFixed(1)}`;
      if (behind) {
        this.fallingBehindChunks += 1;
        console.warn(
          `[Tilawa][Latency] BEHIND REAL-TIME chunk=#${this.chunksProcessed} chunkDurationMs=${audioDurationMs.toFixed(1)} pushAudioMs=${inferenceTimeMs.toFixed(1)} (${breakdown}) rtf=${chunkRtf.toFixed(2)}x queue=${queueDepth} ep=${this.providers.join('+')} threads=${this.threads}`
        );
      } else {
        console.info(
          `[Tilawa][Latency] chunk=#${this.chunksProcessed} chunkDurationMs=${audioDurationMs.toFixed(1)} pushAudioMs=${inferenceTimeMs.toFixed(1)} (${breakdown}) rtf=${chunkRtf.toFixed(2)}x queue=${queueDepth}`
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
let activeReferenceAsset: AnyReferenceAsset = REF_V3;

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
 * Pre-parses and caches the 8.5 MB Tilawa v3 reference index in idle time so pressing Recite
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
    : activeReferenceAsset === REF_V2
      ? [REF_V2, REF_V3]
      : [REF_V3, REF_V2];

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

    const ort = await this.loadOrtModule();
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

    let lastError: unknown = null;
    for (const candidate of providerCandidates) {
      try {
        backend = await ortBackend(ort, config.modelPath, 'onnxruntime-react-native', {
          ...ortSessionExtras,
          executionProviders: candidate,
        } as Record<string, unknown>);
        resolvedProviders = candidate;
        break;
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        fallbacks.push(`${candidate.join('+')}: ${msg}`);
      }
    }

    if (!backend) {
      throw lastError instanceof Error ? lastError : new Error('Failed to initialize ONNX Runtime backend');
    }

    let ortRunMs = 0;
    let ortRunCalls = 0;
    const rawBackend = backend;
    const instrumentedBackend: LoadedModel['backend'] = {
      name: rawBackend.name,
      run: async (inputs) => {
        const tOrt = this.nowMs();
        try {
          return await rawBackend.run(inputs);
        } finally {
          ortRunMs += Math.max(0, this.nowMs() - tOrt);
          ortRunCalls += 1;
        }
      },
      release: () => rawBackend.release(),
    };
    const ortTracker: OrtRunTracker = {
      snapshot: () => ({ runMs: ortRunMs, calls: ortRunCalls }),
    };

    const loadedModel: LoadedModel = {
      manifest: config.descriptor.manifest,
      backend: instrumentedBackend,
      supported: config.descriptor.supported,
    };

    const chosenReference =
      this.overrideReference ?? referenceAssetForInventory(config.descriptor.manifest.inventory);
    activeReferenceAsset = chosenReference;
    const referenceIndex = getOrLoadReferenceIndex(chosenReference);

    const engine = createEngine({
      reference: referenceIndex,
      phrases: this.rawPhrases,
      model: loadedModel,
      recordEvidence: config.recordEvidence ?? false,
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

    console.info(
      `[Tilawa][Init] model=${config.descriptor.id}@${config.descriptor.version} inventory=${config.descriptor.manifest.inventory} providers=${resolvedProviders.join('+')} threads=${threads} warmupMs=${warmupMs.toFixed(1)} fallbacks=${fallbacks.length}`
    );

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
