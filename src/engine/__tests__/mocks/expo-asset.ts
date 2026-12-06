export class Asset {
  name = '';
  type = '';
  hash: string | null = null;
  uri = 'file:///mock/asset.onnx';
  localUri: string | null = 'file:///mock/asset.onnx';
  downloaded = true;

  static fromModule(_mod: unknown): Asset {
    return new Asset();
  }

  static loadAsync(_modules: unknown): Promise<Asset[]> {
    return Promise.resolve([new Asset()]);
  }

  async downloadAsync(): Promise<Asset> {
    this.downloaded = true;
    return this;
  }
}
