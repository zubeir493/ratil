import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_QARI_ID,
  OfflineAudioUnavailableError,
  QARI_CATALOG,
  QariAudioCache,
  buildAyahPlaybackQueue,
  buildQdcChapterRecitationUrl,
  buildSurahAudioKey,
  getQariById,
  getTokensForAyah,
  isSurahSupportedByQari,
  parseQdcChapterRecitationResponse,
  resolveWordForTimestampMs,
  type QariCacheFileSystem,
  type RawWordSegmentMs,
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

  jsonResponder = (url: string) => {
    const match = /chapter_recitations\/(\d+)\/(\d+)/.exec(url);
    const recitationId = match ? Number(match[1]) : 6;
    const surah = match ? Number(match[2]) : 1;
    const surahMeta = getSurahList().find((s) => s.id === surah);
    const versesCount = surahMeta?.versesCount ?? 7;
    return {
      audio_file: {
        audio_url: `https://download.quranicaudio.com/qdc/mock/${recitationId}/${surah}.mp3`,
        timestamps: Array.from({ length: versesCount }, (_, idx) => {
          const ayah = idx + 1;
          const startMs = idx * 4000;
          return {
            verse_key: `${surah}:${ayah}`,
            timestamp_from: startMs,
            timestamp_to: startMs + 3900,
            segments: [
              [1, startMs, startMs + 900],
              [2, startMs + 900, startMs + 1900],
              [3, startMs + 1900, startMs + 2900],
              [4, startMs + 2900, startMs + 3800],
            ],
          };
        }),
      },
    };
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
  it('excludes Alafasy, basfar, muaiqly and verifies the 12 QDC reciters + chapter URLs', () => {
    expect(QARI_CATALOG).toHaveLength(12);
    for (const id of ['alafasy', 'ahmad_taleb', 'ayyub', 'luhaidan', 'basfar', 'muaiqly']) {
      expect(QARI_CATALOG.some((q) => q.id === id)).toBe(false);
      expect(getQariById(id).id).toBe(DEFAULT_QARI_ID);
    }

    const expectedCatalog: readonly [string, number, string][] = [
      ['husary', 6, 'Murattal'],
      ['husary-muallim', 12, 'Muallim'],
      ['minshawy', 9, 'Murattal'],
      ['minshawy-kids', 168, 'Kids Repeat'],
      ['abdulbasit', 2, 'Murattal'],
      ['abdulbasit-mujawwad', 1, 'Mujawwad'],
      ['shuraim', 10, 'Murattal'],
      ['shatri', 4, 'Murattal'],
      ['dussary', 97, 'Murattal'],
      ['tunaiji', 161, 'Murattal'],
      ['sudais', 3, 'Murattal'],
      ['rifai', 5, 'Murattal'],
    ];

    for (const [id, qdcId, style] of expectedCatalog) {
      const qari = getQariById(id);
      expect(qari).toMatchObject({
        id,
        sourceType: 'qdc-chapter',
        quranComRecitationId: qdcId,
        style,
        supportsAyahTiming: true,
      });
      expect(buildQdcChapterRecitationUrl(qari.quranComRecitationId, 18)).toBe(
        `https://api.quran.com/api/v4/chapter_recitations/${qdcId}/18?segments=true`
      );
      expect(isSurahSupportedByQari(qari, 18)).toBe(true);
    }

    const page604Segments = getPageAyahRanges(getMushafPage(604));
    const { queue, initialIndex } = buildAyahPlaybackQueue(page604Segments, {
      surah: 113,
      ayah: 2,
    });
    expect(queue).toHaveLength(15);
    expect(queue[initialIndex]).toEqual({ surah: 113, ayah: 2, page: 604 });
    expect(queue[queue.length - 1]).toEqual({ surah: 114, ayah: 6, page: 604 });
  });

  it('stores permanent offline QDC chapter MP3 + raw timing manifests, deduplicates fetches, and supports Surah cleanup', async () => {
    const mem = createMemoryQariFs();
    const cache = new QariAudioCache(mem.fs);

    const [first, second] = await Promise.all([
      cache.resolveAudioForAyah('husary', 1, 2),
      cache.resolveAudioForAyah('husary', 1, 5),
    ]);
    expect(first.kind).toBe('chapter-file');
    expect(first.uri).toBe('file:///mock/document/qari/husary/surah_1.mp3');
    expect(second.uri).toBe(first.uri);
    expect(first.ayahStartMs).toBe(4000);
    expect(first.ayahEndMs).toBe(7900);
    expect(first.wordSegments).toHaveLength(4);
    expect(mem.downloadCount()).toBe(1);

    // Surah 1 download sees surah_1.mp3 + timing_1.json already cached
    const surahProgress = await cache.downloadSurah('husary', 1);
    expect(surahProgress.completed).toBe(1);
    expect(surahProgress.total).toBe(1);
    expect(mem.downloadCount()).toBe(1);
    expect(cache.getSurahDownloadStats('husary', 1).isComplete).toBe(true);

    // Offline replay succeeds for cached surah 1 ayahs, rejects uncached surah 2
    mem.setOffline(true);
    const offlineHit = await cache.resolveAudioForAyah('husary', 1, 6);
    expect(offlineHit.fromCache).toBe(true);
    expect(offlineHit.ayahStartMs).toBe(20000);
    await expect(cache.resolveAudioForAyah('husary', 2, 1)).rejects.toBeInstanceOf(
      OfflineAudioUnavailableError
    );

    // Deleting reciter storage clears everything cleanly
    cache.deleteReciterDownloads('husary');
    expect(cache.getSurahDownloadStats('husary', 1).cachedTracks).toBe(0);
  });

  it('downloads missing chapter MP3s and skips cached chapters for Whole Quran downloads', async () => {
    const mem = createMemoryQariFs();
    const cache = new QariAudioCache(mem.fs);
    const reciterId = 'shatri';
    for (const { id } of getSurahList()) {
      if (id === 114) continue;
      mem.files.set(`${mem.fs.getCacheBaseUri()}/${buildSurahAudioKey(reciterId, id)}`, 24_000);
      mem.texts.set(
        `${mem.fs.getCacheBaseUri()}/${reciterId}/timing_${id}.json`,
        JSON.stringify({
          surah: id,
          recitationId: 4,
          audioUrl: `https://download.quranicaudio.com/qdc/mock/4/${id}.mp3`,
          ayahs: [],
        })
      );
    }
    const progressEvents: number[] = [];

    const stats = await cache.downloadWholeQuran(reciterId, {
      onProgress: (p) => progressEvents.push(p.completed),
    });

    expect(stats.total).toBe(114);
    expect(stats.completed).toBe(114);
    expect(stats.failed).toBe(0);
    expect(progressEvents[0]).toBe(113);
    expect(mem.downloadCount()).toBe(1);
    expect(cache.getWholeQuranDownloadStats(reciterId).isComplete).toBe(true);

    const before = mem.downloadCount();
    const stats2 = await cache.downloadWholeQuran(reciterId);
    expect(stats2.completed).toBe(114);
    expect(mem.downloadCount()).toBe(before);
  });

  it('resolves raw millisecond QDC word segments accurately (including wordEnd spans) and returns null without fallback when missing', () => {
    const manifest = parseQdcChapterRecitationResponse(
      {
        audio_file: {
          audio_url: 'https://download.quranicaudio.com/qdc/husary/murattal/1.mp3',
          timestamps: [
            {
              verse_key: '1:1',
              timestamp_from: 1000,
              timestamp_to: 5000,
              segments: [
                [1, 1200, 1800],
                [2, 1800, 2800],
                [3, 2800, 3800],
                [4, 3800, 4800],
              ],
            },
          ],
        },
      },
      1,
      6
    );

    const segs = manifest.ayahs[0]?.segments;
    expect(segs).toEqual([
      [1, 1200, 1800],
      [2, 1800, 2800],
      [3, 2800, 3800],
      [4, 3800, 4800],
    ]);

    // Before the first word starts -> null (no fake pre-roll lock)
    expect(resolveWordForTimestampMs(1, 1, 1050, segs)).toBeNull();
    // Exact raw millisecond hits
    expect(resolveWordForTimestampMs(1, 1, 1250, segs)).toEqual({ surah: 1, ayah: 1, word: 1 });
    expect(resolveWordForTimestampMs(1, 1, 2100, segs)).toEqual({ surah: 1, ayah: 1, word: 2 });
    expect(resolveWordForTimestampMs(1, 1, 3100, segs)).toEqual({ surah: 1, ayah: 1, word: 3 });
    expect(resolveWordForTimestampMs(1, 1, 4500, segs)).toEqual({ surah: 1, ayah: 1, word: 4 });

    // Missing or empty segments MUST return null (never fake letter-weight fallback)
    expect(resolveWordForTimestampMs(1, 1, 2000)).toBeNull();
    expect(resolveWordForTimestampMs(1, 1, 2000, [])).toBeNull();

    // Multi-word Mushaf token span (`word <= wordIdx <= wordEnd`, e.g., 37:130 "إِلْ يَاسِينَ" on page 451)
    // resolves back to the Mushaf token's primary `word` index cleanly.
    const spannedToken = getTokensForAyah(37, 130).find((t) => t.wordEnd && t.wordEnd > t.word);
    expect(spannedToken).toBeDefined();
    if (spannedToken?.wordEnd) {
      const spanSegments: RawWordSegmentMs[] = [[spannedToken.wordEnd, 5000, 5600]];
      expect(resolveWordForTimestampMs(37, 130, 5200, spanSegments)).toEqual({
        surah: 37,
        ayah: 130,
        word: spannedToken.word,
      });
    }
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
    mem.setJsonMock((url) => {
      const match = /chapter_recitations\/(\d+)\/(\d+)/.exec(url);
      const surah = match ? Number(match[2]) : 1;
      return {
        audio_file: {
          audio_url: `https://download.quranicaudio.com/qdc/mock/6/${surah}.mp3`,
          timestamps: [
            {
              verse_key: `${surah}:1`,
              timestamp_from: 0,
              timestamp_to: 3500,
              segments: [[1, 0, 900]],
            },
            {
              verse_key: `${surah}:2`,
              timestamp_from: 3500,
              timestamp_to: 7000,
              segments: [[1, 3500, 4400]],
            },
          ],
        },
      };
    });

    const cache = new QariAudioCache(instrumentedFs);
    await cache.resolveAudioForAyah('husary', 1, 1);

    // Synchronous fast-path finds cached chapter MP3 + raw timing cleanly without async work
    const fast = cache.resolveCachedFast('husary', 1, 1);
    expect(fast?.kind).toBe('chapter-file');
    expect(fast?.fromCache).toBe(true);
    expect(fast?.ayahStartMs).toBe(0);

    // Whole-Quran scan uses single directory listing rather than 114 exists probes
    existsCalls = 0;
    listCalls = 0;
    const stats = cache.getWholeQuranDownloadStats('husary');
    expect(stats.cachedTracks).toBe(1);
    expect(listCalls).toBe(2); // document dir + legacy cache dir
    expect(existsCalls).toBe(0);

    // Consecutive ayah in same cached chapter resolves instantaneously from disk
    const t0 = Date.now();
    const secondAyah = await cache.resolveAudioForAyah('husary', 1, 2);
    expect(secondAyah.fromCache).toBe(true);
    expect(secondAyah.ayahStartMs).toBe(3500);
    expect(Date.now() - t0).toBeLessThan(150);
  });
});
