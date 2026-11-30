Project Goal

Build an offline-first iOS and Android Quran memorization (Hifdh) and revision (Muraja'ah) mobile app powered by Tilawa 1.0 (yazinsai/tilawa). All voice recognition runs 100% on-device—recitation audio never leaves the phone.

For this beta, adopt a clean, Tarteel-inspired reading and recitation interface (minimalist 15-line Madani Mushaf canvas, floating bottom microphone pill, hidden-verses toggle, live mistake peek, calm dark/parchment themes) paired with a Muhaffidh-inspired timed Auto-Reveal mode (Nuqayah Muhaffidh) for silent, mic-free review. Do not copy any third-party logos, trademarks, or proprietary assets.

1. Tech Stack & Architecture

Framework: React Native + Expo (Custom Dev Client using expo prebuild / CNG) with strict TypeScript.

Recitation AI Engine: @tilawa/core@next (1.0.0-rc.1, MIT) + onnxruntime-react-native (CoreML on iOS, NNAPI/XNNPACK on Android).

Support both Tilawa int8 ONNX model tiers with SHA-256 verification and resumable first-run download:

spliced-clean-lite@1-int8 (25 MB) — default for iOS/iPadOS and devices with <4 GB RAM.

spliced-clean@1-int8 (68 MB) — selectable on flagship devices for higher recall.

Contingency: @tilawa/core/react-native is currently experimental. If onnxruntime-react-native hits Gradle 9 / Expo autolinking or device inference blockers in Phase 1, isolate the runtime behind a RecitationEngineAdapter interface so we can swap to a headless WebView (onnxruntime-web) or native JSI module without touching UI or Hifdh logic.

Audio Capture: expo-audio-stream or expo-audio-studio streaming raw 16 kHz, 16-bit mono PCM chunks (e.g., 4,800 samples / 300 ms) into session.pushAudio(samples, 16000), plus real-time amplitude for the mic waveform.

Mushaf Layout & Fonts: 604-page, 15-line Madani Mushaf using zonetecde/mushaf-layout + KFGQPC QCF V2/V4 fonts (nuqayah/qpc-fonts / QUL). Every rendered word must map 1:1 to Tilawa's 1-based { surah, ayah, word } coordinates.

Offline Storage & Spaced Repetition: expo-sqlite (WAL mode) + ts-fsrs for local mistake logs, stability heatmaps, Takrar counts, and FSRS-6 Muraja'ah scheduling.

Reference Audio (Optional On-Demand): Cache ayah MP3s per active page/surah from Quran.com / EveryAyah for listening and Oral Exam prompts.

Important Tilawa 1.0 Boundaries (Respect in UX)

Tilawa V1 detects 4 memorization mistake classes only: wrong_word, omitted_word, added_word, and skipped_passage.

No tajweed or makharij grading in V1, and fast hadr / children's voices are unsupported. Communicate this honestly in onboarding and settings.

Subscribe to raw checker events (not just session.mistakes()) so we capture suspected, confirmed, resolved (self-corrections), and uncertain states. Never penalize FSRS stability on uncertain events.

2. UI / UX Design System (Tarteel-Inspired Beta + Muhaffidh Controls)

Build a calm, distraction-free beta UI directly in React Native (no external Figma required):

Visual Tokens

Three Mushaf Themes:

Midnight (Default): Background #0B0F14, surface #131A22, Arabic text #F1F5F9, muted UI #94A3B8, primary accent emerald/teal #10B981.

Madani Parchment: Background #FAF6EE, surface #F2EBD9, Arabic text #1C1917, muted UI #57534E, primary accent #0F766E.

Crisp Light: Background #FFFFFF, surface #F4F6F8, Arabic text #0F172A, muted UI #475569, primary accent #0F766E.

Mistake & Stability Colors:

Active locked word highlight: subtle teal tint (rgba(16, 185, 129, 0.22)).

Confirmed mistake: coral red underline (#EF4444).

Self-corrected (resolved): warm amber underline (#F59E0B).

Hesitation (>2.5s pause): soft gold dotted underline (#EAB308).

Manual bookmark/weak word (double-tap): slate-blue marker (#3B82F6).

Screen Map (4 Bottom Tabs + Full-Screen Mushaf Reader)

Mushaf Reader (Primary Workspace — Tarteel Style):

Minimal Top Bar (auto-fades during recitation): Surah name (Arabic + English), Juz / Hizb / Page number (tap to open jump sheet), Eye icon (Blind/Hidden Mode toggle), Clock icon (Muhaffidh Auto-Reveal popover), Settings gear.

Center Canvas: Horizontal RTL swipeable 604-page 15-line Madani Mushaf (FlatList / FlashList inverted for RTL). Tapping any hidden word peeks it for 1.5s; tapping an ayah number toggles that ayah; double-tapping any word flags it for review.

Floating Bottom Control Dock:

Centered prominent Microphone FAB (expands into a sleek horizontal pill with live waveform, Takrar counter badge e.g. 4 / 20, and Stop button while recording).

Flanking quick-action pills when idle: Mode Switcher (Free / Memorize Page / Takrar Loop) and Auto-Reveal Timer (Play/Pause + + / − verse stepper when Muhaffidh mode is active).

Live Mistake Toast / Bottom Sheet: Non-intrusive top/bottom pill when checker confirms an error; tap to inspect expected vs. observed word and dismiss false alarms.

Hifdh & Muraja'ah Dashboard (Home Tab):

Today's three-tier checklist: Sabaq (new lines), Sabqi (last 7 days), and Manzil (FSRS-prioritized revision queue with due page count).

Quick-launch cards for Oral Exam (Ikhtibar) and Page-Bridge (Rabṭ) Sprint.

Mistakes & Heatmap Tab:

30-Juz / 604-page visual stability grid (color-coded by confirmed errors, self-corrections, and hesitations).

Filterable log of recurring mistakes and Mutashabihat Slips with one-tap "Drill This Passage".

Settings & Offline Models Tab:

Model tier selector (Lite 25 MB / Full 68 MB) with download progress, SHA-256 status, and storage size.

Confirmation sensitivity (after: "next-word" vs delay: 2500ms, minConfidence slider), hesitation threshold (default 2.5s), and JSON backup export/import.

3. Core Hifdh & Muraja'ah Features to Implement

Live Tracking & Memorization Checking:

startFreeRecitation() for open reading; startMemorization({ surah, fromAyah, toAyah }, { confirm: { after: "next-word" }, minConfidence: 0.6, countSelfCorrections: false }) for declared passages.

Muhaffidh-Style Timed Auto-Reveal (Silent / Mic-Free Mode):

Opened via the Clock icon in the Mushaf top bar.

Masks the page (keeping ayah number markers visible so spatial page memory stays intact).

User configures Reveal Unit (Word-by-Word or Ayah-by-Ayah) and Interval (e.g., 0.4s–3.0s per word or 2s–15s per ayah), plus Start/Pause/Reset.

Includes manual + and − buttons to reveal/hide the next/previous ayah in sequence (long-press to show/hide the entire page), tap-word-to-peek, and double-tap to flag weak words—works 100% without the microphone.

Hands-Free Takrar (Repeated Tilawa Detection):

Pure TypeScript reducer downstream of position events.

Detects backward jumps in { surah, ayah, word } within the active memorization range (e.g., completing ayah N and restarting at ayah N word 1, or looping a 3-ayah block).

Crucial distinction: Increment the Takrar counter only on clean completions (reached end of target ayah/block before restarting). If a backward jump occurs immediately after a suspected or confirmed checker event mid-ayah, classify it as a stumble restart and do not increment the mastery count.

Blind-Mushaf Reveal + Hesitation Latency Tracking:

In Blind Mode with mic active, words unhide as position.state === "locked" advances.

Track deltaMs between consecutive locked words using Tilawa's deterministic timeMs audio clock (ignoring normal breath pauses at ayah boundaries). Any mid-ayah pause exceeding the user's threshold (default 2500 ms) logs a hesitation on that word even if no mistake occurred.

Three-Tier Mushaf Stability Heatmap:

Persist confirmed mistakes, resolved self-corrections, and hesitations per { surah, ayah, word } in SQLite and render subtle underlines on the Mushaf + page-level stability scores.

Mutashabihat (Similar-Verse) Trap Detector:

Bundle a local JSON index of common Quranic mutashabihat pairs. When wrong_word or skipped_passage fires, check if position.observed matches a known sibling verse; tag the error as a mutashabihat_slip and offer a side-by-side comparison card highlighting the exact diverging word.

Sabaq / Sabqi / Manzil + ts-fsrs Scheduler:

Auto-grade each completed revision page/passage from session telemetry:

Easy: 0 confirmed errors, 0 self-corrections, ≤1 hesitation.

Good: 0 confirmed errors, ≤2 self-corrections/hesitations.

Hard: 1–2 confirmed errors or frequent hesitations.

Again: ≥3 confirmed errors or any skipped_passage.

Feed grades into ts-fsrs to schedule next review dates in the Manzil queue.

Oral Exam ("Ikhtibar") & Page-Bridge ("Rabṭ") Sprints:

Ikhtibar: Picks a random starting ayah from memorized pages (weighted toward FSRS-due pages and heatmap hotspots), plays 1 prompt ayah (or reveals only the prompt ayah), and opens a blind startMemorization test for the next 5–10 ayahs.

Page-Bridge Sprint: Drills only the last ayah of page N into the first ayah of page N+1 across a chosen Juz, tracking page-turn hesitation separately.

4. Proposed Folder Structure & SQLite Schema

src/
  engine/
    RecitationEngineAdapter.ts   # Wraps @tilawa/core + onnxruntime-react-native (swappable)
    AudioCaptureService.ts       # 16 kHz mono PCM streaming + audio focus/interruption handling
    ModelManager.ts              # Resumable download, SHA-256 verification, Lite/Full tiering
  hifdh/
    sessionReducer.ts            # Pure TS state machine: Takrar detector, hesitation timer, mistake logger
    mutashabihatDetector.ts      # Local similar-verse cross-checker
    fsrsScheduler.ts             # ts-fsrs wrapper + telemetry-to-grade mapper
    autoRevealController.ts      # Muhaffidh-style timed word/ayah reveal controller
  data/
    db.ts                        # expo-sqlite migrations & queries
    mushafRepository.ts          # 604-page Madani layout & word-coordinate index
    mutashabihat.json            # Curated similar-verse index
  ui/
    theme.ts                     # Midnight, Parchment, Crisp Light tokens
    components/                  # MushafPage, WordToken, FloatingMicDock, AutoRevealBar, MistakeToast
    screens/                     # MushafScreen, DashboardScreen, HeatmapScreen, ExamScreen, SettingsScreen


Core SQLite Tables: sessions, word_events (session_id, surah, ayah, word, event_type ['confirmed'|'resolved'|'hesitation'|'manual_mark'|'mutashabihat'], error_class, latency_ms, created_at), takrar_logs, fsrs_cards (keyed by page_number or rub_id storing FSRS state, stability, difficulty, due date), and hifdh_ranges (tracks memorized pages and Sabaq/Sabqi/Manzil status).

5. Phased Execution Instructions (Follow Strictly)

Work one phase at a time. Stop after each phase, run tests/checks, and report status before starting the next phase.

Phase 1 — Native Audio & Tilawa ONNX Spike (Highest Risk First):

Scaffold Expo TypeScript project (expo prebuild), integrate onnxruntime-react-native, @tilawa/core@next, and 16 kHz PCM audio capture.

Build a minimal debug screen that downloads spliced-clean-lite@1-int8 (25 MB), streams mic audio into startFreeRecitation(), and prints live position and checker events + real-time factor (RTF).

Exit criteria: Builds cleanly on iOS & Android and streams live word tracking with zero crashes.

Phase 2 — 604-Page Madani Mushaf + Tarteel-Style Reader & Muhaffidh Auto-Reveal:

Integrate mushaf-layout and QCF fonts into an RTL swipeable reader with Midnight/Parchment/Light themes, Floating Mic Dock, live word highlighting, Blind Mode (tap-to-peek), and the complete Muhaffidh-style Timed Auto-Reveal bar (+/− steppers, interval slider, word/ayah mode).

Exit criteria: 60 fps page swiping, exact 15-line alignment, and smooth live word highlighting + silent Auto-Reveal.

Phase 3 — Hifdh & Muraja'ah Engines (sessionReducer, Heatmap, FSRS, Mutashabihat):

Implement SQLite persistence, the Takrar backward-jump detector, hesitation tracker, three-tier Mushaf heatmap, ts-fsrs Sabaq/Sabqi/Manzil dashboard, and Mutashabihat slip detector.

Exit criteria: Unit tests pass for sessionReducer (clean Takrar vs. stumble restarts, hesitation latency, FSRS grading) with >95% accuracy on synthetic event streams.

Phase 4 — Oral Exam (Ikhtibar), Page-Bridge (Rabṭ) Sprints & Offline Polish:

Implement Ikhtibar random ayah-jump mode, Page-Bridge sprints, on-demand Qari prompt caching, JSON export/import, and full airplane-mode QA.