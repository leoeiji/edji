import { mix } from './color';
import { palette as p } from './palette';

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
};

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
};
