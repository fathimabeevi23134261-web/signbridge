# SignBridge project audit and changes

## Audit result

The webcam pipeline is present and uses `getUserMedia`, MediaPipe Hand Landmarker, and a requestAnimationFrame loop. The code requests two detected hands and draws their landmarks. The main limitation is downstream: `SignToText` passes only `hands[0]` to `analyseHand`, and the active rules recognise only six static, single-hand classes (`one`, `two`, `three`, `four`, `five`, `good`).

The existing `sorry` entry is a Text-to-Sign animation/lookup entry, not a webcam recognition class. The webcam classifier therefore has no SORRY label or model to predict. The current feature vector is a static, 46-number representation of one hand. It does not encode a sequence of movement frames, signing location, facial grammar, or a relationship between both hands.

The Evaluation page records multiple snapshots of that static feature vector. Those snapshots are useful for improving static handshape kNN, but are not a dynamic sign-language dataset.

## Changes in this update

- kNN no longer compares vectors of different lengths by silently truncating them.
- The sample API rejects batches with inconsistent feature dimensions.
- The sample API rejects a new feature dimension for a class that already has samples, avoiding mixed-schema training data.
- kNN is enabled only when at least two classes each have 20 frames collected across at least two separate sessions.
- Added `docs/DATASET_GUIDE.md` with a responsible collection protocol and the requirements for future dynamic-sign data.
- Added tests for kNN feature-dimension integrity.

## What is not claimed as fixed

This update does not make SORRY, THANK YOU, HELP, or other dynamic signs recognisable by webcam. That requires a temporal feature pipeline, sequence recorder, labelled reference-backed ISL samples from multiple signers, and a sequence classifier. No authentic ISL dataset was included in the uploaded archive, so no training examples have been fabricated or relabelled.

## Archive contents

The uploaded ZIP did not contain the live `data/signbridge.db` file or its WAL/SHM files. It did contain three dated database backups under `data/backups/`. The edited archive preserves those backups and does not manufacture a replacement live database. On first launch, the app can initialise a fresh database from the code seeds; restore a backup only if you intend to recover the prior local data.
