import type { TextStyle } from 'react-native';

/** One family per weight: Android fakes the bold when a custom family gets a `fontWeight`. Embedded by `app.config.ts`. */
export const fonts = {
  regular: 'BricolageGrotesque_400Regular',
  semibold: 'BricolageGrotesque_600SemiBold',
  bold: 'BricolageGrotesque_700Bold',
  extrabold: 'BricolageGrotesque_800ExtraBold',
  mono: 'monospace',
} as const;

/** The only text styles in the app; the same names are in Figma ("Balão/..."). */
export const typography = {
  display: { fontFamily: fonts.extrabold, fontSize: 34, lineHeight: 38, letterSpacing: -1 },
  title: { fontFamily: fonts.extrabold, fontSize: 24, lineHeight: 29, letterSpacing: -0.5 },
  speech: { fontFamily: fonts.semibold, fontSize: 20, lineHeight: 26, letterSpacing: -0.1 },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 23 },
  label: { fontFamily: fonts.bold, fontSize: 16, lineHeight: 22 },
  caption: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
  mono: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 20 },
  /** The bottom bar's labels (ADR 0023): five fit side by side on a narrow phone. */
  tab: { fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16 },
} as const satisfies Record<string, TextStyle>;

export type TextVariant = keyof typeof typography;
