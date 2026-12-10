import { describe, expect, it, vi } from 'vitest';
import {
  AyahCommentaryUnavailableError,
  SAHEEH_INTERNATIONAL_RESOURCE_ID,
  TAFSIR_SADI_RESOURCE_ID,
  getAyahCommentary,
  sanitizeCommentaryHtml,
} from '@/data/ayahContent';
import { RatilDatabase, wrapExpoDatabase } from '@/data/db';
import { chapters } from '@/data/quran-meta.json';
import { MockSQLiteDatabase } from '@/engine/__tests__/mocks/expo-sqlite';
import { getMutashabihatForAyah } from '@/hifdh/mutashabihatDetector';

function makeDb() {
  const sqlite = new MockSQLiteDatabase(':memory:');
  return new RatilDatabase(wrapExpoDatabase(sqlite as never));
}

describe('Ayah bookmarks and offline commentary', () => {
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

  it('opens bundled Saheeh International (EN) on first use without consulting the database or network', async () => {
    const db = makeDb();
    const readCache = vi.spyOn(db, 'getCachedSurahTranslations');
    const writeCache = vi.spyOn(db, 'saveSurahTranslationsCache');
    const fetchImpl = vi.fn(async () => {
      throw new Error('Network offline');
    });

    const first = await getAyahCommentary({ surah: 112, ayah: 1, language: 'en', db, fetchImpl });
    const fourth = await getAyahCommentary({
      surah: 112,
      ayah: 4,
      kind: 'translation',
      language: 'ar',
      db,
      fetchImpl,
    });
    expect(first).toMatchObject({
      kind: 'translation',
      resourceId: SAHEEH_INTERNATIONAL_RESOURCE_ID,
      surah: 112,
      ayah: 1,
      fromCache: false,
    });
    expect(first.text).toContain('One');
    expect(fourth).toMatchObject({
      kind: 'translation',
      resourceId: SAHEEH_INTERNATIONAL_RESOURCE_ID,
      surah: 112,
      ayah: 4,
      fromCache: false,
    });
    expect(fourth.text).toContain('equivalent');
    expect(readCache).not.toHaveBeenCalled();
    expect(writeCache).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();

    await expect(
      getAyahCommentary({ surah: 114, ayah: 7, kind: 'translation', db, fetchImpl })
    ).rejects.toBeInstanceOf(AyahCommentaryUnavailableError);
  });

  it('sanitizes downloaded commentary HTML', () => {
    const cleaned = sanitizeCommentaryHtml(
      '<p><span class="brown">{ قُلْ هُوَ اللَّهُ أَحَدٌ }</span>&nbsp;أي:&nbsp;هو المنفرد بالأحدية<sup foot_note=1>1</sup></p><p>سطر جديد</p>'
    );
    expect(cleaned).toBe('{ قُلْ هُوَ اللَّهُ أَحَدٌ } أي: هو المنفرد بالأحدية\nسطر جديد');
  });

  it('opens bundled Tafseer on first use without consulting the database or network', async () => {
    const db = makeDb();
    const readCache = vi.spyOn(db, 'getCachedSurahTranslations');
    const writeCache = vi.spyOn(db, 'saveSurahTranslationsCache');
    const fetchImpl = vi.fn(async () => { throw new Error('Network offline'); });

    const penultimate = await getAyahCommentary({ surah: 2, ayah: 285, language: 'ar', db, fetchImpl });
    const last = await getAyahCommentary({ surah: 2, ayah: 286, kind: 'tafsir', language: 'en', db, fetchImpl });
    expect(last).toMatchObject({ kind: 'tafsir', resourceId: TAFSIR_SADI_RESOURCE_ID, surah: 2, ayah: 286 });
    expect(last.text).not.toBe(penultimate.text);
    expect(last.text.length).toBeGreaterThan(0);
    expect(readCache).not.toHaveBeenCalled();
    expect(writeCache).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();

    await expect(getAyahCommentary({ surah: 114, ayah: 7, kind: 'tafsir', db, fetchImpl }))
      .rejects.toBeInstanceOf(AyahCommentaryUnavailableError);
  });

  it('serves both bundled Saheeh International translation and bundled Tafseer for all 6,236 ayahs offline', async () => {
    let verifiedAyahs = 0;
    const fetchImpl = vi.fn(async () => { throw new Error('Network offline'); });
    for (const { id, versesCount } of chapters) {
      for (let ayah = 1; ayah <= versesCount; ayah++) {
        const [translation, tafsir] = await Promise.all([
          getAyahCommentary({ surah: id, ayah, kind: 'translation', fetchImpl }),
          getAyahCommentary({ surah: id, ayah, kind: 'tafsir', fetchImpl }),
        ]);
        expect(translation.text.trim(), `translation ${id}:${ayah}`).not.toBe('');
        expect(tafsir.text.trim(), `tafsir ${id}:${ayah}`).not.toBe('');
        verifiedAyahs++;
      }
    }
    expect(verifiedAyahs).toBe(6236);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('looks up similar verses offline', () => {
    expect(Array.isArray(getMutashabihatForAyah(2, 25))).toBe(true);
  });
});
