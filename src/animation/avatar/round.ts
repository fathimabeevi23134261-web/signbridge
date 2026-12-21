/**
 * Rounds SVG coordinates to 3 decimals so server and client render identical
 * attribute strings (floating-point noise otherwise causes hydration mismatches).
 */
export const r3 = (n: number) => Math.round(n * 1000) / 1000;