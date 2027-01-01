# SignBridge: work history

A record of how this prototype was built and changed, the decisions taken along the way, and what is still left to verify.

Last updated: 31 December 2026

---

## 1. Starting point

- **Source:** `signbridge.pdf`, a 17-page spec covering the SRS, the master prompt and requirements FR-01–FR-12 and TC-01–TC-12.
- **Goal:** a local-first Indian Sign Language (ISL) communication prototype with two flows:
  1. **Sign to Text:** webcam → hand landmarks → text.
  2. **Text to Sign:** typed text → 2D SVG sign animation.
- **Fixed constraints:**
  - No Blender, no FFmpeg, no cloud backend, no remote inference, no external translation APIs.
  - Runs on localhost only.
  - Data is stored in SQLite.
  - MediaPipe provides the hand landmarks.
  - Signs that have not been reviewed must be labelled "unverified prototype".

---

## 2. Phase 1: discovery and the initial build

### Decisions approved by the user
- Proceed without the Impeccable and Unslop skills, which are not installed.
- Run the classifier in the browser, with no Python service.
- Use Next.js route handlers in place of FastAPI.

### Setting up the environment
| Problem | Resolution |
|---|---|
| `winget` install of Node failed (error 1618: another install in progress) | Downloaded the portable Node v26.15.1 zip from nodejs.org, checked its SHA-256 against `SHASUMS256.txt`, extracted it to `%LOCALAPPDATA%\Programs\node-v26.15.1-win-x64` and added it to the user PATH |
| Git | Not installed (the user interrupted that install), so the project has no repository |
| Windows **Smart App Control** blocks native `.node` binaries (`@next/swc-win32-x64-msvc`, rolldown) | `scripts/next.mjs` falls back to `@next/swc-wasm-nodejs` plus `--webpack` by setting `NEXT_TEST_WASM_DIR` |
| Vitest (rolldown) could not run | Tests moved to Node's built-in `node:test`, with a `tests/register.mjs` resolver hook |
| wasm32 dev dependencies caused `EBADPLATFORM` | Removed them; the native Tailwind binaries load fine |
| PowerShell 5.1 `Set-Content` corrupted UTF-8 text | All later edits used UTF-8-safe tools |

### What was built
- **Stack:** Next.js 16.5.3 (App Router, Cache Components), React 19.3, TypeScript, Tailwind CSS v4.
- **Storage:** `node:sqlite` (`DatabaseSync`) writing to `data/signbridge.db` in WAL mode. Seeding never overwrites a sign's review status or notes.
- **Recognition:**
  - MediaPipe HandLandmarker, using model and WASM files served from `public/mediapipe/` (downloaded by `npm run setup`).
  - Hand points are measured relative to the wrist and scaled to palm size; left hands are mirrored.
  - Handshape rules use a geometric mean, a default threshold of 0.7 and a minimum winning margin of 0.12.
  - An optional kNN classifier (K=5) trains on recorded samples.
  - A stabiliser shows a result only when 7 of the last 10 frames agree.
  - Evaluation leaves one session out at a time and reports precision, recall, F1 and a confusion matrix.
- **Animation:** procedural SVG hands, two-segment arms that bend at the elbow, keyframe timelines and 13 curated clips (numbers 1–5, hello, thank you, good, yes, no, help, please, sorry). Every clip is **unverified**.
- **Pages:** Home, Sign to Text, Text to Sign, Vocabulary, Evaluation, History, About.
- **API routes:** `/api/vocabulary`, `/api/vocabulary/signs/[id]`, `/api/history`, `/api/history/[id]`, `/api/samples`, `/api/health`.
- **Docs:** `README.md`, `docs/SRS.md`, `docs/TEST_PLAN.md`, `docs/ANIMATION_CATALOGUE.md`.

### Bugs found and fixed during the build
- A server page imported a constant from a `"use client"` module, so prerendering failed. The constant moved to `connections.ts`.
- The "Good" (thumbs-up) handshape was rejected. The thumb-up detection was redesigned.
- The Camera "Try again" button did nothing, because the start request was already active. An `attempt` counter fixed it.
- Visual QA in headless Edge found and fixed:
  - scroll arrows appearing in the nav
  - a duplicate Start camera button
  - an awkward resting arm
  - the "Hello" hand overlapping the face
  - avatar hands drawn too small

### Commands run for the user
`npm install`, `npm run setup` and `npm start` (twice).

---

## 3. Phase 2: premium UI/UX redesign

### Required steps before starting
- No `CLAUDE.md` exists, and the **Impeccable** and **Unslop** skills are not installed.
- The user approved going ahead without those skills and adding `lucide-react`.
- The user agreed that Evaluation would be linked from History, About and the footer instead of the main nav.

### Design system
- **Palette:**
  - Primary #0F766E, background #F7F9FC, text #14232D, surface #FFFFFF, error #B91C1C.
  - Secondary text was darkened to #5B6B80 so it passes WCAG AA.
  - The accent #14B8A6 is used **only for non-text marks**; as text on white it fails AA contrast (about 2.5:1).
- **Fonts:** Manrope for headings, Inter for body text, JetBrains Mono for numbers. All are served by the app itself through `next/font`.
- **Style:** Lucide icons. No gradients and no glass effects. Every animation is CSS-only and switches off under the reduced-motion setting.

### Changes by area
| Area | Changes |
|---|---|
| Navigation | Home, Sign to Text, Text to Sign, Vocabulary, History and About, each with an icon and label, plus a clear current-page state; a menu button on mobile; a status pill showing the real database and hand-model state |
| Home | Headline "Communication Without Barriers."; both main buttons; an illustration where landmarks become text and the avatar is labelled *Unverified prototype*; a "processed on this device" note; mode cards; how-it-works steps; principles. No made-up claims |
| Sign to Text | Camera on the left, results on the right, recent results below; landmark toggle, mirror-view label, hand-position guide; nine separate states, each with its own icon and text; real confidence shown with the threshold; Speak, Copy and Clear; manual correction; settings in a collapsible panel |
| Text to Sign | Large text box with word/character count, suggestions, Convert and Clear, and a list of skipped words; a player bar with play/pause, replay, a timeline marked per sign, speed and right/left hand; clickable sign-order markers; review badge and reference note |
| Avatar | Visual polish only: neutral slate clothing, sleeves lighter than the body so the arms stand out. **Keyframes and movements unchanged** |
| Vocabulary | Grid and list views, search, real category filters (Numbers, Words, Movement; no alphabet invented), review-status filter, still thumbnails, View sign button, sticky preview, review form |
| History | Grouped by day, totals at the top, confidence bars, inline correct/wrong buttons, type filter, empty state, confirmation dialog before clearing |
| About | Purpose, how each flow works, privacy, vocabulary, limitations, validation and prototype status, with a table of contents |
| Shared | Toast notices (announced to screen readers), loading placeholders, button press feedback |

### Files
- **New:**
  - `src/components/ui/toast.tsx`
  - `src/components/SiteHeader/NavMenu.tsx`
  - `src/components/SiteHeader/nav.ts`
  - `src/components/SiteHeader/SystemStatus.tsx`
- **Rewritten:**
  - `globals.css`, `layout.tsx`
  - `app/page.tsx`, `app/about/page.tsx`
  - `primitives.tsx`, `SiteHeader.tsx`
  - `CameraPanel.tsx`, `ConfidenceMeter.tsx`, `SignAnimationPlayer.tsx`
  - `SignToText.tsx`, `TextToSign.tsx`, `VocabularyBrowser.tsx`, `HistoryView.tsx`
- **Edited:**
  - `landmarker.ts` (model-status tracking)
  - `Evaluation.tsx` (new icons and colours)
  - `Hand.tsx`, `Avatar.tsx` (colours only)
  - the page headers
  - `README.md`, `docs/SRS.md`
- **Deleted:** `src/components/ui/Icon.tsx`, `src/components/SiteHeader/ActiveMarker.tsx`.
- **Dependency added:** `lucide-react` (ISC licence).

### Left unchanged (by design)
Database schema, classifiers, thresholds, timelines, text-to-sign mapping, speech output, the corrections API and all route handlers.

---

## 4. Phase 3: maintenance

- Switched the font for numbers from Atkinson Hyperlegible Mono to JetBrains Mono, which removes a build warning about missing font metrics.
- Narrow-screen fixes: history rows rearrange their layout, the camera's empty state has a minimum height, and the hero label wraps.
- Set `outputFileTracingRoot` in `next.config.ts`. This silences the "inferred workspace root" warning caused by an empty `package-lock.json` in the parent folder; that file was left in place.
- Ran `npm start`, then switched to `npm run dev` at the user's request.

---

## 4b. Phase 4: ISL vocabulary expansion, Batch 1 (foundations), 19 Dec 2026

Approved plan: about 79 signs across 6 batches. Decisions: no ISL reviewer yet, so every animation is built as an **unverified prototype**; INCLUDE dataset to be investigated (licence, size, access) before any download; fingerspelling stays off until all 26 letters are verified.

- **Migration `001-vocabulary-capabilities`** (additive only, recorded in `schema_migrations`; a `VACUUM INTO` snapshot is written to `data/backups/` first). Adds to `sign_animations`: gloss, description, motion, hands_required, non_manual, animation_supported, recognition_class_id, reference_source, reviewed_by, reviewed_at. Adds to `gesture_classes`: motion, hands_required. Adds to `phrase_mappings`: reference_note. Applied to the live DB with all 43 history events, 5 corrections and 13 signs intact.
- **Separate capabilities:** `recognition_supported` is derived in SQL from the linked gesture class (must exist and be enabled); it never follows from having an animation.
- **Reviews:** marking a sign reviewed now requires a reference source or a named reviewer (`src/lib/review.ts`). A reviewed sign whose timeline later changes drops back to unverified.
- **Categories:** alphabet, number, greeting, daily, food, emergency, emotion, family, question, common. The existing 13 clips were recategorised (keyframes unchanged).
- **Rig:** 15 new handshapes, two new finger states, three new thumb states, side view, 4 new facial states, body locations, contact helper; new reference page `/vocabulary/handshapes`. See `docs/ANIMATION_CATALOGUE.md`.
- **Verification:** tsc and eslint pass; 33/33 tests (15 new: migration, idempotency, backup, capability independence, review rules, geometry, contact); build passes (15 pages); visual QA of the rig page in headless Edge (fixed: thumb-touch shapes drew a bar across the palm in front view; now drawn as a ring).
- **Note:** native SWC now loads on this PC, so `scripts/next.mjs` uses Turbopack automatically; the WASM fallback remains in place.

## 4c. Phase 4: Batch 2 (word signs), 19 Dec 2026

- **18 new signs** (31 total), all unverified: namaste, bye, me, you, come, go, sleep, time, phone, toilet, house, eat, drink, doctor, stop, father, baby, what. Table and authoring basis in `docs/ANIMATION_CATALOGUE.md`.
- **Fewer than the planned ~35:** 27 candidate signs were deferred instead of guessed, following the rule that ISL accuracy outranks sign count. The emotions category has no signs yet.
- **Migration `002-authoring-basis`** (additive, snapshot taken first): records each clip's authoring basis (legacy / iconic / recalled). Not a review.
- **Rig additions:** `pointForward` handshape (index toward the viewer), `eyes-closed` facial state. Clips declare intended contacts, which tests check (within 6 px).
- **Text to Sign:** 30 new words and direct synonyms (e.g. namaskar, goodbye, home, washroom). Unrelated words are never mapped.
- **Verification:** tsc and eslint pass; 39/39 tests; build passes; visual QA of every new clip's key poses (fixed: FATHER's palm covered the eyes). Live DB still has 43 history events and 5 corrections; camera-recognisable signs unchanged at 6.

## 4d. Phase 4: Batch 3 attempt, 19 Dec 2026

- Searched for ISL alphabet and number references and read NIOS 230 ISL Lessons 2 and 9. They contain no letter or number charts. Lesson 2 says ISL fingerspelling resembles BSL except for vowels such as A, E, I, O, U. **No letters or numbers were authored**, to avoid substituting BSL forms. Batch 3 is on hold until an ISL chart is available.
- **Correction from NIOS Lesson 9, Fig. 9.1:** the moustache gesture is MALE. The clip `father` was renamed to `male` (aliases male, man; "father" is now unsupported). Basis "illustrated", with the citation. The old `father` row is kept with `animation_supported = 0` (renamed signs are never deleted).
- Verification: tsc and eslint pass; 40/40 tests; build passes; live DB still has 43 history events and 5 corrections.

## 4e. Phase 4: Batch 4 (Vocabulary and Text to Sign), 19 Dec 2026

- **Migration 003-unsupported-entries** (additive; backup `data/backups/signbridge-before-003-unsupported-entries-*.db`): `sign_animations.unsupported_reason` ('' when animated, else `awaiting-reference` or `retired`).
- **Unsupported entries listed, never animated** (`UNSUPPORTED_ENTRIES` in `features/vocabulary/data.ts`, 60 rows): letters A–Z, numbers 0 and 6–9, 28 deferred words (each with its reason; BROTHER, SISTER, WHO, WHERE, WHEN noted as NIOS two-sign compounds) and the retired FATHER. Stored with `animation_supported = 0`, `authoring_basis = 'none'`. Entries with no animation cannot be reviewed (API returns 409).
- **Counts from SQLite:** `vocabularySummary()` in `lib/db.ts` (totals and per category) feeds `/api/vocabulary`, the Vocabulary stats strip, the home page line and the About stats (streamed inside `<Suspense>`, as required by Cache Components).
- **Vocabulary page:** stats strip; A–Z browsing index that counts *animated* entries per letter, with dashed "–" letters where nothing is animated and a note that it is not the fingerspelling alphabet; category select (all 10 categories, animated/unsupported counts); availability filter (All / Animated / Camera / Unsupported); review filter; sort by category (animated first) or A–Z; separate review, animation and camera badges; detail viewer with the player (0.25×, 0.5×, 1×, replay) plus full metadata; unsupported entries show a "No animation" placeholder, the reason and what is needed.
- **Text to Sign:** suggestions show the gloss each word maps to; the word being signed is highlighted; "Sign x/n" progress; each skipped word gets its reason from SQLite (retired, listed but awaiting a reference, or not in the vocabulary); typed single letters are never fingerspelled.
- **Rig:** SVG transforms rounded to 3 decimals (prevents a server/client hydration mismatch).
- Tests: `tests/batch4.test.ts` (unsupported seeding, SQL counts, review guard, browsing filters and A–Z index, skip explanations, fingerspelling stays off).

## 4f. Phase 5: 3D signer and anatomical hands, 19 Dec 2026

User decisions: a procedural 3D figure now, with a licensed rigged human `.glb` retargeted later; three.js as the only new dependency (no React Three Fiber); 3D first, keeping the 2D signer as a fallback.

- **Anatomical fix to the 2D hand (affects every clip):** the old finger layout had the index finger on the little-finger side, which put the thumb next to the little finger. Fingers are now ordered thumb, index, middle, ring, little (`hand-poses/geometry.ts`), with a test for the order.
- **Kinematics** (`animation/three/kinematics.ts`, pure and unit-tested):
  - Fingers have abduction, MCP, PIP and DIP joints. The thumb has radial abduction, palmar abduction, MCP and IP. All joints are clamped to anatomical limits.
  - Each 2D handshape is translated into joint angles.
  - Touch shapes (O, pinch, flat O) are solved so the thumb pad meets the fingertip.
  - Two-bone arm IK; the elbow hint changes with hand height.
  - Torso, neck and head are modelled as collision shapes.
- **Pose** (`animation/three/pose3d.ts`):
  - Depth comes from a heuristic, because the 2D clips have none.
  - Hands are pushed out of the body on every frame.
  - At contact keys, wrist flex and forearm turn are solved so the contact point touches without passing through the body.
  - Facial parameters for all 9 states.
- **Renderer** (`animation/three/SignerScene.ts`):
  - Jointed hands with nails, thenar and hypothenar pads.
  - Head with eyes, lids, brows and parametric lips.
  - Soft studio lighting with shadows.
  - Frames are drawn only when something changes.
  - Camera presets: Front, ¾, Side, Signer's view (first person). Drag to turn; zoom buttons.
- **Player:**
  - 2D/3D switch, remembered in localStorage; 2D until the client knows WebGL works.
  - Falls back to 2D with a notice if WebGL fails or the context is lost.
  - Camera moves are instant under reduced motion.
  - three.js is loaded only when 3D is shown.
  - All existing controls are kept: speed, replay, scrubbing, dominant hand.
- **Rig reference page:** interactive 3D hand viewer (any handshape, any facing, any angle).
- **What this is not:**
  - The figure is stylised and not photoreal.
  - No sign became more accurate in ISL terms. The same unverified clips are shown in 3D.
  - Depth, wrist flex and forearm turn are inferred, not taken from a reference.
- Tests: `tests/avatar3d.test.ts`, 15 tests:
  - Joint limits; finger order; thumb side.
  - Touch shapes close.
  - Palm normals for each facing and both hands.
  - IK bone lengths.
  - Every clip, every 40 ms: within reach and not inside the body.
  - Contacts within 1.5 units in 3D.

## 4g. Animation audit of all 91 entries, 19 Dec 2026

The user asked for every vocabulary entry to have a working animation, but only "wherever verified animation data is available" and without invented gestures.

- **Audit:** every database row was compared with the clip code, and each clip was sampled every 40 ms in 2D and 3D.
  - 31 entries animate correctly. None is frozen, broken, a static image, or a copy of another word's movement.
  - The database agrees with the code for every entry.
  - 60 entries have no animation because no ISL reference exists in the project: A–Z, the numbers 0 and 6–9, 28 words awaiting a reference, and the retired FATHER.
- **Decision (user):** the 60 are animated only from references the user sends. Fingerspelling stays disabled (confirmed again).
- **Added:**
  - `tests/animation-audit.test.ts`. Every entry must be either a moving clip or unsupported with a reason; it also checks that no two words share a movement.
  - `docs/REFERENCES_NEEDED.md`, listing the 34 words and numbers waiting and what a usable reference looks like.
- No animation or database row was changed.
---

## 4h. Phase 6: Gemini AI assist and mobile-first UI, 21 Dec 2026

### Requests
- Make the app highly responsive, with phones as the primary device.
- Integrate Google Gemini for speech transcription and text to sign.
- Use AI to go beyond the limited ML vocabulary, and give beginners corrections on their signing.

### Fixes before the work started
- `npm run setup` failed: `node_modules` was missing. Ran `npm install`, whose postinstall runs the same setup script.
- `npm run build` failed: `VocabularyBrowser.tsx:297`, two sibling JSX elements in one ternary branch. Wrapped them in a fragment.

### Decisions
- **Gemini over REST, server-side only.** Key in `.env.local` (git-ignored), template in `.env.example`. The browser never sees the key.
- **The key is an AI Studio key.** It works with `generativelanguage.googleapis.com`, not with Vertex AI.
- **AI is opt-in per use.** The **AI assist** switch and sign-language picker (ISL default, 10 languages) sit on every AI page. Data goes to Google only when an AI feature is used.
- **No new curated vocabulary.** AI-made signs are stored separately (`ai_signs` table), never counted as vocabulary, and always labelled *AI-generated · unverified*.

### Built
| Feature | Where | Files |
|---|---|---|
| Speech to text (push to talk, 16 kHz WAV, max 30 s) | Text to Sign | `src/features/ai/recorder.ts`, `api/ai/transcribe` |
| Any-word text to sign: curated ISL clips where they exist, Gemini orders the signs and animates the rest as rig keyframes | Text to Sign | `api/ai/text-to-sign`, `src/features/ai/ai-sign.ts` |
| Sign reading by Gemini vision (8 frames) | Sign to Text | `api/ai/recognise` |
| Learner coaching: watch, try, score, specific fixes; on-device handshape check for the 6 classes | new **Practice** page | `src/features/practice/Practice.tsx`, `api/ai/coach` |
| AI-learned signs: stored, reused offline, removable when wrong | Practice → AI-learned | `api/ai/learned`, `src/lib/db.ts` |
| Mobile: bottom tab bar, 16px fields, larger tap targets, front/back camera, PWA manifest | all pages | `MobileTabBar.tsx`, `manifest.ts`, `globals.css` |
| HTTPS for phones on the LAN (self-signed cert via Git's OpenSSL, proxy on :3443) | `npm run phone` | `scripts/phone.mjs` |

### Safety rails
- `toClip` clamps every AI keyframe to the rig: known handshapes, facings and faces only, timing bounds.
- Per-device rate limit on AI routes; upstream error text is never echoed to clients.
- README privacy section and About page updated: they used to say nothing leaves the device.

### Published
- Pushed to `github.com/fathimabeevi23134261-web/signbridge` (public), commit `571c12e`.
- Token kept in `.git/credentials`, which is local and never pushed. `data/backups/` added to `.gitignore`.
- Temporary public test link through a Cloudflare quick tunnel (`cloudflared`, signature checked).

---

## 4i. Phase 6b: feedback from phone testing, 21 Dec 2026

### Reported
1. Read with AI on a phone said the signer was too far from the camera.
2. AI should transcribe from the camera without a button; remove the button on phones.
3. Text to Sign: the character sometimes broke the design, long text played as separate parts, and some signs did not match the text.

### Causes found
- **Signs not matching:** `gemini-2.5-flash` gives ASL forms when asked for ISL (MOTHER as a thumb on the chin, WATER as a "W" hand). `gemini-3-flash-preview` gives ISL forms (MOTHER as a nose-ring pinch). Pro models are blocked on the free-tier key.
- **Separate parts:** the player listed each sign as a numbered chip. Number signs cut to a close-up view mid-sentence. The pause between signs was long.
- **Design break on phones:** a long list of AI sign cards sat above the signer. The language picker was truncated.
- **"Too far":** the phone front camera is wide-angle, and the frames were sent uncropped at 448 px.

### Changes
- **Model:** default `gemini-3-flash-preview`, falling back to `gemini-3.5-flash`, then `gemini-2.5-flash`, when a model is busy or over quota. Thinking effort is set per task (`src/lib/gemini.ts`).
- **Prompt:** an explicit ISL-not-ASL instruction. A sign-cache version (`GEN_VERSION`) regenerates signs stored by older prompts.
- **Arm-reach limit on AI poses:** wrists stay within reach of the shoulder and near their own side. A test confirms no curated sign is moved by the limit.
- **Hands-free reading** (`src/features/ai/auto-reader.ts`): a segment starts when hands appear and ends when they drop, pause or after ~3 s. It sends up to 8 frames cropped to the hands and face (`framing.ts`). Repeats are dropped. With AI reading on, the on-device recogniser no longer adds to the transcript.
- **Button:** "Read with AI" is desktop-only, shown when automatic reading is unticked.
- **Player:** a subtitle sentence with the current word highlighted. The gap between signs went from 380 to 260 ms. Number signs stay in the half-body view inside sentences (`src/animation/view.ts`). Viewer settings fold behind one button on phones.
- **Text to Sign layout:** signer directly under the input on phones. Per-sign details are folded. Limits raised to 500 characters and 40 signs.
- **Pushed:** commit `4ad67ed`.

## 4j. Phase 6c: sharing, live subtitles and AI fixes, 22 Dec 2026

### Requested
- A link anyone can open (not only the same Wi-Fi).
- Sign to Text: show the recognised words inside the video, bottom centre, like movie subtitles, on mobile and desktop.
- Detection looked static and seemed not to use AI.
- Replace the Gemini API key.
- A taller camera on phones that still fits within the screen.

### Causes found
- **Static results:** the server log showed `HTTP 429: You exceeded your current quota` for the old key. Every AI read failed, so only the six on-device handshape classes were ever shown.
- **Retired fallback:** `gemini-2.5-flash` now returns 404 for new users; `gemini-3.5-flash` can return 503 under load.

### Changes
- **Key:** new key in `.env.local` only (git-ignored, server-side). Checked with a direct request to `gemini-3-flash-preview`.
- **Fallback models:** `gemini-3.5-flash`, then `gemini-3.5-flash-lite` (`.env.local`, `.env.example`, `src/lib/gemini.ts`).
- **Subtitles in the video:** `CameraPanel` takes a `subtitle` prop, drawn at the bottom centre over the video. Sign to Text passes the last five transcript entries, with a pulsing "…" while AI is reading.
- **AI first in the result panel:** with automatic AI reading on and a result back, the "Recognition result" panel shows the AI text, gloss, confidence and language, marked "Read by AI". The handshape recogniser shows only when AI is off or has no answer yet.
- **Phone camera height:** the camera box is `62svh` tall on phones (at least 320 px, at most 150% of the width); desktop keeps 16:9.
- **Text to Sign (from the previous session, committed now):** the whole typed sentence shows under the signer as a subtitle with the current word highlighted. While AI is still working nothing plays, so the sentence is not split in two. The About page limitations now describe AI assist.
- **Sharing:** `npx cloudflared tunnel --url http://127.0.0.1:3100` gives a temporary public `https://*.trycloudflare.com` link to the running `npm run phone` server. It works only while this PC, the server and the tunnel run; the URL changes on each restart.

### Verified
- `npm run build`: pass.
- Public link: `/sign-to-text` returns 200; `/api/ai/status` reports AI enabled.
- Not yet tried with a real camera after these changes.

---

## 4k. Phase 7: moving signs on the device, 29 Dec 2026

### Requested
- Use the Kaggle Indian Dynamic Sign Language Dataset (IDSLD), only the data needed for basic communication words, and make moving signs work in the app.

### Built
- Hand landmarks were read from 272 clips (8 signers). Six words: Good Morning, Hello, Hug, Thank you, What is your name, Wrong. Five animal signs are trained as "no sign".
- The camera stream is cut into segments (hands start moving, then rest or leave) and a small network reads each segment. No internet is needed.
- Files: `scripts/extract-dynamic.mjs`, `scripts/train-dynamic.mjs`, `src/features/recognition/dynamic-model.ts`, `public/models/isl-dynamic.json`. Details: `docs/DYNAMIC_SIGNS.md`.

### Result
- Each signer held out in turn: 75% of clips written correctly, 1% written as a wrong word, the rest not written.

---

## 4l. Phase 8: complete UI/UX redesign, 29 Dec 2026

This replaces the palette, fonts and "no gradients" style described in section 3.

### Requested
- A premium, accessible look: royal purple, lavender and lilac on off-white, with light and dark themes. Keep all recognition, vocabulary, animation and backend work, and connect every new element to real data.

### Built
| Area | Changes |
|---|---|
| Design system | New light and dark tokens in `globals.css`, Poppins headings, Inter text, new logo and icons. The animated WebGL background was replaced with plain CSS |
| Navigation | Side rail on wide screens, top bar with menu below that, five-tab bar on phones, theme switch (light, dark, match device) |
| Dashboard | Greeting, live status, quick links, recent and popular signs from the local history, streak, achievements, two official ISLRTC videos |
| Sign to Text | Recognised text first, live badge, hands-in-view indicator, positioning tips |
| Vocabulary | Category chips, favourites, recently viewed, practice scores, `?sign=` links |
| Learn (was Practice) | Streak and progress; signs open from the Vocabulary page |
| History, About | "Show more" paging; text corrected to match what the app does |

- Learning data (favourites, streak days, scores) stays in the browser. Details: `docs/UI_DESIGN.md`.

### Found and fixed while testing
| Problem | Fix |
|---|---|
| Blur and a pulsing dot over the live video, on a PC short of memory: Hello was no longer read | Removed them; Hello was read again |
| Start camera button cut off on the Learn page | The camera box has a minimum height until the camera starts |
| Text said video is never uploaded, although AI assist sends still frames to Gemini | Text corrected |

### Verified
- 23 of 23 browser checks, no page errors, no sideways scrolling on the pages checked, text contrast checked in both themes.

---

## 4m. Phase 9: misread signs, 29 Dec 2026

### Reported
- "Wrong" was read as the letter G, and stray letters F appeared between signs.

### Causes and fixes
| Cause | Fix |
|---|---|
| Hand size came from one distance, which collapses when a hand turns side-on, so the measured shape exploded | Size is now the largest of several palm distances, with a lower limit; model retrained |
| The letter model read hands resting at the sides as F or G (137 of 272 clips) | Hands that hang straight down are ignored (0 of 272 clips) |

### Result (signers held out)
| Sign | Before | After |
|---|---|---|
| Wrong | 18/32 | 23/32 |
| What is your name | 23/32 | 26/32 |
| Hug | 25/32 | 27/32 |
| Good Morning | 26/32 | 27/32 |
| Thank you | 27/32 | 27/32 |
| Hello | 25/32 | 25/32 |
| **All** | **75%** | **81%** |

- With recorded clips played as the webcam, all six signs were read in the app. Good Morning was read as Thank you once in 9 times. Tiger, an unsupported sign, wrote nothing.

---

## 4n. Phase 10: more words, 29 Dec 2026 (in progress)

### Requested
- Add more basic words and train the model.

### Source
- INCLUDE (AI4Bharat; https://zenodo.org/records/4010759), signed by deaf students of St. Louis School for the Deaf, Chennai. Licence CC BY 4.0: credit is required.
- Zenodo refused scripted access from this network, so single videos are fetched from the Kaggle copy `ravijavitharana/include50g` (same licence stated there).
- INCLUDE has no clips for yes, no, help, please, water or food.

### Words being added (22)
Good afternoon, Good evening, Good night, How are you, Alright, I, You, Mother, Father, Friend, Doctor, House, School, Hospital, Good, Bad, Happy, Sick, Hot, Cold, Money, Medicine. Hello, Thank you and Good Morning get extra clips. Ten unrelated signs are added as "no sign" examples.

### Status at 18:53
- [x] `scripts/download-include.mjs` written; 331 of 498 videos downloaded.
- [x] Landmark reader and training script extended to both datasets.
- [x] App text, history and tests prepared for a longer word list (in the source, not in the running build).
- [ ] Finish the download and landmark reading.
- [ ] Train and test on held-out signer groups. INCLUDE does not name its signers, so a held-out person may still appear in another word's clips.
- [ ] Remove words that are read poorly.
- [ ] Rebuild and test in the app.

The running app still uses the six-word model from Phase 9.

---

## 4o. Phase 11: slow and wrong results, 30 Dec 2026

### Reported
- Results are slow and mostly wrong; other signs come out as letters.

### Causes and fixes
| Cause | Fix |
|---|---|
| Tracker jitter counted as movement, so the moving-sign model almost never ran (no result from it in the history) | Hand speed is measured over 200 ms |
| Letters were read while words were being signed | Separate Words and Letters modes on Sign to Text |
| Gemini took 4-6 s, was usually wrong and replaced on-device results | It is asked only when the device cannot read a movement, and its answer is a guess to tap |

Measurements: `docs/DYNAMIC_SIGNS.md`.

---

## 4p. Phase 12: new signer look, 30 Dec 2026

- The 3D and 2D signers were restyled after a reference picture: brown bob, green eyes, red V-neck top with three-quarter sleeves, jeans. The logo in the picture (SIMAX) belongs to another company and was left out.
- Only the drawing changed. Bones, joint limits, touch points and sign clips are the same, so every sign moves as before.
- The torso surface faced inwards (its inside was drawn); fixed.

---

## 4q. Phase 13: human 3D signer, 30 Dec 2026

- The drawn 3D figure was replaced by a skinned human character (`public/avatar/signer.glb`, 1.6 MB, CC0 sources listed beside it) with 15 finger bones per hand, forearm twist and 13 face shapes, wearing a red top with the SignBridge mark.
- `HumanRig.ts` drives it from the same resolved poses. Clips, timing, kinematics and contact points were not changed. If the file cannot load, the player falls back to the 2D signer as before.
- Check over all 31 clips (1,504 hand poses): drawn fingertips are within 2.2 stage units of the positions in `kinematics.ts` (the head is 100 units tall).

---

## 4r. Phase 14: full visual upgrade, 30 Dec 2026

### Requested
A modern, premium look for every page, with animation, lessons, achievements and better navigation, while keeping the recognition, APIs, database and addresses as they were.

### Built
- **Look:** deep blue, royal purple and white in light and dark; collapsible side rail, phone menu and tab bar.
- **Dashboard:** welcome banner with the 3D signer, live counts, recent translations, popular signs, progress and achievements.
- **Sign to Text:** a status card, glowing frame and scan line driven by the real camera, hand tracker and models (`stage.ts`). The recognition logic was not changed.
- **Learn:** one lesson per category, with progress and a suggested next lesson.
- **Vocabulary and History:** pictures of every sign that move on hover, descriptions, search, deleting one entry (new `DELETE /api/history/<id>`), confirmation dialogs and a celebration for a new badge.
- **Dependency added:** `motion`.

### Found and fixed while testing
- Opening a second `?sign=` link kept showing the first sign, because Next keeps visited pages mounted.
- The dashboard greeting could start before the 3D model had loaded.

### Verified
- 188 unit tests pass, types are clean, ESLint has no errors (3 unused-variable warnings) and the build succeeds.
- Clicked through in headless Chrome: navigation, favourites, celebration, theme, collapse, text conversion and deleting an entry.
- Recorded clips played as the camera: a built-in sign (Mother) was read and signs outside the list were refused, as in the previous version.

### Known weakness
- In the same clip test a sign taught with "Teach a sign" (Doctor, saved from 3 recordings) was missed in 2 of 3 runs. The previous version missed it in 2 of 2 runs, so this is not new.

---

## 4s. Phase 15: new signer on every page, signs guide and training, 31 Dec 2026 (training in progress)

Nothing from this phase is committed or pushed. The working tree also holds earlier uncommitted changes to camera reading (`stage.ts`, `landmarker.ts`, `SignToText.tsx`, the `sign-*.ts` files and the dataset scripts). Do not push until the word and sentence models exist: the new camera code needs them.

### Requested
Train the word and sentence data; use the home page signer in Text to Sign and Sign to Text, with a more realistic and professional face; make a PDF of the sentences, words and actions that work.

### Signer: done
- The home page character now plays every sign in Text to Sign, Vocabulary and Practice, and appears in Sign to Text while the camera is off.
- `scripts/build-hero.mjs` builds `public/avatar/hero.glb`, including the improved face. `src/animation/three/retarget.ts` moves the signs onto the character. `HeroRig.ts` handles expressions, hand contacts, close-ups and the first-person view.
- All sign pictures in `public/avatar/signs/` were rendered again.
- Fixed: hands missed their contact points because the solver assumed the old arm lengths. It now uses the character's own lengths, and all 7 measured contacts are exact.

### Signs guide: done
`docs/SignBridge-signs-guide.pdf` (15 pages): 31 sentences, 31 words and numbers with their actions, and the 35 letter and number handshapes. All 31 sentences were run through the app's parser and timeline code: every word was found and every sign plays to the end. They were not played one by one in the browser. No sign has been reviewed by an ISL expert.

### Training: not finished
- No model is saved. `public/models/isl-words.json` and `isl-sentences.json` do not exist, so **reading words and sentences by camera does not work yet**. Letters and numbers still work.
- Hand positions are extracted for 1,642 word clips in `datasets/lm-words.json`.
- First word test: 137 words plus "no sign", 1,912 clips, on people left out of training.

| Result | Score |
|---|---|
| Right on the first guess | 49.0% |
| Right word in the first three | 67.8% |
| Threshold 0.4: written right / wrong | 27.4% / 5.6% |
| Threshold 0.4: fidgeting read as a sign | 13.3% |

- 24 words were never read right, for example friend, time, husband, we and hot.
- A second test, of the 64 words that scored 50% or better, was stopped after 1 of 5 rounds because the PC ran out of memory. The sentence test has not started. The second word score will be slightly optimistic, because those words were chosen with the same test data.
- Local files, not in git: `datasets/training-notes/` (`words-all.txt`, `words-strong.txt`, `cv-words.log`) and `datasets/rows-words.json`.

### Next steps
1. Free some memory and stop the app, then make `scripts/train-signs.mjs` save after each round so a stop loses less work.
2. Test the 64 stronger words, then the sentences (`--classes all`). Run one job at a time with `--jobs 1`. `TFJS_DIR` must point to a folder with TensorFlow.js installed.
3. Decide the word and sentence lists. The tests require exactly 100 of each, so a shorter, more reliable list means changing them.
4. Fill in `src/features/recognition/sign-vocabulary.json`, train and save both models, run all tests, rebuild, and restart the app.
5. Write `docs/SIGN_MODEL.md`: the README links to it, but it does not exist.

### Checks
| Check | Result |
|---|---|
| `npx tsc --noEmit` | Pass |
| `npx eslint` on the changed files | Pass |
| `npm run build` | Pass |
| `npm test` | 192 of 193 passed. The failing file, `tests/sign-model.test.ts`, was then fixed (a missing JSON import attribute), but its model checks cannot run until the models exist. The full suite has not been run again |
| Phone, live webcam | Not tested |

---

## 5. Verification results (latest)

As of Phase 9, 29 December 2026 (newer checks are in Phase 15):

| Check | Result |
|---|---|
| `npx tsc --noEmit` | Pass |
| `npx eslint` | Pass, 1 warning (unused variable in `extract-dynamic.mjs`) |
| `npm test` | 161 of 161 pass |
| `npm run build` | Pass |
| Camera test with recorded clips | See Phase 9 |

### Earlier results (3D signer and animation audit)

| Check | Result |
|---|---|
| `npx tsc --noEmit` | Pass |
| `npx eslint` | Pass |
| `npm test` | 101 of 101 pass (includes the 34-test animation audit) |
| `npm run build` | Pass: 15 pages; home and About are partially prerendered (counts stream from SQLite) |
| API | summary 91 entries: 31 animated (all unverified), 60 unsupported (1 retired), 6 camera-recognisable; reviewing an unsupported entry returns 409; verifying without a source returns 400 |
| Database integrity | `PRAGMA integrity_check` ok; history events preserved (43 original; 46 after QA conversions) and 5 corrections preserved; no animated row with an unsupported reason; no unsupported row verified; migrations 001–003 recorded |
| Routes | All pages return 200 |
| Visual QA | Vocabulary at 1440px and 390px; Text to Sign mid-playback. 3D (SwiftShader WebGL): 12 handshapes and 12 signs from front, ¾, side and first-person views; Text to Sign at 1280px and 390px; 3D hand viewer |

---

## 6. Still to verify by hand

1. **Moving signs on a real webcam:** tested only with recorded clips so far.
2. **Live webcam:** go through every recognition state: permission, model loading, no hand, detecting, recognised, low confidence, unsupported, error.
3. **Offline run (TC-01):** disconnect the network and repeat a full demo.
4. **Phones:** layout checked only in phone-size headless screenshots; the camera features (automatic AI reading, coaching, front/back camera) have not been tried on a real phone. **3D on real GPUs and phones:** only checked with software WebGL; check frame rate and drag-to-turn on a real device.
5. **ISL content review:** all 31 animations and 5 phrases are still *Unverified prototype*. Record reviews on the Vocabulary page, citing an ISLRTC reference or an ISL-competent reviewer.
6. **AI signs:** every AI-generated sign is unverified; check them against the ISLRTC dictionary or a fluent signer, and remove wrong ones in Practice → AI-learned.
7. **Accuracy:** record labelled sessions on the Evaluation page and report results along with the conditions they were measured in.

---

## 7. How to run

```powershell
npm install        # also copies the MediaPipe assets (postinstall)
npm run setup      # re-copies the assets and downloads the hand model if it is missing
npm run dev        # development server at http://127.0.0.1:3000
npm run build      # production build
npm start          # production server at http://127.0.0.1:3000
npm test           # unit tests (node:test)
npm run phone      # HTTPS for phones on the same Wi-Fi: https://<PC-IP>:3443
npx -y cloudflared tunnel --url http://127.0.0.1:3100   # temporary public link (while npm run phone runs)
```

> On this PC Smart App Control blocks the native compiler, so the scripts use WebAssembly SWC with webpack. Builds and first page loads are slower than usual, but behaviour is the same.
