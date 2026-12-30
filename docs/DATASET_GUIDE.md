# SignBridge dataset collection guide

## What the current camera recogniser can learn

The current live recogniser extracts a **46-number, single-hand, static handshape vector** from MediaPipe's 21 hand landmarks. The existing six classes are `one`, `two`, `three`, `four`, `five`, and `good`.

The Evaluation page records repeated feature vectors for those existing classes. These are not full sign-language examples: they do not encode a sign's movement through time, signing location, body pose, facial grammar, or a two-hand relationship. Adding more samples to these six classes improves coverage of those handshapes only; it does not make words such as SORRY or THANK YOU recognisable.

## Trained ISL alphabet and number model (A–Z, 1–9)

Sign to Text uses a small neural network by default: `public/models/isl-mlp.json`, loaded and run in the browser by `src/features/recognition/isl-model.ts`.

- **Data:** `keypoint.csv` from github.com/Anvesha3116/Python_project. It holds 60,693 single-hand MediaPipe keypoint rows across 35 classes, extracted from the Kaggle image dataset prathumarikeri/indian-sign-language-isl. Each row has 21 (x, y) points relative to the wrist, from mirrored images, divided by the largest absolute value. Neither repository states a licence. Check the Kaggle dataset terms before any use beyond study or demonstration.
- **Two-handed letters:** most ISL letters use two hands. The data has one row per hand, so at run time each class takes the best score from any visible hand.
- **Training:** `node scripts/train-isl.mjs <path/to/keypoint.csv> --epochs 60`. This is a plain JavaScript MLP (42-128-64-35, leaky ReLU, Adam, cosine learning-rate decay) with augmentation: tilt, aspect stretch, jitter and left/right mirroring. It needs no Python or GPU and takes about 5 minutes on a laptop.
- **Accuracy caveat:** the 15% held-out split comes from the same image set. Its photos are very similar to each other and come from few signers, so the reported held-out accuracy is optimistic. Expect lower accuracy for new signers, other lighting and other camera angles.
- **Not covered:** signs with movement (for example J and Z, which are traced in the air) and whole-word signs. These rely on the AI reading.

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
