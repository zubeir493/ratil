import { Directory, DownloadTask, File, Paths } from 'expo-file-system';
import type { DownloadPauseState, DownloadProgress } from 'expo-file-system';
import {
  DEFAULTS,
  ModelIntegrityError,
  withBase,
  type ModelRegistry,
  type ModelTier,
  type TierName,
} from '@tilawa/core';
import modelsV3RegistryJson from './modelsV3Registry.json';

const V3_MODEL_REGISTRY = modelsV3RegistryJson as unknown as ModelRegistry;

export const LEGACY_MODEL_CACHE_DIR_NAMES = [
  'tilawa-v2-lite-c16-l128-int8',
  'tilawa-v2-full-c16-l128-int8',
  'spliced-clean-lite',
  'spliced-clean',
] as const;

export type ModelTierId = TierName;

export interface ModelDescriptor {
  tier: ModelTierId;
  id: string;
  version: string;
  label: string;
  description: string;
  url: string;
  bytes: number;
  sha256: string;
  fileName: string;
  manifest: ModelTier['manifest'];
  supported: ModelTier['supported'];
}

export type ModelVerificationStatus =
  | 'missing'
  | 'partial'
  | 'unverified'
  | 'verified'
  | 'corrupt';

export interface LocalModelState {
  tier: ModelTierId;
  descriptor: ModelDescriptor;
  status: ModelVerificationStatus;
  localUri: string | null;
  localPath: string | null;
  bytesOnDisk: number;
  expectedBytes: number;
  verifiedSha256: string | null;
  canResume: boolean;
}

export interface ModelDownloadProgress {
  tier: ModelTierId;
  bytesWritten: number;
  totalBytes: number;
  fraction: number;
  phase: 'downloading' | 'verifying' | 'paused' | 'ready';
}

export interface EnsuredModelResult {
  tier: ModelTierId;
  descriptor: ModelDescriptor;
  localUri: string;
  localPath: string;
  sha256: string;
  bytes: number;
  fromCache: boolean;
}

export class ModelDownloadPausedError extends Error {
  readonly tier: ModelTierId;
  constructor(tier: ModelTierId) {
    super(`Model download paused for tier "${tier}"`);
    this.name = 'ModelDownloadPausedError';
    this.tier = tier;
  }
}

export interface DownloadTaskHandle {
  downloadAsync(): Promise<{ uri: string; size: number } | null>;
  resumeAsync(): Promise<{ uri: string; size: number } | null>;
  pauseAsync(): Promise<void>;
  cancel(): void;
  savable(): DownloadPauseState;
  release(): void;
}

/**
 * Abstraction over Expo FileSystem so ModelManager can be unit-tested cleanly
 * without native filesystem bindings.
 */
export interface ModelFileSystem {
  getRootDirectoryUri(): string;
  ensureDirectory(uri: string): void;
  exists(uri: string): boolean;
  sizeOf(uri: string): number;
  readText(uri: string): Promise<string>;
  writeText(uri: string, content: string): Promise<void>;
  deleteIfExists(uri: string): void;
  moveOverwrite(fromUri: string, toUri: string): Promise<void>;
  copyFile(fromUri: string, toUri: string): Promise<void>;
  deleteDirectoryIfExists?(uri: string): void;
  sha256File(uri: string): Promise<string>;
  createDownloadTask(
    url: string,
    destinationUri: string,
    options: {
      onProgress?: (progress: DownloadProgress) => void;
      signal?: AbortSignal;
    }
  ): DownloadTaskHandle;
  resumeDownloadTask(
    state: DownloadPauseState,
    options: {
      onProgress?: (progress: DownloadProgress) => void;
      signal?: AbortSignal;
    }
  ): DownloadTaskHandle;
}

function wrapDownloadTask(task: DownloadTask): DownloadTaskHandle {
  return {
    async downloadAsync() {
      const file = await task.downloadAsync();
      return file ? { uri: file.uri, size: file.size } : null;
    },
    async resumeAsync() {
      const file = await task.resumeAsync();
      return file ? { uri: file.uri, size: file.size } : null;
    },
    pauseAsync: () => task.pauseAsync(),
    cancel: () => task.cancel(),
    savable: () => task.savable(),
    release: () => task.release(),
  };
}

export function createExpoModelFileSystem(): ModelFileSystem {
  return {
    getRootDirectoryUri(): string {
      return new Directory(Paths.document, 'tilawa-models').uri;
    },
    ensureDirectory(uri: string): void {
      const dir = new Directory(uri);
      if (!dir.exists) {
        dir.create({ intermediates: true, idempotent: true });
      }
    },
    exists(uri: string): boolean {
      return new File(uri).exists;
    },
    sizeOf(uri: string): number {
      const file = new File(uri);
      return file.exists ? file.size : 0;
    },
    readText(uri: string): Promise<string> {
      return new File(uri).text();
    },
    writeText(uri: string, content: string): Promise<void> {
      const file = new File(uri);
      if (!file.exists) {
        file.create({ intermediates: true, overwrite: true });
      }
      return file.write(content);
    },
    deleteIfExists(uri: string): void {
      const file = new File(uri);
      if (file.exists) {
        file.delete();
      }
    },
    async moveOverwrite(fromUri: string, toUri: string): Promise<void> {
      const dest = new File(toUri);
      if (dest.exists) {
        dest.delete();
      }
      const src = new File(fromUri);
      await src.move(dest);
    },
    async copyFile(fromUri: string, toUri: string): Promise<void> {
      const dest = new File(toUri);
      if (dest.exists) {
        dest.delete();
      }
      const src = new File(fromUri);
      await src.copy(dest);
    },
    deleteDirectoryIfExists(uri: string): void {
      const dir = new Directory(uri);
      if (dir.exists) {
        dir.delete();
      }
    },
    async sha256File(uri: string): Promise<string> {
      const digest = await new File(uri).digest('SHA-256');
      return digest.toLowerCase();
    },
    createDownloadTask(url, destinationUri, options) {
      const task = File.createDownloadTask(url, new File(destinationUri), {
        sessionType: 'foreground',
        onProgress: options.onProgress,
        signal: options.signal,
      });
      return wrapDownloadTask(task);
    },
    resumeDownloadTask(state, options) {
      const task = DownloadTask.fromSavable(state, {
        sessionType: 'foreground',
        onProgress: options.onProgress,
        signal: options.signal,
      });
      return wrapDownloadTask(task);
    },
  };
}

export function stripFileScheme(uri: string): string {
  if (uri.startsWith('file:///')) {
    return uri.slice('file://'.length);
  }
  if (uri.startsWith('file:/')) {
    return uri.slice('file:'.length);
  }
  return uri;
}

function joinUri(baseUri: string, ...segments: string[]): string {
  const trimmedBase = baseUri.replace(/\/+$/, '');
  const cleanSegments = segments.map((s) => s.replace(/^\/+|\/+$/g, ''));
  return [trimmedBase, ...cleanSegments].join('/');
}

interface VerifiedMarker {
  sha256: string;
  bytes: number;
  verifiedAt: string;
}

function formatModelMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildModelDescriptors(assetBase: string = DEFAULTS.assetBase): Record<ModelTierId, ModelDescriptor> {
  const registry = withBase(V3_MODEL_REGISTRY, assetBase);
  const byTier = new Map<ModelTierId, ModelDescriptor>();

  for (const t of registry.tiers) {
    const sizeLabel = formatModelMb(t.bytes);
    const label =
      t.tier === 'lite'
        ? `Lite (${t.id} @ ${sizeLabel})`
        : `Full (${t.id} @ ${sizeLabel})`;
    const description =
      t.tier === 'lite'
        ? 'Default Tilawa v3 lite model for phones/tablets (l256 context, speech-state gating, Tajweed heads).'
        : 'Larger Tilawa v3 full int8 Zipformer model (l256 context, higher recall, heavier compute).';
    byTier.set(t.tier, {
      tier: t.tier,
      id: t.id,
      version: t.version,
      label,
      description,
      url: `${t.base}${t.manifest.file}`,
      bytes: t.bytes,
      sha256: t.sha256.toLowerCase(),
      fileName: t.manifest.file,
      manifest: t.manifest,
      supported: t.supported,
    });
  }

  const lite = byTier.get('lite');
  const full = byTier.get('full');
  if (!lite || !full) {
    throw new Error('Tilawa MODEL_REGISTRY is missing expected lite/full tiers');
  }
  return { lite, full };
}

export function getRecommendedModelTier(): ModelTierId {
  // Per Tilawa v3 benchmarks, lite c16-l256 int8 sustains low real-time latency on phones
  // while bundling multi-head Tajweed & speech_state outputs at ~24.8 MB.
  return 'lite';
}

export class ModelManager {
  private readonly fs: ModelFileSystem;
  private readonly descriptors: Record<ModelTierId, ModelDescriptor>;
  private readonly activeDownloads = new Map<
    ModelTierId,
    { task: DownloadTaskHandle; paused: boolean }
  >();
  private bundledLiteEnsurePromise: Promise<EnsuredModelResult> | null = null;
  private legacyCacheCleaned = false;

  constructor(options?: { fs?: ModelFileSystem; assetBase?: string }) {
    this.fs = options?.fs ?? createExpoModelFileSystem();
    this.descriptors = buildModelDescriptors(options?.assetBase);
  }

  getDescriptor(tier: ModelTierId): ModelDescriptor {
    return this.descriptors[tier];
  }

  listDescriptors(): ModelDescriptor[] {
    return [this.descriptors.lite, this.descriptors.full];
  }

  /** Removes obsolete v1/v2 cached model directories on first v3 load so devices don't hold duplicate ~25 MB files. */
  cleanupLegacyModels(): void {
    if (this.legacyCacheCleaned) {
      return;
    }
    this.legacyCacheCleaned = true;
    const rootUri = this.fs.getRootDirectoryUri();
    for (const legacyId of LEGACY_MODEL_CACHE_DIR_NAMES) {
      const legacyRoot = joinUri(rootUri, legacyId);
      try {
        this.fs.deleteDirectoryIfExists?.(legacyRoot);
      } catch {
        // Non-fatal cleanup error; never block v3 initialization.
      }
      for (const ver of ['1', '1-int8']) {
        const verDir = joinUri(legacyRoot, ver);
        this.fs.deleteIfExists(joinUri(verDir, 'model.onnx'));
        this.fs.deleteIfExists(joinUri(verDir, 'model.onnx.part'));
        this.fs.deleteIfExists(joinUri(verDir, 'model.onnx.resume.json'));
        this.fs.deleteIfExists(joinUri(verDir, 'model.onnx.verified.json'));
      }
    }
  }

  private getPaths(tier: ModelTierId) {
    const d = this.descriptors[tier];
    const dirUri = joinUri(this.fs.getRootDirectoryUri(), d.id, d.version);
    const modelUri = joinUri(dirUri, d.fileName);
    const partUri = joinUri(dirUri, `${d.fileName}.part`);
    const resumeUri = joinUri(dirUri, `${d.fileName}.resume.json`);
    const verifiedUri = joinUri(dirUri, `${d.fileName}.verified.json`);
    return { dirUri, modelUri, partUri, resumeUri, verifiedUri };
  }

  private async readVerifiedMarker(
    verifiedUri: string
  ): Promise<VerifiedMarker | null> {
    if (!this.fs.exists(verifiedUri)) {
      return null;
    }
    try {
      const parsed = JSON.parse(await this.fs.readText(verifiedUri)) as Partial<VerifiedMarker>;
      if (
        typeof parsed.sha256 === 'string' &&
        typeof parsed.bytes === 'number' &&
        typeof parsed.verifiedAt === 'string'
      ) {
        return parsed as VerifiedMarker;
      }
      return null;
    } catch {
      return null;
    }
  }

  private async readResumeState(resumeUri: string): Promise<DownloadPauseState | null> {
    if (!this.fs.exists(resumeUri)) {
      return null;
    }
    try {
      const parsed = JSON.parse(await this.fs.readText(resumeUri)) as Partial<DownloadPauseState>;
      if (typeof parsed.url === 'string' && typeof parsed.fileUri === 'string') {
        return parsed as DownloadPauseState;
      }
      return null;
    } catch {
      return null;
    }
  }

  async getModelState(tier: ModelTierId): Promise<LocalModelState> {
    const descriptor = this.descriptors[tier];
    const { modelUri, partUri, resumeUri, verifiedUri } = this.getPaths(tier);

    if (this.fs.exists(modelUri)) {
      const size = this.fs.sizeOf(modelUri);
      if (size !== descriptor.bytes) {
        return {
          tier,
          descriptor,
          status: 'corrupt',
          localUri: modelUri,
          localPath: stripFileScheme(modelUri),
          bytesOnDisk: size,
          expectedBytes: descriptor.bytes,
          verifiedSha256: null,
          canResume: false,
        };
      }
      const marker = await this.readVerifiedMarker(verifiedUri);
      if (marker && marker.sha256 === descriptor.sha256 && marker.bytes === descriptor.bytes) {
        return {
          tier,
          descriptor,
          status: 'verified',
          localUri: modelUri,
          localPath: stripFileScheme(modelUri),
          bytesOnDisk: size,
          expectedBytes: descriptor.bytes,
          verifiedSha256: marker.sha256,
          canResume: false,
        };
      }
      return {
        tier,
        descriptor,
        status: 'unverified',
        localUri: modelUri,
        localPath: stripFileScheme(modelUri),
        bytesOnDisk: size,
        expectedBytes: descriptor.bytes,
        verifiedSha256: null,
        canResume: false,
      };
    }

    const resumeState = await this.readResumeState(resumeUri);
    const partSize = this.fs.exists(partUri) ? this.fs.sizeOf(partUri) : 0;
    if (resumeState || partSize > 0) {
      return {
        tier,
        descriptor,
        status: 'partial',
        localUri: null,
        localPath: null,
        bytesOnDisk: partSize,
        expectedBytes: descriptor.bytes,
        verifiedSha256: null,
        canResume: Boolean(resumeState),
      };
    }

    return {
      tier,
      descriptor,
      status: 'missing',
      localUri: null,
      localPath: null,
      bytesOnDisk: 0,
      expectedBytes: descriptor.bytes,
      verifiedSha256: null,
      canResume: false,
    };
  }

  async verifyModel(tier: ModelTierId): Promise<{ valid: boolean; sha256: string | null }> {
    const descriptor = this.descriptors[tier];
    const { modelUri, verifiedUri } = this.getPaths(tier);
    if (!this.fs.exists(modelUri)) {
      return { valid: false, sha256: null };
    }
    const size = this.fs.sizeOf(modelUri);
    if (size !== descriptor.bytes) {
      this.fs.deleteIfExists(verifiedUri);
      return { valid: false, sha256: null };
    }
    const sha256 = (await this.fs.sha256File(modelUri)).toLowerCase();
    if (sha256 !== descriptor.sha256) {
      this.fs.deleteIfExists(verifiedUri);
      return { valid: false, sha256 };
    }
    await this.fs.writeText(
      verifiedUri,
      JSON.stringify({
        sha256,
        bytes: descriptor.bytes,
        verifiedAt: new Date().toISOString(),
      } satisfies VerifiedMarker)
    );
    return { valid: true, sha256 };
  }

  async pauseDownload(tier: ModelTierId): Promise<boolean> {
    const entry = this.activeDownloads.get(tier);
    if (!entry) {
      return false;
    }
    entry.paused = true;
    await entry.task.pauseAsync();
    const { resumeUri } = this.getPaths(tier);
    const savable = entry.task.savable();
    await this.fs.writeText(resumeUri, JSON.stringify(savable));
    return true;
  }

  cancelDownload(tier: ModelTierId): boolean {
    const entry = this.activeDownloads.get(tier);
    if (!entry) {
      return false;
    }
    entry.task.cancel();
    return true;
  }

  async deleteModel(tier: ModelTierId): Promise<void> {
    this.cancelDownload(tier);
    const { modelUri, partUri, resumeUri, verifiedUri } = this.getPaths(tier);
    this.fs.deleteIfExists(modelUri);
    this.fs.deleteIfExists(partUri);
    this.fs.deleteIfExists(resumeUri);
    this.fs.deleteIfExists(verifiedUri);
  }

  async ensureBundledLiteModel(options?: {
    onProgress?: (progress: ModelDownloadProgress) => void;
    forceVerify?: boolean;
    resolveBundledAssetUri?: () => Promise<string>;
  }): Promise<EnsuredModelResult> {
    if (this.bundledLiteEnsurePromise) {
      return this.bundledLiteEnsurePromise;
    }
    const run = this.ensureBundledLiteModelInternal(options).finally(() => {
      this.bundledLiteEnsurePromise = null;
    });
    this.bundledLiteEnsurePromise = run;
    return run;
  }

  private async ensureBundledLiteModelInternal(options?: {
    onProgress?: (progress: ModelDownloadProgress) => void;
    forceVerify?: boolean;
    resolveBundledAssetUri?: () => Promise<string>;
  }): Promise<EnsuredModelResult> {
    this.cleanupLegacyModels();
    const tier: ModelTierId = 'lite';
    const descriptor = this.descriptors[tier];
    const { dirUri, modelUri, partUri, resumeUri, verifiedUri } = this.getPaths(tier);
    this.fs.ensureDirectory(dirUri);

    const existingState = await this.getModelState(tier);
    if (existingState.status === 'verified' && !options?.forceVerify) {
      options?.onProgress?.({
        tier,
        bytesWritten: descriptor.bytes,
        totalBytes: descriptor.bytes,
        fraction: 1,
        phase: 'ready',
      });
      return {
        tier,
        descriptor,
        localUri: modelUri,
        localPath: stripFileScheme(modelUri),
        sha256: descriptor.sha256,
        bytes: descriptor.bytes,
        fromCache: true,
      };
    }

    if (
      existingState.status === 'unverified' ||
      (existingState.status === 'verified' && options?.forceVerify)
    ) {
      options?.onProgress?.({
        tier,
        bytesWritten: descriptor.bytes,
        totalBytes: descriptor.bytes,
        fraction: 1,
        phase: 'verifying',
      });
      const check = await this.verifyModel(tier);
      if (check.valid && check.sha256) {
        options?.onProgress?.({
          tier,
          bytesWritten: descriptor.bytes,
          totalBytes: descriptor.bytes,
          fraction: 1,
          phase: 'ready',
        });
        return {
          tier,
          descriptor,
          localUri: modelUri,
          localPath: stripFileScheme(modelUri),
          sha256: check.sha256,
          bytes: descriptor.bytes,
          fromCache: true,
        };
      }
    }

    this.fs.deleteIfExists(modelUri);
    this.fs.deleteIfExists(partUri);
    this.fs.deleteIfExists(resumeUri);
    this.fs.deleteIfExists(verifiedUri);

    options?.onProgress?.({
      tier,
      bytesWritten: 0,
      totalBytes: descriptor.bytes,
      fraction: 0.25,
      phase: 'downloading',
    });

    const resolveUri =
      options?.resolveBundledAssetUri ??
      (await import('./bundledLiteModelAsset')).resolveBundledLiteModelUri;
    const bundledUri = await resolveUri();
    await this.fs.copyFile(bundledUri, partUri);

    options?.onProgress?.({
      tier,
      bytesWritten: descriptor.bytes,
      totalBytes: descriptor.bytes,
      fraction: 0.85,
      phase: 'verifying',
    });

    const actualBytes = this.fs.sizeOf(partUri);
    if (actualBytes !== descriptor.bytes) {
      this.fs.deleteIfExists(partUri);
      throw new ModelIntegrityError(
        `Bundled size mismatch for ${descriptor.id}@${descriptor.version}: got ${actualBytes} bytes, expected ${descriptor.bytes} bytes`
      );
    }

    const actualSha256 = (await this.fs.sha256File(partUri)).toLowerCase();
    if (actualSha256 !== descriptor.sha256) {
      this.fs.deleteIfExists(partUri);
      throw new ModelIntegrityError(
        `Bundled SHA-256 mismatch for ${descriptor.id}@${descriptor.version}: got ${actualSha256}, expected ${descriptor.sha256}`
      );
    }

    await this.fs.moveOverwrite(partUri, modelUri);
    await this.fs.writeText(
      verifiedUri,
      JSON.stringify({
        sha256: actualSha256,
        bytes: descriptor.bytes,
        verifiedAt: new Date().toISOString(),
      } satisfies VerifiedMarker)
    );

    options?.onProgress?.({
      tier,
      bytesWritten: descriptor.bytes,
      totalBytes: descriptor.bytes,
      fraction: 1,
      phase: 'ready',
    });

    return {
      tier,
      descriptor,
      localUri: modelUri,
      localPath: stripFileScheme(modelUri),
      sha256: actualSha256,
      bytes: descriptor.bytes,
      fromCache: false,
    };
  }

  async ensureModel(
    tier: ModelTierId,
    options?: {
      onProgress?: (progress: ModelDownloadProgress) => void;
      signal?: AbortSignal;
      forceVerify?: boolean;
    }
  ): Promise<EnsuredModelResult> {
    if (this.activeDownloads.has(tier)) {
      throw new Error(`A download for model tier "${tier}" is already in progress.`);
    }
    this.cleanupLegacyModels();

    const descriptor = this.descriptors[tier];
    const { dirUri, modelUri, partUri, resumeUri, verifiedUri } = this.getPaths(tier);
    this.fs.ensureDirectory(dirUri);

    const existingState = await this.getModelState(tier);
    if (existingState.status === 'verified' && !options?.forceVerify) {
      options?.onProgress?.({
        tier,
        bytesWritten: descriptor.bytes,
        totalBytes: descriptor.bytes,
        fraction: 1,
        phase: 'ready',
      });
      return {
        tier,
        descriptor,
        localUri: modelUri,
        localPath: stripFileScheme(modelUri),
        sha256: descriptor.sha256,
        bytes: descriptor.bytes,
        fromCache: true,
      };
    }

    if (existingState.status === 'unverified' || (existingState.status === 'verified' && options?.forceVerify)) {
      options?.onProgress?.({
        tier,
        bytesWritten: descriptor.bytes,
        totalBytes: descriptor.bytes,
        fraction: 1,
        phase: 'verifying',
      });
      const check = await this.verifyModel(tier);
      if (check.valid && check.sha256) {
        options?.onProgress?.({
          tier,
          bytesWritten: descriptor.bytes,
          totalBytes: descriptor.bytes,
          fraction: 1,
          phase: 'ready',
        });
        return {
          tier,
          descriptor,
          localUri: modelUri,
          localPath: stripFileScheme(modelUri),
          sha256: check.sha256,
          bytes: descriptor.bytes,
          fromCache: true,
        };
      }
      // Cached file was corrupted — remove and re-download cleanly.
      this.fs.deleteIfExists(modelUri);
      this.fs.deleteIfExists(verifiedUri);
    } else if (existingState.status === 'corrupt') {
      this.fs.deleteIfExists(modelUri);
      this.fs.deleteIfExists(verifiedUri);
    }

    const emitDownloadProgress = (p: DownloadProgress) => {
      const total = p.totalBytes > 0 ? p.totalBytes : descriptor.bytes;
      const fraction = total > 0 ? Math.min(1, p.bytesWritten / total) : 0;
      options?.onProgress?.({
        tier,
        bytesWritten: p.bytesWritten,
        totalBytes: total,
        fraction,
        phase: 'downloading',
      });
    };

    const savedResume = await this.readResumeState(resumeUri);
    const canRestore =
      savedResume !== null &&
      savedResume.url === descriptor.url &&
      savedResume.fileUri === partUri;

    const task = canRestore
      ? this.fs.resumeDownloadTask(savedResume, {
          onProgress: emitDownloadProgress,
          signal: options?.signal,
        })
      : this.fs.createDownloadTask(descriptor.url, partUri, {
          onProgress: emitDownloadProgress,
          signal: options?.signal,
        });

    if (!canRestore) {
      this.fs.deleteIfExists(resumeUri);
      this.fs.deleteIfExists(partUri);
    }

    const activeEntry = { task, paused: false };
    this.activeDownloads.set(tier, activeEntry);

    try {
      const result = canRestore ? await task.resumeAsync() : await task.downloadAsync();
      if (!result) {
        // Task was paused cleanly; persist savable state if not already written.
        const savable = task.savable();
        await this.fs.writeText(resumeUri, JSON.stringify(savable));
        options?.onProgress?.({
          tier,
          bytesWritten: this.fs.sizeOf(partUri),
          totalBytes: descriptor.bytes,
          fraction: Math.min(1, this.fs.sizeOf(partUri) / descriptor.bytes),
          phase: 'paused',
        });
        throw new ModelDownloadPausedError(tier);
      }

      options?.onProgress?.({
        tier,
        bytesWritten: descriptor.bytes,
        totalBytes: descriptor.bytes,
        fraction: 1,
        phase: 'verifying',
      });

      const actualBytes = this.fs.sizeOf(partUri);
      if (actualBytes !== descriptor.bytes) {
        this.fs.deleteIfExists(partUri);
        this.fs.deleteIfExists(resumeUri);
        throw new ModelIntegrityError(
          `Downloaded size mismatch for ${descriptor.id}@${descriptor.version}: got ${actualBytes} bytes, expected ${descriptor.bytes} bytes`
        );
      }

      const actualSha256 = (await this.fs.sha256File(partUri)).toLowerCase();
      if (actualSha256 !== descriptor.sha256) {
        this.fs.deleteIfExists(partUri);
        this.fs.deleteIfExists(resumeUri);
        throw new ModelIntegrityError(
          `SHA-256 mismatch for ${descriptor.id}@${descriptor.version}: got ${actualSha256}, expected ${descriptor.sha256}`
        );
      }

      await this.fs.moveOverwrite(partUri, modelUri);
      this.fs.deleteIfExists(resumeUri);
      await this.fs.writeText(
        verifiedUri,
        JSON.stringify({
          sha256: actualSha256,
          bytes: descriptor.bytes,
          verifiedAt: new Date().toISOString(),
        } satisfies VerifiedMarker)
      );

      options?.onProgress?.({
        tier,
        bytesWritten: descriptor.bytes,
        totalBytes: descriptor.bytes,
        fraction: 1,
        phase: 'ready',
      });

      return {
        tier,
        descriptor,
        localUri: modelUri,
        localPath: stripFileScheme(modelUri),
        sha256: actualSha256,
        bytes: descriptor.bytes,
        fromCache: false,
      };
    } catch (error) {
      if (activeEntry.paused) {
        throw error instanceof ModelDownloadPausedError
          ? error
          : new ModelDownloadPausedError(tier);
      }
      // On cancellation or network error, clean partial state only if it wasn't intentionally paused.
      if (error instanceof ModelDownloadPausedError) {
        throw error;
      }
      throw error;
    } finally {
      this.activeDownloads.delete(tier);
      task.release();
    }
  }
}
