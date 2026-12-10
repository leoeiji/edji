import type { TextStyle } from 'react-native';

/** One family per weight: Android fakes the bold when a custom family gets a `fontWeight`. Embedded by `app.config.ts`. */
export const fonts = {
  regular: 'BricolageGrotesque_400Regular',
  semibold: 'BricolageGrotesque_600SemiBold',
  bold: 'BricolageGrotesque_700Bold',
  extrabold: 'BricolageGrotesque_800ExtraBold',
  mono: 'monospace',
  /** Only the Feed's diagrams (ADR 0032): details, arrow labels and eyebrows. */
  diagramMono: 'GeistMono_400Regular',
  diagramMonoMedium: 'GeistMono_500Medium',
  /** Only the diagram's editorial note (ADR 0032). */
  serifItalic: 'InstrumentSerif_400Regular_Italic',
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
  /** The routine graph (ADR 0044): a node's name and mono detail, a tag and a wire's label. */
  graphName: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 17 },
  graphDetail: { fontFamily: fonts.diagramMono, fontSize: 10.5, lineHeight: 13 },
  graphTag: { fontFamily: fonts.diagramMonoMedium, fontSize: 11, lineHeight: 13 },
  graphEdge: { fontFamily: fonts.diagramMonoMedium, fontSize: 9, lineHeight: 11 },
  tab: { fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16 },
} as const satisfies Record<string, TextStyle>;

export type TextVariant = keyof typeof typography;

/**
 * The text inside the Feed's diagrams (ADR 0032), drawn in SVG: names in the
 * app's sans, details, arrow labels and tags in mono (uppercase and tracked
 * where marked), and one editorial note in a serif italic. Sizes are in the
 * diagram's own units (372 wide), which scale with the screen.
 */
export const diagramType = {
  name: { fontFamily: fonts.semibold, fontSize: 12.5, lineHeight: 15 },
  detail: { fontFamily: fonts.diagramMono, fontSize: 8.5, lineHeight: 11, letterSpacing: 0.1 },
  edge: { fontFamily: fonts.diagramMonoMedium, fontSize: 7.5, lineHeight: 10, letterSpacing: 1.1 },
  tag: { fontFamily: fonts.diagramMonoMedium, fontSize: 7, lineHeight: 9, letterSpacing: 0.8 },
  value: { fontFamily: fonts.diagramMonoMedium, fontSize: 9, lineHeight: 11, letterSpacing: 0.2 },
  point: { fontFamily: fonts.semibold, fontSize: 11, lineHeight: 13 },
  note: { fontFamily: fonts.serifItalic, fontSize: 15, lineHeight: 19 },
} as const satisfies Record<string, TextStyle>;

export type DiagramTextStyle = keyof typeof diagramType;

/** A diagram text style as react-native-svg `Text` props, with no tracking where the style has none. */
export function diagramTextProps(style: DiagramTextStyle): { fontFamily: string; fontSize: number; letterSpacing: number } {
  const t: TextStyle = diagramType[style];
  return { fontFamily: t.fontFamily!, fontSize: t.fontSize!, letterSpacing: t.letterSpacing ?? 0 };
}
