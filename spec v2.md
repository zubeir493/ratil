# Ratil — Product & Architecture Spec (v2: Focused 5-Mode UX)

> Supersedes the original v1 `spec.md`. Preserve the working offline engine, QPC V4 Mushaf renderer, SQLite database, and Hifdh reducers already built in `src/engine/`, `src/data/`, and `src/hifdh/`. This spec refocuses the UI/UX, fixes cross-mode state bugs, and completes the 5 core modes cleanly.

---

## 1. Product Vision & Core Modes

Ratil is an offline-first iOS and Android Qur'an memorization (**Hifdh**) and revision (**Muraja'ah**) app powered on-device by **Tilawa 2.0 (`@tilawa/core@2.0.1`, `ref-v3.json`)**.

The entire app revolves around **five focused modes**, with the 15-line Madani Mushaf always front and center (except in **Test** mode, which uses a dedicated exam interface):

| Mode | Arabic | Core Purpose | Primary Canvas |
| :--- | :--- | :--- | :--- |
| **Listen** | الاستماع | Listen, loop, and familiarize yourself with a passage (Qari audio). | Mushaf |
| **Recite** | التسميع | Recite from memory while Tilawa v2 follows word-by-word and flags mistakes live. | Mushaf |
| **Test** | الاختبار | Receive random audio or text prompts from a selected portion of the Qur'an. | Dedicated Quiz UI |
| **Reveal** | الكشف | Hidden words/ayahs gradually appear at a customizable pace (mic-free Muhaffidh style). | Mushaf |
| **Alternate** | التناوب | Take turns reciting portions of the Qur'an back-and-forth with a selected reciter. | Mushaf |

---

## 2. Existing Foundation (Preserve — Do Not Rewrite)

Keep and build on the working foundation already in `ratil`:
- **Framework:** React Native `0.88.1` + Expo `~58.1.0` (Custom Dev Client) + TypeScript.
- **On-Device AI Engine (`src/engine/`):** `@tilawa/core@2.0.1`, `onnxruntime-react-native@1.24.3` (keep `patches/` and `plugins/withOnnxRuntimeFix.js`), `@siteed/audio-studio`, `SpeechGate`, `AudioCoalescingPump`, `ModelManager` (Lite 23.5 MB / Full 64.7 MB `models-v2`).
- **Mushaf & Fonts (`src/data/`, `assets/fonts/mushaf-v4/`):** 604-page QPC V4 Madani Mushaf (`mushaf-qpc4.json`, `mushafRepository.ts`, `MushafPager.tsx`, `MushafPage.tsx`, `mushafHtml.ts`).
- **Hifdh Logic & Storage (`src/hifdh/`, `src/data/db.ts`):** `errorGate.ts`, `sessionReducer.ts`, `autoRevealController.ts`, `fsrsScheduler.ts` (`ts-fsrs` 6.0.1), `mutashabihatDetector.ts`, and `expo-sqlite`.
- **New Dependency Needed:** Add `expo-audio` for reliable offline/cached Qari MP3 playback (used by **Listen**, **Alternate**, and **Test** audio prompts).

---

## 3. Navigation & UI Shell (Tarteel-Inspired Minimalism)

### A. Minimal Top Bar (Refining Existing `MushafScreen` Header)
Keep the existing top bar structure in `MushafScreen.tsx`, streamline its spacing/typography so it feels light and unobtrusive (reduce vertical bulk, subtle hairline border, thin `1.6px` `lucide-react-native` icons), and add the missing **Search** action:
- **Left:** **Surah / Juz / Page selector** (clean compact title + subtle chevron; opens `JumpSheet` with Surah / Juz / Page tabs).
- **Right (2 minimal icon buttons):**
  1. **Search (`Search` icon):** Opens a new `SearchSheet` supporting instant normalized Arabic text search across all 6,236 ayahs in `mushaf-qpc4.json` (and optional Tarteel-style Voice Search using `startFreeRecitation()`).
  2. **Hamburger Menu (`Menu` icon):** Opens `MenuHubModal` (Dashboard / Sabaq-Sabqi-Manzil, Mistakes & Heatmap, Session History, Settings & Offline Models).

### B. Bottom-Left Mode FAB + Contextual Mode Bar (Tarteel-Style Interaction)
Replace the current `ReaderDock` + buried `PracticeSheet` pattern with a **single unified bottom bar**:

1. **Floating Mode & Action Button (Bottom-Left):**
   - **Tap:** Executes the **primary action** of the active mode:
     - `listen`: Play / Pause Qari playback.
     - `recite`: Start / Stop live Tilawa microphone session (shows live waveform pulse when active).
     - `test`: Open / Start active Test prompt (or Start / Stop mic inside `TestScreen`).
     - `reveal`: Start / Pause timed Auto-Reveal.
     - `alternate`: Start / Pause alternating Qari ↔ User session.
   - **Long Press (with light haptic tick):** Opens a sleek **Mode Picker Popover / Floating Menu** anchored above the bottom-left button showing all 5 modes with icon, English name, Arabic name, and 1-line subtitle:
     - `Listen · الاستماع`
     - `Recite · التسميع`
     - `Test · الاختبار`
     - `Reveal · الكشف`
     - `Alternate · التناوب`
   - Include a tiny corner chevron/indicator badge on the FAB (and a one-time subtle hint tooltip on first launch: *"Hold to switch mode"*) so users immediately discover long-press mode switching.

2. **Contextual Controls (Right of the Bottom-Left FAB):**
   Only show the 2–3 controls relevant to the active mode—no extra clutter:
   - **Listen (`listen`):** Loop pill (`1× / 3× / ∞`), Qari & Speed pill (`1.0×`), and Range selector (Current Ayah / Page / Custom range).
   - **Recite (`recite`):** Blind/Hide Eye toggle, Sub-mode pill (`Follow` / `Memorize` / `Takrar` + live Takrar count badge when active), and subtle mistake/status indicator.
   - **Reveal (`reveal`):** Inline `− Ayah` and `+ Ayah` steppers directly on the bar (long-press to hide/show entire page), plus Pace pill (`Word` / `Ayah` + interval e.g. `1.2s`).
   - **Alternate (`alternate`):** Turn Size pill (`1 Ayah` / `2 Ayahs` / `Page`), First-Turn toggle (`Qari` / `Me`), and live turn indicator (`Qari's Turn` vs. `Your Turn`).

### C. Visual Polish & Defaults
- Keep the 3 calm palettes in `src/ui/theme.ts` (`p3`, `sepia`, `black`), ensuring crisp contrast, zero bulky boxes around the Mushaf, and full edge-to-edge 15-line readability.
- Default `confirmAfter` in `MushafScreen` / `db.ts` to `'next-word'` so live mistake haptics and crimson underlines feel immediate out of the box.

---

## 4. Mode Specifications

### 1. Listen — الاستماع
- Uses `useQariPlayer()` (`expo-audio` + on-demand local MP3 cache in `Paths.cache/qari/<reciterId>/<surah>_<ayah>.mp3` from EveryAyah / Quran.com).
- Highlights the currently playing ayah on the Mushaf and auto-flips pages smoothly.
- Supports passage range selection (Ayah A → Ayah B), per-ayah repeat count (`1×`, `3×`, `5×`, `∞`), playback speed (`0.75×`, `1.0×`, `1.25×`), and an optional **Echo Pause** (brief silence equal to ayah duration so the learner can repeat aloud after the Qari).

### 2. Recite — التسميع
- Built on the existing `RecitationEngineAdapter` (Tilawa 2.0.1) + `errorGate.ts` + `sessionReducer.ts`.
- Supports Blind Mode (tap hidden word to peek, tap ayah marker to toggle ayah, double-tap any word to bookmark weak spot), live haptic + crimson highlight on `confirmed` mistakes, `resolved` self-corrections, hesitation tracking, Takrar repeat counter, and Mutashabihat comparison modal.
- Logs completed sessions into SQLite + `ts-fsrs` for Dashboard and Heatmap updates.

### 3. Reveal — الكشف
- Built on the existing `autoRevealController.ts` (100% mic-free).
- Switching into `reveal` automatically masks the current page (keeping ayah markers visible).
- Tap bottom-left FAB to Play/Pause timed reveal; adjust Word/Ayah unit and speed from the contextual bar; step manually with `−` / `+` without opening a modal.

### 4. Alternate — التناوب
- Orchestrated by a dedicated `useAlternateSession()` hook combining `useQariPlayer()` and `useRecitationSession()`:
  - **Config:** Passage range (default: current page), Turn Unit (`1 Ayah`, `2 Ayahs`, or `3 Ayahs`), Starter (`Qari First` or `Me First`), and optional Blind Mode during the user's turns.
  - **Turn Loop:**
    1. `qari_turn`: Highlight the Qari's ayah(s) in soft gold/accent and play cached Qari audio.
    2. On audio finish: trigger a light haptic cue (`Haptics.impactAsync(Light)`), visually indicate **"Your Turn"**, and start a Tilawa `startMemorization` session scoped to the user's ayah(s).
    3. `user_turn`: Tilawa tracks live and flags mistakes with haptics/underlines. Once Tilawa locks the final word of the user's turn (or the user taps Skip/Next), dispose the mic session and hand right back to `qari_turn` for the next ayah(s).
  - **Strict Audio Safety:** Never allow Qari playback and microphone capture to run simultaneously (preventing speaker feedback into Tilawa).

### 5. Test — الاختبار (Dedicated Quiz Interface)
- Switching to `test` replaces the regular Mushaf canvas with a dedicated, calm, distraction-free **`TestScreen.tsx`** (keeping the bottom-left Mode FAB accessible on long press so the user can return to any Mushaf mode cleanly).
- **Setup View:**
  - Scope: `Surah`, `Juz`, `Page Range`, or `Weak Spots (FSRS Due / Heatmap)`.
  - Length: `5`, `10`, or `20` prompts; continuation length (`3`, `5`, or `7` ayahs per prompt).
  - Prompt Type: **Text Prompt** (displays 1 opening ayah in crisp Uthmani/QPC script) or **Audio Prompt** (plays 1 opening ayah from Qari without showing text).
- **Active Quiz View:**
  - Clean header showing progress (`Prompt 3 of 10`), current scope label, and Exit button.
  - Centered prompt card (ayah text or minimal audio replay pill).
  - Below the prompt: clean blind continuation area that reveals words live as Tilawa tracks the user's recitation, with instant haptic feedback and subtle mistake markers.
  - Controls: Tap bottom-left FAB (or centered Mic pill) to start/stop reciting, plus `Hint` (peeks next word) and `Next Prompt` buttons.
- **Exam Summary View:**
  - Accuracy breakdown (clean prompts, mistakes, hesitations), FSRS update confirmation, and a list of missed ayahs with one-tap **"Open on Mushaf"** (switches back to `recite` mode on that exact page).

---

## 5. Architecture Refactor Rules (Eliminate State Bugs)

Before adding new features, decompose the 1,588-line `MushafScreen.tsx` into clean, testable modules:

```text
src/
  state/
    appMode.ts                   # AppMode union, mode metadata (EN + AR), transition rules
    useRecitationSession.ts      # Extracted from MushafScreen: Tilawa, AudioCapture, errorGate, sessionReducer, DB persist
    useAutoReveal.ts             # Extracted from MushafScreen: autoRevealController + timers + manual steppers
    useQariPlayer.ts             # New: expo-audio playback, local MP3 cache, loop & echo-pause controller
    useAlternateSession.ts       # New: strict Qari <-> User turn-taking state machine
  ui/
    components/
      TopBar.tsx                 # Refined minimal Tarteel-style top bar (Surah selector, Search, Hamburger Menu)
      SearchSheet.tsx            # New: Arabic ayah text search + optional Voice Search
      ModeActionBar.tsx          # Bottom-left tap/long-press Mode FAB + contextual controls per mode
      ModePickerPopover.tsx      # Floating 5-mode selector menu triggered by long-pressing the FAB
    screens/
      MushafScreen.tsx           # Slim coordinator (~300 lines) wiring TopBar, MushafPager, ModeActionBar, and active hooks
      TestScreen.tsx             # Dedicated Quiz/Exam UI for Test (الاختبار) mode
```

**Non-Negotiable Mode Arbiter Rule:**
Switching `activeMode` MUST synchronously invoke `stopAllActiveSessions()`—stopping Qari playback, stopping/disposing any Tilawa mic session, clearing Reveal timers, and clearing active error gates—before activating the new mode.

---

## 6. Phased Execution Plan (Stop & Verify After Each Phase)

- **Phase A — Stability & Architecture Refactor (Recite + Reveal Polish):**
  1. Extract `useRecitationSession.ts` and `useAutoReveal.ts` out of `MushafScreen.tsx` with the central `stopAllActiveSessions()` mode arbiter.
  2. Default `confirmAfter` to `'next-word'`.
  3. Build `TopBar.tsx` (minimal styling + Search button), `SearchSheet.tsx` (offline Arabic ayah search), `ModeActionBar.tsx` (bottom-left tap/long-press Mode FAB + contextual controls), and `ModePickerPopover.tsx`.
  4. Remove the redundant `PracticeSheet` UX bottleneck and verify **Recite (التسميع)** and **Reveal (الكشف)** are completely bug-free and crisp.
  - *Exit gate:* `npm run typecheck` and `npm test` pass; `MushafScreen.tsx` is <450 lines; switching between Recite and Reveal leaves zero dangling timers or mic leaks.

- **Phase B — Audio Playback & Listen Mode (`الاستماع`):**
  1. Add `expo-audio` and implement `useQariPlayer.ts` with local ayah MP3 caching (EveryAyah/Quran.com), range looping, speed control, and optional Echo Pause.
  2. Wire **Listen** controls into `ModeActionBar.tsx` and live ayah highlighting + auto-page-turn on `MushafPage`.
  - *Exit gate:* Smooth gapless playback, offline replay of cached ayahs, clean stop on mode switch.

- **Phase C — Alternate Mode (`التناوب`):**
  1. Implement `useAlternateSession.ts` orchestrating strict `qari_turn` ↔ `user_turn` handoffs with zero mic/speaker overlap.
  2. Wire turn-size (`1/2/3 Ayahs`), starter (`Qari`/`Me`), and live turn indicator into `ModeActionBar.tsx`.
  - *Exit gate:* Unit tests for the turn state machine pass; hands-free turn switching works reliably on device.

- **Phase D — Dedicated Test Mode (`الاختبار`):**
  1. Build `TestScreen.tsx` (Setup → Active Quiz with Text/Audio prompts & live Tilawa continuation tracking → Exam Summary with jump-to-Mushaf).
  2. Wire FSRS weak-spot sampling from `src/data/db.ts` and save exam results back to SQLite/FSRS.
  - *Exit gate:* Full 5-mode end-to-end QA pass, `typecheck`, and `vitest run` green.
