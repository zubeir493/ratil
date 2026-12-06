import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';

function normalizeFileUri(uri: string): string {
  return uri.startsWith('/') ? `file://${uri}` : uri;
}

export async function resolveBundledLiteModelUri(): Promise<string> {
  // Static string literal required by Metro bundler (.onnx asset extension in metro.config.js).
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('../../assets/models/tilawa-v2-lite-c16-l128-int8-1.onnx') as number;
  const asset = Asset.fromModule(mod);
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
    throw new Error('Bundled Tilawa Lite v2 asset could not be resolved to a local file URI.');
  }
  return normalizeFileUri(candidate);
}
