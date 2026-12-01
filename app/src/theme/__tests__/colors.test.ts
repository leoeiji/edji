import { contrast, mix } from '../color';
import { dark, light, type Theme } from '../colors';

describe.each([
  ['light', light],
  ['dark', dark],
] as [string, Theme][])('%s theme', (_name, t) => {
  it.each([
    ['text on the screen', t.text, t.bg],
    ['text on a card', t.text, t.surface],
    ['muted on the screen', t.muted, t.bg],
    ['muted on a card', t.muted, t.surface],
    ['a primary button', t.onAccent, t.accent],
    ['danger on the screen', t.danger, t.bg],
    ['danger on a card', t.danger, t.surface],
    ['danger while pressed', t.danger, t.dangerPressed],
    ['the Edji speaking', t.onSpeech, t.speech],
    ['a highlight in the speech', t.onSpeechStrong, t.speech],
    ['text on the splash', t.text, t.stage],
    ['a pressed quiet button', t.text, t.pressed],
    ...t.data.map((bg, i) => [`chart step ${i}`, t.onData[i], bg]),
  ])('%s reads at 4.5:1', (_what, fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });
});

it('mixes colors into an opaque hex', () => {
  expect(mix('#000000', '#FFFFFF', 0.5)).toBe('#808080');
  expect(mix('#073E2B', '#FFFFFF', 1)).toBe('#073E2B');
});
