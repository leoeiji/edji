import { mix } from './color';
import { christmas as x, hues as h, palette as p } from './palette';

/** Color roles. A screen never asks for "pine": it asks for what the color does. */
export type Theme = {
  /** The screen. */
  bg: string;
  /** Cards, fields and the person's messages. */
  surface: string;
  text: string;
  muted: string;
  /** Actions, selected items and the Edji's body, with what sits on it. */
  accent: string;
  onAccent: string;
  /** Only errors and deleting. */
  danger: string;
  /** The Edji speaking with its body: the card, its text, and its eyes and highlights. */
  speech: string;
  onSpeech: string;
  onSpeechStrong: string;
  /** A quiet or a danger button while pressed. */
  pressed: string;
  dangerPressed: string;
  /** Five steps of one color for charts, from nothing to most, and the text on each. */
  data: readonly [string, string, string, string, string];
  onData: readonly [string, string, string, string, string];
  /** Second and third series of a chart. */
  dataSecond: string;
  dataThird: string;
  /** The full-screen color the Edji stands on: the splash. */
  stage: string;
  /** Dims what is behind a sheet or the side panel. */
  scrim: string;
  /** One hue per category in charts that separate them (ADR 0014), the same one for the same category everywhere. */
  category: Categories;
};

export type Categories = {
  /** Parts of what a step sends: tool schemas, instructions (skills and memory too), history, files. */
  tools: string;
  instructions: string;
  history: string;
  files: string;
  /** Input read from the provider's cache. */
  cache: string;
  /** Near a limit, such as the context window: a warning, not an error. */
  warn: string;
  /** Providers, in order of use. */
  series: readonly [string, string, string, string];
};

/** The hues shaded toward the screen's opposite, so each reads at 3:1 as a graphic. */
function categories(toward: string): Categories {
  const c = (hue: string) => mix(hue, toward, 0.75);
  return {
    tools: c(h.blue),
    instructions: c(h.amber),
    history: c(h.teal),
    files: c(h.violet),
    cache: c(h.sky),
    warn: c(h.amber),
    series: [c(h.indigo), c(h.orange), c(h.teal), c(h.blue)],
  };
}

export type ColorRole = { [K in keyof Theme]: Theme[K] extends string ? K : never }[keyof Theme];

const SCRIM = 'rgba(4, 37, 26, 0.55)';

export const light: Theme = {
  bg: p.white,
  surface: p.mist,
  text: p.pine,
  muted: p.moss,
  accent: p.pine,
  onAccent: p.mint,
  danger: p.red,
  speech: p.pine,
  onSpeech: p.white,
  onSpeechStrong: p.mint,
  pressed: mix(p.pine, p.mist, 0.18),
  dangerPressed: mix(p.red, p.white, 0.12),
  data: [p.white, mix(p.pine, p.white, 0.1), mix(p.pine, p.white, 0.25), mix(p.pine, p.white, 0.4), p.pine],
  onData: [p.pine, p.pine, p.pine, p.pine, p.mint],
  dataSecond: mix(p.pine, p.mist, 0.45),
  dataThird: p.mint,
  stage: p.mint,
  scrim: SCRIM,
  category: categories(p.night),
};

export const dark: Theme = {
  bg: p.night,
  surface: p.nightMist,
  text: p.nightText,
  muted: p.nightMoss,
  accent: p.mint,
  onAccent: p.pine,
  danger: p.nightRed,
  speech: p.mint,
  onSpeech: p.pine,
  onSpeechStrong: p.pine,
  pressed: mix(p.nightText, p.nightMist, 0.18),
  dangerPressed: mix(p.nightRed, p.night, 0.2),
  data: [p.night, mix(p.mint, p.night, 0.12), mix(p.mint, p.night, 0.25), mix(p.mint, p.night, 0.36), p.mint],
  onData: [p.nightText, p.nightText, p.nightText, p.nightText, p.pine],
  dataSecond: mix(p.mint, p.nightMist, 0.45),
  dataThird: p.nightText,
  stage: p.night,
  scrim: SCRIM,
  category: categories(p.white),
};

/** Theme names the person can pick (ADR 0033); each one comes in light and dark. */
export type ThemeName = 'edji' | 'christmas';

const christmasLight: Theme = {
  ...light,
  bg: x.paper,
  surface: x.kraft,
  muted: x.ink,
  accent: x.ribbon,
  onAccent: x.paper,
  speech: x.ribbon,
  onSpeech: x.paper,
  onSpeechStrong: x.goldPale,
  pressed: mix(p.pine, x.kraft, 0.18),
  dangerPressed: mix(p.red, x.paper, 0.12),
  stage: x.paper,
};

const christmasDark: Theme = {
  ...dark,
  accent: x.gold,
  onAccent: x.goldInk,
  speech: x.ribbonLight,
  onSpeech: x.paper,
  onSpeechStrong: p.white,
};

export const themes: Record<ThemeName, { light: Theme; dark: Theme }> = {
  edji: { light, dark },
  christmas: { light: christmasLight, dark: christmasDark },
};

/** Three dots that say what a theme looks like, in the dropdown. */
export const themeSwatches: Record<ThemeName, readonly [string, string, string]> = {
  edji: [p.pine, p.mint, p.mist],
  christmas: [x.ribbon, x.gold, x.paper],
};
