import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ModelIntegrityError, type OrtModule } from '@tilawa/core';
import {
  computeAudioLevel,
  decodeBase64Pcm16ToFloat32,
  extractFloat32Samples,
} from '@/engine/AudioCaptureService';
import {
  ModelDownloadPausedError,
  ModelManager,
  buildModelDescriptors,
  buildVerifierDescriptor,
  getRecommendedModelTier,
  stripFileScheme,
  type DownloadTaskHandle,
  type ModelFileSystem,
} from '@/engine/ModelManager';
import {
  AudioCoalescingPump,
  DEFAULT_INTRA_OP_THREADS,
  OnnxRuntimeNativeAdapter,
  SpeechGate,
  computeRtf,
  defaultProviderCandidatesForPlatform,
  defaultThreadsForPlatform,
} from '@/engine/RecitationEngineAdapter';

function createMemoryModelFs(
  payloads: Record<string, { bytes: number; sha256: string; supportsPause?: boolean }>
): { fs: ModelFileSystem; files: Map<string, string>; sizes: Map<string, number>; resumeCalls: number } {
  const files = new Map<string, string>();
  const sizes = new Map<string, number>();
  const digests = new Map<string, string>();
  let resumeCalls = 0;

  const fs: ModelFileSystem = {
    getRootDirectoryUri: () => 'file:///documents/tilawa-models',
    ensureDirectory: () => {},
    exists: (uri) => files.has(uri) || sizes.has(uri),
    sizeOf: (uri) => sizes.get(uri) ?? (files.get(uri)?.length ?? 0),
    readText: async (uri) => {
      const content = files.get(uri);
      if (content === undefined) throw new Error(`Missing file: ${uri}`);
      return content;
    },
    writeText: async (uri, content) => {
      files.set(uri, content);
      sizes.set(uri, content.length);
    },
    deleteIfExists: (uri) => {
      files.delete(uri);
      sizes.delete(uri);
      digests.delete(uri);
    },
    moveOverwrite: async (fromUri, toUri) => {
      const size = sizes.get(fromUri) ?? 0;
      const digest = digests.get(fromUri);
      const text = files.get(fromUri);
      sizes.delete(fromUri);
      digests.delete(fromUri);
      files.delete(fromUri);
      sizes.set(toUri, size);
      if (digest !== undefined) digests.set(toUri, digest);
      if (text !== undefined) files.set(toUri, text);
    },
    copyFile: async (fromUri, toUri) => {
      const spec = payloads[fromUri];
      if (spec) {
        sizes.set(toUri, spec.bytes);
        digests.set(toUri, spec.sha256);
        return;
      }
      const size = sizes.get(fromUri) ?? 0;
      const digest = digests.get(fromUri);
      const text = files.get(fromUri);
      sizes.set(toUri, size);
      if (digest !== undefined) digests.set(toUri, digest);
      if (text !== undefined) files.set(toUri, text);
    },
    sha256File: async (uri) => {
      const d = digests.get(uri);
      if (d !== undefined) return d;
      const text = files.get(uri) ?? '';
      return createHash('sha256').update(text).digest('hex');
    },
    createDownloadTask(url, destinationUri, options) {
      const spec = payloads[url];
      if (!spec) throw new Error(`Unexpected download URL: ${url}`);
      let pauseRequested = false;
      let resolvePaused: ((val: null) => void) | null = null;

      const handle: DownloadTaskHandle = {
        async downloadAsync() {
          options.onProgress?.({
            bytesWritten: Math.floor(spec.bytes / 2),
            totalBytes: spec.bytes,
          });
          sizes.set(destinationUri, Math.floor(spec.bytes / 2));
          if (spec.supportsPause) {
            return await new Promise<{ uri: string; size: number } | null>((resolve) => {
              resolvePaused = () => resolve(null);
              if (pauseRequested) resolve(null);
            });
          }
          sizes.set(destinationUri, spec.bytes);
          digests.set(destinationUri, spec.sha256);
          options.onProgress?.({ bytesWritten: spec.bytes, totalBytes: spec.bytes });
          return { uri: destinationUri, size: spec.bytes };
        },
        async resumeAsync() {
          throw new Error('Cannot call resumeAsync on fresh task');
        },
        async pauseAsync() {
          pauseRequested = true;
          resolvePaused?.(null);
        },
        cancel() {},
        savable() {
          return {
            url,
            fileUri: destinationUri,
            isDirectory: false,
            resumeData: 'offset=123',
          };
        },
        release() {},
      };
      return handle;
    },
    resumeDownloadTask(state, options) {
      resumeCalls += 1;
      const spec = payloads[state.url];
      if (!spec) throw new Error(`Unexpected resume URL: ${state.url}`);
      return {
        async downloadAsync() {
          throw new Error('Cannot call downloadAsync on resumed task');
        },
        async resumeAsync() {
          sizes.set(state.fileUri, spec.bytes);
          digests.set(state.fileUri, spec.sha256);
          options.onProgress?.({ bytesWritten: spec.bytes, totalBytes: spec.bytes });
          return { uri: state.fileUri, size: spec.bytes };
        },
        async pauseAsync() {},
        cancel() {},
        savable: () => state,
        release() {},
      };
    },
  };

  return {
    fs,
    files,
    sizes,
    get resumeCalls() {
      return resumeCalls;
    },
  };
}

describe('Phase 1 — ModelManager', () => {
  it('exposes exact v6 lite & verifier descriptors from Tilawa registry and defaults phones to lite', () => {
    const descriptors = buildModelDescriptors();
    const verifier = buildVerifierDescriptor();
    expect(descriptors.lite.id).toBe('tilawa-v6-lite-int8');
    expect(descriptors.lite.version).toBe('2');
    expect(descriptors.lite.bytes).toBe(25730001);
    expect(descriptors.lite.sha256).toHaveLength(64);
    expect(verifier.id).toBe('tilawa-v6-verifier-int8');
    expect(verifier.version).toBe('2');
    expect(verifier.bytes).toBe(13692713);
    expect(verifier.sha256).toHaveLength(64);
    expect(getRecommendedModelTier()).toBe('lite');
    expect(DEFAULT_INTRA_OP_THREADS).toBeGreaterThanOrEqual(2);
    expect(DEFAULT_INTRA_OP_THREADS).toBeLessThanOrEqual(4);
    expect(defaultThreadsForPlatform()).toBeGreaterThanOrEqual(2);
    expect(defaultProviderCandidatesForPlatform().length).toBeGreaterThan(0);
    expect(stripFileScheme('file:///data/user/0/model.onnx')).toBe(
      '/data/user/0/model.onnx'
    );
  });

  it('downloads, verifies SHA-256, caches, and rejects corrupt payloads', async () => {
    const lite = buildModelDescriptors().lite;
    const verifier = buildVerifierDescriptor();
    const mockFs = createMemoryModelFs({
      [lite.url]: { bytes: lite.bytes, sha256: lite.sha256 },
      [verifier.url]: { bytes: verifier.bytes, sha256: verifier.sha256 },
    });
    const manager = new ModelManager({ fs: mockFs.fs });

    const phases: string[] = [];
    const first = await manager.ensureModel('lite', {
      onProgress: (p) => phases.push(p.phase),
    });
    expect(first.fromCache).toBe(false);
    expect(first.sha256).toBe(lite.sha256);
    expect(first.verifierSha256).toBe(verifier.sha256);
    expect(phases).toContain('downloading');
    expect(phases).toContain('verifying');
    expect(phases.at(-1)).toBe('ready');

    const second = await manager.ensureModel('lite');
    expect(second.fromCache).toBe(true);
    expect(second.verifierFromCache).toBe(true);

    const badFs = createMemoryModelFs({
      [lite.url]: { bytes: lite.bytes, sha256: '0'.repeat(64) },
      [verifier.url]: { bytes: verifier.bytes, sha256: verifier.sha256 },
    });
    const badManager = new ModelManager({ fs: badFs.fs });
    await expect(badManager.ensureModel('lite')).rejects.toBeInstanceOf(
      ModelIntegrityError
    );
    expect((await badManager.getModelState('lite')).status).toBe('missing');
  });

  it('supports pausing and resuming an interrupted download', async () => {
    const lite = buildModelDescriptors().lite;
    const verifier = buildVerifierDescriptor();
    const mem = createMemoryModelFs({
      [lite.url]: { bytes: lite.bytes, sha256: lite.sha256, supportsPause: true },
      [verifier.url]: { bytes: verifier.bytes, sha256: verifier.sha256 },
    });
    const manager = new ModelManager({ fs: mem.fs });

    const downloadPromise = manager.ensureModel('lite', {
      onProgress: (p) => {
        if (p.phase === 'downloading') {
          void manager.pauseDownload('lite');
        }
      },
    });

    await expect(downloadPromise).rejects.toBeInstanceOf(ModelDownloadPausedError);
    const partialState = await manager.getModelState('lite');
    expect(partialState.status).toBe('partial');
    expect(partialState.canResume).toBe(true);

    const resumed = await manager.ensureModel('lite');
    expect(resumed.fromCache).toBe(false);
    expect(resumed.sha256).toBe(lite.sha256);
    expect(resumed.verifierSha256).toBe(verifier.sha256);
    expect(mem.resumeCalls).toBe(1);
    expect((await manager.getModelState('lite')).status).toBe('verified');
  });

  it('installs bundled Lite v6 + verifier offline on first launch, verifies SHA-256, and reuses disk cache thereafter', async () => {
    const lite = buildModelDescriptors().lite;
    const verifier = buildVerifierDescriptor();
    const bundledUri = 'file:///bundle/assets/tilawa-v6-lite-int8-2.onnx';
    const bundledVerifierUri = 'file:///bundle/assets/tilawa-v6-verifier-int8-2.onnx';
    const mem = createMemoryModelFs({
      [bundledUri]: { bytes: lite.bytes, sha256: lite.sha256 },
      [bundledVerifierUri]: { bytes: verifier.bytes, sha256: verifier.sha256 },
    });
    const manager = new ModelManager({ fs: mem.fs });
    let resolveCalls = 0;

    const first = await manager.ensureBundledLiteModel({
      resolveBundledAssetUri: async () => {
        resolveCalls += 1;
        return bundledUri;
      },
      resolveBundledVerifierUri: async () => bundledVerifierUri,
    });
    expect(first.tier).toBe('lite');
    expect(first.fromCache).toBe(false);
    expect(first.bytes).toBe(25730001);
    expect(first.sha256).toBe(lite.sha256);
    expect(first.verifierBytes).toBe(13692713);
    expect(first.verifierSha256).toBe(verifier.sha256);
    expect(resolveCalls).toBe(1);

    const second = await manager.ensureBundledLiteModel({
      resolveBundledAssetUri: async () => {
        resolveCalls += 1;
        return bundledUri;
      },
      resolveBundledVerifierUri: async () => bundledVerifierUri,
    });
    expect(second.fromCache).toBe(true);
    expect(second.verifierFromCache).toBe(true);
    expect(second.sha256).toBe(lite.sha256);
    expect(resolveCalls).toBe(1);

    const corruptFs = createMemoryModelFs({
      [bundledUri]: { bytes: lite.bytes, sha256: 'f'.repeat(64) },
      [bundledVerifierUri]: { bytes: verifier.bytes, sha256: verifier.sha256 },
    });
    const corruptManager = new ModelManager({ fs: corruptFs.fs });
    await expect(
      corruptManager.ensureBundledLiteModel({
        resolveBundledAssetUri: async () => bundledUri,
        resolveBundledVerifierUri: async () => bundledVerifierUri,
      })
    ).rejects.toBeInstanceOf(ModelIntegrityError);
    expect((await corruptManager.getModelState('lite')).status).toBe('missing');

    // Falls back to downloading verified v6 assets if Metro/expo-asset fails in a dev build.
    const fallbackFs = createMemoryModelFs({
      [lite.url]: { bytes: lite.bytes, sha256: lite.sha256 },
      [verifier.url]: { bytes: verifier.bytes, sha256: verifier.sha256 },
    });
    const fallbackManager = new ModelManager({ fs: fallbackFs.fs });
    const recovered = await fallbackManager.ensureBundledLiteModel({
      resolveBundledAssetUri: async () => {
        throw new Error('Unable to download asset from Metro dev server');
      },
      resolveBundledVerifierUri: async () => {
        throw new Error('Unable to download verifier from Metro dev server');
      },
    });
    expect(recovered.sha256).toBe(lite.sha256);
    expect(recovered.verifierSha256).toBe(verifier.sha256);
    expect((await fallbackManager.getModelState('lite')).status).toBe('verified');
  });
});

describe('Phase 1 — AudioCaptureService DSP helpers', () => {
  it('decodes base64 little-endian PCM16 into normalized Float32Array', () => {
    // Int16 samples: [0, 32767, -32768, -16384]
    const bytes = new Uint8Array([0x00, 0x00, 0xff, 0x7f, 0x00, 0x80, 0x00, 0xc0]);
    const b64 = Buffer.from(bytes).toString('base64');
    const pcm = decodeBase64Pcm16ToFloat32(b64);
    expect(pcm.length).toBe(4);
    expect(pcm[0]).toBeCloseTo(0, 5);
    expect(pcm[1]).toBeCloseTo(32767 / 32768, 4);
    expect(pcm[2]).toBeCloseTo(-1, 5);
    expect(pcm[3]).toBeCloseTo(-0.5, 5);
  });

  it('extracts Float32 samples from native float32 arrays or base64 fallback', () => {
    const fromArray = extractFloat32Samples({
      pcmFloat32: [0.25, -0.5],
      fileUri: '',
      lastEmittedSize: 0,
      position: 0,
      deltaSize: 4,
      totalSize: 4,
      mimeType: 'audio/wav',
      streamUuid: 'u1',
    });
    expect(fromArray).toBeInstanceOf(Float32Array);
    expect(fromArray?.[0]).toBeCloseTo(0.25, 5);

    const silent = computeAudioLevel(new Float32Array(4800));
    expect(silent.rms).toBe(0);
    expect(silent.normalized).toBe(0);

    const loud = computeAudioLevel(new Float32Array(4800).fill(0.5));
    expect(loud.rms).toBeCloseTo(0.5, 4);
    expect(loud.dbfs).toBeCloseTo(-6.02, 1);
    expect(loud.normalized).toBeGreaterThan(0.8);
  });
});

describe('Phase 1 — RecitationEngineAdapter & RTF', () => {
  it(
    'computes RTF accurately and falls back execution provider to cpu when needed',
    async () => {
    expect(computeRtf(60, 300)).toBeCloseTo(0.2, 5);
    expect(computeRtf(50, 0)).toBe(0);

    const descriptor = buildModelDescriptors().lite;
    const verifierDescriptor = buildVerifierDescriptor();
    const providerAttempts: string[][] = [];

    class FakeTensor {
      type: string;
      data: unknown;
      dims: readonly number[];
      constructor(type: string, data: unknown, dims: readonly number[]) {
        this.type = type;
        this.data = data;
        this.dims = dims;
      }
    }

    const fakeOrt: OrtModule = {
      Tensor: FakeTensor as unknown as OrtModule['Tensor'],
      InferenceSession: {
        async create(model, options) {
          const eps = ((options as { executionProviders?: string[] })?.executionProviders) ?? [];
          const isVerifier = typeof model === 'string' && model.includes('verifier');
          if (!isVerifier) {
            providerAttempts.push(eps);
            if (eps.includes('xnnpack')) {
              throw new Error('XNNPACK unavailable in mock');
            }
          }
          return {
            async run() {
              fakeClock += 12; // simulate 12ms native ORT execution
              if (isVerifier) {
                const vocab = verifierDescriptor.manifest.vocabSize;
                return {
                  verifier_phonemes: { type: 'float32', data: new Float32Array(vocab), dims: [1, 1, vocab] },
                  verifier_holds: { type: 'float32', data: new Float32Array(3), dims: [1, 1, 3] },
                  verifier_quality: { type: 'float32', data: new Float32Array(2), dims: [1, 1, 2] },
                };
              }
              const out: Record<string, { type: string; data: unknown; dims: readonly number[] }> = {};
              const vocab = descriptor.manifest.vocabSize;
              const frames = descriptor.manifest.chunkFrames20ms >> 1;
              const frames20 = descriptor.manifest.chunkFrames20ms;
              const lp = new Float32Array(frames * vocab).fill(-10);
              for (let t = 0; t < frames; t++) {
                lp[t * vocab] = -0.01; // blank token dominates on silence
              }
              const vad = new Float32Array(frames20 * 3).fill(-10);
              for (let t = 0; t < frames20; t++) {
                vad[t * 3] = -0.01; // pause state
              }
              out.stream_phonemes = { type: 'float32', data: lp, dims: [1, frames, vocab] };
              out.vad_probs = { type: 'float32', data: vad, dims: [1, frames20, 3] };
              out.prosody_holds = { type: 'float32', data: new Float32Array(frames20 * 3), dims: [1, frames20, 3] };
              out.signal_quality = { type: 'float32', data: new Float32Array(frames * 2), dims: [1, frames, 2] };
              descriptor.manifest.stateShapes.forEach((sh, idx) => {
                const dtype = descriptor.manifest.stateDtypes[idx] ?? 'float32';
                const n = sh.reduce((a, b) => a * b, 1);
                out[descriptor.manifest.outputNames[idx + 4]!] = {
                  type: dtype,
                  data: dtype === 'int64' ? new BigInt64Array(n) : new Float32Array(n),
                  dims: sh,
                };
              });
              return out;
            },
            async release() {},
          };
        },
      },
    };

    let fakeClock = 1000;
    const adapter = new OnnxRuntimeNativeAdapter({
      loadOrtModule: async () => fakeOrt,
      nowMs: () => fakeClock,
    });

    const info = await adapter.initialize({
      modelPath: '/tmp/model.onnx',
      descriptor,
      sha256: descriptor.sha256,
      verifierPath: '/tmp/verifier.onnx',
      verifierDescriptor,
      verifierSha256: verifierDescriptor.sha256,
      providers: ['xnnpack', 'cpu'],
    });

    expect(providerAttempts).toEqual([['xnnpack', 'cpu'], ['cpu']]);
    expect(info.fallbacks).toHaveLength(1);
    expect(info.backend).toContain('cpu');
    expect(info.backend).toContain('t=');

    const session = adapter.startFreeRecitation();
    const events: string[] = [];
    session.subscribe((ev) => events.push(ev.type));
    expect(events[0]).toBe('capabilities');

    // Chunk 1: 200ms (3200 samples < 450ms Zipformer window) runs fbank only (ortCalls=0).
    const originalPush = session.pushAudio.bind(session);
    fakeClock = 1000;
    const chunk1Promise = originalPush(new Float32Array(3200), 16000);
    fakeClock = 1010;
    const chunk1Result = await chunk1Promise;
    expect(chunk1Result.audioDurationMs).toBe(200);
    expect(chunk1Result.ortCalls).toBe(0);
    expect(chunk1Result.ortTimeMs).toBe(0);

    // Chunk 2: 300ms (4800 samples -> reaches window, 12ms mocked ORT + 33ms JS -> 0.15x RTF).
    fakeClock = 1200;
    const chunkPromise = originalPush(new Float32Array(4800), 16000);
    fakeClock = 1233;
    const pushResult = await chunkPromise;

    expect(pushResult.audioDurationMs).toBe(300);
    expect(pushResult.inferenceTimeMs).toBe(45);
    expect(pushResult.ortCalls).toBe(1);
    expect(pushResult.ortTimeMs).toBe(12);
    expect(pushResult.jsTimeMs).toBe(33);
    expect(pushResult.chunkRtf).toBeCloseTo(0.15, 5);
    expect(session.now()).toBe(500);

    let metrics = session.getMetrics();
    expect(metrics.lastChunkDurationMs).toBe(300);
    expect(metrics.lastPushAudioMs).toBe(45);
    expect(metrics.lastOrtMs).toBe(12);
    expect(metrics.lastJsMs).toBe(33);
    expect(metrics.lastOrtCalls).toBe(1);
    expect(metrics.fallingBehindChunks).toBe(0);
    expect(metrics.maxQueueDepth).toBe(1);

    // Simulate falling behind real time (260ms total on 200ms chunk).
    fakeClock = 2000;
    const slowPromise = originalPush(new Float32Array(3200), 16000);
    fakeClock = 2260;
    await slowPromise;
    metrics = session.getMetrics();
    expect(metrics.fallingBehindChunks).toBe(1);

    await session.end();
    session.dispose();
    await adapter.dispose();
  },
  20000
  );

  it('flushes queued audio batches before disposing on stop', async () => {
    let deliveredSamples = 0;
    const pump = new AudioCoalescingPump({
      sampleRate: 16000,
      deliver: async (samples) => {
        await new Promise((r) => setTimeout(r, 15));
        deliveredSamples += samples.length;
      },
    });
    pump.enqueue(new Float32Array(3200));
    pump.enqueue(new Float32Array(3200));
    await pump.flushAndDispose();
    expect(deliveredSamples).toBe(6400);
  });

  it('keeps SpeechGate non-clipping while ignoring ambient room noise / DC bias', () => {
    const gate = new SpeechGate({ hangMs: 320, marginDb: 12, minSpeechDb: -28, onsetMs: 80 });
    const makeTone = (len: number, amp: number, offset = 0) => {
      const buf = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        buf[i] = offset + amp * Math.sin((2 * Math.PI * 440 * i) / 16000);
      }
      return buf;
    };

    const silenceChunk = new Float32Array(3840); // 240ms @ 16kHz
    const ambientMicNoise = makeTone(3840, 0.014, 0.03); // ~-40 dBFS AC + 0.03 DC offset
    const shortTap = makeTone(320, 0.35); // 20ms click (< 80ms onset)
    const speechChunk = makeTone(3840, 0.25); // ~-15 dBFS real voice

    // Real mobile ambient noise + DC bias + 20ms tap must NOT falsely mark speaking=true
    for (let i = 0; i < 12; i++) {
      expect(gate.observe(ambientMicNoise, 16000)).toBe(false);
    }
    expect(gate.observe(shortTap, 16000)).toBe(false);
    expect(gate.push(ambientMicNoise)).toBe(ambientMicNoise);

    // Sustained voiced chunk sets read-only isSpeaking=true and returns exact samples reference
    expect(gate.observe(speechChunk, 16000)).toBe(true);
    expect(gate.push(speechChunk)).toBe(speechChunk);

    // Hangover holds briefly then clears after > hangMs silence
    expect(gate.observe(silenceChunk, 16000)).toBe(true);
    expect(gate.observe(silenceChunk, 16000)).toBe(false);

    gate.reset();
    expect(gate.observe(silenceChunk, 16000)).toBe(false);
  });
});
