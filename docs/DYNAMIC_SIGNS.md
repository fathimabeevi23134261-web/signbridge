# Moving ISL signs (on device)

Sign to Text reads six moving signs without internet: Good Morning, Hello, Hug, Thank you, What is your name, Wrong. The model is `public/models/isl-dynamic.json`, run by `src/features/recognition/dynamic-model.ts`.

## Data

Indian Dynamic Sign Language Dataset (Kaggle: pratikshadewarde/indian-dynamic-sign-language-dataset), 8 signers. Its licence is "Other (specified in description)", and the description states no terms: check with the author before any use beyond study or demonstration.

Only the original takes are used, not the dataset's edited copies (zoom, brightness, mirror and so on). All 32 takes of each of the six words are used. Two takes per signer of the five animal signs are trained as "no sign", so that other movements are rejected.

## Rebuild

1. Put the `*_base_NN.mp4` videos in `datasets/idsld/<sign>/`.
2. `node scripts/convert-idsld.mjs` converts them to H.264 (see the comment in the script for ffmpeg.wasm).
3. `node scripts/extract-dynamic.mjs --gpu` reads the hand landmarks. It resumes from the existing `datasets/idsld-landmarks.json`; delete that file to start over.
4. `node scripts/train-dynamic.mjs` runs cross-validation and saves the model.

## Accuracy

Each signer was held out in turn and tested on a model trained on the other seven. "Written" is what the app would write, at a confidence of 0.5 or more.

| Sign | Written correctly |
|---|---|
| Thank you | 27 / 32 |
| Good Morning | 27 / 32 |
| Hug | 27 / 32 |
| What is your name | 26 / 32 |
| Hello | 25 / 32 |
| Wrong | 23 / 32 |
| **All** | **81%** |

A wrong word was written for 0.5% of the clips (1 of 192); for the rest nothing was written. An animal sign was read as a word in 1 of 80 clips. Results vary by signer: the best guess was right for 46% of clips from the weakest signer and 100% from the strongest.

The threshold, the 7 s segment limit and the hand-size measure were chosen with these same scores, so expect slightly lower accuracy in practice.

## Hand size and resting hands

- Handshapes are divided by hand size. The size is the largest of several palm distances and never less than 70% of the typical size in the segment. With a single distance, a hand pointing at the camera measured almost zero and the shape exploded, which hurt "Wrong" most.
- Hands that hang straight down are treated as resting. The letter model was not trained on resting hands and read them as F or G in half of the recorded clips.
- When the features or the model change, raise the version in `DYNAMIC_MODEL_URL`, because browsers cache the model file.

## Limits

- One sign at a time. Rest or drop the hands after each sign.
- Only hands are used: no face, body or signing location.
- The signs have not been reviewed by an ISL-competent person.
