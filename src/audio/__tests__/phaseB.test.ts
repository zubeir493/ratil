import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_QARI_ID,
  OfflineAudioUnavailableError,
  QARI_CATALOG,
  QariAudioCache,
  buildAyahAudioKey,
  buildAyahPlaybackQueue,
  buildEveryAyahUrl,
  buildMp3QuranChapterUrl,
  getQariById,
  isSurahSupportedByQari,
  normalizeQuranComSurahSegments,
  resolveWordForProgress,
  type QariCacheFileSystem,
} from '@/audio/qariAudio';
import {
  CONTINUOUS_HANDOFF_LEAD_MS,
  collectUpcomingQueueTargets,
  computeContinuousHandoffDelayMs,
  computeEchoPauseDurationMs,
  computeNextPlaybackStep,
} from '@/audio/qariPlaybackEngine';
import { getMushafPage, getPageAyahRanges, getSurahList } from '@/data/mushafRepository';
import { measureMushaf } from '@/ui/components/mushafGeometry';
import {
  createMushafHtml,
  mushafAppearanceScript,
  mushafLayoutScript,
} from '@/ui/components/mushafHtml';
import { THEMES } from '@/ui/theme';

function createMemoryQariFs(): {
  fs: QariCacheFileSystem;
  files: Map<string, number>;
  texts: Map<string, string>;
  downloadCount: () => number;
  setOffline: (offline: boolean) => void;
  setJsonMock: (responder: (url: string) => unknown) => void;
} {
  const files = new Map<string, number>();
  const texts = new Map<string, string>();
  let downloads = 0;
  let offline = false;
  let jsonResponder: ((url: string) => unknown) | null = null;

  const fs: QariCacheFileSystem = {
    getCacheBaseUri: () => 'file:///mock/document/qari',
    getFallbackCacheBaseUri: () => 'file:///mock/legacy-cache/qari',
    ensureDirectory: () => {},
    exists: (uri) => files.has(uri) || texts.has(uri),
    sizeOf: (uri) => files.get(uri) ?? 0,
    deleteIfExists: (uri) => {
      files.delete(uri);
      texts.delete(uri);
    },
    deleteDirectoryIfExists: (dirUri) => {
      const prefix = `${dirUri.replace(/\/+$/, '')}/`;
      for (const key of files.keys()) {
        if (key.startsWith(prefix)) files.delete(key);
      }
      for (const key of texts.keys()) {
        if (key.startsWith(prefix)) texts.delete(key);
      }
    },
    listDirectoryFiles: (dirUri) => {
      const prefix = `${dirUri.replace(/\/+$/, '')}/`;
      const out: { name: string; size: number }[] = [];
      for (const [key, size] of files.entries()) {
        if (key.startsWith(prefix)) {
          out.push({ name: key.slice(prefix.length), size });
        }
      }
      return out;
    },
    readTextIfExists: (uri) => texts.get(uri) ?? null,
    writeText: (uri, content) => {
      texts.set(uri, content);
    },
    async downloadAtomically(_url, destinationUri) {
      downloads += 1;
      await new Promise((r) => setTimeout(r, 4));
      if (offline) {
        throw new Error('Network request failed: offline');
      }
      files.set(destinationUri, 24_000);
    },
    async fetchJson<T>(url: string) {
      if (offline) throw new Error('offline');
      if (jsonResponder) return jsonResponder(url) as T;
      return {} as T;
    },
  };

  return {
    fs,
    files,
    texts,
    downloadCount: () => downloads,
    setOffline: (val) => {
      offline = val;
    },
    setJsonMock: (responder) => {
      jsonResponder = responder;
    },
  };
}

describe('Phase B: Qari Catalog, Offline Downloads, Word Segments & Playback Engine', () => {
  it('excludes Alafasy, includes requested reciters, and builds EveryAyah + MP3Quran URLs', () => {
    for (const id of ['alafasy', 'ahmad_taleb', 'ayyub', 'luhaidan', 'sudais']) {
      expect(QARI_CATALOG.some((q) => q.id === id)).toBe(false);
      expect(getQariById(id).id).toBe(DEFAULT_QARI_ID);
    }
    expect(getQariById('shuraim').everyAyahFolder).toBe('Saood_ash-Shuraym_128kbps');
    for (const [id, folder] of [
      ['tunaiji', 'khalefa_al_tunaiji_64kbps'],
      ['basfar', 'Abdullah_Basfar_192kbps'],
      ['shatri', 'Abu_Bakr_Ash-Shaatree_128kbps'],
    ] as const) {
      const qari = getQariById(id);
      expect(qari).toMatchObject({ id, sourceType: 'everyayah' });
      expect(buildEveryAyahUrl(qari, 114, 6)).toBe(`https://everyayah.com/data/${folder}/114006.mp3`);
    }

    const husary = getQariById(DEFAULT_QARI_ID);
    expect(buildEveryAyahUrl(husary, 2, 255)).toBe(
      'https://everyayah.com/data/Husary_128kbps/002255.mp3'
    );
    const chapterReciter = {
      ...husary,
      sourceType: 'mp3quran-chapter' as const,
      mp3QuranBaseUrl: 'https://audio.example.test/reciter/',
      availableSurahs: [1, 18],
    };
    expect(buildMp3QuranChapterUrl(chapterReciter, 18)).toBe('https://audio.example.test/reciter/018.mp3');
    expect(isSurahSupportedByQari(chapterReciter, 9)).toBe(false);
    expect(isSurahSupportedByQari(chapterReciter, 18)).toBe(true);

    const page604Segments = getPageAyahRanges(getMushafPage(604));
    const { queue, initialIndex } = buildAyahPlaybackQueue(page604Segments, {
      surah: 113,
      ayah: 2,
    });
    expect(queue).toHaveLength(15);
    expect(queue[initialIndex]).toEqual({ surah: 113, ayah: 2, page: 604 });
    expect(queue[queue.length - 1]).toEqual({ surah: 114, ayah: 6, page: 604 });
  });

  it('stores permanent offline audio, deduplicates fetches, and supports Surah & Whole Quran downloads + cleanup', async () => {
    const mem = createMemoryQariFs();
    const cache = new QariAudioCache(mem.fs);

    const [first, second] = await Promise.all([
      cache.ensureCached('husary', 1, 2),
      cache.ensureCached('husary', 1, 2),
    ]);
    expect(first.uri).toBe('file:///mock/document/qari/husary/1_2.mp3');
    expect(second.uri).toBe(first.uri);
    expect(mem.downloadCount()).toBe(1);

    // Download rest of Al-Fatihah (1:1..1:7): skips 1:2 already downloaded
    const surahProgress = await cache.downloadSurah('husary', 1);
    expect(surahProgress.completed).toBe(7);
    expect(surahProgress.total).toBe(7);
    expect(mem.downloadCount()).toBe(7); // 1 earlier + 6 remaining
    expect(cache.getSurahDownloadStats('husary', 1).isComplete).toBe(true);

    // Offline replay succeeds for cached ayahs
    mem.setOffline(true);
    const offlineHit = await cache.ensureCached('husary', 1, 5);
    expect(offlineHit.fromCache).toBe(true);
    await expect(cache.ensureCached('husary', 2, 1)).rejects.toBeInstanceOf(
      OfflineAudioUnavailableError
    );

    // Deleting reciter storage clears everything cleanly
    cache.deleteReciterDownloads('husary');
    expect(cache.getSurahDownloadStats('husary', 1).cachedTracks).toBe(0);
  });

  it('downloads missing ayahs and skips cached tracks for Whole Quran downloads', async () => {
    const mem = createMemoryQariFs();
    const cache = new QariAudioCache(mem.fs);
    const reciterId = 'shatri';
    for (const { id, versesCount } of getSurahList()) {
      if (id === 114) continue;
      for (let ayah = 1; ayah <= versesCount; ayah++) {
        mem.files.set(`${mem.fs.getCacheBaseUri()}/${buildAyahAudioKey(reciterId, id, ayah)}`, 24_000);
      }
    }
    const progressEvents: number[] = [];

    const stats = await cache.downloadWholeQuran(reciterId, {
      onProgress: (p) => progressEvents.push(p.completed),
    });

    expect(stats.total).toBe(6236);
    expect(stats.completed).toBe(6236);
    expect(stats.failed).toBe(0);
    expect(progressEvents[0]).toBe(6230);
    expect(mem.downloadCount()).toBe(6);
    expect(cache.getWholeQuranDownloadStats(reciterId).isComplete).toBe(true);

    const before = mem.downloadCount();
    const stats2 = await cache.downloadWholeQuran(reciterId);
    expect(stats2.completed).toBe(6236);
    expect(mem.downloadCount()).toBe(before);
  });

  it('resolves word-by-word cursor via normalized Quran.com segments AND glyph-length fallback', () => {
    const normalized = normalizeQuranComSurahSegments({
      audio_file: {
        timestamps: [
          {
            verse_key: '1:1',
            timestamp_from: 1000,
            timestamp_to: 5000,
            segments: [
              [1, 1000, 1800],
              [2, 1800, 2800],
              [3, 2800, 3800],
              [4, 3800, 4800],
            ],
          },
        ],
      },
    });

    const segs = normalized['1:1'];
    expect(segs).toBeDefined();
    expect(resolveWordForProgress(1, 1, 0.05, segs)).toEqual({ surah: 1, ayah: 1, word: 1 });
    expect(resolveWordForProgress(1, 1, 0.35, segs)).toEqual({ surah: 1, ayah: 1, word: 2 });
    expect(resolveWordForProgress(1, 1, 0.6, segs)).toEqual({ surah: 1, ayah: 1, word: 3 });
    expect(resolveWordForProgress(1, 1, 0.85, segs)).toEqual({ surah: 1, ayah: 1, word: 4 });

    // Proportional glyph-weighted fallback without segments
    expect(resolveWordForProgress(1, 1, 0.0)).toEqual({ surah: 1, ayah: 1, word: 1 });
    expect(resolveWordForProgress(1, 1, 0.99)).toEqual({ surah: 1, ayah: 1, word: 4 });
  });

  it('steps through per-ayah repeats (1x, 3x, infinity) and range looping accurately', () => {
    expect(
      computeNextPlaybackStep({
        queueIndex: 0,
        queueLength: 4,
        ayahRepetition: 2,
        repeatPerAyah: 3,
        loopRange: false,
      })
    ).toEqual({ action: 'repeat-ayah', nextQueueIndex: 0, nextAyahRepetition: 3 });

    expect(
      computeNextPlaybackStep({
        queueIndex: 3,
        queueLength: 4,
        ayahRepetition: 1,
        repeatPerAyah: 1,
        loopRange: true,
      })
    ).toEqual({ action: 'wrap-range', nextQueueIndex: 0, nextAyahRepetition: 1 });

    expect(computeEchoPauseDurationMs(4.0, 1.0)).toBe(4000);
    expect(computeEchoPauseDurationMs(4.0, 1.25)).toBe(3200);
    expect(computeEchoPauseDurationMs(0.4, 1.0)).toBe(1200);
    expect(computeEchoPauseDurationMs(30.0, 0.75)).toBe(20000);

    // Continuous handoff lookahead scheduling respects echo pause, speed scaling, and lead window
    expect(
      computeContinuousHandoffDelayMs({
        currentTimeSec: 3.0,
        durationSec: 4.0,
        playbackRate: 1.0,
        echoPauseEnabled: false,
        hasNextStep: true,
      })
    ).toBeNull();
    expect(
      computeContinuousHandoffDelayMs({
        currentTimeSec: 3.9,
        durationSec: 4.0,
        playbackRate: 1.0,
        echoPauseEnabled: true,
        hasNextStep: true,
      })
    ).toBeNull();
    expect(
      computeContinuousHandoffDelayMs({
        currentTimeSec: 3.85,
        durationSec: 4.0,
        playbackRate: 1.0,
        echoPauseEnabled: false,
        hasNextStep: true,
      })
    ).toBe(150 - CONTINUOUS_HANDOFF_LEAD_MS);
    expect(
      computeContinuousHandoffDelayMs({
        currentTimeSec: 3.7,
        durationSec: 4.0,
        playbackRate: 1.5,
        echoPauseEnabled: false,
        hasNextStep: true,
      })
    ).toBe(200 - CONTINUOUS_HANDOFF_LEAD_MS);

    const sampleQueue = [
      { surah: 114, ayah: 1, page: 604 },
      { surah: 114, ayah: 2, page: 604 },
      { surah: 114, ayah: 3, page: 604 },
    ];
    expect(collectUpcomingQueueTargets(sampleQueue, 2, 2, false)).toEqual([]);
    expect(collectUpcomingQueueTargets(sampleQueue, 2, 2, true)).toEqual([
      { surah: 114, ayah: 1, page: 604 },
      { surah: 114, ayah: 2, page: 604 },
    ]);
  });

  it('highlights Listen word cursor with light-pink --locked cursor and zero underlines', () => {
    const page = getMushafPage(2);
    const geometry = measureMushaf(page, 390, 680);
    const html = createMushafHtml('test-font', geometry.words.map(({ token }) => token));
    expect(html).not.toContain('.hl.listening');

    const initialScript = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
    if (!initialScript) throw new Error('Missing Mushaf script');

    const createdHighlights: Array<{ className: string }> = [];
    const words = geometry.words.map(() => ({
      className: 'word',
      style: { top: '', setProperty: () => {} },
    }));
    const highlightsContainer = {
      textContent: '',
      style: { setProperty: () => {} },
      appendChild: (el: { className: string }) => createdHighlights.push(el),
    };
    const container = {
      children: words,
      className: '',
      style: { visibility: 'hidden', setProperty: () => {} },
    };
    const cursor = {
      className: '',
      offsetWidth: 0,
      style: { left: '', top: '', width: '', height: '', opacity: '', background: '' },
    };
    const context = {
      document: {
        getElementById: (id: string) =>
          id === 'highlights' ? highlightsContainer : id === 'cursor' ? cursor : container,
        createElement: () => ({ className: '', style: {} }),
        fonts: { load: async () => [{ status: 'loaded' }] },
      },
      window: {
        devicePixelRatio: 2,
        ReactNativeWebView: { postMessage: () => {} },
      },
      requestAnimationFrame: () => {},
    };
    runInNewContext(initialScript, context);

    // Highlight word 2 of 2:2 via active cursor state
    const states = geometry.words.map(({ token }) => ({
      visible: true,
      active: token.surah === 2 && token.ayah === 2 && token.word === 2,
      error: null,
      bookmarked: false,
    }));
    runInNewContext(
      mushafLayoutScript(geometry) + mushafAppearanceScript(THEMES.ivory, states),
      context
    );

    expect(createdHighlights.some((h) => h.className.includes('listening'))).toBe(false);
    expect(cursor.style.background).toBe(THEMES.ivory.lockedHighlight);
    expect(cursor.style.opacity).toBe('1');
  });

  it('resolves cached ayahs synchronously and never blocks playback on remote word-segment fetches', async () => {
    const mem = createMemoryQariFs();
    let listCalls = 0;
    let existsCalls = 0;
    const instrumentedFs: QariCacheFileSystem = {
      ...mem.fs,
      exists: (uri) => {
        existsCalls += 1;
        return mem.fs.exists(uri);
      },
      listDirectoryFiles: (dir) => {
        listCalls += 1;
        return mem.fs.listDirectoryFiles!(dir);
      },
    };
    mem.setJsonMock(async () => {
      await new Promise((r) => setTimeout(r, 250));
      return {};
    });

    const cache = new QariAudioCache(instrumentedFs);
    await cache.ensureCached('husary', 1, 1);

    // Synchronous fast-path finds cached track cleanly without async work
    const fast = cache.resolveCachedFast('husary', 1, 1);
    expect(fast?.kind).toBe('ayah-file');
    expect(fast?.fromCache).toBe(true);

    // Whole-Quran scan uses single directory listing rather than 6,236 exists probes
    existsCalls = 0;
    listCalls = 0;
    const stats = cache.getWholeQuranDownloadStats('husary');
    expect(stats.cachedTracks).toBe(1);
    expect(listCalls).toBe(2); // document dir + legacy cache dir
    expect(existsCalls).toBe(0);

    // resolveAudioForAyah does NOT wait 250ms for slow Quran.com segments API
    const t0 = Date.now();
    await cache.resolveAudioForAyah('husary', 1, 2);
    expect(Date.now() - t0).toBeLessThan(150);
  });
});
