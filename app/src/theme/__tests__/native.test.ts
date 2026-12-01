import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EYES, MOODS, type Mood, type Shape } from '@/ui/edji/moods';
import { palette } from '../palette';
import { fonts } from '../typography';

const APP = join(__dirname, '../../..');
const kotlin = (file: string) => readFileSync(join(APP, 'modules/edji-assistant/android/src/main/java/dev/edji/assistant', file), 'utf8');

it('keeps the native colors equal to the palette', () => {
  const native = Object.fromEntries([...kotlin('EdjiColors.kt').matchAll(/val (\w+) = Color\.parseColor\("(#\w+)"\)/g)].map((m) => [m[1].toLowerCase(), m[2]]));
  expect(Object.keys(native).length).toBeGreaterThan(0);
  for (const [name, hex] of Object.entries(native)) expect([name, hex]).toEqual([name, palette[name as keyof typeof palette]]);
});

it('keeps the icon and splash colors equal to the palette', () => {
  const config = readFileSync(join(APP, 'app.config.ts'), 'utf8');
  for (const name of ['pine', 'mint', 'night'] as const) expect(config).toContain(`const ${name.toUpperCase()} = '${palette[name]}'`);
});

it('gives notifications the one-color status icon, not the app icon Android would fill in white', () => {
  expect(kotlin('ActionRunner.kt')).toContain('setSmallIcon(R.drawable.ic_edji_status)');
  for (const file of ['ActionRunner.kt', 'AppUpdater.kt', 'EdjiCommandTaskService.kt']) expect(kotlin(file)).not.toContain('applicationInfo.icon');
});

it('keeps the native balloon equal to the app one', () => {
  const numbers = (s: Shape, body: boolean) => [s.x, s.y, s.w, s.h, ...(body ? [s.r] : []), ...(s.rotate ? [s.rotate] : [])].join(', ');
  const source = kotlin('BalloonShape.kt');
  const natives = [...source.matchAll(/Mood\.(\w+) -> Face\((.+)\)$/gm)];
  expect(natives.length).toBeGreaterThan(5);
  for (const [, name, shapes] of natives) {
    const face = MOODS[name.toLowerCase() as Mood];
    expect(shapes).toBe(`body(${numbers(face.body, true)}), eye(${numbers(face.left, false)}), eye(${numbers(face.right, false)})`);
  }
  expect(Object.keys(EYES)).toEqual(Object.keys(MOODS));
});

it('ships every font the app and the native views ask for', () => {
  const asked = [...Object.values(fonts).filter((f) => f !== 'monospace'), ...[...kotlin('EdjiFont.kt').matchAll(/"(BricolageGrotesque_\w+)"/g)].map((m) => m[1])];
  for (const f of asked) expect(readFileSync(join(APP, `assets/fonts/${f}.ttf`)).length).toBeGreaterThan(10_000);
});
