import { Directory, File, Paths } from 'expo-file-system';
import {
  getMushafPage,
  getPageForAyah,
  getSurahList,
  getSurahMeta,
  type MushafWordToken,
} from '@/data/mushafRepository';
import type { PassageRange } from '@/hifdh/sessionReducer';

export type QariSourceType = 'qdc-chapter';

export type QariStyle = 'Murattal' | 'Muallim' | 'Kids Repeat' | 'Mujawwad';

export interface QariProfile {
  id: string;
  quranComRecitationId: number;
  nameEn: string;
  shortName: string;
  nameAr: string;
  style: QariStyle;
  sourceType: QariSourceType;
  /** Defined only if a reciter omits some surahs (all 1..114 when omitted). */
  availableSurahs?: readonly number[];
  /** True for all QDC chapter sources with timestamp metadata. */
  supportsAyahTiming: boolean;
}

export const QARI_CATALOG: readonly QariProfile[] = [
  {
    id: 'husary',
    quranComRecitationId: 6,
    nameEn: 'Mahmoud Khalil Al-Husary',
    shortName: 'Al-Husary',
    nameAr: 'محمود خليل الحصري',
    style: 'Murattal',
    sourceType: 'qdc-chapter',
    supportsAyahTiming: true,
  },
  {
    id: 'husary-muallim',
    quranComRecitationId: 12,
    nameEn: 'Mahmoud Khalil Al-Husary',
    shortName: 'Al-Husary (Muallim)',
    nameAr: 'محمود خليل الحصري (المعلّم)',
    style: 'Muallim',
    sourceType: 'qdc-chapter',
    supportsAyahTiming: true,
  },
  {
    id: 'minshawy',
    quranComRecitationId: 9,
    nameEn: 'Muhammad Siddiq Al-Minshawi',
    shortName: 'Al-Minshawi',
    nameAr: 'محمد صديق المنشاوي',
    style: 'Murattal',
    sourceType: 'qdc-chapter',
    supportsAyahTiming: true,
  },
  {
    id: 'minshawy-kids',
    quranComRecitationId: 168,
    nameEn: 'Muhammad Siddiq Al-Minshawi',
    shortName: 'Al-Minshawi (Kids Repeat)',
    nameAr: 'محمد صديق المنشاوي (ترديد الأطفال)',
    style: 'Kids Repeat',
    sourceType: 'qdc-chapter',
    supportsAyahTiming: true,
  },
  {
    id: 'abdulbasit',
    quranComRecitationId: 2,
    nameEn: 'Abdul Basit Abdul Samad',
    shortName: 'Abdul Basit',
    nameAr: 'عبد الباسط عبد الصمد',
    style: 'Murattal',
    sourceType: 'qdc-chapter',
    supportsAyahTiming: true,
  },
  {
    id: 'abdulbasit-mujawwad',
    quranComRecitationId: 1,
    nameEn: 'Abdul Basit Abdul Samad',
    shortName: 'Abdul Basit (Mujawwad)',
    nameAr: 'عبد الباسط عبد الصمد (مجوّد)',
    style: 'Mujawwad',
    sourceType: 'qdc-chapter',
    supportsAyahTiming: true,
  },
  {
    id: 'shuraim',
    quranComRecitationId: 10,
    nameEn: "Sa'ud ash-Shuraim",
    shortName: 'Ash-Shuraim',
    nameAr: 'سعود الشريم',
    style: 'Murattal',
    sourceType: 'qdc-chapter',
    supportsAyahTiming: true,
  },
  {
    id: 'shatri',
    quranComRecitationId: 4,
    nameEn: 'Abu Bakr al-Shatri',
    shortName: 'Al-Shatri',
    nameAr: 'أبو بكر الشاطري',
    style: 'Murattal',
    sourceType: 'qdc-chapter',
    supportsAyahTiming: true,
  },
  {
    id: 'dussary',
    quranComRecitationId: 97,
    nameEn: 'Yasser ad-Dussary',
    shortName: 'Ad-Dussary',
    nameAr: 'ياسر الدوسري',
    style: 'Murattal',
    sourceType: 'qdc-chapter',
    supportsAyahTiming: true,
  },
  {
    id: 'tunaiji',
    quranComRecitationId: 161,
    nameEn: 'Khalifah Al Tunaiji',
    shortName: 'Al Tunaiji',
    nameAr: 'خليفة الطنيجي',
    style: 'Murattal',
    sourceType: 'qdc-chapter',
    supportsAyahTiming: true,
  },
  {
    id: 'sudais',
    quranComRecitationId: 3,
    nameEn: 'Abdur-Rahman as-Sudais',
    shortName: 'As-Sudais',
    nameAr: 'عبد الرحمن السديس',
    style: 'Murattal',
    sourceType: 'qdc-chapter',
    supportsAyahTiming: true,
  },
  {
    id: 'rifai',
    quranComRecitationId: 5,
    nameEn: 'Hani ar-Rifai',
    shortName: 'Ar-Rifai',
    nameAr: 'هاني الرفاعي',
    style: 'Murattal',
    sourceType: 'qdc-chapter',
    supportsAyahTiming: true,
  },
] as const;

export const DEFAULT_QARI_ID = 'husary';

export function getQariById(id: string): QariProfile {
  return QARI_CATALOG.find((q) => q.id === id) ?? QARI_CATALOG[0]!;
}

export function isSurahSupportedByQari(reciter: QariProfile, surah: number): boolean {
  if (!reciter.availableSurahs) return surah >= 1 && surah <= 114;
  return reciter.availableSurahs.includes(surah);
}

export interface QueuedAyah {
  surah: number;
  ayah: number;
  page: number;
}

/** Raw millisecond word segment in the QDC chapter audio file timeline: [wordIdx (1-based), startMs, endMs]. */
export type RawWordSegmentMs = readonly [wordIdx: number, startMs: number, endMs: number];

export interface QdcAyahTiming {
  ayah: number;
  startMs: number;
  endMs: number;
  segments: readonly RawWordSegmentMs[];
}

export interface QdcChapterTimingManifest {
  surah: number;
  recitationId: number;
  audioUrl: string | null;
  ayahs: readonly QdcAyahTiming[];
}

export interface ResolvedAudioSource {
  kind: 'chapter-file';
  uri: string;
  fromCache: boolean;
  ayahStartMs: number | null;
  ayahEndMs: number | null;
  supportsAyahTiming: boolean;
  wordSegments: readonly RawWordSegmentMs[];
}

export interface QariDownloadProgress {
  reciterId: string;
  scope: 'surah' | 'quran';
  surahId?: number;
  completed: number;
  total: number;
  failed: number;
  bytes: number;
  active: boolean;
  cancelled?: boolean;
}

export interface SurahDownloadStats {
  surah: number;
  cachedTracks: number;
  totalTracks: number;
  isComplete: boolean;
  bytes: number;
  supported: boolean;
}

export interface WholeQuranDownloadStats {
  cachedSurahs: number;
  totalSurahs: number;
  cachedTracks: number;
  totalTracks: number;
  isComplete: boolean;
  bytes: number;
}

export function buildSurahAudioKey(reciterId: string, surah: number): string {
  return `${reciterId}/surah_${surah}.mp3`;
}

export function buildQdcChapterRecitationUrl(
  quranComRecitationId: number,
  surah: number
): string {
  return `https://api.quran.com/api/v4/chapter_recitations/${quranComRecitationId}/${Math.trunc(surah)}?segments=true`;
}

export function buildAyahPlaybackQueue(
  segments: readonly PassageRange[],
  startAt?: { surah: number; ayah: number }
): { queue: QueuedAyah[]; initialIndex: number } {
  const queue: QueuedAyah[] = [];
  for (const seg of segments) {
    for (let ayah = seg.fromAyah; ayah <= seg.toAyah; ayah++) {
      queue.push({
        surah: seg.surah,
        ayah,
        page: getPageForAyah(seg.surah, ayah),
      });
    }
  }
  let initialIndex = 0;
  if (startAt) {
    const found = queue.findIndex(
      (item) => item.surah === startAt.surah && item.ayah === startAt.ayah
    );
    if (found >= 0) initialIndex = found;
  }
  return { queue, initialIndex };
}

export class OfflineAudioUnavailableError extends Error {
  constructor(message = 'Connect to the internet once or download audio for offline listening.') {
    super(message);
    this.name = 'OfflineAudioUnavailableError';
  }
}

export interface QariCacheFileSystem {
  getCacheBaseUri(): string;
  getFallbackCacheBaseUri?: () => string;
  ensureDirectory(uri: string): void;
  exists(uri: string): boolean;
  sizeOf(uri: string): number;
  deleteIfExists(uri: string): void;
  deleteDirectoryIfExists?: (uri: string) => void;
  listDirectoryFiles?: (dirUri: string) => { name: string; size: number }[];
  readTextIfExists?: (uri: string) => string | null;
  writeText?: (uri: string, content: string) => void;
  downloadAtomically(url: string, destinationUri: string): Promise<void>;
  fetchJson?: <T = unknown>(url: string) => Promise<T>;
}

const MIN_VALID_MP3_BYTES = 512;

export function createExpoQariCacheFileSystem(): QariCacheFileSystem {
  return {
    getCacheBaseUri(): string {
      return new Directory(Paths.document, 'qari').uri;
    },
    getFallbackCacheBaseUri(): string {
      return new Directory(Paths.cache, 'qari').uri;
    },
    ensureDirectory(uri: string): void {
      const dir = new Directory(uri);
      if (!dir.exists) {
        dir.create({ intermediates: true, idempotent: true });
      }
    },
    exists(uri: string): boolean {
      try {
        return new File(uri).exists;
      } catch {
        return false;
      }
    },
    sizeOf(uri: string): number {
      try {
        const f = new File(uri);
        return f.exists ? f.size : 0;
      } catch {
        return 0;
      }
    },
    deleteIfExists(uri: string): void {
      try {
        const f = new File(uri);
        if (f.exists) f.delete();
      } catch {
        // Ignore cleanup failure
      }
    },
    deleteDirectoryIfExists(uri: string): void {
      try {
        const d = new Directory(uri);
        if (d.exists) d.delete();
      } catch {
        // Ignore cleanup failure
      }
    },
    listDirectoryFiles(uri: string): { name: string; size: number }[] {
      try {
        const d = new Directory(uri);
        if (!d.exists) return [];
        const entries: { name: string; size: number }[] = [];
        for (const item of d.list()) {
          if (item instanceof File && item.size >= MIN_VALID_MP3_BYTES) {
            entries.push({ name: item.name, size: item.size });
          }
        }
        return entries;
      } catch {
        return [];
      }
    },
    readTextIfExists(uri: string): string | null {
      try {
        const f = new File(uri);
        return f.exists ? f.textSync() : null;
      } catch {
        return null;
      }
    },
    writeText(uri: string, content: string): void {
      try {
        const f = new File(uri);
        f.write(content);
      } catch {
        // Non-fatal metadata write failure
      }
    },
    async downloadAtomically(url: string, destinationUri: string): Promise<void> {
      const partUri = `${destinationUri}.part.${Date.now()}.${Math.random().toString(36).slice(2, 7)}`;
      const partFile = new File(partUri);
      const destFile = new File(destinationUri);
      try {
        const downloaded = await File.downloadFileAsync(url, partFile, { idempotent: true });
        if (!downloaded.exists || downloaded.size < MIN_VALID_MP3_BYTES) {
          throw new Error(`Incomplete audio response (${downloaded.size} bytes)`);
        }
        if (destFile.exists) {
          destFile.delete();
        }
        downloaded.move(destFile);
      } catch (err) {
        this.deleteIfExists(partUri);
        throw err;
      }
    },
    async fetchJson<T = unknown>(url: string): Promise<T> {
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      return (await res.json()) as T;
    },
  };
}

export interface QuranComChapterRecitationResponse {
  audio_file?: {
    audio_url?: string;
    timestamps?: {
      verse_key?: string;
      timestamp_from?: number;
      timestamp_to?: number;
      segments?: number[][];
    }[];
  };
}

function normalizeAudioUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  return trimmed;
}

/**
 * Parses a Quran.com QDC `chapter_recitations/{id}/{surah}?segments=true` payload into
 * a raw millisecond timing manifest preserving `audio_url`, per-ayah `[startMs, endMs]`,
 * and per-word `[wordIdx, startMs, endMs]` without `0..1` normalization.
 */
export function parseQdcChapterRecitationResponse(
  payload: QuranComChapterRecitationResponse,
  surah: number,
  recitationId: number
): QdcChapterTimingManifest {
  const audioUrl = normalizeAudioUrl(payload?.audio_file?.audio_url);
  const rawTimestamps = payload?.audio_file?.timestamps;
  const ayahs: QdcAyahTiming[] = [];

  if (Array.isArray(rawTimestamps)) {
    for (const entry of rawTimestamps) {
      const key = entry?.verse_key;
      const from = entry?.timestamp_from;
      const to = entry?.timestamp_to;
      if (
        typeof key !== 'string' ||
        typeof from !== 'number' ||
        typeof to !== 'number' ||
        !Number.isFinite(from) ||
        !Number.isFinite(to) ||
        to <= from
      ) {
        continue;
      }
      const colonIdx = key.indexOf(':');
      const ayahNum = Number.parseInt(colonIdx >= 0 ? key.slice(colonIdx + 1) : key, 10);
      if (!Number.isFinite(ayahNum) || ayahNum <= 0) continue;

      const segments: RawWordSegmentMs[] = [];
      if (Array.isArray(entry.segments)) {
        for (const seg of entry.segments) {
          if (!Array.isArray(seg) || seg.length < 3) continue;
          const wordIdx = Math.trunc(seg[0]!);
          const sMs = seg[1]!;
          const eMs = seg[2]!;
          if (
            !Number.isFinite(wordIdx) ||
            !Number.isFinite(sMs) ||
            !Number.isFinite(eMs) ||
            wordIdx <= 0 ||
            eMs < sMs
          ) {
            continue;
          }
          segments.push([wordIdx, Math.round(sMs), Math.round(eMs)]);
        }
        segments.sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[0] - b[0]);
      }

      ayahs.push({
        ayah: ayahNum,
        startMs: Math.max(0, Math.round(from)),
        endMs: Math.round(to),
        segments,
      });
    }
  }

  ayahs.sort((a, b) => a.ayah - b.ayah);
  return {
    surah,
    recitationId,
    audioUrl,
    ayahs,
  };
}

const ayahTokensCache = new Map<string, MushafWordToken[]>();

/**
 * Returns all Mushaf word tokens belonging to `(surah, ayah)`, even if the ayah
 * crosses a page boundary.
 */
export function getTokensForAyah(surah: number, ayah: number): MushafWordToken[] {
  const key = `${surah}:${ayah}`;
  const cached = ayahTokensCache.get(key);
  if (cached) return cached;

  const startPage = getPageForAyah(surah, ayah);
  const tokens: MushafWordToken[] = [];
  for (let p = startPage; p <= Math.min(604, startPage + 2); p++) {
    const pageData = getMushafPage(p);
    let sawTargetOnPage = false;
    for (const tok of pageData.recitableTokens) {
      if (tok.surah === surah && tok.ayah === ayah) {
        tokens.push(tok);
        sawTargetOnPage = true;
      }
    }
    if (!sawTargetOnPage && tokens.length > 0) break;
  }

  ayahTokensCache.set(key, tokens);
  return tokens;
}

/**
 * Resolves the active Mushaf word at `currentMs` (raw chapter timeline milliseconds)
 * strictly from QDC `[wordIdx, startMs, endMs]` segments, mapping QPC `word..wordEnd`
 * spans accurately. Returns `null` when word segments are missing or unavailable.
 */
export function resolveWordForTimestampMs(
  surah: number,
  ayah: number,
  currentMs: number,
  segments?: readonly RawWordSegmentMs[]
): { surah: number; ayah: number; word: number } | null {
  if (!segments || segments.length === 0 || !Number.isFinite(currentMs)) {
    return null;
  }
  const tokens = getTokensForAyah(surah, ayah);
  if (tokens.length === 0) return null;

  let matched: RawWordSegmentMs | undefined;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    if (currentMs >= seg[1] && currentMs <= seg[2]) {
      matched = seg;
    }
  }

  if (!matched) {
    if (currentMs < segments[0]![1]) {
      return null;
    }
    for (let i = segments.length - 1; i >= 0; i--) {
      if (segments[i]![1] <= currentMs) {
        matched = segments[i];
        break;
      }
    }
  }

  if (!matched) return null;

  const targetWordIndex = matched[0];
  const exact = tokens.find(
    (t) => targetWordIndex >= t.word && targetWordIndex <= (t.wordEnd ?? t.word)
  );
  if (exact) {
    return { surah, ayah, word: exact.word };
  }

  return null;
}

function isValidTimingManifest(
  parsed: unknown,
  expectedSurah: number
): parsed is QdcChapterTimingManifest {
  if (!parsed || typeof parsed !== 'object') return false;
  const obj = parsed as Partial<QdcChapterTimingManifest>;
  return (
    obj.surah === expectedSurah &&
    typeof obj.recitationId === 'number' &&
    Array.isArray(obj.ayahs)
  );
}

/**
 * Manages permanent offline QDC chapter MP3s (`surah_<surah>.mp3`) and raw ms
 * timing manifests (`timing_<surah>.json`) in `Paths.document/qari/<reciterId>/...`.
 */
export class QariAudioCache {
  private readonly fs: QariCacheFileSystem;
  private readonly inFlightAudio = new Map<string, Promise<string>>();
  private readonly manifestMemCache = new Map<string, QdcChapterTimingManifest>();
  private readonly manifestInFlight = new Map<string, Promise<QdcChapterTimingManifest>>();

  constructor(fs: QariCacheFileSystem = createExpoQariCacheFileSystem()) {
    this.fs = fs;
  }

  getReciterDirUri(reciterId: string): string {
    const base = this.fs.getCacheBaseUri().replace(/\/+$/, '');
    return `${base}/${reciterId}`;
  }

  private getLegacyReciterDirUri(reciterId: string): string | null {
    const fallback = this.fs.getFallbackCacheBaseUri?.();
    if (!fallback) return null;
    const base = fallback.replace(/\/+$/, '');
    return `${base}/${reciterId}`;
  }

  getSurahFileUri(reciterId: string, surah: number): string {
    return `${this.getReciterDirUri(reciterId)}/surah_${surah}.mp3`;
  }

  getChapterTimingFileUri(reciterId: string, surah: number): string {
    return `${this.getReciterDirUri(reciterId)}/timing_${surah}.json`;
  }

  getCachedSurahUri(reciterId: string, surah: number): string | null {
    const primary = this.getSurahFileUri(reciterId, surah);
    if (this.fs.exists(primary) && this.fs.sizeOf(primary) >= MIN_VALID_MP3_BYTES) {
      return primary;
    }
    const legacyDir = this.getLegacyReciterDirUri(reciterId);
    if (legacyDir) {
      const legacy = `${legacyDir}/surah_${surah}.mp3`;
      if (this.fs.exists(legacy) && this.fs.sizeOf(legacy) >= MIN_VALID_MP3_BYTES) {
        return legacy;
      }
    }
    return null;
  }

  getCachedChapterManifest(
    reciterId: string,
    surah: number
  ): QdcChapterTimingManifest | null {
    const memKey = `${reciterId}:${surah}`;
    const inMem = this.manifestMemCache.get(memKey);
    if (inMem) return inMem;

    const uri = this.getChapterTimingFileUri(reciterId, surah);
    const raw = this.fs.readTextIfExists?.(uri);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (isValidTimingManifest(parsed, surah)) {
        this.manifestMemCache.set(memKey, parsed);
        return parsed;
      }
    } catch {
      // Corrupt timing manifest; re-fetch when online
    }
    return null;
  }

  getAyahSegments(
    reciterId: string,
    surah: number,
    ayah: number
  ): readonly RawWordSegmentMs[] | undefined {
    const manifest = this.getCachedChapterManifest(reciterId, surah);
    return manifest?.ayahs.find((a) => a.ayah === ayah)?.segments;
  }

  async ensureChapterManifestCached(
    reciterId: string,
    surah: number
  ): Promise<QdcChapterTimingManifest> {
    const reciter = getQariById(reciterId);
    const existing = this.getCachedChapterManifest(reciter.id, surah);
    if (existing && existing.recitationId === reciter.quranComRecitationId) {
      return existing;
    }

    const memKey = `${reciter.id}:${surah}`;
    const inflight = this.manifestInFlight.get(memKey);
    if (inflight) return inflight;

    const job = (async (): Promise<QdcChapterTimingManifest> => {
      try {
        const fetcher =
          this.fs.fetchJson ??
          (async <T,>(url: string) => {
            const r = await fetch(url);
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return (await r.json()) as T;
          });
        const url = buildQdcChapterRecitationUrl(reciter.quranComRecitationId, surah);
        const payload = await fetcher<QuranComChapterRecitationResponse>(url);
        const manifest = parseQdcChapterRecitationResponse(
          payload,
          surah,
          reciter.quranComRecitationId
        );
        if (!manifest.audioUrl && manifest.ayahs.length === 0) {
          throw new OfflineAudioUnavailableError(
            `Unable to load ${reciter.shortName} Surah ${surah} audio metadata.`
          );
        }
        this.manifestMemCache.set(memKey, manifest);
        this.fs.ensureDirectory(this.getReciterDirUri(reciter.id));
        this.fs.writeText?.(
          this.getChapterTimingFileUri(reciter.id, surah),
          JSON.stringify(manifest)
        );
        return manifest;
      } catch (err) {
        if (err instanceof OfflineAudioUnavailableError) throw err;
        const msg = err instanceof Error ? err.message : String(err);
        if (/network|offline|internet|unable|failed to connect|enotfound|timed out/i.test(msg)) {
          throw new OfflineAudioUnavailableError();
        }
        throw new OfflineAudioUnavailableError(
          `Unable to load ${reciter.shortName} Surah ${surah} timings (${msg}).`
        );
      }
    })();

    this.manifestInFlight.set(memKey, job);
    try {
      return await job;
    } finally {
      this.manifestInFlight.delete(memKey);
    }
  }

  async ensureSurahChapterCached(
    reciterId: string,
    surah: number,
    manifestOverride?: QdcChapterTimingManifest
  ): Promise<{ uri: string; manifest: QdcChapterTimingManifest; fromCache: boolean }> {
    const reciter = getQariById(reciterId);
    if (!isSurahSupportedByQari(reciter, surah)) {
      const surahName = getSurahMeta(surah)?.nameSimple ?? `Surah ${surah}`;
      throw new OfflineAudioUnavailableError(
        `${reciter.shortName} does not include ${surahName} (${surah}). Choose another reciter for this surah.`
      );
    }

    const manifest =
      manifestOverride ?? (await this.ensureChapterManifestCached(reciter.id, surah));
    const existing = this.getCachedSurahUri(reciter.id, surah);
    if (existing) {
      return { uri: existing, manifest, fromCache: true };
    }

    if (!manifest.audioUrl) {
      throw new OfflineAudioUnavailableError(
        `No downloadable audio URL returned for ${reciter.shortName} Surah ${surah}.`
      );
    }

    const key = buildSurahAudioKey(reciter.id, surah);
    const activeJob = this.inFlightAudio.get(key);
    if (activeJob) {
      const uri = await activeJob;
      return { uri, manifest, fromCache: false };
    }

    const destUri = this.getSurahFileUri(reciter.id, surah);
    const dirUri = this.getReciterDirUri(reciter.id);
    const audioUrl = manifest.audioUrl;

    const job = (async () => {
      this.fs.ensureDirectory(dirUri);
      try {
        await this.fs.downloadAtomically(audioUrl, destUri);
        return destUri;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/network|offline|internet|unable|failed to connect|enotfound|timed out/i.test(msg)) {
          throw new OfflineAudioUnavailableError();
        }
        throw new OfflineAudioUnavailableError(
          `Unable to load Surah ${surah} audio (${msg}). Check connection or try another Qari.`
        );
      }
    })();

    this.inFlightAudio.set(key, job);
    try {
      const uri = await job;
      return { uri, manifest, fromCache: false };
    } finally {
      this.inFlightAudio.delete(key);
    }
  }

  /**
   * Synchronous fast-path returning locally cached chapter MP3 + raw millisecond timings
   * so consecutive ayahs or offline playback start without a network round-trip.
   */
  resolveCachedFast(
    reciterId: string,
    surah: number,
    ayah: number
  ): ResolvedAudioSource | null {
    const reciter = getQariById(reciterId);
    if (!isSurahSupportedByQari(reciter, surah)) return null;
    const uri = this.getCachedSurahUri(reciter.id, surah);
    if (!uri) return null;
    const manifest = this.getCachedChapterManifest(reciter.id, surah);
    if (!manifest) return null;
    const entry = manifest.ayahs.find((t) => t.ayah === ayah) ?? null;
    if (!entry) return null;
    return {
      kind: 'chapter-file',
      uri,
      fromCache: true,
      ayahStartMs: entry.startMs,
      ayahEndMs: entry.endMs,
      supportsAyahTiming: true,
      wordSegments: entry.segments,
    };
  }

  /**
   * Resolves the locally cached QDC chapter MP3 and raw millisecond timings/segments for `(reciterId, surah, ayah)`.
   */
  async resolveAudioForAyah(
    reciterId: string,
    surah: number,
    ayah: number
  ): Promise<ResolvedAudioSource> {
    const reciter = getQariById(reciterId);
    if (!isSurahSupportedByQari(reciter, surah)) {
      const surahName = getSurahMeta(surah)?.nameSimple ?? `Surah ${surah}`;
      throw new OfflineAudioUnavailableError(
        `${reciter.shortName} does not include ${surahName} (${surah}). Choose another reciter for this surah.`
      );
    }

    const { uri, manifest, fromCache } = await this.ensureSurahChapterCached(reciter.id, surah);
    const entry = manifest.ayahs.find((t) => t.ayah === ayah) ?? null;

    return {
      kind: 'chapter-file',
      uri,
      fromCache,
      ayahStartMs: entry?.startMs ?? null,
      ayahEndMs: entry?.endMs ?? null,
      supportsAyahTiming: entry !== null,
      wordSegments: entry?.segments ?? [],
    };
  }

  async prefetch(
    reciterId: string,
    ayahs: readonly { surah: number; ayah: number }[]
  ): Promise<void> {
    const reciter = getQariById(reciterId);
    const surahs = [...new Set(ayahs.map((a) => a.surah))];
    for (const s of surahs) {
      if (!isSurahSupportedByQari(reciter, s)) continue;
      try {
        await this.ensureSurahChapterCached(reciter.id, s);
      } catch {
        // Prefetch is best-effort
      }
    }
  }

  private scanReciterFileMap(reciterId: string): Map<string, number> | null {
    if (!this.fs.listDirectoryFiles) return null;
    const map = new Map<string, number>();
    const legacyDir = this.getLegacyReciterDirUri(reciterId);
    if (legacyDir) {
      for (const entry of this.fs.listDirectoryFiles(legacyDir)) {
        if (entry.name.endsWith('.mp3')) map.set(entry.name, entry.size);
      }
    }
    for (const entry of this.fs.listDirectoryFiles(this.getReciterDirUri(reciterId))) {
      if (entry.name.endsWith('.mp3')) map.set(entry.name, entry.size);
    }
    return map;
  }

  getSurahDownloadStats(reciterId: string, surah: number): SurahDownloadStats {
    const reciter = getQariById(reciterId);
    const meta = getSurahMeta(surah);
    const verses = meta?.versesCount ?? 0;
    const supported = isSurahSupportedByQari(reciter, surah);
    if (!supported || verses === 0) {
      return {
        surah,
        cachedTracks: 0,
        totalTracks: 0,
        isComplete: false,
        bytes: 0,
        supported: false,
      };
    }

    const fileMap = this.scanReciterFileMap(reciter.id);
    const size = fileMap
      ? fileMap.get(`surah_${surah}.mp3`) ?? 0
      : (() => {
          const uri = this.getCachedSurahUri(reciter.id, surah);
          return uri ? this.fs.sizeOf(uri) : 0;
        })();
    const cachedTracks = size >= MIN_VALID_MP3_BYTES ? 1 : 0;
    return {
      surah,
      cachedTracks,
      totalTracks: 1,
      isComplete: cachedTracks === 1,
      bytes: size,
      supported: true,
    };
  }

  getWholeQuranDownloadStats(reciterId: string): WholeQuranDownloadStats {
    const reciter = getQariById(reciterId);
    const chapters = getSurahList();
    const fileMap = this.scanReciterFileMap(reciter.id);
    let cachedSurahs = 0;
    let totalSurahs = 0;
    let cachedTracks = 0;
    let totalTracks = 0;
    let bytes = 0;

    for (const ch of chapters) {
      if (!isSurahSupportedByQari(reciter, ch.id)) continue;
      totalSurahs += 1;
      totalTracks += 1;
      const size = fileMap
        ? fileMap.get(`surah_${ch.id}.mp3`) ?? 0
        : (() => {
            const uri = this.getCachedSurahUri(reciter.id, ch.id);
            return uri ? this.fs.sizeOf(uri) : 0;
          })();
      if (size >= MIN_VALID_MP3_BYTES) {
        cachedTracks += 1;
        bytes += size;
        cachedSurahs += 1;
      }
    }

    return {
      cachedSurahs,
      totalSurahs,
      cachedTracks,
      totalTracks,
      isComplete: totalTracks > 0 && cachedTracks === totalTracks,
      bytes,
    };
  }

  async downloadSurah(
    reciterId: string,
    surah: number,
    options?: {
      onProgress?: (progress: QariDownloadProgress) => void;
      signal?: AbortSignal;
    }
  ): Promise<QariDownloadProgress> {
    const reciter = getQariById(reciterId);
    const meta = getSurahMeta(surah);
    if (!meta || !isSurahSupportedByQari(reciter, surah)) {
      const empty: QariDownloadProgress = {
        reciterId: reciter.id,
        scope: 'surah',
        surahId: surah,
        completed: 0,
        total: 0,
        failed: 1,
        bytes: 0,
        active: false,
      };
      options?.onProgress?.(empty);
      return empty;
    }

    const existing = this.getCachedSurahUri(reciter.id, surah);
    const existingManifest = this.getCachedChapterManifest(reciter.id, surah);
    let completed = existing ? 1 : 0;
    let failed = 0;
    let bytes = existing ? this.fs.sizeOf(existing) : 0;
    const emit = (active: boolean) => {
      const snap: QariDownloadProgress = {
        reciterId: reciter.id,
        scope: 'surah',
        surahId: surah,
        completed,
        total: 1,
        failed,
        bytes,
        active,
        cancelled: options?.signal?.aborted,
      };
      options?.onProgress?.(snap);
      return snap;
    };
    emit(true);
    if ((!existing || !existingManifest) && !options?.signal?.aborted) {
      try {
        const res = await this.ensureSurahChapterCached(reciter.id, surah);
        completed = 1;
        bytes = this.fs.sizeOf(res.uri);
      } catch {
        if (!existing) failed = 1;
      }
    }
    return emit(false);
  }

  async downloadWholeQuran(
    reciterId: string,
    options?: {
      onProgress?: (progress: QariDownloadProgress) => void;
      signal?: AbortSignal;
    }
  ): Promise<QariDownloadProgress> {
    const reciter = getQariById(reciterId);
    const chapters = getSurahList().filter((ch) => isSurahSupportedByQari(reciter, ch.id));
    const total = chapters.length;
    let completed = 0;
    let failed = 0;
    let bytes = 0;
    const pending: number[] = [];

    for (const ch of chapters) {
      const existing = this.getCachedSurahUri(reciter.id, ch.id);
      const existingManifest = this.getCachedChapterManifest(reciter.id, ch.id);
      if (existing && existingManifest) {
        completed += 1;
        bytes += this.fs.sizeOf(existing);
      } else {
        pending.push(ch.id);
      }
    }

    const emit = (active: boolean): QariDownloadProgress => {
      const snap: QariDownloadProgress = {
        reciterId: reciter.id,
        scope: 'quran',
        completed,
        total,
        failed,
        bytes,
        active,
        cancelled: options?.signal?.aborted,
      };
      options?.onProgress?.(snap);
      return snap;
    };

    emit(pending.length > 0);
    let cursor = 0;
    const concurrency = 2;
    const worker = async () => {
      while (!options?.signal?.aborted) {
        const idx = cursor++;
        if (idx >= pending.length) return;
        const surah = pending[idx]!;
        try {
          const res = await this.ensureSurahChapterCached(reciter.id, surah);
          completed += 1;
          bytes += this.fs.sizeOf(res.uri);
        } catch {
          failed += 1;
        }
        emit(true);
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(concurrency, pending.length) }, () => worker())
    );
    return emit(false);
  }

  deleteReciterDownloads(reciterId: string): void {
    const primaryDir = this.getReciterDirUri(reciterId);
    this.fs.deleteDirectoryIfExists?.(primaryDir);
    const legacyDir = this.getLegacyReciterDirUri(reciterId);
    if (legacyDir) {
      this.fs.deleteDirectoryIfExists?.(legacyDir);
    }
    for (const key of this.manifestMemCache.keys()) {
      if (key.startsWith(`${reciterId}:`)) this.manifestMemCache.delete(key);
    }
  }
}
