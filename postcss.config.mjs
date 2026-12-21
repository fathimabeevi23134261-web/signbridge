// Tailwind v4 through PostCSS (used by the webpack build; see README
// "Windows Smart App Control" for why the app builds with webpack + WASM SWC).
const config = {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};

export default config;
