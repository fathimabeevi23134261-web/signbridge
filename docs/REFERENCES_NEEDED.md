# ISL references needed (19 Dec 2026)

**Audit result:** all 91 vocabulary entries were checked.
- 31 have animations that actually play. None is frozen, broken, a static image, or a copy of another word's movement.
- 60 have no animation because no ISL reference is available.
- `tests/animation-audit.test.ts` keeps this true: every entry must be either a moving clip or unsupported with a reason.

**Decision (user, 19 Dec 2026):** the missing entries are animated only from references the user sends. Nothing is guessed, and nothing is borrowed from ASL or BSL. Every new sign starts as an *Unverified prototype*, with its source recorded in SQLite.

## What a usable reference looks like

Any of these works, one per sign or one document for many:
- a screenshot or link from the ISLRTC dictionary,
- a page from an ISL textbook (for example NIOS),
- an ISL chart.

Claude can read images and PDFs, but cannot watch video. For video-only references, send 2–4 screenshots covering the start, middle and end of the movement.

Each sign needs:
1. Handshape of each hand (finger and thumb positions).
2. Palm direction.
3. Where the sign is made (chest, chin, side of the head…).
4. Movement (direction, repetition) and whether it uses one hand or two.
5. Facial expression, if the source shows one.

## Entries waiting (34 words and numbers)

| Category | Entries |
|---|---|
| Common | MONEY, NAME |
| Daily | FINISH, UNDERSTAND, WAIT |
| Emergency | DANGER, HOSPITAL, PAIN, POLICE |
| Emotion | AFRAID, ANGRY, HAPPY, LOVE, SAD |
| Family | BROTHER, SISTER (NIOS describes both as two-sign compounds), FRIEND, MOTHER, FATHER (retired; needs a fresh reference) |
| Food | HUNGRY, MILK, TEA, WATER |
| Greeting | WELCOME |
| Number | 0, 6, 7, 8, 9 |
| Question | HOW, WHY, WHEN, WHERE, WHO (WHEN, WHERE and WHO are noted as NIOS two-sign compounds) |

## Alphabet (26 letters): on hold

Fingerspelling stays disabled until all 26 letters can be authored from one ISL source and reviewed together (user decision, confirmed 19 Dec 2026). NIOS notes that ISL fingerspelling resembles BSL's except for the vowels, so a BSL chart is not a substitute.
