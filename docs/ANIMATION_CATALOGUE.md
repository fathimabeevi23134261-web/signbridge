# Animation catalogue

All clips are authored as keyframe data in `src/animation/timelines/signs.ts` and rendered by one generic SVG rig.

**Validation status: every clip is UNVERIFIED prototype content.** The movements were designed to be legible. They were not copied from a checked ISL reference. Before presenting any clip as ISL, compare it with a reliable source (for example the ISLRTC ISL dictionary) or have an ISL-competent person review it. Then record the result on the Vocabulary page, which stores it in SQLite.

| ID | Gloss | View | Hands | Authored motion | Status |
|---|---|---|---|---|---|
| num-1 | ONE | Close-up | 1 | Index finger extended, palm to viewer | Unverified |
| num-2 | TWO | Close-up | 1 | Index and middle fingers extended and spread | Unverified |
| num-3 | THREE | Close-up | 1 | Index, middle and ring fingers extended | Unverified |
| num-4 | FOUR | Close-up | 1 | Four fingers extended, thumb folded | Unverified |
| num-5 | FIVE | Close-up | 1 | Open hand, all digits spread | Unverified |
| hello | HELLO | Avatar | 1 | Flat hand beside the forehead, moving outward | Unverified |
| thank-you | THANK-YOU | Avatar | 1 | Flat hand from the chin, moving forward and down | Unverified |
| good | GOOD | Avatar | 1 | Thumb-up fist in front of the chest, short push | Unverified |
| yes | YES | Avatar | 1 | Fist bending at the wrist twice, with a head nod | Unverified |
| no | NO | Avatar | 1 | Index finger wagging, with a head shake | Unverified |
| help | HELP | Avatar | 2 | Thumb-up fist on a flat palm, both rising | Unverified |
| please | PLEASE | Avatar | 1 | Flat hand circling on the chest | Unverified |
| sorry | SORRY | Avatar | 1 | Fist circling on the chest, concerned face | Unverified |

### Batch 2 word signs (19 Dec 2026), all unverified

Authoring basis: **iconic** = a gesture widely used in India that ISL is commonly described as sharing; **recalled** = from general ISL descriptions, lower certainty. Neither is a review.

| ID | Category | Hands | Basis | Authored motion |
|---|---|---|---|---|
| namaste | Greetings | 2 | iconic | Palms pressed together at the chest, small bow |
| bye | Greetings | 1 | iconic | Open hand waved at shoulder height |
| me | Common | 1 | iconic | Index fingertip touches own chest |
| you | Common | 1 | iconic | Index points at the viewer, moving toward them |
| come | Daily | 1 | recalled | Palm toward signer, fingers bend toward body twice |
| go | Daily | 1 | recalled | Index points and moves away |
| sleep | Daily | 1 | iconic | Palm on cheek, head tilts, eyes close |
| time | Daily | 2 | iconic | Index taps back of the other wrist |
| phone | Daily | 1 | iconic | Y hand at the ear |
| toilet | Daily | 1 | iconic | Little finger raised, small shake |
| house | Common | 2 | iconic | Fingertips form a roof, then trace walls |
| eat | Food | 1 | iconic | Flat O fingertips to the mouth twice |
| drink | Food | 1 | iconic | C hand tips an imaginary glass at the mouth |
| doctor | Emergency | 2 | iconic | Two fingertips tap the inner wrist (pulse) |
| stop | Emergency | 1 | recalled | Flat palm pushed forward, lowered brows |
| male | Family | 1 | illustrated | Index along the upper lip (moustache), stroked outward. First authored as FATHER; renamed because NIOS 230 ISL, Lesson 9, Fig. 9.1 shows this gesture as MALE. The old `father` record is kept in SQLite with no animation. |
| baby | Family | 2 | iconic | Forearms cradle and rock |
| what | Questions | 1 | recalled | Open hand twists at the wrist, lowered brows (rig cannot show palm-up from the front) |

**Deferred: not authored, because their ISL form could not be described with reasonable confidence** (they stay unsupported in Text to Sign; no substitutes): water, hungry, tea, milk, pain, hospital, police, danger, happy, sad, angry, afraid, love, mother, brother, sister, friend, where, who, when, why, how, name, wait, understand, finish, welcome, money. They need an ISL reference (e.g. ISLRTC dictionary entries) or a reviewer before authoring.

### Batch 3 (numbers 0, 6–9 and A–Z): on hold, 19 Dec 2026

No letters or numbers were authored. Sources checked:
- NIOS Secondary Course 230 – Indian Sign Language, Lesson 2, p. 15: ISL two-handed fingerspelling *"is similar to that of British Sign Language (BSL). There are only minor differences such as A, E, I, O, U."* The vowels differ, and authoring the consonants from BSL would be substituting another sign language.
- NIOS Lesson 9: no alphabet or number chart.
- No written source found for numbers 0 and 6–9; a course transcript mentions one-handed and two-handed variants.

Needed to proceed: an ISL alphabet and number chart (e.g. ISLRTC material) to author from, then review. Fingerspelling stays disabled.

## Style rules applied

- One rig with consistent proportions, line weight (non-scaling 2.25 px stroke), skin tone and framing.
- Palm-facing and back-facing hands use different skin shades, plus crease or nail details, so orientation is readable. Turning the hand over animates as a horizontal squash.
- Each clip shows the start pose, the movement and a held end pose. Easing is cubic in-out with no bounce.
- Handshape changes crossfade. Facial states (neutral, smile, brows-up, concern) are discrete.
- Movement signs show a faint motion trail.
- The player offers right- or left-handed signer mirroring and states the viewing convention.

## Changing a sign

Edit its keyframes in `signs.ts`. Coordinates are in a 480×420 stage, using wrist position, with `rot: 0` meaning fingers point up. Use only handshapes from `hand-poses/shapes.ts`, then run `npm test`. On the next server start the database copy of the timeline updates. **A review belongs to one exact animation:** if a reviewed sign's timeline changes, it returns to *unverified* and its note is marked "needs a new review".

## Rig building blocks (Batch 1, 19 Dec 2026)

A technically complete rig is not an accurate ISL system. These are drawing parts only; every sign built from them stays an unverified prototype until reviewed. All of them can be seen at `/vocabulary/handshapes`.

- **Finger states:** ext, bent (knuckle only), curve (C), hook (claw/X), curl.
- **Thumb states:** side, out, up, across, alongside, opposed, touch (tip meets a named fingertip).
- **Handshapes (24):** the original 9 plus fistThumbSide, cShape, oShape, flatO, cupped, claw, lShape, yShape, pinkyUp, twoTogether, bentV, hookIndex, pinch, ringPinch, threeThumb.
- **Facings:** palm, back, and **side** (thumb-edge profile). Curved and hooked shapes are ambiguous from the front; author C, O, claw and hook signs in side view where the reference allows.
- **Facial states (8):** neutral, smile, brows-up, concern, brows-down, sad, fear, anger.
- **Body locations:** `src/animation/body.ts` (forehead, temples, eyes, nose, cheeks, ears, mouth, chin, neck, shoulders, chest, stomach, neutral space).
- **Contact:** `placeHand(key, point, target, side)` in `hand-poses/geometry.ts` positions a hand so a fingertip, thumb tip, palm centre or wrist lands exactly on a body location or on the other hand. The renderer reads the same geometry, so contact on screen matches.

## 3D signer (19 Dec 2026)

- The same clips drive both signers. The 3D signer converts each 2D keyframe into a 3D pose:
  - Hand position on the stage becomes x and y; depth comes from a heuristic.
  - `facing` becomes forearm turn: palm 0°, side 90° (palm toward the midline), back 180°.
  - The handshape becomes finger and thumb joint angles within anatomical limits.
- At contact keys (`contact` on a keyframe), wrist flex and turn are solved so the named point touches without the hand passing through the body. The solved values carry over to neighbouring keys with the same handshape and facing.
- **Anatomical fix:** the 2D hand drew the index finger where the little finger belongs, so the thumb sat next to the little finger. The layout is now thumb, index, middle, ring, little, which changes how every clip looks in 2D too. None of the clips has been reviewed against an ISL reference, before or after the fix.
- When authoring, check new clips from the Side view: depth is inferred, and a hand that looks right from the front can be too far from or too close to the body.
- Replacing the figure: a licensed rigged human `.glb` with finger bones can replace `SignerScene`'s body and head. The joint angles from `kinematics.ts` map onto standard finger bones (thumb, index, middle, ring and little, three bones each).