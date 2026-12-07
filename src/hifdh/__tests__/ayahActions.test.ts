import { describe, expect, it, vi } from 'vitest';
import {
  AyahCommentaryUnavailableError,
  CLEAR_QURAN_RESOURCE_ID,
  TAFSIR_SADI_RESOURCE_ID,
  getAyahCommentary,
  sanitizeCommentaryHtml,
} from '@/data/ayahContent';
import { RatilDatabase, wrapExpoDatabase } from '@/data/db';
import { MockSQLiteDatabase } from '@/engine/__tests__/mocks/expo-sqlite';
import { getMutashabihatForAyah } from '@/hifdh/mutashabihatDetector';

function makeDb() {
  const sqlite = new MockSQLiteDatabase(':memory:');
  return new RatilDatabase(wrapExpoDatabase(sqlite as never));
}

describe('Phase 4: Ayah Bookmarks, Clear Quran (EN) & Tafseer As-Sa’di (AR) Offline Cache', () => {
  it('toggles, lists, and preserves whole-ayah bookmarks across review resets', async () => {
    const db = makeDb();
    await db.init();

    expect(await db.isAyahBookmarked(2, 255)).toBe(false);

    const added1 = await db.toggleAyahBookmark({
      surah: 2,
      ayah: 255,
      pageNumber: 42,
      now: new Date('2026-12-07T08:00:00Z'),
    });
    expect(added1).toBe(true);
    expect(await db.isAyahBookmarked(2, 255)).toBe(true);

    const added2 = await db.toggleAyahBookmark({
      surah: 1,
      ayah: 1,
      pageNumber: 1,
      now: new Date('2026-12-07T09:00:00Z'),
    });
    expect(added2).toBe(true);

    const list = await db.getAyahBookmarks();
    expect(list.map((b) => b.ayahKey)).toEqual(['1:1', '2:255']);
    expect(list[1]).toMatchObject({ surah: 2, ayah: 255, pageNumber: 42 });

    // Review reset clears mistake telemetry but keeps ayah bookmarks intact
    await db.resetStabilityHeatmap();
    expect((await db.getAyahBookmarks()).map((b) => b.ayahKey)).toEqual(['1:1', '2:255']);

    // Toggling existing removes bookmark cleanly
    const removed = await db.toggleAyahBookmark({ surah: 2, ayah: 255 });
    expect(removed).toBe(false);
    expect(await db.isAyahBookmarked(2, 255)).toBe(false);
  });

  it('fetches and caches the entire Surah for Clear Quran (EN) and serves offline thereafter', async () => {
    const db = makeDb();
    await db.init();

    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const target = String(url);
      expect(target).toContain('eng-mustafakhattaba/112.json');
      return new Response(
        JSON.stringify({
          chapter: [
            { chapter: 112, verse: 1, text: 'Say, ˹O Prophet,˺ “He is Allah—One ˹and Indivisible˺;' },
            { chapter: 112, verse: 2, text: 'Allah—the Sustainer ˹needed by all˺.' },
            { chapter: 112, verse: 3, text: 'He has never had offspring, nor was He born.' },
            { chapter: 112, verse: 4, text: 'And there is none comparable to Him.”' },
          ],
        }),
        { status: 200 }
      );
    });

    const first = await getAyahCommentary({
      surah: 112,
      ayah: 1,
      language: 'en',
      db,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(first).toMatchObject({
      kind: 'translation',
      resourceId: CLEAR_QURAN_RESOURCE_ID,
      surah: 112,
      ayah: 1,
      fromCache: false,
    });
    expect(first.text).toContain('One');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Offline after initial chapter download — another ayah in same Surah loads from SQLite
    const offlineFetch = vi.fn(async () => {
      throw new Error('Network offline');
    });
    const fourthOffline = await getAyahCommentary({
      surah: 112,
      ayah: 4,
      language: 'en',
      db,
      fetchImpl: offlineFetch as unknown as typeof fetch,
    });
    expect(fourthOffline).toMatchObject({
      kind: 'translation',
      resourceId: CLEAR_QURAN_RESOURCE_ID,
      surah: 112,
      ayah: 4,
      fromCache: true,
    });
    expect(fourthOffline.text).toContain('comparable');
    expect(offlineFetch).not.toHaveBeenCalled();
  });

  it('fetches, sanitizes, caches, and resolves grouped ayahs for Tafseer As-Sa’di (AR)', async () => {
    const db = makeDb();
    await db.init();

    const cleaned = sanitizeCommentaryHtml(
      '<p><span class="brown">{ قُلْ هُوَ اللَّهُ أَحَدٌ }</span>&nbsp;أي:&nbsp;هو المنفرد بالأحدية<sup foot_note=1>1</sup></p><p>سطر جديد</p>'
    );
    expect(cleaned).toBe('{ قُلْ هُوَ اللَّهُ أَحَدٌ } أي: هو المنفرد بالأحدية\nسطر جديد');

    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const target = String(url);
      expect(target).toContain(`/tafsirs/${TAFSIR_SADI_RESOURCE_ID}/by_chapter/2`);
      return new Response(
        JSON.stringify({
          tafsirs: [
            {
              verse_key: '2:285',
              text: '<span class="arabic brown">{ آمَنَ الرَّسُولُ }</span> ومن قرأ هاتين الآيتين كفتاه.',
            },
          ],
          pagination: { next_page: null },
        }),
        { status: 200 }
      );
    });

    // Request ayah 2:286 when As-Sa'di grouped commentary into 2:285
    const groupedHit = await getAyahCommentary({
      surah: 2,
      ayah: 286,
      language: 'ar',
      db,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(groupedHit).toMatchObject({
      kind: 'tafsir',
      resourceId: TAFSIR_SADI_RESOURCE_ID,
      surah: 2,
      ayah: 286,
      resolvedFromAyah: 285,
      fromCache: false,
    });
    expect(groupedHit.text).toContain('هاتين الآيتين');

    // Offline hit preserves grouped resolution cleanly
    const offlineFetch = vi.fn(async () => {
      throw new Error('Offline');
    });
    const offlineHit = await getAyahCommentary({
      surah: 2,
      ayah: 286,
      language: 'ar',
      db,
      fetchImpl: offlineFetch as unknown as typeof fetch,
    });
    expect(offlineHit.fromCache).toBe(true);
    expect(offlineHit.resolvedFromAyah).toBe(285);
    expect(offlineFetch).not.toHaveBeenCalled();

    // Uncached Surah while completely offline rejects with typed offline error
    await expect(
      getAyahCommentary({
        surah: 36,
        ayah: 1,
        language: 'ar',
        db,
        fetchImpl: offlineFetch as unknown as typeof fetch,
      })
    ).rejects.toBeInstanceOf(AyahCommentaryUnavailableError);

    // Explicit kind allows accessing both Clear Quran translation and Tafseer As-Sa'di in any UI language
    const explicitTafsir = await getAyahCommentary({
      surah: 2,
      ayah: 285,
      kind: 'tafsir',
      language: 'en',
      db,
      fetchImpl: offlineFetch as unknown as typeof fetch,
    });
    expect(explicitTafsir).toMatchObject({
      kind: 'tafsir',
      resourceId: TAFSIR_SADI_RESOURCE_ID,
      fromCache: true,
    });

    // Offline mutashabihat catalog lookup works synchronously for Similar Verses action
    expect(Array.isArray(getMutashabihatForAyah(2, 25))).toBe(true);
  });
});
