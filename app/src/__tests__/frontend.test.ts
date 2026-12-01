import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Keeps the frontend in layers (ADR 0014). There is no ESLint, so these rules
 * run as tests: colors, fonts and shapes live in `theme/`, what people touch is
 * built in `ui/`, and a feature never reaches into another.
 */
const SRC = join(__dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

const SOURCES = files(SRC).map((path) => ({ path: relative(SRC, path), text: readFileSync(path, 'utf8') }));
const inside = (...dirs: string[]) => SOURCES.filter((f) => dirs.some((d) => f.path.startsWith(`${d}/`)));
const outside = (...dirs: string[]) => SOURCES.filter((f) => !dirs.some((d) => f.path.startsWith(`${d}/`)));

/** The files (and the line) that break a rule. */
function offenders(list: typeof SOURCES, pattern: RegExp): string[] {
  return list.flatMap((f) =>
    f.text.split('\n').flatMap((line, i) => (!/^\s*(\*|\/\/|\/\*)/.test(line) && pattern.test(line) ? [`${f.path}:${i + 1}: ${line.trim()}`] : [])),
  );
}

/** Modules a file imports, relative ones resolved from `src/` with the `@/` alias. */
function imports(f: (typeof SOURCES)[number]): string[] {
  return [...f.text.matchAll(/from '([^']+)'/g)].map((m) => (m[1].startsWith('.') ? `@/${join(f.path, '..', m[1])}` : m[1]));
}

const importing = (list: typeof SOURCES, test: (module: string, f: (typeof SOURCES)[number]) => boolean) =>
  list.flatMap((f) => imports(f).filter((m) => test(m, f)).map((m) => `${f.path} imports ${m}`));

it('finds the sources', () => {
  expect(SOURCES.length).toBeGreaterThan(100);
  expect(inside('ui').length).toBeGreaterThan(10);
});

describe('tokens', () => {
  it('keeps colors in theme/', () => {
    expect(offenders(outside('theme'), /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?=')|\brgba?\(/)).toEqual([]);
  });

  it('keeps the palette inside theme/: screens use roles', () => {
    expect(importing(outside('theme'), (m) => /theme\/(palette|colors|color)$/.test(m))).toEqual([]);
  });

  it('keeps text styles in theme/typography', () => {
    expect(offenders(outside('theme'), /\b(fontSize|fontWeight|fontFamily|lineHeight|letterSpacing)\s*:/)).toEqual([]);
  });

  it('takes corners from the radius tokens outside ui/', () => {
    expect(offenders(outside('theme', 'ui'), /\bborder\w*Radius\s*:\s*\d/)).toEqual([]);
  });
});

describe('components', () => {
  it('builds text, fields, switches, dialogs and spinners only in ui/', () => {
    const banned = /import \{[^}]*\b(Text|TextInput|Switch|Modal|ActivityIndicator|Alert|Button|TouchableOpacity)\b[^}]*\} from 'react-native'/;
    expect(offenders(outside('ui'), banned)).toEqual([]);
  });

  it('imports ui/ from its index', () => {
    expect(importing(outside('ui'), (m) => m.startsWith('@/ui/'))).toEqual([]);
  });

  it('keeps every component in its own file, up to 200 lines', () => {
    const long = outside('core', 'agent').filter((f) => f.path.endsWith('.tsx') && f.text.split('\n').length > 200);
    expect(long.map((f) => f.path)).toEqual([]);
  });
});

describe('layers', () => {
  it('keeps ui/ and theme/ free of the app', () => {
    expect(importing(inside('ui'), (m) => m.startsWith('@/') && !/^@\/(ui|theme)(\/|$)/.test(m))).toEqual([]);
    expect(importing(inside('theme'), (m) => m.startsWith('@/') && !/^@\/theme(\/|$)/.test(m))).toEqual([]);
  });

  it('keeps logic free of the interface', () => {
    expect(importing(inside('core', 'agent', 'hooks', 'navigation'), (m) => /^@\/(ui|theme|features)(\/|$)/.test(m))).toEqual([]);
  });

  it('keeps features apart; only the shell opens them', () => {
    const owner = (path: string) => path.split('/')[1];
    const crossed = importing(inside('features'), (m, f) => m.startsWith('@/features/') && owner(f.path) !== 'shell' && m.split('/')[2] !== owner(f.path));
    expect(crossed).toEqual([]);
  });

  it('keeps plugins apart from each other and from the features', () => {
    const owner = (path: string) => path.split('/')[1];
    const plugins = inside('plugins').filter((f) => f.path.split('/').length > 2);
    expect(importing(plugins, (m, f) => m.startsWith('@/features/') || (/^@\/plugins\/[^/]+\//.test(m) && m.split('/')[2] !== owner(f.path)))).toEqual([]);
  });
});
