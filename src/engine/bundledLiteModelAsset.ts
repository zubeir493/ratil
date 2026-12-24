import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';

function normalizeFileUri(uri: string): string {
  return uri.startsWith('/') ? `file://${uri}` : uri;
}

async function resolveBundledOnnxAsset(moduleAsset: number, label: string): Promise<string> {
  const asset = Asset.fromModule(moduleAsset);
  if (!asset.localUri) {
    await asset.downloadAsync();
  }
  let candidate = asset.localUri ?? asset.uri;
  if (candidate && candidate.startsWith('file')) {
    const normalized = normalizeFileUri(candidate);
    if (!new File(normalized).exists) {
      asset.downloaded = false;
      asset.localUri = null;
      await asset.downloadAsync();
      candidate = asset.localUri ?? asset.uri;
    }
  }
  if (!candidate) {
    throw new Error(`Bundled ${label} asset could not be resolved to a local file URI.`);
  }
  return normalizeFileUri(candidate);
}

export async function resolveBundledLiteModelUri(): Promise<string> {
  // Static string literal required by Metro bundler (.onnx asset extension in metro.config.js).
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('../../assets/models/tilawa-v6-lite-int8-2.onnx') as number;
  return resolveBundledOnnxAsset(mod, 'Tilawa v6 Lite');
}

export async function resolveBundledVerifierModelUri(): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('../../assets/models/tilawa-v6-verifier-int8-2.onnx') as number;
  return resolveBundledOnnxAsset(mod, 'Tilawa v6 Verifier');
}
