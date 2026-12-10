import { mix } from './color';
import type { Theme } from './colors';
import { hues } from './palette';

/** What a node of a routine's graph is for (ADR 0044, Figma 5m.0). */
export type GraphFamily = 'gatilho' | 'dados' | 'condição' | 'modelo' | 'ação' | 'saída';

/** The tile color and the icon's ink of each family, derived from the theme so dark and Christmas work too. */
export function familyLook(t: Theme, family: GraphFamily): { tile: string; ink: string } {
  const hue = (h: string) => ({ tile: mix(h, t.bg, 0.16), ink: mix(h, t.text, 0.72) });
  switch (family) {
    case 'gatilho':
      return { tile: t.onAccent, ink: t.accent };
    case 'dados':
      return hue(hues.blue);
    case 'condição':
      return hue(hues.amber);
    case 'modelo':
      return hue(hues.violet);
    case 'saída':
      return hue(hues.teal);
    case 'ação':
      return { tile: t.surface, ink: t.accent };
  }
}

/** The dot of a family in lists (the chat card, a condition's exits): the strong color of the same hue. */
export function familyDot(t: Theme, family: GraphFamily): string {
  switch (family) {
    case 'gatilho':
      return t.onAccent;
    case 'dados':
      return hues.blue;
    case 'condição':
      return hues.amber;
    case 'modelo':
      return hues.violet;
    case 'saída':
      return hues.teal;
    case 'ação':
      return t.accent;
  }
}

/** The wires of the graph: plain, lit by a run, carrying a list, and the failure path. */
export function wireColors(t: Theme) {
  return { plain: t.text, lit: hues.teal, list: mix(hues.amber, t.text, 0.75), error: t.danger, canvas: mix(t.surface, t.bg, 0.45) };
}
