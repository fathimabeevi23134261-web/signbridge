# SignBridge — Test plan and results

Status key: **Pass** = verified, **Auto** = covered by `npm test` (synthetic data), **Manual** = must be run by a person with a webcam. Not yet run.

Recorded on 18 Dec 2026, Windows 11, Node 26.15.1, production build (WASM SWC + webpack).

## Automated

`npm test` (18 tests, all passing):

- Text lookup: words, phrases, numbers; unsupported words flagged and never substituted; every mapping points to an existing clip.
- Timelines: known handshapes, ascending keyframes, correct `twoHanded` flags, sequence compilation, switching between close-up and avatar views.
- Rule classifier on synthetic landmarks: all six classes recognised; mirrored left hand recognised; unsupported handshape (pinky only) declined.
- kNN: nearest class chosen; distant input declined; leave-one-session-out.
- Metrics: precision, recall, F1 and accuracy on a known example.
- Stabiliser: needs 7 of 10 frames to agree.

Synthetic tests check the logic only. They are **not** evidence of real-world accuracy.

## API smoke test (done)

| Check | Result |
|---|---|
| `GET /api/health` | Pass: `{"db":"ok"}` |
| Vocabulary seeded | Pass: 6 gestures, 13 signs, 5 phrases |
| History insert, then correction, then read back | Pass |
| Marking a sign reviewed without a reference note | Pass: rejected (400) |
| Invalid history event | Pass: rejected (400) |
| Samples insert, then delete one session | Pass |
| Clear history | Pass |
| All pages and local model/WASM assets return 200 | Pass |

## Specification test cases

| ID | Scenario | Expected | Status |
|---|---|---|---|
| TC-01 | Launch with internet disabled after setup | Core features work | Manual |
| TC-02 | Deny camera permission | Explanation, retry, Text to Sign link | Manual |
| TC-03 | Allow camera, show one hand | Preview and landmarks, no freezing | Manual |
| TC-04 | Supported gesture in good light | Correct label, confidence, stable | Manual (logic: Auto) |
| TC-05 | Unsupported gesture | "Not recognised" | Manual (logic: Auto) |
| TC-06 | Same gesture at several distances | Record behaviour (Evaluation page, conditions field) | Manual |
| TC-07 | Enter a supported word | Mapped animation plays | Auto (lookup) + Manual (visual) |
| TC-08 | Enter an unsupported word | Unsupported state; no sign | Auto |
| TC-09 | Pause, replay, change speed | Controls behave | Manual |
| TC-10 | Correct a result | Saved, shown in History | API: Pass; UI: Manual |
| TC-11 | Inspect network traffic during camera use | Only same-origin requests (`/api/*`, `/mediapipe/*`); no frames sent | Manual: DevTools → Network |
| TC-12 | Restart and check history | History persists | Manual (SQLite file-backed) |

## Measured results

Fill these in from the Evaluation page after recording sessions with real people. Include the number of people, the lighting, the distances and the session count.

| Classifier | Sessions | Samples | Accuracy | Macro F1 | Notes |
|---|---|---|---|---|---|
| Rules | | | | | |
| kNN (leave one session out) | | | | | |
| Live feedback | | | | | |
