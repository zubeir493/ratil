import { Asset } from 'expo-asset';
import { File, Paths } from 'expo-file-system';

function normalizeFileUri(uri: string): string {
  return uri.startsWith('/') ? `file://${uri}` : uri;
}

function hasLocalFile(uri: string | null | undefined): uri is string {
  if (!uri) return false;
  if (!uri.startsWith('file') && !uri.startsWith('/')) return false;
  try {
    return new File(normalizeFileUri(uri)).exists;
  } catch {
    return false;
  }
}

async function resolveBundledOnnxAsset(
  moduleAsset: number,
  label: string,
  cacheFileName: string
): Promise<string> {
  const asset = Asset.fromModule(moduleAsset);

  if (!hasLocalFile(asset.localUri)) {
    try {
      asset.downloaded = false;
      asset.localUri = null;
      await asset.downloadAsync();
    } catch {
      // Retry once or fall through to File.downloadFileAsync if Metro HTTP timed out.
      try {
        asset.downloaded = false;
        asset.localUri = null;
        await asset.downloadAsync();
      } catch {
        // Handled below if asset.uri is an HTTP dev-server URL.
      }
    }
  }

  if (hasLocalFile(asset.localUri)) {
    return normalizeFileUri(asset.localUri);
  }

  if (asset.uri && /^https?:\/\//i.test(asset.uri)) {
    const dest = new File(Paths.cache, cacheFileName);
    const downloaded = await File.downloadFileAsync(asset.uri, dest, { idempotent: true });
    if (hasLocalFile(downloaded.uri)) {
      return normalizeFileUri(downloaded.uri);
    }
  }

  throw new Error(
    `Bundled ${label} asset could not be resolved to a local file URI (uri=${asset.uri ?? 'none'}, localUri=${asset.localUri ?? 'none'}).`
  );
}

export async function resolveBundledLiteModelUri(): Promise<string> {
  // Static string literal required by Metro bundler (.onnx asset extension in metro.config.js).
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('../../assets/models/tilawa-v6-lite-int8-2.onnx') as number;
  return resolveBundledOnnxAsset(mod, 'Tilawa v6 Lite', 'tilawa-v6-lite-int8-2.onnx');
}

export async function resolveBundledVerifierModelUri(): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('../../assets/models/tilawa-v6-verifier-int8-2.onnx') as number;
  return resolveBundledOnnxAsset(mod, 'Tilawa v6 Verifier', 'tilawa-v6-verifier-int8-2.onnx');
}
