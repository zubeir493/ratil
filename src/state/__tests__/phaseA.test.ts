import { describe, expect, it, vi } from 'vitest';
import type { PositionEvent } from '@tilawa/core';
import {
  APP_MODE_META,
  APP_MODE_ORDER,
  DEFAULT_APP_MODE,
  parsePersistedAppMode,
  runModeTransition,
} from '@/state/appMode';
import {
  getSearchableAyah,
  resolveVoiceSearchResults,
  searchQuranAyahs,
} from '@/state/quranSearch';

describe('Phase A: AppMode state & transition guard', () => {
  it('defines all 5 modes with English & Arabic labels matching spec v2', () => {
    expect(DEFAULT_APP_MODE).toBe('recite');
    expect(APP_MODE_ORDER).toEqual(['listen', 'recite', 'test', 'reveal', 'alternate']);
    expect(parsePersistedAppMode('listen')).toBe('listen');
    expect(parsePersistedAppMode('  test\n')).toBe('test');
    expect(parsePersistedAppMode('alternate')).toBe('alternate');
    expect(parsePersistedAppMode('reveal')).toBe('reveal');
    expect(parsePersistedAppMode('corrupt-value')).toBe('recite');
    expect(parsePersistedAppMode(null)).toBe('recite');
    expect(APP_MODE_META.listen.labelAr).toBe('الاستماع');
    expect(APP_MODE_META.recite.labelAr).toBe('التسميع');
    expect(APP_MODE_META.test.labelAr).toBe('الاختبار');
    expect(APP_MODE_META.reveal.labelAr).toBe('الكشف');
    expect(APP_MODE_META.alternate.labelAr).toBe('التناوب');
    expect(APP_MODE_META.recite.available).toBe(true);
    expect(APP_MODE_META.reveal.available).toBe(true);
    expect(APP_MODE_META.listen.available).toBe(true);
    expect(APP_MODE_META.alternate.available).toBe(true);
    expect(APP_MODE_META.test.available).toBe(true);
  });

  it('invokes stopAllActiveSessions() synchronously whenever switching modes', () => {
    const order: string[] = [];
    const stopAll = vi.fn(() => {
      order.push('stopped');
    });

    const same = runModeTransition('recite', 'recite', stopAll);
    expect(same.changed).toBe(false);
    expect(same.stoppedActiveSessions).toBe(false);
    expect(stopAll).not.toHaveBeenCalled();

    const switched = runModeTransition('recite', 'reveal', stopAll);
    order.push(`entered:${switched.nextMode}`);
    expect(switched.changed).toBe(true);
    expect(switched.previousMode).toBe('recite');
    expect(switched.nextMode).toBe('reveal');
    expect(switched.stoppedActiveSessions).toBe(true);
    expect(stopAll).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['stopped', 'entered:reveal']);

    const toPlaceholder = runModeTransition('reveal', 'listen', stopAll);
    expect(toPlaceholder.changed).toBe(true);
    expect(toPlaceholder.stoppedActiveSessions).toBe(true);
    expect(stopAll).toHaveBeenCalledTimes(2);
  });
});

describe('Phase A: Offline Arabic Quran Search (mushaf-qpc4)', () => {
  it('finds exact ayahs from Uthmani or modern Arabic spellings across 6,236 ayahs', () => {
    const t0 = performance.now();
    const fatihah2 = searchQuranAyahs('الحمد لله رب العالمين');
    const firstQueryMs = performance.now() - t0;

    expect(fatihah2[0]?.key).toBe('1:2');
    expect(fatihah2[0]?.page).toBe(1);
    expect(firstQueryMs).toBeLessThan(1500);

    // Mixed Uthmani dagger-alef forms in one query (إلـٰه stripped + السمـٰوٰت expanded)
    const kursi = searchQuranAyahs('الله لا اله الا هو الحي القيوم');
    expect(kursi.some((r) => r.key === '2:255')).toBe(true);
    const kursiSky = searchQuranAyahs('ما في السماوات وما في الارض');
    expect(kursiSky.some((r) => r.key === '2:255')).toBe(true);

    // Uthmani waw+dagger-alef Prayer spelling ("الصلاة" -> ٱلصَّلَوٰةَ)
    const salah = searchQuranAyahs('يقيمون الصلاة');
    expect(salah.some((r) => r.key === '2:3')).toBe(true);

    // Uthmani small high yeh in Prophet Ibrahim (إِبْرَٰهِـۧمَ)
    const ibrahim = searchQuranAyahs('مقام ابراهيم');
    expect(ibrahim.some((r) => r.key === '2:125')).toBe(true);

    // Book & Basmala
    expect(searchQuranAyahs('ذلك الكتاب لا ريب فيه')[0]?.key).toBe('2:2');
    expect(searchQuranAyahs('قل هو الله احد')[0]?.key).toBe('112:1');
  });

  it('supports surah:ayah reference lookup with Latin & Arabic numerals and surah names', () => {
    const kursiRef = searchQuranAyahs('2:255');
    expect(kursiRef).toHaveLength(1);
    expect(kursiRef[0]?.page).toBe(42);

    const arabicDigitsRef = searchQuranAyahs('١٨:١٠');
    expect(arabicDigitsRef).toHaveLength(1);
    expect(arabicDigitsRef[0]?.surah).toBe(18);
    expect(arabicDigitsRef[0]?.ayah).toBe(10);

    const kahfByName = searchQuranAyahs('Kahf');
    expect(kahfByName.some((r) => r.surah === 18 && r.ayah === 1)).toBe(true);

    // Direct page lookup (`pg 434`, `ص 434`, `434`) & Fatir reference/name
    const pgEn = searchQuranAyahs('pg 434');
    expect(pgEn).toHaveLength(1);
    expect(pgEn[0]?.page).toBe(434);
    expect(pgEn[0]?.matchedBy).toBe('page');
    expect(pgEn[0]?.surah).toBe(34);

    const pgAr = searchQuranAyahs('ص ٤٣٤');
    expect(pgAr).toHaveLength(1);
    expect(pgAr[0]?.page).toBe(434);
    expect(pgAr[0]?.matchedBy).toBe('page');

    const numericPage = searchQuranAyahs('434');
    expect(numericPage[0]?.page).toBe(434);
    expect(numericPage[0]?.matchedBy).toBe('page');

    const fatirRef = searchQuranAyahs('35:1');
    expect(fatirRef[0]?.page).toBe(434);
    const fatirEn = searchQuranAyahs('Fatir');
    expect(fatirEn.some((r) => r.surah === 35 && r.ayah === 1)).toBe(true);
    const fatirAr = searchQuranAyahs('فاطر');
    expect(fatirAr.some((r) => r.surah === 35 && r.ayah === 1)).toBe(true);

    // Apostrophe-free, hyphen-free, article-tolerant, spelling-variant, & Surah+Ayah queries
    expect(searchQuranAyahs('Anam')[0]?.surah).toBe(6);
    expect(searchQuranAyahs("An'am")[0]?.surah).toBe(6);
    expect(searchQuranAyahs('An’am')[0]?.surah).toBe(6);
    expect(searchQuranAyahs('Al Anam')[0]?.surah).toBe(6);
    expect(searchQuranAyahs('Imran')[0]?.surah).toBe(3);
    expect(searchQuranAyahs('Alaq')[0]?.surah).toBe(96);
    expect(searchQuranAyahs('Waqiah')[0]?.surah).toBe(56);
    expect(searchQuranAyahs('Muminun')[0]?.surah).toBe(23);
    expect(searchQuranAyahs('Rad')[0]?.surah).toBe(13);
    expect(searchQuranAyahs('Al-Rahman')[0]?.surah).toBe(55);
    expect(searchQuranAyahs('Yaseen')[0]?.surah).toBe(36);
    expect(searchQuranAyahs('Fatiha')[0]?.surah).toBe(1);
    expect(searchQuranAyahs('Anbiya')[0]?.surah).toBe(21);
    expect(searchQuranAyahs('Anam 15')[0]?.key).toBe('6:15');
    expect(searchQuranAyahs('Baqarah 255')[0]?.key).toBe('2:255');
  });

  it('resolves Tilawa PositionEvent candidates into SearchSheet voice results', () => {
    const event: PositionEvent = {
      type: 'position',
      v: 1,
      timeMs: 1240,
      referenceVersion: '3',
      expected: null,
      state: 'locked',
      observed: [
        {
          word: { surah: 2, ayah: 255, word: 3 },
          span: {
            start: { surah: 2, ayah: 255, word: 1 },
            end: { surah: 2, ayah: 255, word: 3 },
          },
          confidence: 0.94,
          cost: 0.05,
          per: 0.02,
        },
      ],
    };

    const voiceResults = resolveVoiceSearchResults(event);
    expect(voiceResults).toHaveLength(1);
    expect(voiceResults[0]?.key).toBe('2:255');
    expect(voiceResults[0]?.page).toBe(42);
    expect(voiceResults[0]?.matchedBy).toBe('voice');
    expect(voiceResults[0]?.confidence).toBe(0.94);
    expect(getSearchableAyah(114, 6)?.page).toBe(604);
  });
});
