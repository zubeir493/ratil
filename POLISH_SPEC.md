## Objective
Turn `ratil` from a developer-facing beta into a tight, consumer-ready Qur'an memorization app. Fix the live recitation error-swallowing bugs first, bundle the Tilawa v2 Lite model offline by default, strip out technical jargon and redundant copy with clean EN/AR i18n, add a 3-step onboarding quiz, redesign all 3 menu tabs with native iOS / Apple Books polish (zero AI-slop dashboards), and add a long-press Ayah action menu with *The Clear Quran* translation.

**Strict Design Rule (All Phases):**
Preserve Ratil's burgundy & archival ivory brand palette (`#6B1D2F`, `#B88E49`, `#FAF8F4` / `#121011`). Use calm, native iOS / Apple Books inset-grouped layouts, text-aligned hairlines, and uniform thin borders. **Never** use colored left-border stripes on cards, cluttered KPI stat-box grids, or verbose explanatory subtitles on self-explanatory controls.

---

## Phase 1 — Tight Live Error Detection + Bundled Lite v2 Model + Hook Cleanup

Execute Phase 1 first and stop to verify on device.

### 1.1 Fix Missed / Ignored Recitation Errors
Inspect `src/state/useRecitationSession.ts`, `src/state/recitationErrorPolicy.ts`, and `src/engine/RecitationEngineAdapter.ts`, and fix all four root causes:
1. **Default Recite to strict passage checking:** Change initial `reciteSubMode` in `useRecitationSession.ts` from `'free'` to `'memorize'` so opening Recite immediately uses `startMemorization(passage)` for the active page/range instead of permissive free recitation.
2. **Stop swallowing real Tilawa `confirmed` mistakes in `recitationErrorPolicy.ts`:**
   - Remove the overly strict `MAX_CHECKER_AHEAD_AYAHS = 2` and `locPage > maxReachedPage` drops in `evaluateCheckerEventForUi()` that silently discard real mistakes whenever `approvedWord` lags behind the user's voice.
   - Relax `shouldAcceptPositionLock()` so natural fast recitation or a 2–4 ayah skip inside the active surah/passage does not freeze `approvedWord` and blind the checker. Keep only cross-surah teleport protection.
   - Ensure `activeGate` does not permanently block legitimate new mistake alerts if the user continues reciting past an error when "Pause on Mistake" is OFF.
3. **Flush trailing mistakes on stop:** In `stopListening()`, call `await active.end()` and process any returned final checker events *before* calling `active.dispose()` so errors on the final words of a session aren't discarded.
4. **Tarteel-style consumer defaults:**
   - Hardcode `confirm: { after: 'next-word' }` with a ~1.8s silence fallback if the user pauses right after a `suspected` error, and tune `minConfidence` to `0.54` for tighter recall on the Lite v2 model.
   - On confirmed mistake: immediately trigger error haptic (`expo-haptics`) if **Vibrate on Mistake** is ON, highlight + underline the word in crimson. When self-corrected (`resolved`), remove the underline while keeping a subtle tint so the user remembers where they slipped.
   - Expose **only two** recitation behavior settings to the user: **Vibrate on Mistake** (default ON) and **Pause on Mistake** (default OFF; when ON, blocks progress until corrected).

### 1.2 Bundle Lite v2 Model by Default & Trim Waste
- Lock the app exclusively to `tilawa-v2-lite-c16-l128-int8-1.onnx` (23.5 MB).
- Place the model in `assets/models/tilawa-v2-lite-c16-l128-int8-1.onnx`, add `'onnx'` to `metro.config.js` `resolver.assetExts`, and on first launch automatically copy it once from `Asset.fromModule(...)` into `Paths.document` (no manual download screen, no "Setup" badge, works 100% offline on first install).
- Remove the `full` tier selector, manual download/delete UI, `hesitationThresholdMs` / `minConfidence` / `confirmAfter` UI controls, and gate `Phase1DebugScreen` strictly behind `__DEV__`.
- Remove the unused `ref-v2.json` import from `src/engine/RecitationEngineAdapter.ts` (saves ~4.7 MB from the JS bundle; v2 models use `ref-v3.json` only).

### 1.3 Split `useRecitationSession.ts`
Refactor the 2,352-line `src/state/useRecitationSession.ts` into focused hooks:
- `src/state/useModelBootstrap.ts` (one-time bundled Lite v2 copy + ONNX init)
- `src/state/useHeatmapOverlay.ts` (SQLite heatmap cache + bookmarks overlay)
- `src/state/useRecitationSession.ts` (core live tracking, checker events, error gate, and telemetry)

**Phase 1 Exit Gate:** `npm run typecheck` and `npm test` pass; bundled Lite v2 initializes offline on cold start; deliberate wrong/omitted/skipped words during Recite trigger immediate vibration and highlights matching `tilawa.dev` accuracy. **Stop and report before Phase 2.**

---

## Phase 2 — Simple 2-File i18n (`en.json` / `ar.json`) + Copy Purge + Minimal Onboarding

### 2.1 Two-File Localization (`en.json` & `ar.json`)
- Create `src/i18n/en.json`, `src/i18n/ar.json`, and `src/i18n/useI18n.ts` (`t(key)`, persisted language preference `'en' | 'ar'` in SQLite/file, and RTL layout awareness).
- **Copy Purge across the entire app:**
  - Remove all redundant descriptive subtitles for self-explanatory actions (e.g., in `ModePickerPopover.tsx`, show **only** the icon and single-language name—`Listen`, `Recite`, `Test`, `Reveal`, `Alternate` in English, or `الاستماع`, `التسميع`, `الاختبار`, `الكشف`, `التناوب` in Arabic—never both side-by-side and no explanatory sentences).
  - Remove all developer/jargon strings everywhere in the UI: no `KFGQPC V4`, no hex codes (`#6B1D2F`), no `Phase 1 Diagnostics`, and no `Sabaq`, `Sabqi`, `Manzil`, or `FSRS`. Keep `ts-fsrs` running invisibly under the hood.

### 2.2 Minimal 3-Step Onboarding Quiz
Build `src/ui/screens/OnboardingScreen.tsx` shown once on first launch (with a subtle Skip option, and editable later from Settings):
1. **Your Qur'an Journey:** *Just starting* · *Partially memorized* (compact 30-Juz multi-select grid) · *Full Hafiz* (auto-marks all 30 Juz as memorized).
2. **Daily New Memorization Goal** *(auto-skipped if Full Hafiz)*: *Revision only* · *½ page* · *1 page* · *2+ pages*.
3. **Daily Revision Goal:** *5 pages* · *½ Juz (10 pages)* · *1 Juz (20 pages)* · *Custom*.

Save `user_profile` in `src/data/db.ts` and seed initial FSRS revision cards cleanly from the user's selected Juz so "Today's Plan" works immediately without manual page-range entry.

**Phase 2 Exit Gate:** `npm run typecheck` and `npm test` pass; switching between English and Arabic updates all visible UI strings cleanly; onboarding completes in <20 seconds and seeds the user's daily plan. **Stop and report before Phase 3.**

---

## Phase 3 — Complete Redesign of All 3 Menu Tabs (`Hifdh`, `Review`, `Settings`)

Rebuild `DashboardScreen.tsx`, `HeatmapScreen.tsx`, and `SettingsSheet.tsx` inside `MenuHubModal.tsx` using clean, native iOS / Apple Books inset-grouped styling—no colored left-border stripes, no bloated analytics cards, no jargon:

1. **Hifdh Tab (`DashboardScreen.tsx`):**
   - **Today's Plan:** Clean single progress block showing today's *New Memorization* (if applicable) and *Daily Revision* completion (e.g., `4 / 10 pages`) with one clear button (**Continue Today's Revision** / **Start Today's New Page**) that jumps straight to `Recite` on the next due page.
   - **Memorized Qur'an:** Compact, tappable 30-Juz progress strip (memorized vs. in-progress vs. unstarted; tapping a Juz jumps there or lets you toggle its status).
   - **Recent Activity:** Minimal inset-grouped list of the last 5 sessions (Surah/Page, duration, clean/mistakes summary, tap to resume).
2. **Review / Heatmap Tab (`HeatmapScreen.tsx`):**
   - Clean horizontal 30-Juz selector + calm 20-page tonal grid for the selected Juz (subtle ivory/sage/amber/burgundy fills, uniform hairline borders).
   - **Needs Review:** Clean inset-grouped list of the top 5 ayahs with recurring mistakes or hesitations, showing crisp Arabic preview + single **Practice** button that opens `Recite` directly on that passage. Remove the 6 cluttered filter chips.
3. **Settings Tab (`SettingsSheet.tsx`):**
   - Three clean inset-grouped sections only:
     - *Reading:* Theme (`Ivory`, `Sepia`, `Night`), Burgundy Ayah Marks toggle, Language (`English` / `العربية`).
     - *Recitation:* Vibrate on Mistake toggle, Pause on Mistake toggle, Default Reciter (Qari).
     - *My Plan:* Edit Memorization & Revision Goals (re-opens onboarding/goal editor), Reset Progress (with confirmation).

**Phase 3 Exit Gate:** `npm run typecheck` and `npm test` pass; all 3 tabs have clean typography, zero dev knobs, zero jargon, and full EN/AR localization. **Stop and report before Phase 4.**

---

## Phase 4 — Long-Press Ayah Action Menu (With *The Clear Quran*)

### 4.1 WebView Long-Press Gesture
- In `src/ui/components/mushafHtml.ts` and `MushafPage.tsx`, add a `500 ms` `touchstart` long-press timer on any ayah word (immediately cancelled on `touchmove` > 8 px or `touchend` so swiping pages stays 100% smooth).
- On trigger: post `{ type: 'longPressAyah', surah, ayah }` to React Native, fire a medium haptic (`Haptics.impactAsync(Medium)`), and subtly highlight the selected ayah while the menu is open.

### 4.2 Compact Ayah Action Sheet (`src/ui/components/AyahActionSheet.tsx`)
Display the ayah reference (`Surah Name · Ayah N`), a clean Arabic preview, and 5 crisp actions:
1. **Bookmark:** Toggles an ayah bookmark in SQLite (`ayah_bookmarks` table); surface saved bookmarks cleanly in `JumpSheet`.
2. **Similar Verses:** Opens `MutashabihatModal` for that ayah (or shows a calm "No similar verses recorded" state if none exist in `mutashabihat.json`).
3. **Translation (*The Clear Quran*):** Fetch Dr. Mustafa Khattab's *The Clear Quran* via Quran Foundation API v4 (`resource_id=131`, endpoint `/api/v4/verses/by_chapter/{surah}?translations=131`) on demand and cache the entire surah in SQLite (`translation_cache`) so any viewed surah loads instantaneously offline forever. Show a clean expandable translation block right inside the sheet (with graceful offline fallback message if uncached and offline).
4. **Copy:** Install `expo-clipboard` and copy clean Arabic Uthmani text + `(Surah Name S:A)` with a brief confirmation toast.
5. **Share:** Open native `Share.share()` with formatted Arabic text + Clear Quran translation (if cached/fetched) + `(Surah Name S:A)`.

**Phase 4 Exit Gate:** `npm run typecheck` and `npm test` pass; long-pressing any ayah smoothly opens the menu without breaking page swiping; bookmarks persist, Clear Quran translations cache offline in SQLite, and Copy/Share work on device.
