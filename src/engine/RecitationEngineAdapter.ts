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
  type ReferenceIndex,
  type SessionPolicy,
  type SessionState,
  type TilawaModelInfo,
  type TilawaSession,
  type WordRef,
} from '@tilawa/core';
import phrasesAsset from '@tilawa/core/assets/phrases-v1.json';
import referenceAsset from '@tilawa/core/assets/ref-v2.json';
import type { ModelDescriptor, ModelTierId } from './ModelManager';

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
  /** Pre-warms Tilawa tracker/checker caches during initialize so mic start is fast. Default true. */
  warmup?: boolean;
}

export interface EnginePerformanceMetrics {
  totalAudioMs: number;
  totalInferenceMs: number;
  lastChunkRtf: number | null;
  cumulativeRtf: number | null;
  chunksProcessed: number;
  backend: string;
  providers: string[];
}

export interface PushAudioResult {
  events: EngineEvent[];
  audioDurationMs: number;
  inferenceTimeMs: number;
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

export const LIVE_CONFIRM_POLICY: SessionPolicy = {
  confirm: { after: 'next-word' },
  minConfidence: 0.6,
  countSelfCorrections: false,
};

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

export interface NativeOrtLoaderDeps {
  loadOrtModule?: () => Promise<OrtModule>;
  reference?: ReferenceAsset;
  phrases?: PhraseAsset;
  nowMs?: () => number;
}

async function defaultLoadOrtModule(): Promise<OrtModule> {
  // Dynamic import prevents eager native module access during pure Node unit tests.
  const ort = await import('onnxruntime-react-native');
  return ort as unknown as OrtModule;
}

class TilawaSessionWrapper implements RecitationSessionHandle {
  private readonly inner: TilawaSession;
  private readonly backend: string;
  private readonly providers: string[];
  private readonly nowMs: () => number;

  private totalAudioMs = 0;
  private totalInferenceMs = 0;
  private lastChunkRtf: number | null = null;
  private chunksProcessed = 0;

  constructor(
    inner: TilawaSession,
    backend: string,
    providers: string[],
    nowMs: () => number
  ) {
    this.inner = inner;
    this.backend = backend;
    this.providers = providers;
    this.nowMs = nowMs;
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
    const t0 = this.nowMs();
    const events = await this.inner.pushAudio(samples, sampleRate);
    const inferenceTimeMs = Math.max(0, this.nowMs() - t0);

    this.totalAudioMs += audioDurationMs;
    this.totalInferenceMs += inferenceTimeMs;
    this.chunksProcessed += 1;
    const chunkRtf = computeRtf(inferenceTimeMs, audioDurationMs);
    const cumulativeRtf = computeRtf(this.totalInferenceMs, this.totalAudioMs);
    this.lastChunkRtf = chunkRtf;

    return {
      events,
      audioDurationMs,
      inferenceTimeMs,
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
      lastChunkRtf: this.lastChunkRtf,
      cumulativeRtf:
        this.totalAudioMs > 0
          ? computeRtf(this.totalInferenceMs, this.totalAudioMs)
          : null,
      chunksProcessed: this.chunksProcessed,
      backend: this.backend,
      providers: [...this.providers],
    };
  }
}

const referenceIndexCache = new WeakMap<ReferenceAsset, ReferenceIndex>();

function getOrLoadReferenceIndex(rawReference: ReferenceAsset): ReferenceIndex {
  const existing = referenceIndexCache.get(rawReference);
  if (existing) {
    return existing;
  }
  const loaded = loadReferenceIndex(rawReference);
  referenceIndexCache.set(rawReference, loaded);
  return loaded;
}

export function getCheckerHighlightWords(event: CheckerEvent): readonly WordRef[] {
  const { errorClass, expected, location } = event;
  if (!expected || (errorClass !== 'skipped_passage' && errorClass !== 'omitted_word')) {
    return [location];
  }

  // Tilawa includes the omitted phonemes, but its event exposes only the first word coordinate.
  const { phonemes, words, wordAt } = getOrLoadReferenceIndex(referenceAsset as ReferenceAsset);
  const first = words.findIndex((word) =>
    word.surah === location.surah && word.ayah === location.ayah && word.word === location.word
  );
  if (first === -1) return [location];

  const start = words[first]!.start;
  if (!phonemes.startsWith(expected, start)) return [location];
  const end = start + expected.length;
  const last = wordAt(end - 1);
  return words[last]?.end === end ? words.slice(first, last + 1) : [location];
}

export class OnnxRuntimeNativeAdapter implements RecitationEngineAdapter {
  readonly runtimeKind: EngineRuntimeKind = 'onnxruntime-react-native';

  private readonly loadOrtModule: () => Promise<OrtModule>;
  private readonly rawReference: ReferenceAsset;
  private readonly rawPhrases: PhraseAsset;
  private readonly nowMs: () => number;

  private engine: Engine | null = null;
  private loadedModel: LoadedModel | null = null;
  private info: TilawaModelInfo | null = null;
  private activeProviders: string[] = [];
  private activeSessions = new Set<TilawaSessionWrapper>();

  constructor(deps?: NativeOrtLoaderDeps) {
    this.loadOrtModule = deps?.loadOrtModule ?? defaultLoadOrtModule;
    this.rawReference = deps?.reference ?? (referenceAsset as ReferenceAsset);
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
    const requestedProviders = config.providers ?? defaultProvidersForPlatform();
    const threads = config.threads ?? 2;
    const fallbacks: string[] = [];

    let backend: LoadedModel['backend'] | null = null;
    let resolvedProviders = requestedProviders;

    try {
      backend = await ortBackend(ort, config.modelPath, 'onnxruntime-react-native', {
        executionProviders: requestedProviders,
        intraOpNumThreads: threads,
      });
    } catch (primaryErr) {
      const msg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
      fallbacks.push(`${requestedProviders.join('+')}: ${msg}`);
      resolvedProviders = ['cpu'];
      backend = await ortBackend(ort, config.modelPath, 'onnxruntime-react-native', {
        executionProviders: ['cpu'],
        intraOpNumThreads: threads,
      });
    }

    const loadedModel: LoadedModel = {
      manifest: config.descriptor.manifest,
      backend,
      supported: config.descriptor.supported,
    };

    const referenceIndex = getOrLoadReferenceIndex(this.rawReference);
    const engine = createEngine({
      reference: referenceIndex,
      phrases: this.rawPhrases,
      model: loadedModel,
      recordEvidence: config.recordEvidence ?? false,
      info: {
        tier: config.descriptor.tier,
        backend: backend.name,
        modelSha256: config.sha256,
        modelRelease: config.descriptor.version,
      },
    });

    if (config.warmup !== false) {
      const warmupSession = engine.startFreeRecitation();
      warmupSession.dispose();
    }

    this.loadedModel = loadedModel;
    this.engine = engine;
    this.activeProviders = resolvedProviders;
    this.info = {
      id: config.descriptor.id,
      version: config.descriptor.version,
      sha256: config.sha256,
      tier: config.descriptor.tier as ModelTierId,
      backend: `${backend.name} (${resolvedProviders.join(', ')})`,
      fallbacks,
    };

    return this.info;
  }

  startFreeRecitation(policy?: SessionPolicy): RecitationSessionHandle {
    if (!this.engine) {
      throw new Error('RecitationEngineAdapter is not initialized. Call initialize() first.');
    }
    const raw = this.engine.startFreeRecitation(policy);
    const wrapped = new TilawaSessionWrapper(
      raw,
      this.info?.backend ?? 'onnxruntime-react-native',
      this.activeProviders,
      this.nowMs
    );
    this.activeSessions.add(wrapped);
    return wrapped;
  }

  startMemorization(
    passage: MemorizationPassage,
    policy?: SessionPolicy
  ): RecitationSessionHandle {
    if (!this.engine) {
      throw new Error('RecitationEngineAdapter is not initialized. Call initialize() first.');
    }
    const resolvedPolicy: SessionPolicy = {
      ...LIVE_CONFIRM_POLICY,
      ...policy,
      confirm: policy?.confirm ?? LIVE_CONFIRM_POLICY.confirm,
    };
    const raw = this.engine.startMemorization(passage, resolvedPolicy);
    const wrapped = new TilawaSessionWrapper(
      raw,
      this.info?.backend ?? 'onnxruntime-react-native',
      this.activeProviders,
      this.nowMs
    );
    this.activeSessions.add(wrapped);
    return wrapped;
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
  }
}
