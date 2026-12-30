# Moving ISL signs (on device)

Sign to Text reads 13 moving signs without internet: Alright, Father, Good Morning, Hello, Hospital, House, How are you, Hug, Mother, School, Thank you, What is your name, Wrong. The model is `public/models/isl-dynamic.json`, run by `src/features/recognition/dynamic-model.ts`.

## Data

640 clips from two datasets:

- **IDSLD**: Indian Dynamic Sign Language Dataset (Kaggle: pratikshadewarde/indian-dynamic-sign-language-dataset), 272 clips, 8 signers. Its licence is "Other (specified in description)", and the description states no terms: check with the author before any use beyond study or demonstration. Only original takes are used, not the edited copies.
- **INCLUDE** (AI4Bharat, https://zenodo.org/records/4010759), 368 clips. Licence CC BY 4.0: credit is required. It does not name its signers, so each recording run is treated as one signer group.

Signs outside the word list are trained as "no sign", so that other movements are rejected. Tried and left out because they were read poorly: Friend, Good evening, Good night, Good afternoon, Good, Doctor, You. "I" was left out because it was too often written as a wrong word. Bad had too few signers.

## Rebuild

1. IDSLD: put the `*_base_NN.mp4` videos in `datasets/idsld/<sign>/`, then run `node scripts/convert-idsld.mjs` (see the comment in the script for ffmpeg.wasm) and `node scripts/extract-dynamic.mjs --gpu`.
2. INCLUDE: `node scripts/download-include.mjs`, then `node scripts/extract-dynamic.mjs --gpu --all --videos datasets/include --out datasets/include-landmarks.json --source "INCLUDE (AI4Bharat), CC BY 4.0"`.
3. `node scripts/train-dynamic.mjs` runs cross-validation and saves the model.

Landmark reading resumes from the existing `datasets/*-landmarks.json` files; delete one to start it over.

## Accuracy

Signers were held out in eight rounds and tested on a model trained on the rest. "Written" is what the app would write from the clip, early reading included.

| Sign | Written correctly |
|---|---|
| Wrong | 29 / 32 |
| Hello | 47 / 53 |
| Hug | 28 / 32 |
| Thank you | 45 / 52 |
| How are you | 18 / 21 |
| Alright | 17 / 21 |
| Mother | 16 / 20 |
| School | 16 / 20 |
| Father | 15 / 20 |
| Hospital | 15 / 20 |
| What is your name | 23 / 32 |
| Good Morning | 35 / 53 |
| House | 10 / 20 |
| **All** | **314 / 396 (79%)** |

A wrong word was written for 10 of 396 clips. Another sign was read as a word in 9 of 244 clips. For the rest nothing was written.

The word list and the feature choices were picked with these same scores, and an INCLUDE signer may appear in another word's training clips, so expect lower accuracy in practice.

The previous model was trained on IDSLD only. On INCLUDE clips it wrote Good Morning correctly 0 of 21 times and Thank you 0 of 20 times.

## How a sign is described to the model

- The hand that moves most is always the main hand, drawn as a right hand, so left- and right-handed signers look alike.
- The 12 time steps follow both time and distance moved, so pauses and speed matter less.
- Tracking gaps of up to 0.4 s are filled in.
- Handshapes are divided by hand size: the largest of several palm distances, and never less than 70% of the typical size in the segment.
- When the features or the model change, raise the version in `DYNAMIC_MODEL_URL`, because browsers cache the model file.

## Finding the start and end of a sign

Hand speed compares the hand with where it was 200 ms earlier (`HandSpeed` in `isl-model.ts`). Comparing neighbouring frames made tracker jitter look like movement at higher frame rates, so the end of a sign was never noticed.

All 396 word clips were replayed at 25 fps with simulated tracker jitter of 1.5% of the hand size, using the saved model:

| | Read correctly | Nothing written |
|---|---|---|
| Before | 122 | 271 |
| After | 353 | 36 |

The model was trained on these clips, so this shows the effect of the change, not the accuracy on new people. The held-out scores above were measured before this change and have not been repeated.

## Signs the user teaches

Sign to Text > Words > **Teach a sign** records a movement 5 times (at least 3) and reads it from then on. Code: `taught-signs.ts`, `TeachSign.tsx`. The recordings are hand positions, not video, and stay in that browser (localStorage), so they do not follow the user to another device.

A new movement is compared with each recording by dynamic time warping plus the model's first hidden layer. Tested on INCLUDE signs the model does not know, 5 taught at a time with 5 recordings each, the tested clip left out:

| | Result |
|---|---|
| Taught sign read correctly | 102 / 140 |
| Read as another word | 2 / 140 |
| Built-in words read correctly, before and after teaching | 384 / 390, 383 / 390 |
| Sign that was not taught read as a taught one | 15 / 103 |

The limits were chosen on the same clips, clips were grouped by recording run because INCLUDE does not name its signers, and the built-in words are training clips.

## AI guesses

On 19 INCLUDE clips, one per word, Gemini 3.5 Flash-Lite named 2 correctly (16 answered, 3 were refused for quota), at 85-95% claimed confidence. Its answers are therefore only offered as guesses, and never replace an on-device result.

## Limits

- One sign at a time. Rest or drop the hands after each sign.
- Only hands are used: no face, body or signing location.
- The signs have not been reviewed by an ISL-competent person.
