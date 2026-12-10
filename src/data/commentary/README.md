# Bundled Tafseer As-Sa’di

The Arabic text of *Taysir al-Karim al-Rahman* by Sheikh Abdur-Rahman As-Sa’di comes from the Tafsir Center for Quranic Studies ([tafsir.net](https://tafsir.net)). The Center licenses its dataset under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Source dataset and terms](https://huggingface.co/datasets/tafsircenter/tafsir-mcp-data/blob/dbbfa77518a724a10e72d8d7fd48d2d36a50fa9e/README.md)

`tafsir-as-sadi.json` exports the `tafsir` column of `tafsir_saadi` ordered by `sura, aya` from the pinned SQLite dataset. It stores the unmodified text in nested arrays indexed by `surah - 1` and `ayah - 1`. The export checks all 114 surahs and 6,236 ayahs against `quran-meta.json`.

SHA-256 `165d319352f5c2ea0ce8f1ed37b950fa0230e2e6ca1e36af89e3b63b7f38dc83`

# Bundled Translation — Saheeh International

The English translation *Saheeh International* comes from Quran.com API v4 resource `20` ([quran.com](https://quran.com), endpoint `https://api.quran.com/api/v4/quran/translations/20`).

`saheeh-international.json` stores the normalized translation text (inline `<sup foot_note=...>` footnote markers stripped and whitespace normalized) in nested arrays indexed by `surah - 1` and `ayah - 1`, verified across all 114 surahs and 6,236 ayahs against `quran-meta.json`.

SHA-256 `d00604e5b11c43c7955659b781bddeedaa67e991d24a8251d3a93d0693a13584`
