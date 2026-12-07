import { contrast, mix } from '../color';
import { themes, type Theme } from '../colors';

describe.each([
  ['light', themes.edji.light],
  ['dark', themes.edji.dark],
  ['christmas light', themes.christmas.light],
  ['christmas dark', themes.christmas.dark],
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

  const { series, ...named } = t.category;
  it.each([...Object.entries(named), ...series.map((c, i) => [`series ${i}`, c])])('category %s reads at 3:1 as a graphic', (_what, color) => {
    expect(contrast(color, t.bg)).toBeGreaterThanOrEqual(3);
  });

  it('keeps red for errors only', () => {
    for (const c of [...Object.values(named), ...series]) expect(c).not.toBe(t.danger);
  });
});

it('mixes colors into an opaque hex', () => {
  expect(mix('#000000', '#FFFFFF', 0.5)).toBe('#808080');
  expect(mix('#073E2B', '#FFFFFF', 1)).toBe('#073E2B');
});
