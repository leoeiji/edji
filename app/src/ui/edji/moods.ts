/** What the Edji is doing. */
export type Mood = 'idle' | 'listening' | 'thinking' | 'replying' | 'done' | 'asking' | 'failed' | 'asleep';

/** A shape in the 200 x 200 drawing: position, size, rotation in degrees and (the body) its round corners. */
export type Shape = { x: number; y: number; w: number; h: number; r: number; rotate: number };

export type Face = { body: Shape; left: Shape; right: Shape };

export const FACE_SIZE = 200;
/** The body's straight corner. */
export const BODY_CORNER = 7;

const shape = (x: number, y: number, w: number, h: number, r: number, rotate = 0): Shape => ({ x, y, w, h, r, rotate });
const eye = (x: number, y: number, w: number, h: number, rotate = 0): Shape => shape(x, y, w, h, Math.min(w, h) / 2, rotate);

/** The Edji is three shapes, a balloon and two eyes; a mood only moves and stretches them. `BalloonShape.kt` has the voice session's copy. */
export const MOODS: Record<Mood, Face> = {
  idle: { body: shape(20, 24, 160, 156, 80), left: eye(82, 78, 15, 42), right: eye(122, 78, 15, 42) },
  listening: { body: shape(8, 4, 184, 178, 90), left: eye(86, 54, 18, 72), right: eye(131, 54, 18, 72) },
  thinking: { body: shape(20, 24, 160, 156, 80, -6), left: eye(104, 52, 15, 24), right: eye(142, 48, 15, 24) },
  replying: { body: shape(14, 18, 172, 162, 81), left: eye(82, 66, 16, 54), right: eye(124, 76, 16, 36) },
  done: { body: shape(16, 44, 168, 136, 68), left: eye(68, 102, 34, 11), right: eye(118, 102, 34, 11) },
  asking: { body: shape(20, 24, 160, 156, 80, 5), left: eye(82, 84, 15, 34), right: eye(122, 66, 15, 52) },
  failed: { body: shape(14, 88, 172, 92, 46), left: eye(68, 128, 34, 11, -24), right: eye(118, 128, 34, 11, 24) },
  asleep: { body: shape(10, 80, 180, 100, 50), left: eye(72, 134, 34, 8), right: eye(122, 134, 34, 8) },
};

/** The same eyes alone, in a 42 x 32 box, for the corner of a speech card. */
export const EYES: Record<Mood, { left: Shape; right: Shape }> = {
  idle: { left: eye(6, 4, 8, 24), right: eye(26, 4, 8, 24) },
  listening: { left: eye(6, 0, 8, 32), right: eye(26, 0, 8, 32) },
  thinking: { left: eye(14, 0, 8, 14), right: eye(32, 0, 8, 14) },
  replying: { left: eye(6, 0, 8, 32), right: eye(26, 9, 8, 18) },
  done: { left: eye(0, 14, 18, 6), right: eye(24, 14, 18, 6) },
  asking: { left: eye(6, 10, 8, 18), right: eye(26, 0, 8, 32) },
  failed: { left: eye(0, 14, 18, 6, -24), right: eye(24, 14, 18, 6, 24) },
  asleep: { left: eye(0, 14, 18, 6), right: eye(24, 14, 18, 6) },
};

export const MOOD_LABEL: Record<Mood, string> = {
  idle: 'parado',
  listening: 'ouvindo',
  thinking: 'pensando',
  replying: 'respondendo',
  done: 'anotado',
  asking: 'esperando você',
  failed: 'não deu',
  asleep: 'dormindo',
};
