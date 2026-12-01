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
