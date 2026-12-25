import { Directory, DownloadTask, File, Paths } from 'expo-file-system';
import type { DownloadPauseState, DownloadProgress } from 'expo-file-system';
import {
  DEFAULTS,
  MODEL_REGISTRY,
  ModelIntegrityError,
  withBase,
  type ModelRegistry,
  type ModelTier,
  type TierName,
  type V6GateConfig,
  type V6VerifierSpec,
} from '@tilawa/core';

export const LEGACY_MODEL_CACHE_DIR_NAMES = [
  'tilawa-v2-lite-c16-l128-int8',
  'tilawa-v2-full-c16-l128-int8',
  'tilawa-v3-lite-c16-l256-int8',
  'tilawa-v3-full-c16-l256-int8',
  'tilawa-v5-word-microscope-int8',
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

export interface VerifierDescriptor {
  id: string;
  version: string;
  label: string;
  url: string;
  bytes: number;
  sha256: string;
  fileName: string;
  manifest: V6VerifierSpec['manifest'];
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
  verifierDescriptor: VerifierDescriptor;
  verifierLocalUri: string;
  verifierLocalPath: string;
  verifierSha256: string;
  verifierBytes: number;
  verifierFromCache: boolean;
  gate: V6GateConfig;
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

interface BinaryAssetSpec {
  id: string;
  version: string;
  fileName: string;
  url: string;
  bytes: number;
  sha256: string;
}

interface AssetPaths {
  dirUri: string;
  modelUri: string;
  partUri: string;
  resumeUri: string;
  verifiedUri: string;
}

function formatModelMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildModelDescriptors(
  assetBase: string = DEFAULTS.assetBase
): Record<ModelTierId, ModelDescriptor> {
  const registry = withBase(MODEL_REGISTRY, assetBase);
  const byTier = new Map<ModelTierId, ModelDescriptor>();

  for (const t of registry.tiers) {
    const sizeLabel = formatModelMb(t.bytes);
    byTier.set(t.tier, {
      tier: t.tier,
      id: t.id,
      version: t.version,
      label: `Lite (${t.id} @ ${sizeLabel})`,
      description:
        'Tilawa v6 Lite 4-head streaming Zipformer (tilawa-hafs-v6-45, paired with local acoustic verifier).',
      url: `${t.base}${t.manifest.file}`,
      bytes: t.bytes,
      sha256: t.sha256.toLowerCase(),
      fileName: t.manifest.file,
      manifest: t.manifest,
      supported: t.supported,
    });
  }

  const lite = byTier.get('lite');
  if (!lite) {
    throw new Error('Tilawa MODEL_REGISTRY is missing expected lite tier');
  }
  return { lite };
}

export function buildVerifierDescriptor(
  assetBase: string = DEFAULTS.assetBase
): VerifierDescriptor {
  const registry = withBase(MODEL_REGISTRY, assetBase);
  const v = registry.verifier;
  if (!v) {
    throw new Error('Tilawa MODEL_REGISTRY is missing expected v6 verifier');
  }
  return {
    id: v.id,
    version: v.version,
    label: `Verifier (${v.id} @ ${formatModelMb(v.bytes)})`,
    url: `${v.base}${v.file}`,
    bytes: v.bytes,
    sha256: v.sha256.toLowerCase(),
    fileName: v.file,
    manifest: v.manifest,
  };
}

export function getRecommendedModelTier(): ModelTierId {
  return 'lite';
}

export class ModelManager {
  private readonly fs: ModelFileSystem;
  private readonly registry: ModelRegistry;
  private readonly descriptors: Record<ModelTierId, ModelDescriptor>;
  private readonly verifierDescriptor: VerifierDescriptor;
  private readonly activeDownloads = new Map<
    ModelTierId,
    { task: DownloadTaskHandle; paused: boolean }
  >();
  private bundledLiteEnsurePromise: Promise<EnsuredModelResult> | null = null;
  private legacyCacheCleaned = false;

  constructor(options?: { fs?: ModelFileSystem; assetBase?: string }) {
    this.fs = options?.fs ?? createExpoModelFileSystem();
    this.registry = withBase(MODEL_REGISTRY, options?.assetBase ?? DEFAULTS.assetBase);
    this.descriptors = buildModelDescriptors(options?.assetBase);
    this.verifierDescriptor = buildVerifierDescriptor(options?.assetBase);
  }

  getDescriptor(tier: ModelTierId): ModelDescriptor {
    return this.descriptors[tier];
  }

  getVerifierDescriptor(): VerifierDescriptor {
    return this.verifierDescriptor;
  }

  getGateConfig(): V6GateConfig {
    return this.registry.gate;
  }

  listDescriptors(): ModelDescriptor[] {
    return [this.descriptors.lite];
  }

  /** Removes obsolete v1/v2/v3/v5 cached model directories on first v6 load so devices don't hold duplicate files. */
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
        // Non-fatal cleanup error; never block v6 initialization.
      }
      for (const ver of ['1', '1-int8', '2']) {
        const verDir = joinUri(legacyRoot, ver);
        this.fs.deleteIfExists(joinUri(verDir, 'model.onnx'));
        this.fs.deleteIfExists(joinUri(verDir, 'model.onnx.part'));
        this.fs.deleteIfExists(joinUri(verDir, 'model.onnx.resume.json'));
        this.fs.deleteIfExists(joinUri(verDir, 'model.onnx.verified.json'));
      }
    }
  }

  private getAssetPaths(spec: Pick<BinaryAssetSpec, 'id' | 'version' | 'fileName'>): AssetPaths {
    const dirUri = joinUri(this.fs.getRootDirectoryUri(), spec.id, spec.version);
    const modelUri = joinUri(dirUri, spec.fileName);
    const partUri = joinUri(dirUri, `${spec.fileName}.part`);
    const resumeUri = joinUri(dirUri, `${spec.fileName}.resume.json`);
    const verifiedUri = joinUri(dirUri, `${spec.fileName}.verified.json`);
    return { dirUri, modelUri, partUri, resumeUri, verifiedUri };
  }

  private getPaths(tier: ModelTierId): AssetPaths {
    return this.getAssetPaths(this.descriptors[tier]);
  }

  private async readVerifiedMarker(verifiedUri: string): Promise<VerifiedMarker | null> {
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

  private async inspectAssetState(spec: BinaryAssetSpec): Promise<{
    status: ModelVerificationStatus;
    paths: AssetPaths;
    bytesOnDisk: number;
    verifiedSha256: string | null;
    canResume: boolean;
  }> {
    const paths = this.getAssetPaths(spec);
    const { modelUri, partUri, resumeUri, verifiedUri } = paths;

    if (this.fs.exists(modelUri)) {
      const size = this.fs.sizeOf(modelUri);
      if (size !== spec.bytes) {
        return {
          status: 'corrupt',
          paths,
          bytesOnDisk: size,
          verifiedSha256: null,
          canResume: false,
        };
      }
      const marker = await this.readVerifiedMarker(verifiedUri);
      if (marker && marker.sha256 === spec.sha256 && marker.bytes === spec.bytes) {
        return {
          status: 'verified',
          paths,
          bytesOnDisk: size,
          verifiedSha256: marker.sha256,
          canResume: false,
        };
      }
      return {
        status: 'unverified',
        paths,
        bytesOnDisk: size,
        verifiedSha256: null,
        canResume: false,
      };
    }

    const resumeState = await this.readResumeState(resumeUri);
    const partSize = this.fs.exists(partUri) ? this.fs.sizeOf(partUri) : 0;
    if (resumeState || partSize > 0) {
      return {
        status: 'partial',
        paths,
        bytesOnDisk: partSize,
        verifiedSha256: null,
        canResume: Boolean(resumeState),
      };
    }

    return {
      status: 'missing',
      paths,
      bytesOnDisk: 0,
      verifiedSha256: null,
      canResume: false,
    };
  }

  private async verifyBinaryAsset(
    spec: BinaryAssetSpec
  ): Promise<{ valid: boolean; sha256: string | null }> {
    const { modelUri, verifiedUri } = this.getAssetPaths(spec);
    if (!this.fs.exists(modelUri)) {
      return { valid: false, sha256: null };
    }
    const size = this.fs.sizeOf(modelUri);
    if (size !== spec.bytes) {
      this.fs.deleteIfExists(verifiedUri);
      return { valid: false, sha256: null };
    }
    const sha256 = (await this.fs.sha256File(modelUri)).toLowerCase();
    if (sha256 !== spec.sha256) {
      this.fs.deleteIfExists(verifiedUri);
      return { valid: false, sha256 };
    }
    await this.fs.writeText(
      verifiedUri,
      JSON.stringify({
        sha256,
        bytes: spec.bytes,
        verifiedAt: new Date().toISOString(),
      } satisfies VerifiedMarker)
    );
    return { valid: true, sha256 };
  }

  async getModelState(tier: ModelTierId): Promise<LocalModelState> {
    const descriptor = this.descriptors[tier];
    const inspected = await this.inspectAssetState(descriptor);
    const hasFile =
      inspected.status === 'verified' ||
      inspected.status === 'unverified' ||
      inspected.status === 'corrupt';
    return {
      tier,
      descriptor,
      status: inspected.status,
      localUri: hasFile ? inspected.paths.modelUri : null,
      localPath: hasFile ? stripFileScheme(inspected.paths.modelUri) : null,
      bytesOnDisk: inspected.bytesOnDisk,
      expectedBytes: descriptor.bytes,
      verifiedSha256: inspected.verifiedSha256,
      canResume: inspected.canResume,
    };
  }

  async verifyModel(tier: ModelTierId): Promise<{ valid: boolean; sha256: string | null }> {
    return this.verifyBinaryAsset(this.descriptors[tier]);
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
    for (const spec of [this.descriptors[tier], this.verifierDescriptor]) {
      const { modelUri, partUri, resumeUri, verifiedUri } = this.getAssetPaths(spec);
      this.fs.deleteIfExists(modelUri);
      this.fs.deleteIfExists(partUri);
      this.fs.deleteIfExists(resumeUri);
      this.fs.deleteIfExists(verifiedUri);
    }
  }

  private async ensureBundledBinaryAsset(
    spec: BinaryAssetSpec,
    resolveUri: () => Promise<string>,
    options?: {
      forceVerify?: boolean;
      onStage?: (phase: 'downloading' | 'verifying' | 'ready') => void;
    }
  ): Promise<{ localUri: string; localPath: string; sha256: string; bytes: number; fromCache: boolean }> {
    const inspected = await this.inspectAssetState(spec);
    const { dirUri, modelUri, partUri, resumeUri, verifiedUri } = inspected.paths;
    this.fs.ensureDirectory(dirUri);

    if (inspected.status === 'verified' && !options?.forceVerify) {
      options?.onStage?.('ready');
      return {
        localUri: modelUri,
        localPath: stripFileScheme(modelUri),
        sha256: spec.sha256,
        bytes: spec.bytes,
        fromCache: true,
      };
    }

    if (
      inspected.status === 'unverified' ||
      (inspected.status === 'verified' && options?.forceVerify)
    ) {
      options?.onStage?.('verifying');
      const check = await this.verifyBinaryAsset(spec);
      if (check.valid && check.sha256) {
        options?.onStage?.('ready');
        return {
          localUri: modelUri,
          localPath: stripFileScheme(modelUri),
          sha256: check.sha256,
          bytes: spec.bytes,
          fromCache: true,
        };
      }
    }

    this.fs.deleteIfExists(modelUri);
    this.fs.deleteIfExists(partUri);
    this.fs.deleteIfExists(resumeUri);
    this.fs.deleteIfExists(verifiedUri);

    options?.onStage?.('downloading');
    let bundledUri: string;
    try {
      bundledUri = await resolveUri();
    } catch (bundledErr) {
      // In development builds where Metro fails to serve large .onnx assets over LAN/HTTP,
      // fall back to fetching the verified v6 asset from tilawa.dev before surfacing an error.
      try {
        const downloaded = await this.ensureDownloadedBinaryAsset(spec, {
          forceVerify: options?.forceVerify,
          onBytesProgress: (_written, _total, phase) => {
            if (phase === 'downloading' || phase === 'verifying') {
              options?.onStage?.(phase);
            }
          },
        });
        options?.onStage?.('ready');
        return downloaded;
      } catch {
        throw bundledErr;
      }
    }
    await this.fs.copyFile(bundledUri, partUri);

    options?.onStage?.('verifying');
    const actualBytes = this.fs.sizeOf(partUri);
    if (actualBytes !== spec.bytes) {
      this.fs.deleteIfExists(partUri);
      throw new ModelIntegrityError(
        `Bundled size mismatch for ${spec.id}@${spec.version}: got ${actualBytes} bytes, expected ${spec.bytes} bytes`
      );
    }

    const actualSha256 = (await this.fs.sha256File(partUri)).toLowerCase();
    if (actualSha256 !== spec.sha256) {
      this.fs.deleteIfExists(partUri);
      throw new ModelIntegrityError(
        `Bundled SHA-256 mismatch for ${spec.id}@${spec.version}: got ${actualSha256}, expected ${spec.sha256}`
      );
    }

    await this.fs.moveOverwrite(partUri, modelUri);
    await this.fs.writeText(
      verifiedUri,
      JSON.stringify({
        sha256: actualSha256,
        bytes: spec.bytes,
        verifiedAt: new Date().toISOString(),
      } satisfies VerifiedMarker)
    );
    options?.onStage?.('ready');

    return {
      localUri: modelUri,
      localPath: stripFileScheme(modelUri),
      sha256: actualSha256,
      bytes: spec.bytes,
      fromCache: false,
    };
  }

  async ensureBundledLiteModel(options?: {
    onProgress?: (progress: ModelDownloadProgress) => void;
    forceVerify?: boolean;
    resolveBundledAssetUri?: () => Promise<string>;
    resolveBundledVerifierUri?: () => Promise<string>;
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
    resolveBundledVerifierUri?: () => Promise<string>;
  }): Promise<EnsuredModelResult> {
    this.cleanupLegacyModels();
    const tier: ModelTierId = 'lite';
    const descriptor = this.descriptors[tier];
    const verifierDescriptor = this.verifierDescriptor;
    const combinedTotalBytes = descriptor.bytes + verifierDescriptor.bytes;

    const resolveStreamUri =
      options?.resolveBundledAssetUri ??
      (await import('./bundledLiteModelAsset')).resolveBundledLiteModelUri;
    const resolveVerifierUri =
      options?.resolveBundledVerifierUri ??
      (await import('./bundledLiteModelAsset')).resolveBundledVerifierModelUri;

    const stream = await this.ensureBundledBinaryAsset(descriptor, resolveStreamUri, {
      forceVerify: options?.forceVerify,
      onStage: (phase) => {
        if (phase === 'ready') return;
        options?.onProgress?.({
          tier,
          bytesWritten: phase === 'verifying' ? descriptor.bytes : 0,
          totalBytes: combinedTotalBytes,
          fraction: phase === 'verifying' ? 0.55 : 0.15,
          phase,
        });
      },
    });

    const verifier = await this.ensureBundledBinaryAsset(verifierDescriptor, resolveVerifierUri, {
      forceVerify: options?.forceVerify,
      onStage: (phase) => {
        if (phase === 'ready') return;
        options?.onProgress?.({
          tier,
          bytesWritten:
            phase === 'verifying' ? combinedTotalBytes : descriptor.bytes,
          totalBytes: combinedTotalBytes,
          fraction: phase === 'verifying' ? 0.9 : 0.65,
          phase,
        });
      },
    });

    options?.onProgress?.({
      tier,
      bytesWritten: combinedTotalBytes,
      totalBytes: combinedTotalBytes,
      fraction: 1,
      phase: 'ready',
    });

    return {
      tier,
      descriptor,
      localUri: stream.localUri,
      localPath: stream.localPath,
      sha256: stream.sha256,
      bytes: stream.bytes,
      fromCache: stream.fromCache,
      verifierDescriptor,
      verifierLocalUri: verifier.localUri,
      verifierLocalPath: verifier.localPath,
      verifierSha256: verifier.sha256,
      verifierBytes: verifier.bytes,
      verifierFromCache: verifier.fromCache,
      gate: this.registry.gate,
    };
  }

  private async ensureDownloadedBinaryAsset(
    spec: BinaryAssetSpec,
    options?: {
      tierForTracking?: ModelTierId;
      onBytesProgress?: (bytesWritten: number, totalBytes: number, phase: 'downloading' | 'verifying' | 'paused') => void;
      signal?: AbortSignal;
      forceVerify?: boolean;
    }
  ): Promise<{ localUri: string; localPath: string; sha256: string; bytes: number; fromCache: boolean }> {
    const inspected = await this.inspectAssetState(spec);
    const { dirUri, modelUri, partUri, resumeUri, verifiedUri } = inspected.paths;
    this.fs.ensureDirectory(dirUri);

    if (inspected.status === 'verified' && !options?.forceVerify) {
      return {
        localUri: modelUri,
        localPath: stripFileScheme(modelUri),
        sha256: spec.sha256,
        bytes: spec.bytes,
        fromCache: true,
      };
    }

    if (
      inspected.status === 'unverified' ||
      (inspected.status === 'verified' && options?.forceVerify)
    ) {
      options?.onBytesProgress?.(spec.bytes, spec.bytes, 'verifying');
      const check = await this.verifyBinaryAsset(spec);
      if (check.valid && check.sha256) {
        return {
          localUri: modelUri,
          localPath: stripFileScheme(modelUri),
          sha256: check.sha256,
          bytes: spec.bytes,
          fromCache: true,
        };
      }
      this.fs.deleteIfExists(modelUri);
      this.fs.deleteIfExists(verifiedUri);
    } else if (inspected.status === 'corrupt') {
      this.fs.deleteIfExists(modelUri);
      this.fs.deleteIfExists(verifiedUri);
    }

    const emitDownloadProgress = (p: DownloadProgress) => {
      const total = p.totalBytes > 0 ? p.totalBytes : spec.bytes;
      options?.onBytesProgress?.(p.bytesWritten, total, 'downloading');
    };

    const savedResume = await this.readResumeState(resumeUri);
    const canRestore =
      savedResume !== null &&
      savedResume.url === spec.url &&
      savedResume.fileUri === partUri;

    const task = canRestore
      ? this.fs.resumeDownloadTask(savedResume, {
          onProgress: emitDownloadProgress,
          signal: options?.signal,
        })
      : this.fs.createDownloadTask(spec.url, partUri, {
          onProgress: emitDownloadProgress,
          signal: options?.signal,
        });

    if (!canRestore) {
      this.fs.deleteIfExists(resumeUri);
      this.fs.deleteIfExists(partUri);
    }

    const activeEntry = { task, paused: false };
    if (options?.tierForTracking) {
      this.activeDownloads.set(options.tierForTracking, activeEntry);
    }

    try {
      const result = canRestore ? await task.resumeAsync() : await task.downloadAsync();
      if (!result) {
        const savable = task.savable();
        await this.fs.writeText(resumeUri, JSON.stringify(savable));
        options?.onBytesProgress?.(this.fs.sizeOf(partUri), spec.bytes, 'paused');
        throw new ModelDownloadPausedError(options?.tierForTracking ?? 'lite');
      }

      options?.onBytesProgress?.(spec.bytes, spec.bytes, 'verifying');

      const actualBytes = this.fs.sizeOf(partUri);
      if (actualBytes !== spec.bytes) {
        this.fs.deleteIfExists(partUri);
        this.fs.deleteIfExists(resumeUri);
        throw new ModelIntegrityError(
          `Downloaded size mismatch for ${spec.id}@${spec.version}: got ${actualBytes} bytes, expected ${spec.bytes} bytes`
        );
      }

      const actualSha256 = (await this.fs.sha256File(partUri)).toLowerCase();
      if (actualSha256 !== spec.sha256) {
        this.fs.deleteIfExists(partUri);
        this.fs.deleteIfExists(resumeUri);
        throw new ModelIntegrityError(
          `SHA-256 mismatch for ${spec.id}@${spec.version}: got ${actualSha256}, expected ${spec.sha256}`
        );
      }

      await this.fs.moveOverwrite(partUri, modelUri);
      this.fs.deleteIfExists(resumeUri);
      await this.fs.writeText(
        verifiedUri,
        JSON.stringify({
          sha256: actualSha256,
          bytes: spec.bytes,
          verifiedAt: new Date().toISOString(),
        } satisfies VerifiedMarker)
      );

      return {
        localUri: modelUri,
        localPath: stripFileScheme(modelUri),
        sha256: actualSha256,
        bytes: spec.bytes,
        fromCache: false,
      };
    } catch (error) {
      if (activeEntry.paused) {
        throw error instanceof ModelDownloadPausedError
          ? error
          : new ModelDownloadPausedError(options?.tierForTracking ?? 'lite');
      }
      throw error;
    } finally {
      if (options?.tierForTracking) {
        this.activeDownloads.delete(options.tierForTracking);
      }
      task.release();
    }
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
    const verifierDescriptor = this.verifierDescriptor;
    const totalBytes = descriptor.bytes + verifierDescriptor.bytes;

    const stream = await this.ensureDownloadedBinaryAsset(descriptor, {
      tierForTracking: tier,
      forceVerify: options?.forceVerify,
      signal: options?.signal,
      onBytesProgress: (bytesWritten, _total, phase) => {
        options?.onProgress?.({
          tier,
          bytesWritten,
          totalBytes,
          fraction: totalBytes > 0 ? Math.min(1, bytesWritten / totalBytes) : 0,
          phase,
        });
      },
    });

    const verifier = await this.ensureDownloadedBinaryAsset(verifierDescriptor, {
      tierForTracking: tier,
      forceVerify: options?.forceVerify,
      signal: options?.signal,
      onBytesProgress: (bytesWritten, _total, phase) => {
        const combinedWritten = descriptor.bytes + bytesWritten;
        options?.onProgress?.({
          tier,
          bytesWritten: combinedWritten,
          totalBytes,
          fraction: totalBytes > 0 ? Math.min(1, combinedWritten / totalBytes) : 0,
          phase,
        });
      },
    });

    options?.onProgress?.({
      tier,
      bytesWritten: totalBytes,
      totalBytes,
      fraction: 1,
      phase: 'ready',
    });

    return {
      tier,
      descriptor,
      localUri: stream.localUri,
      localPath: stream.localPath,
      sha256: stream.sha256,
      bytes: stream.bytes,
      fromCache: stream.fromCache,
      verifierDescriptor,
      verifierLocalUri: verifier.localUri,
      verifierLocalPath: verifier.localPath,
      verifierSha256: verifier.sha256,
      verifierBytes: verifier.bytes,
      verifierFromCache: verifier.fromCache,
      gate: this.registry.gate,
    };
  }
}
