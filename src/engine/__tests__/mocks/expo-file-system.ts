export class Directory {
  uri = 'file:///mock/dir';
  exists = true;
  constructor(..._args: unknown[]) {}
  create() {}
}
export class File {
  uri = 'file:///mock/file';
  exists = false;
  size = 0;
  constructor(..._args: unknown[]) {}
  async text() { return ''; }
  async write() {}
  delete() {}
  async copy() {}
  async move() {}
  async digest() { return ''; }
  static createDownloadTask() { throw new Error('Mock File.createDownloadTask not implemented'); }
}
export class DownloadTask {
  static fromSavable() { throw new Error('Mock DownloadTask.fromSavable not implemented'); }
}
export const Paths = { document: { uri: 'file:///mock/doc' }, cache: { uri: 'file:///mock/cache' } };
