import { mix } from './color';
import type { Theme } from './colors';

/**
 * The colors of a Feed diagram (ADR 0032), from the theme's roles: paper and
 * ink, one hairline color, and the accent only on what is in focus. Works in
 * both modes because every color comes from a role.
 */
export type DiagramColors = {
  paper: string;
  ink: string;
  muted: string;
  /** Hairlines: box borders, zones, axes. */
  rule: string;
  /** A box in focus: tinted fill, accent border and name. */
  focusFill: string;
  focus: string;
  /** `start` and `store` boxes, and zones. */
  soft: string;
  zone: string;
  /** The `hero` box: ink fill, paper text. */
  hero: string;
  onHero: string;
  /** Arrows over the network, and failure paths. */
  net: string;
  danger: string;
};

export function diagramColors(t: Theme): DiagramColors {
  return {
    paper: t.bg,
    ink: t.text,
    muted: t.muted,
    rule: mix(t.muted, t.bg, 0.4),
    focusFill: t.data[1],
    focus: t.accent,
    soft: t.surface,
    zone: mix(t.surface, t.bg, 0.45),
    hero: t.text,
    onHero: t.bg,
    net: t.category.tools,
    danger: t.danger,
  };
}
