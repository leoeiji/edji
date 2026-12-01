import { View } from 'react-native';
import { speakerCorners, useTheme } from '@/theme';
import { shapeStyle } from './Edji';
import type { Shape } from './moods';

export type MarkState = 'done' | 'running' | 'asking' | 'failed' | 'missing' | 'off';

const s = (x: number, y: number, w: number, h: number, rotate = 0): Shape => ({ x, y, w, h, r: Math.min(w, h) / 2, rotate });
const CLOSED: [Shape, Shape] = [s(9, 11, 6, 2.5), s(18, 11, 6, 2.5)];
const FACES: Record<MarkState, [Shape, Shape]> = {
  done: CLOSED,
  running: [s(11, 5, 3, 13), s(18, 8, 3, 7)],
  asking: [s(11, 9, 3, 8), s(18, 5, 3, 12)],
  failed: [s(9, 11, 6, 2.5, -24), s(18, 11, 6, 2.5, 24)],
  missing: CLOSED,
  off: CLOSED,
};

type Props = { state: MarkState; /** Read by TalkBack; leave out when the text beside it already says it. */ label?: string };

/** A tiny Edji that shows a state in a row: a tool call, a permission, something saved. */
export function Mark({ state, label }: Props) {
  const t = useTheme();
  const [body, eyes] =
    state === 'failed' ? [t.danger, t.bg] : state === 'missing' ? [t.bg, t.danger] : state === 'off' ? [t.bg, t.muted] : [t.accent, t.onAccent];
  const [left, right] = FACES[state];
  return (
    <View accessible={label !== undefined} accessibilityLabel={label} style={[{ width: 28, height: 24, backgroundColor: body }, speakerCorners('edji', 12, 3)]}>
      <View style={[shapeStyle(left), { backgroundColor: eyes }]} />
      <View style={[shapeStyle(right), { backgroundColor: eyes }]} />
    </View>
  );
}
