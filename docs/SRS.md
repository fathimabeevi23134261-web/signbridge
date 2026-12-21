# SignBridge — Requirements traceability

This file is based on the project specification (`signbridge.pdf`, 15 Dec 2026). It maps each requirement to its implementation and to how it is verified.

## Scope

This is a local, constrained-vocabulary prototype. Out of scope: continuous or open-domain ISL translation, English-to-ISL grammar, 3D avatars, Blender, FFmpeg, cloud services, and large-scale training.

### Architecture decision

The specification suggested Python, FastAPI and scikit-learn for classification, or an in-browser classifier if that reduces integration risk. Python is not installed on the target machine, so classification runs in the browser (handshape rules plus an optional kNN). SQLite is reached through Next.js route handlers on localhost using Node's built-in `node:sqlite`. As a result there is one process, and no native database driver is needed.

## Functional requirements

| ID | Requirement | Implementation | Verification |
|---|---|---|---|
| FR-01 | Local launch | `npm start` serves on 127.0.0.1:3000; no accounts | TC-01 |
| FR-02 | Camera permission | `CameraPanel` states: off, waiting, denied, not found, busy, unsupported, error; "Try again" and a link to Text to Sign | TC-02 |
| FR-03 | Live hand landmarks | MediaPipe Hand Landmarker at about 15 fps; skeleton overlay on a canvas; hands, inference time and fps shown | TC-03 |
| FR-04 | Gesture prediction | `classifyRules` / `classifyKnn`; threshold (adjustable, default 70%) plus margin; 10-frame stabiliser; "Not recognised" state | TC-04, TC-05, unit tests |
| FR-05 | Prediction correction | Correct / "Wrong — it was…" / record a missed sign → `PATCH /api/history/:id`, `POST /api/history` | TC-10 |
| FR-06 | Text input | Text to Sign form plus example chips | TC-07 |
| FR-07 | Animation playback | Play/pause, replay, scrubber, 0.5× and 1×, right- or left-handed signer, step-through of the sequence | TC-09 |
| FR-08 | Unsupported phrases | `parseText` marks unknown words; no substitution; empty-state message | TC-08, unit tests |
| FR-09 | Speech output | `speechSynthesis`; Speak buttons; optional auto-speak | Manual |
| FR-10 | Local history | `recognition_history` table; History page; Clear history | TC-10, TC-12 |
| FR-11 | Privacy | Frames stay in memory; model served locally; server bound to 127.0.0.1 | TC-11 |
| FR-12 | Limitations | About page, footer, in-context notices, validation badges | Review |

## Non-functional requirements

| Area | How it is addressed |
|---|---|
| Usability | Two modes clearly separated; plain-language states; examples for every input |
| Performance | Frames sampled at about 15 fps; inference time and fps shown; animation driven by requestAnimationFrame |
| Reliability | Camera, model and database states are shown; API errors appear inline |
| Accessibility | Keyboard-operable controls; visible focus; skip link; `aria-live` results; meters and radio groups use ARIA; reduced motion means no autoplay and 0.5× by default; Manrope/Inter typefaces; WCAG AA contrast palette (status never shown by colour alone) |
| Privacy | See FR-11 |
| Maintainability | Camera, landmarks, features, classification, vocabulary, animation and storage are separate modules; signs are data, not components |

## Data model

The tables follow the specification: `gesture_classes`, `gesture_samples`, `sign_animations`, `phrase_mappings`, `recognition_history`. They are created and seeded in `src/lib/db.ts`. Re-seeding never overwrites validation status or reviewer notes.
