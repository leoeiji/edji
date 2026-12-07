/**
 * Brand primitives (ADR 0014). Nothing outside `theme/` uses them: screens use
 * the roles in `colors.ts`. `EdjiColors.kt` repeats the light ones for the
 * native voice session; `__tests__/nativeColors.test.ts` keeps both equal.
 */
export const palette = {
  white: '#FFFFFF',
  mist: '#E9F8ED',
  pine: '#073E2B',
  mint: '#78FF9B',
  moss: '#4C6357',
  red: '#B3261E',

  night: '#04251A',
  nightMist: '#0C3B2A',
  nightText: '#EAFBEF',
  nightMoss: '#A3C2AF',
  nightRed: '#FF9A8C',
} as const;

/**
 * Hues for charts that separate categories (ADR 0014, Dec 2026 amendment):
 * parts of the context, the cache, providers. Never red, which stays for
 * errors. `colors.ts` shades them per theme so each reads at 3:1 as a graphic.
 */
export const hues = {
  blue: '#3B6FE0',
  amber: '#E0A030',
  violet: '#9B5DE5',
  teal: '#2AA198',
  sky: '#4BB4E6',
  indigo: '#6B5CE7',
  orange: '#E07A3B',
} as const;

/**
 * The Christmas theme (ADR 0033): wrapping paper, a red ribbon and a thin gold
 * line. Only `colors.ts` reads these; `app.config.ts` repeats the ribbon and
 * the gold for the launcher icon, and a test keeps them equal.
 */
export const christmas = {
  paper: '#FFF8EC',
  kraft: '#F6E8D0',
  ink: '#6B5B45',
  ribbon: '#C8102E',
  ribbonLight: '#CF2640',
  gold: '#E2B04A',
  goldPale: '#FFE3A3',
  goldInk: '#2A1A05',
} as const;
