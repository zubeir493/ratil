# Bundled Tafseer As-Sa’di

The Arabic text of *Taysir al-Karim al-Rahman* by Sheikh Abdur-Rahman As-Sa’di comes from the Tafsir Center for Quranic Studies ([tafsir.net](https://tafsir.net)). The Center licenses its dataset under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Source dataset and terms](https://huggingface.co/datasets/tafsircenter/tafsir-mcp-data/blob/dbbfa77518a724a10e72d8d7fd48d2d36a50fa9e/README.md)

`tafsir-as-sadi.json` exports the `tafsir` column of `tafsir_saadi` ordered by `sura, aya` from the pinned SQLite dataset. It stores the unmodified text in nested arrays indexed by `surah - 1` and `ayah - 1`. The export checks all 114 surahs and 6,236 ayahs against `quran-meta.json`.

SHA-256 `165d319352f5c2ea0ce8f1ed37b950fa0230e2e6ca1e36af89e3b63b7f38dc83`

# Bundled Translation — The Clear Quran

The English translation *The Clear Quran* by Dr. Mustafa Khattab comes from `eng-mustafakhattaba` in the [fawazahmed0/quran-api](https://cdn.jsdelivr.net/gh/fawazahmed0/quran-api@1/editions/eng-mustafakhattaba.json) dataset ([theclearquran.org](https://theclearquran.org)).

`clear-quran-khattab.json` stores the normalized translation text (non-breaking spaces converted to standard spaces) in nested arrays indexed by `surah - 1` and `ayah - 1`, verified across all 114 surahs and 6,236 ayahs against `quran-meta.json`.

SHA-256 `9779817bb6a001b6fc2fc968a0a4bf20d80ec686024a399eb8c12258cb99e894`
