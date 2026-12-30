# Interface design

- **Tokens:** every colour, radius and shadow is a CSS variable in `src/app/globals.css`, with a light set (`:root`) and a dark set (`[data-theme="dark"]`). Shared surfaces are the `card` and `glass` utilities.
- **Theme:** light, dark or match the device (`src/lib/theme.ts`). The choice is saved as `signbridge.theme`; `src/lib/theme-script.ts` applies it before first paint.
- **Navigation:** a side rail from 1280 px, a top bar with a menu below that, and a tab bar on phones. All read `src/components/SiteHeader/nav.ts`.
- **Dashboard:** `src/features/dashboard`. Recent and popular signs come from the local history, so they are empty until the app is used.
- **Learning data:** `src/features/learning`. Favourites, recently viewed signs, practice scores and active days are kept in this browser's local storage. A streak day is any day with practice, a translation or a sign lookup. A sign is learned at a camera-check score of 80% or more. Badges are computed from the same data.
- **Links:** `/vocabulary?sign=<id>` opens a sign and `/practice?sign=<id>` starts practising it.
- **Reference videos:** official ISLRTC lessons (`src/features/vocabulary/reference.ts`). YouTube is contacted only after the learner presses play.
