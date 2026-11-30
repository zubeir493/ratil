export class LegacyEventEmitter {
  constructor(_mod: unknown) {}
  addListener() {
    return { remove() {} };
  }
}
