import { EYES, FACE_SIZE, MOODS, type Mood } from '../moods';

const moods = Object.keys(MOODS) as Mood[];

it.each(moods)('%s keeps both eyes inside the body', (mood) => {
  const { body, left, right } = MOODS[mood];
  for (const e of [left, right]) {
    expect(e.x).toBeGreaterThanOrEqual(body.x);
    expect(e.y).toBeGreaterThanOrEqual(body.y);
    expect(e.x + e.w).toBeLessThanOrEqual(body.x + body.w);
    expect(e.y + e.h).toBeLessThanOrEqual(body.y + body.h);
  }
  expect(body.x).toBeGreaterThanOrEqual(0);
  expect(body.x + body.w).toBeLessThanOrEqual(FACE_SIZE);
  expect(left.x).toBeLessThan(right.x);
});

it.each(moods)('%s looks to the side of the button: the eyes sit right of the center', (mood) => {
  const { body, left, right } = MOODS[mood];
  expect((left.x + right.x + right.w) / 2).toBeGreaterThan(body.x + body.w / 2);
});

it('has eyes for every mood', () => {
  expect(Object.keys(EYES).sort()).toEqual([...moods].sort());
});
