# SignBridge dataset collection guide

## What the current camera recogniser can learn

The current live recogniser extracts a **46-number, single-hand, static handshape vector** from MediaPipe's 21 hand landmarks. The existing six classes are `one`, `two`, `three`, `four`, `five`, and `good`.

The Evaluation page records repeated feature vectors for those existing classes. These are not full sign-language examples: they do not encode a sign's movement through time, signing location, body pose, facial grammar, or a two-hand relationship. Adding more samples to these six classes improves coverage of those handshapes only; it does not make words such as SORRY or THANK YOU recognisable.

## Recording a useful static-handshape dataset

For each existing class:

1. Use the Evaluation page and choose the correct label.
2. Record multiple separate sessions, not one long session.
3. Vary signer, distance, camera height, lighting, and hand position.
4. Keep the full hand visible and avoid motion blur.
5. Record at least 20 frames in each session and at least 2 sessions per class before using kNN.
6. Keep the condition field descriptive (for example: `signer-02; daylight; 60 cm; right hand`).
7. Review the confusion matrix and per-class precision/recall/F1. Do not rely on training-set accuracy.

The kNN option now stays disabled until at least two classes each have 20 samples across at least two distinct sessions. This reduces the chance of enabling it from one short, highly repetitive recording.

## Adding a new ISL sign safely

Do not add a word label merely because the English word is common. Before creating a recognisable class or animation, collect a reliable ISL reference (for example, an ISLRTC dictionary entry) or review from an ISL-competent signer. Record the source and document:

- dominant and non-dominant handshape;
- palm and finger orientation;
- signing location relative to the body;
- movement path, direction, repetition, and timing;
- relevant facial expression and head/body movement;
- whether the sign varies by region or signer.

A dynamic sign needs **sequence samples** captured over time, with signer-independent train/validation/test splits. The current 46-value static vector and Evaluation recorder are not a valid dynamic-sign dataset pipeline. Do not train SORRY, THANK YOU, or another moving sign by treating individual frames as unrelated static examples.

## Dataset quality and privacy

- Collect consent from every participant before recording samples.
- The app stores numeric landmark feature vectors, not webcam images or video.
- Keep each recording session separately labelled so evaluation can hold out entire sessions.
- Never put one person's frames in both training and test folds.
- Include negative/unknown examples when the future sequence model supports them.
- Do not claim ISL translation or production accuracy from synthetic tests or a small single-signer dataset.
