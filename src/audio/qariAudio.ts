import { Directory, File, Paths } from 'expo-file-system';
import {
  getMushafPage,
  getPageForAyah,
  getSurahList,
  getSurahMeta,
  type MushafWordToken,
} from '@/data/mushafRepository';
import type { PassageRange } from '@/hifdh/sessionReducer';

export type QariSourceType = 'everyayah' | 'mp3quran-chapter';

export interface QariProfile {
  id: string;
  nameEn: string;
  shortName: string;
  nameAr: string;
  style: string;
  sourceType: QariSourceType;
  everyAyahFolder?: string;
  quranComRecitationId?: number;
  mp3QuranBaseUrl?: string;
  mp3QuranReadId?: number;
  /** Defined only if the chapter source omits some surahs (all 1..114 when omitted). */
  availableSurahs?: readonly number[];
  /** Whether per-ayah seek boundaries exist for chapter-MP3 sources. */
  supportsAyahTiming?: boolean;
}

const AHMAD_TALEB_SURAHS: readonly number[] = [
  1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 15, 18, 19, 20, 21, 22, 25, 26, 27,
  28, 29, 30, 31, 32, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47,
  48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66,
  67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85,
  86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103,
  104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114,
];

export const QARI_CATALOG: readonly QariProfile[] = [
  {
    id: 'husary',
    nameEn: 'Mahmoud Khalil Al-Husary',
    shortName: 'Al-Husary',
    nameAr: 'محمود خليل الحصري',
    style: 'Murattal · Clear Hifdh pace',
    sourceType: 'everyayah',
    everyAyahFolder: 'Husary_128kbps',
    quranComRecitationId: 6,
  },
  {
    id: 'minshawy',
    nameEn: 'Muhammad Siddiq Al-Minshawy',
    shortName: 'Al-Minshawy',
    nameAr: 'محمد صديق المنشاوي',
    style: 'Murattal · Classical precision',
    sourceType: 'everyayah',
    everyAyahFolder: 'Minshawy_Murattal_128kbps',
    quranComRecitationId: 9,
  },
  {
    id: 'ahmad_taleb',
    nameEn: 'Ahmad Talib bin Humaid',
    shortName: 'Ahmad bin Taleb',
    nameAr: 'أحمد بن طالب حميد',
    style: 'Haramain · Full-Surah',
    sourceType: 'mp3quran-chapter',
    mp3QuranBaseUrl: 'https://cdn.mp3quran.net/audio/ahmad-humaid/r1',
    mp3QuranReadId: 137,
    availableSurahs: AHMAD_TALEB_SURAHS,
    // Upstream MP3Quran read=137 ayat_timing JSON no longer matches cdn.mp3quran.net/audio/ahmad-humaid/r1 MP3 durations.
    supportsAyahTiming: false,
  },
  {
    id: 'shuraim',
    nameEn: 'Saood Ash-Shuraim',
    shortName: 'Ash-Shuraim',
    nameAr: 'سعود الشريم',
    style: 'Haramain · Crisp Murattal',
    sourceType: 'everyayah',
    everyAyahFolder: 'Saood_ash-Shuraym_128kbps',
    quranComRecitationId: 10,
  },
  {
    id: 'ayyub',
    nameEn: 'Muhammad Ayyub',
    shortName: 'Muhammad Ayyub',
    nameAr: 'محمد أيوب',
    style: 'Medinan · Steady clarity',
    sourceType: 'everyayah',
    everyAyahFolder: 'Muhammad_Ayyoub_128kbps',
  },
  {
    id: 'luhaidan',
    nameEn: 'Muhammad Al-Luhaidan',
    shortName: 'Al-Luhaidan',
    nameAr: 'محمد اللحيدان',
    style: 'Full-Surah Murattal',
    sourceType: 'mp3quran-chapter',
    mp3QuranBaseUrl: 'https://cdn.mp3quran.net/audio/muhammad-luhaidan/r1',
    mp3QuranReadId: 107,
    supportsAyahTiming: false,
  },
  {
    id: 'abdulbasit',
    nameEn: 'Abdul Basit Abdus Samad',
    shortName: 'Abdul Basit',
    nameAr: 'عبد الباسط عبد الصمد',
    style: 'Murattal',
    sourceType: 'everyayah',
    everyAyahFolder: 'Abdul_Basit_Murattal_192kbps',
    quranComRecitationId: 2,
  },
  {
    id: 'sudais',
    nameEn: 'Abdurrahman As-Sudais',
    shortName: 'As-Sudais',
    nameAr: 'عبد الرحمن السديس',
    style: 'Haramain Murattal',
    sourceType: 'everyayah',
    everyAyahFolder: 'Abdurrahmaan_As-Sudais_192kbps',
    quranComRecitationId: 3,
  },
  {
    id: 'muaiqly',
    nameEn: 'Maher Al-Muaiqly',
    shortName: 'Al-Muaiqly',
    nameAr: 'ماهر المعيقلي',
    style: 'Smooth steady pace',
    sourceType: 'everyayah',
    everyAyahFolder: 'MaherAlMuaiqly128kbps',
  },
  {
    id: 'dussary',
    nameEn: 'Yasser Ad-Dussary',
    shortName: 'Ad-Dussary',
    nameAr: 'ياسر الدوسري',
    style: 'Emotional Murattal',
    sourceType: 'everyayah',
    everyAyahFolder: 'Yasser_Ad-Dussary_128kbps',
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

/** [wordIdx (1-based), startFrac (0..1), endFrac (0..1)] */
export type NormalizedWordSegment = readonly [number, number, number];
export type SurahWordSegmentsMap = Record<string, NormalizedWordSegment[]>;

export interface ChapterAyahTiming {
  ayah: number;
  startMs: number;
  endMs: number;
}

export type ResolvedAudioSource =
  | {
      kind: 'ayah-file';
      uri: string;
      fromCache: boolean;
      wordSegments?: NormalizedWordSegment[];
    }
  | {
      kind: 'chapter-file';
      uri: string;
      fromCache: boolean;
      ayahStartMs: number | null;
      ayahEndMs: number | null;
      supportsAyahTiming: boolean;
      wordSegments?: NormalizedWordSegment[];
    };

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

export function buildAyahAudioKey(reciterId: string, surah: number, ayah: number): string {
  return `${reciterId}/${surah}_${ayah}.mp3`;
}

export function buildSurahAudioKey(reciterId: string, surah: number): string {
  return `${reciterId}/surah_${surah}.mp3`;
}

export function buildEveryAyahUrl(reciter: QariProfile, surah: number, ayah: number): string {
  const sss = String(Math.max(1, Math.trunc(surah))).padStart(3, '0');
  const aaa = String(Math.max(1, Math.trunc(ayah))).padStart(3, '0');
  return `https://everyayah.com/data/${reciter.everyAyahFolder ?? 'Husary_128kbps'}/${sss}${aaa}.mp3`;
}

export function buildMp3QuranChapterUrl(reciter: QariProfile, surah: number): string {
  const sss = String(Math.max(1, Math.trunc(surah))).padStart(3, '0');
  const base = (reciter.mp3QuranBaseUrl ?? '').replace(/\/+$/, '');
  return `${base}/${sss}.mp3`;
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

interface QuranComTimestampsResponse {
  audio_file?: {
    timestamps?: {
      verse_key?: string;
      timestamp_from?: number;
      timestamp_to?: number;
      segments?: number[][];
    }[];
  };
}

interface Mp3QuranTimingItem {
  ayah?: number;
  start_time?: number;
  end_time?: number;
}

export function normalizeQuranComSurahSegments(
  payload: QuranComTimestampsResponse
): SurahWordSegmentsMap {
  const result: SurahWordSegmentsMap = {};
  const list = payload?.audio_file?.timestamps;
  if (!Array.isArray(list)) return result;

  for (const entry of list) {
    const key = entry?.verse_key;
    const from = entry?.timestamp_from;
    const to = entry?.timestamp_to;
    const rawSegs = entry?.segments;
    if (
      typeof key !== 'string' ||
      typeof from !== 'number' ||
      typeof to !== 'number' ||
      !Array.isArray(rawSegs) ||
      to <= from
    ) {
      continue;
    }
    const span = to - from;
    const normalized: NormalizedWordSegment[] = [];
    for (const seg of rawSegs) {
      if (!Array.isArray(seg) || seg.length < 3) continue;
      const wordIdx = Math.trunc(seg[0]!);
      const sMs = seg[1]!;
      const eMs = seg[2]!;
      if (!Number.isFinite(wordIdx) || !Number.isFinite(sMs) || !Number.isFinite(eMs) || wordIdx <= 0) {
        continue;
      }
      const startFrac = Math.max(0, Math.min(1, (sMs - from) / span));
      const endFrac = Math.max(startFrac, Math.min(1, (eMs - from) / span));
      normalized.push([wordIdx, Number(startFrac.toFixed(4)), Number(endFrac.toFixed(4))]);
    }
    if (normalized.length > 0) {
      result[key] = normalized;
    }
  }
  return result;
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

function bareArabicWeight(text: string): number {
  const stripped = text.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED۞\s]/g, '');
  return Math.max(2, stripped.length + 1);
}

/**
 * Resolves the active 1-based word index inside `(surah, ayah)` at normalized
 * playback fraction `progress01` (`0..1`), preferring real Quran.com segments
 * when cached and falling back to Arabic glyph-length-weighted interpolation.
 */
export function resolveWordForProgress(
  surah: number,
  ayah: number,
  progress01: number,
  segments?: readonly NormalizedWordSegment[]
): { surah: number; ayah: number; word: number } | null {
  const tokens = getTokensForAyah(surah, ayah);
  if (tokens.length === 0) return null;

  const clamped = Math.max(0, Math.min(0.999999, progress01));

  let targetWordIndex: number | null = null;

  if (segments && segments.length > 0) {
    let matched: NormalizedWordSegment | undefined = segments.find(
      (s) => clamped >= s[1] && clamped <= s[2]
    );
    if (!matched) {
      if (clamped < segments[0]![1]) {
        matched = segments[0];
      } else {
        for (let i = segments.length - 1; i >= 0; i--) {
          if (segments[i]![1] <= clamped) {
            matched = segments[i];
            break;
          }
        }
      }
    }
    if (matched) {
      targetWordIndex = matched[0];
    }
  }

  if (targetWordIndex !== null) {
    const exact = tokens.find(
      (t) => targetWordIndex! >= t.word && targetWordIndex! <= (t.wordEnd ?? t.word)
    );
    if (exact) {
      return { surah, ayah, word: exact.word };
    }
    const clampedIdx = Math.max(
      0,
      Math.min(tokens.length - 1, targetWordIndex - 1)
    );
    return { surah, ayah, word: tokens[clampedIdx]!.word };
  }

  const weights = tokens.map((t) => bareArabicWeight(t.text));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1;
  let acc = 0;
  for (let i = 0; i < tokens.length; i++) {
    acc += weights[i]! / totalWeight;
    if (clamped < acc || i === tokens.length - 1) {
      return { surah, ayah, word: tokens[i]!.word };
    }
  }
  return { surah, ayah, word: tokens[tokens.length - 1]!.word };
}

/**
 * Manages permanent offline MP3 storage in `Paths.document/qari/<reciterId>/...`
 * (with fallback read support from legacy `Paths.cache/qari`), plus cached
 * word-by-word segment JSONs and chapter ayah timings.
 */
export class QariAudioCache {
  private readonly fs: QariCacheFileSystem;
  private readonly inFlight = new Map<string, Promise<string>>();
  private readonly wordSegMemCache = new Map<string, SurahWordSegmentsMap>();
  private readonly wordSegInFlight = new Map<string, Promise<SurahWordSegmentsMap | null>>();
  private readonly timingMemCache = new Map<string, ChapterAyahTiming[]>();
  private readonly timingInFlight = new Map<string, Promise<ChapterAyahTiming[] | null>>();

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

  getAyahFileUri(reciterId: string, surah: number, ayah: number): string {
    return `${this.getReciterDirUri(reciterId)}/${surah}_${ayah}.mp3`;
  }

  getSurahFileUri(reciterId: string, surah: number): string {
    return `${this.getReciterDirUri(reciterId)}/surah_${surah}.mp3`;
  }

  getWordSegmentsFileUri(reciterId: string, surah: number): string {
    return `${this.getReciterDirUri(reciterId)}/segments_${surah}.json`;
  }

  getAyahTimingFileUri(reciterId: string, surah: number): string {
    return `${this.getReciterDirUri(reciterId)}/ayah_timing_${surah}.json`;
  }

  getCachedUri(reciterId: string, surah: number, ayah: number): string | null {
    const primary = this.getAyahFileUri(reciterId, surah, ayah);
    if (this.fs.exists(primary) && this.fs.sizeOf(primary) >= MIN_VALID_MP3_BYTES) {
      return primary;
    }
    const legacyDir = this.getLegacyReciterDirUri(reciterId);
    if (legacyDir) {
      const legacy = `${legacyDir}/${surah}_${ayah}.mp3`;
      if (this.fs.exists(legacy) && this.fs.sizeOf(legacy) >= MIN_VALID_MP3_BYTES) {
        return legacy;
      }
    }
    return null;
  }

  getCachedSurahUri(reciterId: string, surah: number): string | null {
    const primary = this.getSurahFileUri(reciterId, surah);
    if (this.fs.exists(primary) && this.fs.sizeOf(primary) >= MIN_VALID_MP3_BYTES) {
      return primary;
    }
    return null;
  }

  getCachedWordSegments(reciterId: string, surah: number): SurahWordSegmentsMap | null {
    const memKey = `${reciterId}:${surah}`;
    const inMem = this.wordSegMemCache.get(memKey);
    if (inMem) return inMem;

    const uri = this.getWordSegmentsFileUri(reciterId, surah);
    const raw = this.fs.readTextIfExists?.(uri);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as SurahWordSegmentsMap;
      if (parsed && typeof parsed === 'object') {
        this.wordSegMemCache.set(memKey, parsed);
        return parsed;
      }
    } catch {
      // Corrupt sidecar; re-fetch when online
    }
    return null;
  }

  async ensureWordSegmentsCached(reciterId: string, surah: number): Promise<SurahWordSegmentsMap | null> {
    const existing = this.getCachedWordSegments(reciterId, surah);
    if (existing) return existing;

    const reciter = getQariById(reciterId);
    if (!reciter.quranComRecitationId) return null;

    const memKey = `${reciter.id}:${surah}`;
    const inflight = this.wordSegInFlight.get(memKey);
    if (inflight) return inflight;

    const job = (async (): Promise<SurahWordSegmentsMap | null> => {
      try {
        const fetcher = this.fs.fetchJson ?? (async <T,>(url: string) => {
          const r = await fetch(url);
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return (await r.json()) as T;
        });
        const url = `https://api.quran.com/api/v4/chapter_recitations/${reciter.quranComRecitationId}/${surah}?segments=true`;
        const json = await fetcher<QuranComTimestampsResponse>(url);
        const normalized = normalizeQuranComSurahSegments(json);
        if (Object.keys(normalized).length > 0) {
          this.wordSegMemCache.set(memKey, normalized);
          this.fs.ensureDirectory(this.getReciterDirUri(reciter.id));
          this.fs.writeText?.(
            this.getWordSegmentsFileUri(reciter.id, surah),
            JSON.stringify(normalized)
          );
          return normalized;
        }
        return null;
      } catch {
        return null;
      }
    })();

    this.wordSegInFlight.set(memKey, job);
    try {
      return await job;
    } finally {
      this.wordSegInFlight.delete(memKey);
    }
  }

  getCachedChapterTimings(reciterId: string, surah: number): ChapterAyahTiming[] | null {
    const memKey = `${reciterId}:${surah}`;
    const inMem = this.timingMemCache.get(memKey);
    if (inMem) return inMem;

    const raw = this.fs.readTextIfExists?.(this.getAyahTimingFileUri(reciterId, surah));
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as ChapterAyahTiming[];
      if (Array.isArray(parsed)) {
        this.timingMemCache.set(memKey, parsed);
        return parsed;
      }
    } catch {
      // Ignore corrupt timing file
    }
    return null;
  }

  async ensureChapterTimingsCached(
    reciterId: string,
    surah: number
  ): Promise<ChapterAyahTiming[] | null> {
    const existing = this.getCachedChapterTimings(reciterId, surah);
    if (existing) return existing;

    const reciter = getQariById(reciterId);
    if (reciter.sourceType !== 'mp3quran-chapter' || !reciter.supportsAyahTiming || !reciter.mp3QuranReadId) {
      return null;
    }

    const memKey = `${reciter.id}:${surah}`;
    const inflight = this.timingInFlight.get(memKey);
    if (inflight) return inflight;

    const job = (async (): Promise<ChapterAyahTiming[] | null> => {
      try {
        const fetcher = this.fs.fetchJson ?? (async <T,>(url: string) => {
          const r = await fetch(url);
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return (await r.json()) as T;
        });
        const url = `https://www.mp3quran.net/api/v3/ayat_timing?surah=${surah}&read=${reciter.mp3QuranReadId}`;
        const list = await fetcher<Mp3QuranTimingItem[]>(url);
        if (!Array.isArray(list) || list.length === 0) return null;
        const timings: ChapterAyahTiming[] = [];
        for (const item of list) {
          if (
            typeof item.ayah === 'number' &&
            item.ayah >= 1 &&
            typeof item.start_time === 'number' &&
            typeof item.end_time === 'number' &&
            item.end_time > item.start_time
          ) {
            timings.push({
              ayah: Math.trunc(item.ayah),
              startMs: Math.max(0, Math.trunc(item.start_time)),
              endMs: Math.trunc(item.end_time),
            });
          }
        }
        if (timings.length > 0) {
          timings.sort((a, b) => a.ayah - b.ayah);
          this.timingMemCache.set(memKey, timings);
          this.fs.ensureDirectory(this.getReciterDirUri(reciter.id));
          this.fs.writeText?.(
            this.getAyahTimingFileUri(reciter.id, surah),
            JSON.stringify(timings)
          );
          return timings;
        }
        return null;
      } catch {
        return null;
      }
    })();

    this.timingInFlight.set(memKey, job);
    try {
      return await job;
    } finally {
      this.timingInFlight.delete(memKey);
    }
  }

  async ensureCached(
    reciterId: string,
    surah: number,
    ayah: number
  ): Promise<{ uri: string; fromCache: boolean }> {
    const existing = this.getCachedUri(reciterId, surah, ayah);
    if (existing) {
      return { uri: existing, fromCache: true };
    }

    const key = buildAyahAudioKey(reciterId, surah, ayah);
    const activeJob = this.inFlight.get(key);
    if (activeJob) {
      const uri = await activeJob;
      return { uri, fromCache: false };
    }

    const reciter = getQariById(reciterId);
    const destUri = this.getAyahFileUri(reciter.id, surah, ayah);
    const dirUri = this.getReciterDirUri(reciter.id);
    const url = buildEveryAyahUrl(reciter, surah, ayah);

    const job = (async () => {
      this.fs.ensureDirectory(dirUri);
      try {
        await this.fs.downloadAtomically(url, destUri);
        return destUri;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/network|offline|internet|unable|failed to connect|enotfound|timed out/i.test(msg)) {
          throw new OfflineAudioUnavailableError();
        }
        throw new OfflineAudioUnavailableError(
          `Unable to load ayah ${surah}:${ayah} audio (${msg}). Check connection or try another Qari.`
        );
      }
    })();

    this.inFlight.set(key, job);
    try {
      const uri = await job;
      return { uri, fromCache: false };
    } finally {
      this.inFlight.delete(key);
    }
  }

  async ensureSurahChapterCached(
    reciterId: string,
    surah: number
  ): Promise<{ uri: string; fromCache: boolean }> {
    const reciter = getQariById(reciterId);
    if (!isSurahSupportedByQari(reciter, surah)) {
      const surahName = getSurahMeta(surah)?.nameSimple ?? `Surah ${surah}`;
      throw new OfflineAudioUnavailableError(
        `${reciter.shortName} does not include ${surahName} (${surah}). Choose another reciter for this surah.`
      );
    }

    const existing = this.getCachedSurahUri(reciter.id, surah);
    if (existing) {
      return { uri: existing, fromCache: true };
    }

    const key = buildSurahAudioKey(reciter.id, surah);
    const activeJob = this.inFlight.get(key);
    if (activeJob) {
      const uri = await activeJob;
      return { uri, fromCache: false };
    }

    const destUri = this.getSurahFileUri(reciter.id, surah);
    const dirUri = this.getReciterDirUri(reciter.id);
    const url = buildMp3QuranChapterUrl(reciter, surah);

    const job = (async () => {
      this.fs.ensureDirectory(dirUri);
      try {
        await this.fs.downloadAtomically(url, destUri);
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

    this.inFlight.set(key, job);
    try {
      const uri = await job;
      return { uri, fromCache: false };
    } finally {
      this.inFlight.delete(key);
    }
  }

  /**
   * Synchronous fast-path check for word segments in RAM/disk without blocking on network.
   */
  getWordSegmentsForAyah(
    reciterId: string,
    surah: number,
    ayah: number
  ): NormalizedWordSegment[] | undefined {
    return this.getCachedWordSegments(reciterId, surah)?.[`${surah}:${ayah}`];
  }

  /**
   * Synchronous fast-path returning locally cached audio + timings so gapless
   * playback switches without showing a loading state or awaiting promises.
   */
  resolveCachedFast(
    reciterId: string,
    surah: number,
    ayah: number
  ): ResolvedAudioSource | null {
    const reciter = getQariById(reciterId);
    if (reciter.sourceType === 'mp3quran-chapter') {
      if (!isSurahSupportedByQari(reciter, surah)) return null;
      const uri = this.getCachedSurahUri(reciter.id, surah);
      if (!uri) return null;
      const timings = reciter.supportsAyahTiming
        ? this.getCachedChapterTimings(reciter.id, surah)
        : null;
      if (reciter.supportsAyahTiming && !timings) return null;
      const entry = timings?.find((t) => t.ayah === ayah) ?? null;
      if (reciter.supportsAyahTiming && !entry) return null;
      return {
        kind: 'chapter-file',
        uri,
        fromCache: true,
        ayahStartMs: entry?.startMs ?? null,
        ayahEndMs: entry?.endMs ?? null,
        supportsAyahTiming: Boolean(reciter.supportsAyahTiming && entry),
      };
    }

    const uri = this.getCachedUri(reciter.id, surah, ayah);
    if (!uri) return null;
    const cachedMap = this.getCachedWordSegments(reciter.id, surah);
    if (!cachedMap && reciter.quranComRecitationId) {
      void this.ensureWordSegmentsCached(reciter.id, surah);
    }
    return {
      kind: 'ayah-file',
      uri,
      fromCache: true,
      wordSegments: cachedMap?.[`${surah}:${ayah}`],
    };
  }

  /**
   * Resolves the audio file, timings, and word segments for `(reciterId, surah, ayah)`.
   * Never blocks audio playback waiting on remote word-segment JSON fetches.
   */
  async resolveAudioForAyah(
    reciterId: string,
    surah: number,
    ayah: number
  ): Promise<ResolvedAudioSource> {
    const reciter = getQariById(reciterId);

    if (reciter.sourceType === 'mp3quran-chapter') {
      if (!isSurahSupportedByQari(reciter, surah)) {
        const surahName = getSurahMeta(surah)?.nameSimple ?? `Surah ${surah}`;
        throw new OfflineAudioUnavailableError(
          `${reciter.shortName} does not include ${surahName} (${surah}). Choose another reciter for this surah.`
        );
      }

      const cachedUri = this.getCachedSurahUri(reciter.id, surah);
      const timings = reciter.supportsAyahTiming
        ? await this.ensureChapterTimingsCached(reciter.id, surah)
        : null;
      const entry = timings?.find((t) => t.ayah === ayah) ?? null;

      if (!cachedUri && reciter.supportsAyahTiming && !timings) {
        throw new OfflineAudioUnavailableError(
          `Unable to load ${reciter.shortName} Surah ${surah} timings. Check connection or download Surah for offline use.`
        );
      }

      const uri = cachedUri ?? buildMp3QuranChapterUrl(reciter, surah);
      return {
        kind: 'chapter-file',
        uri,
        fromCache: cachedUri !== null,
        ayahStartMs: entry?.startMs ?? null,
        ayahEndMs: entry?.endMs ?? null,
        supportsAyahTiming: Boolean(reciter.supportsAyahTiming && entry),
      };
    }

    const audio = await this.ensureCached(reciter.id, surah, ayah);
    // Non-blocking background word-segment fetch: fallback glyph timing activates immediately.
    const cachedMap = this.getCachedWordSegments(reciter.id, surah);
    if (!cachedMap && reciter.quranComRecitationId) {
      void this.ensureWordSegmentsCached(reciter.id, surah);
    }
    const wordSegments = cachedMap?.[`${surah}:${ayah}`];
    return {
      kind: 'ayah-file',
      uri: audio.uri,
      fromCache: audio.fromCache,
      wordSegments,
    };
  }

  async prefetch(
    reciterId: string,
    ayahs: readonly { surah: number; ayah: number }[]
  ): Promise<void> {
    const reciter = getQariById(reciterId);
    if (reciter.sourceType === 'mp3quran-chapter') {
      if (!reciter.supportsAyahTiming) return;
      const surahs = [...new Set(ayahs.map((a) => a.surah))];
      for (const s of surahs) {
        if (!isSurahSupportedByQari(reciter, s)) continue;
        try {
          await this.ensureChapterTimingsCached(reciter.id, s);
        } catch {
          // Prefetch is best-effort
        }
      }
      return;
    }

    const warmedSurahs = new Set<number>();
    const pending: { surah: number; ayah: number }[] = [];
    for (const item of ayahs) {
      if (!warmedSurahs.has(item.surah)) {
        warmedSurahs.add(item.surah);
        if (!this.getCachedWordSegments(reciter.id, item.surah)) {
          void this.ensureWordSegmentsCached(reciter.id, item.surah);
        }
      }
      if (!this.getCachedUri(reciter.id, item.surah, item.ayah)) {
        pending.push(item);
      }
    }

    let cursor = 0;
    const worker = async () => {
      while (cursor < pending.length) {
        const next = pending[cursor++];
        if (!next) return;
        try {
          await this.ensureCached(reciter.id, next.surah, next.ayah);
        } catch {
          // Prefetch is best-effort
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(2, pending.length) }, () => worker())
    );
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

    if (reciter.sourceType === 'mp3quran-chapter') {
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

    let cachedTracks = 0;
    let bytes = 0;
    if (fileMap) {
      for (let ayah = 1; ayah <= verses; ayah++) {
        const size = fileMap.get(`${surah}_${ayah}.mp3`);
        if (size !== undefined && size >= MIN_VALID_MP3_BYTES) {
          cachedTracks += 1;
          bytes += size;
        }
      }
    } else {
      for (let ayah = 1; ayah <= verses; ayah++) {
        const uri = this.getCachedUri(reciter.id, surah, ayah);
        if (uri) {
          cachedTracks += 1;
          bytes += this.fs.sizeOf(uri);
        }
      }
    }
    return {
      surah,
      cachedTracks,
      totalTracks: verses,
      isComplete: verses > 0 && cachedTracks === verses,
      bytes,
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
      if (reciter.sourceType === 'mp3quran-chapter') {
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
      } else {
        totalTracks += ch.versesCount;
        let surahCached = 0;
        if (fileMap) {
          for (let ayah = 1; ayah <= ch.versesCount; ayah++) {
            const size = fileMap.get(`${ch.id}_${ayah}.mp3`);
            if (size !== undefined && size >= MIN_VALID_MP3_BYTES) {
              surahCached += 1;
              bytes += size;
            }
          }
        } else {
          for (let ayah = 1; ayah <= ch.versesCount; ayah++) {
            const uri = this.getCachedUri(reciter.id, ch.id, ayah);
            if (uri) {
              surahCached += 1;
              bytes += this.fs.sizeOf(uri);
            }
          }
        }
        cachedTracks += surahCached;
        if (ch.versesCount > 0 && surahCached === ch.versesCount) {
          cachedSurahs += 1;
        }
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

    if (reciter.sourceType === 'mp3quran-chapter') {
      const existing = this.getCachedSurahUri(reciter.id, surah);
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
      if (!existing && !options?.signal?.aborted) {
        try {
          const res = await this.ensureSurahChapterCached(reciter.id, surah);
          completed = 1;
          bytes = this.fs.sizeOf(res.uri);
        } catch {
          failed = 1;
        }
      }
      if (reciter.supportsAyahTiming && !options?.signal?.aborted) {
        await this.ensureChapterTimingsCached(reciter.id, surah);
      }
      return emit(false);
    }

    const total = meta.versesCount;
    let completed = 0;
    let failed = 0;
    let bytes = 0;
    const pendingAyahs: number[] = [];

    for (let ayah = 1; ayah <= total; ayah++) {
      const existing = this.getCachedUri(reciter.id, surah, ayah);
      if (existing) {
        completed += 1;
        bytes += this.fs.sizeOf(existing);
      } else {
        pendingAyahs.push(ayah);
      }
    }

    const emit = (active: boolean): QariDownloadProgress => {
      const snap: QariDownloadProgress = {
        reciterId: reciter.id,
        scope: 'surah',
        surahId: surah,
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

    emit(pendingAyahs.length > 0);
    if (reciter.quranComRecitationId && !options?.signal?.aborted) {
      void this.ensureWordSegmentsCached(reciter.id, surah);
    }

    let cursor = 0;
    const concurrency = 4;
    const worker = async () => {
      while (!options?.signal?.aborted) {
        const idx = cursor++;
        if (idx >= pendingAyahs.length) return;
        const ayah = pendingAyahs[idx]!;
        try {
          const res = await this.ensureCached(reciter.id, surah, ayah);
          completed += 1;
          bytes += this.fs.sizeOf(res.uri);
        } catch {
          failed += 1;
        }
        emit(true);
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(concurrency, pendingAyahs.length) }, () => worker())
    );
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

    if (reciter.sourceType === 'mp3quran-chapter') {
      const total = chapters.length;
      let completed = 0;
      let failed = 0;
      let bytes = 0;
      const pending: number[] = [];

      for (const ch of chapters) {
        const existing = this.getCachedSurahUri(reciter.id, ch.id);
        if (existing) {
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
            if (reciter.supportsAyahTiming && !options?.signal?.aborted) {
              await this.ensureChapterTimingsCached(reciter.id, surah);
            }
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

    let total = 0;
    let completed = 0;
    let failed = 0;
    let bytes = 0;
    const pendingTasks: { surah: number; ayah: number }[] = [];

    for (const ch of chapters) {
      total += ch.versesCount;
      for (let ayah = 1; ayah <= ch.versesCount; ayah++) {
        const existing = this.getCachedUri(reciter.id, ch.id, ayah);
        if (existing) {
          completed += 1;
          bytes += this.fs.sizeOf(existing);
        } else {
          pendingTasks.push({ surah: ch.id, ayah });
        }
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

    emit(pendingTasks.length > 0);
    const warmedSegs = new Set<number>();
    let cursor = 0;
    let lastEmitAt = 0;
    const concurrency = 4;

    const worker = async () => {
      while (!options?.signal?.aborted) {
        const idx = cursor++;
        if (idx >= pendingTasks.length) return;
        const item = pendingTasks[idx]!;
        if (reciter.quranComRecitationId && !warmedSegs.has(item.surah)) {
          warmedSegs.add(item.surah);
          void this.ensureWordSegmentsCached(reciter.id, item.surah);
        }
        try {
          const res = await this.ensureCached(reciter.id, item.surah, item.ayah);
          completed += 1;
          bytes += this.fs.sizeOf(res.uri);
        } catch {
          failed += 1;
        }
        const now = Date.now();
        if (now - lastEmitAt >= 180 || completed + failed === total) {
          lastEmitAt = now;
          emit(true);
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(concurrency, pendingTasks.length) }, () => worker())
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
    for (const key of this.wordSegMemCache.keys()) {
      if (key.startsWith(`${reciterId}:`)) this.wordSegMemCache.delete(key);
    }
    for (const key of this.timingMemCache.keys()) {
      if (key.startsWith(`${reciterId}:`)) this.timingMemCache.delete(key);
    }
  }
}
