# SignBridge

A local-first, limited-vocabulary prototype for two-way communication between a hearing person and a person who uses Indian Sign Language (ISL).

- **Sign to Text**: webcam → MediaPipe hand landmarks (in the browser) → handshape classifier → text, confidence, optional speech, correction.
- **Text to Sign**: typed word or curated phrase → vocabulary lookup → 2D SVG avatar / close-up hand animation.

> SignBridge recognises six isolated static handshapes and plays thirteen curated animations. It is **not** an interpreter and does not translate ISL. All sign animations are **unverified prototype content** until they are reviewed (see [Validation](#validation)).

## AI assist (Google Gemini)

Optional features that need internet and a Gemini API key in `.env.local` (see `.env.example`). The key stays on the server; the browser never sees it. Each page has an **AI assist** switch and a sign-language picker (ISL by default; ASL, BSL and others).

| Feature | Where | What is sent to Gemini |
|---|---|---|
| Speech to text (push to talk) | Text to Sign, **Speak** | Up to 30 s of microphone audio (16 kHz WAV) |
| Text to sign for any word | Text to Sign | The typed text. Curated ISL clips are used where they exist; Gemini orders the signs and animates the rest |
| Learner feedback | **Practice** page | 8 still frames of the attempt and the target sign |

**AI-learned signs.** Each sign Gemini animates is stored in the `ai_signs` table and reused from then on (also offline), so a word is generated once and plays the same way every time. Practice → AI-learned lists them; remove a sign that looks wrong and it is generated again next time. AI-generated signs are labelled *AI-generated · unverified* everywhere. They can be wrong, especially for ISL, where public training data is scarce: confirm them with a fluent signer or the ISLRTC dictionary before teaching them.

## Use on a phone

Phones only allow the camera and microphone on **https** pages.

```bash
npm run build
npm run phone          # or: npm run phone -- --dev
```

`scripts/phone.mjs` makes a self-signed certificate (with the OpenSSL that ships with Git for Windows), starts the app, and serves it at `https://<this-computer's-IP>:3443` to devices on the same Wi-Fi. On the phone, accept the certificate warning once (Advanced → Proceed), then use the browser's **Add to Home screen** to install it as an app. Allow Node.js through the Windows firewall for private networks if the phone cannot connect. Anyone on the same network can use the AI features, which spend your Gemini quota (requests are rate-limited per device).

## Requirements

- Windows 10/11 (or macOS / Linux), Node.js **22.13+** (built and tested on Node 26.15.1 LTS)
- A recent Chrome or Edge, and a webcam (720p is enough)
- No Python, GPU, cloud account, Blender or FFmpeg

## Setup (one time, needs internet)

```bash
cd signbridge
npm install          # also runs `npm run setup`
```

`npm run setup` (scripts/setup-assets.mjs) copies the MediaPipe WASM runtime into `public/mediapipe/wasm/` and downloads the Hand Landmarker model to `public/mediapipe/models/hand_landmarker.task`. After this, the app makes no network requests.

## Run

```bash
npm run build        # production build (first time and after code changes)
npm start            # http://127.0.0.1:3000
```

For development with hot reload: `npm run dev`.

Other commands: `npm test` (unit tests, Node's built-in runner), `npm run lint`.

### Windows Smart App Control

On this machine, Windows **Smart App Control** blocks unsigned native `.node` binaries, including Next.js's SWC compiler. `scripts/next.mjs` detects this and switches automatically to Next's official WebAssembly SWC (`@next/swc-wasm-nodejs`) with the webpack bundler. It works the same, but builds are slower. On machines without this policy, Next runs normally with Turbopack. Set `SIGNBRIDGE_FORCE_WASM=1` to force the WASM path.

## Offline demo checklist (TC-01)

1. Run `npm install` and `npm run build` while online.
2. Start the app once with `npm start` while online, so the font is cached.
3. Disconnect from the internet, then run `npm start` again and test both modes.
4. Speech output uses the OS voices through `speechSynthesis`. Most Windows voices are local, but "Online"/"Natural" voices in Edge are not. Check which voice is used, or leave speech off.

## How it works

| Layer | Choice | Location |
|---|---|---|
| UI | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 | `src/app`, `src/components` |
| Camera | `getUserMedia`; frames processed in memory only | `src/components/CameraPanel` |
| Landmarks | MediaPipe Tasks Vision Hand Landmarker, served from `public/` | `src/features/recognition/landmarker.ts` |
| Features | Wrist-relative, palm-scaled coordinates; left hands mirrored; finger and thumb extension scores | `features.ts` |
| Classifier | Handshape-rule baseline, plus an optional kNN trained on your own recorded samples; acceptance threshold and margin; 10-frame majority vote | `classifiers.ts`, `stabiliser.ts` |
| Storage | SQLite through Node's built-in `node:sqlite` at `data/signbridge.db`; history, samples and AI signs go to Supabase when configured | `src/lib/db.ts`, `src/lib/store.ts`, `src/app/api/*` |
| Animation | Layered SVG rig (body, head with facial states, 2-bone IK arms, procedural hands); signs stored as keyframe data; one generic player | `src/animation/*`, `src/components/SignAnimationPlayer` |
| Speech | Browser `speechSynthesis` (optional) | `src/lib/speech.ts` |

Database tables: `gesture_classes`, `gesture_samples` (landmark feature vectors only, never images), `sign_animations`, `phrase_mappings`, `recognition_history`.

### Supabase (optional)

1. Run `supabase/schema.sql` in the Supabase SQL Editor.
2. Set `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in `.env.local` and restart the app.
3. To copy existing local data: `node --env-file=.env.local scripts/copy-to-supabase.mjs`.

History (including text typed in Text to Sign), landmark samples and AI-generated signs are then stored in Supabase. The vocabulary and its reviews stay in SQLite. Without these settings everything stays local.

### Scheduled tasks

Tasks run on their own while the app runs. No extra package or command is needed. `src/instrumentation.ts` starts the scheduler with the server, and it looks for due tasks once a minute.

| Task | Default | Setting | What it does |
|---|---|---|---|
| `storage-check` | `daily 02:00` | `CRON_STORAGE_CHECK` | Checks that the database answers |
| `database-backup` | `weekly sun 02:30` | `CRON_DATABASE_BACKUP` | Copies `signbridge.db` to `data/backups/` and keeps the newest 4 scheduled copies. Not on the live site |
| `run-cleanup` | `monthly 1 03:00` | `CRON_RUN_CLEANUP` | Deletes task run records older than 180 days |

**Change a schedule:** set it in `.env.local` and restart the app. Formats: `every 30m`, `every 6h`, `every 2d`, `daily 02:00`, `weekly sun 02:30`, `monthly 1 03:00`, `off`. In shorter months, `monthly 31` runs on the last day. A schedule that cannot be read is logged and its task does not run.

**Missed runs:** if the app was closed at the scheduled time, the latest missed run happens once when it starts. All tasks therefore run on the very first start.

**Failures:** a task is tried up to 3 times, then waits for its next scheduled time. If the server stops during a task, that run is marked as failed and the task is free to run again after 15 minutes.

**Run history:** the `job_runs` table stores the start, duration, status, attempts and error of every run. The server log shows the same with the prefix `[cron]`.

**Test it:** set `CRON_STORAGE_CHECK=every 1m` in `.env.local`, start the app and watch the log for two minutes. To read the stored history:

```bash
node -e "const {DatabaseSync}=require('node:sqlite');console.table(new DatabaseSync('data/signbridge.db',{readOnly:true}).prepare('SELECT * FROM job_runs ORDER BY started_at DESC LIMIT 20').all())"
```

**Add a task:** add an entry to `JOBS` in `src/lib/scheduler.ts`. Make it safe to repeat, because a failed attempt is tried again. For the live site, see [Deployment](docs/DEPLOYMENT.md#scheduled-tasks-on-the-live-site).

## Privacy

- Webcam video is never recorded. Signs you teach are saved as hand positions in your browser. Each frame is read from the `<video>` element, passed to the local model, and dropped.
- The model and its runtime are served by this app. There is no CDN or analytics. With **AI assist** on, the data listed in [AI assist](#ai-assist-google-gemini) is sent to Google Gemini, and only when you use those features. Turn AI assist off to keep everything on the device. Telemetry is turned off by the launcher (`NEXT_TELEMETRY_DISABLED=1`).
- `npm start` listens on `127.0.0.1` only. `npm run phone` serves the local network over HTTPS.
- The camera switches off when you leave the page or press Stop.
- You can clear history (History page) and recorded samples (Evaluation page) at any time.

## Data provenance

| Asset | Source | Licence |
|---|---|---|
| Hand Landmarker model (`hand_landmarker.task`, float16 v1) | Google MediaPipe model storage | Apache-2.0 |
| MediaPipe Tasks Vision WASM | npm `@mediapipe/tasks-vision` | Apache-2.0 |
| Poppins, Inter, JetBrains Mono fonts | Google Fonts through `next/font` (self-hosted at build time) | SIL OFL 1.1 |
| lucide-react icons | npm | ISC |
| Avatar, hands and all sign animations | Authored for this project | Project's own |
| Gesture samples | Recorded by the user on the Evaluation page | Project's own |

The trained recognition models use external datasets: see [100 words and 100 sentences](docs/SIGN_MODEL.md), [the ISL alphabet and number model](docs/DATASET_GUIDE.md) and [the older moving-sign model behind Teach a sign](docs/DYNAMIC_SIGNS.md). The videos and images are not redistributed.

## ISL reference videos\n\nThe Vocabulary page includes official ISLRTC topic videos for greetings and manners, plus a word-specific link to the official ISLRTC dictionary for each entry. See [ISL reference video integration](docs/ISL_REFERENCE_VIDEOS.md). These are learning references, not recognition training data.\n\n## Validation

Every sign animation and every recognised class label is **unverified** until checked against a reliable ISL source, such as the ISLRTC ISL dictionary, or reviewed by an ISL-competent person. To record a review, open the **Vocabulary** page, choose a sign, and use "Record an ISL review". A reviewed status requires a note naming the source or reviewer. The status appears wherever the sign plays. See `docs/ANIMATION_CATALOGUE.md`.

## Evaluation

The **Evaluation** page lets you:

1. Record labelled static-handshape landmark samples (about 30 frames per 3-second session) under conditions you describe.
2. Test the handshape rules on all samples, test kNN leave-one-session-out, and review live results that were confirmed or corrected on the Sign to Text page.
3. Read per-class precision, recall, F1, a confusion matrix, accuracy and macro-F1.

For kNN, each class must have at least 20 samples across at least two separate sessions. See [the dataset collection guide](docs/DATASET_GUIDE.md) before collecting or adding classes.

Report the numbers together with their conditions (people, lighting, distance, number of sessions). The unit tests use synthetic landmarks only, so **they say nothing about real-world accuracy**.

## Limitations

- Only isolated static handshapes are recognised. Movement, location, facial grammar and continuous signing are not.
- Phrases are short curated sequences. English word order is not treated as ISL grammar.
- Accuracy depends on lighting, distance, camera and signer, and is not yet measured on real people (see Evaluation).
- Speech output may use network voices in some browsers.

## 3-minute demo script

1. Home: explain the two modes and the local-only design.
2. Sign to Text: start the camera and show the live landmarks and the Model "Ready (local)" status.
3. Show **Two**, **Five** and **Good**. Point out the confidence meter and the 10-frame stability check, then mark one result Correct.
4. Show an unsupported handshape (for example, only the pinky raised) and point out **Not recognised**.
5. Text to Sign: type "Please help". It plays as a two-sign sequence. Switch to 0.5× and press Replay.
6. Type "hello banana". "banana" is flagged as unavailable, and no substitute sign is shown.
7. Show the Evaluation and History pages, then close on the About page's limitations.

## Project structure

```
src/
  app/                     pages + API route handlers (localhost only)
  components/              CameraPanel, SignAnimationPlayer, RecognitionResult, SiteHeader, ui
  features/
    recognition/           landmarker, features, classifiers, stabiliser, metrics, pages
    text-to-sign/          parser + page
    vocabulary/            curated vocabulary data + browser
    history/
  animation/
    avatar/                SVG rig (Avatar, Hand)
    hand-poses/            handshape library
    timelines/             sign clips as keyframe data
    timeline.ts            sequence compiler + pose interpolation
  lib/                     db (SQLite), client API, speech
scripts/                   setup-assets.mjs, next.mjs (launcher)
tests/                     node:test unit tests
docs/                      SRS.md, TEST_PLAN.md, ANIMATION_CATALOGUE.md
data/                      signbridge.db (created on first run, git-ignored)
```
