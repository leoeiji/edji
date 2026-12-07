import { diagramText, parseDiagram } from './diagram';
import type { Block, Cite, Fact, PostDraft, Source, Thumb, Tone } from './types';

/** Limits of a post: the list and the open post have room for this much, and the model pays for every token. */
export const LIMITS = {
  topic: 24,
  title: 120,
  summary: 240,
  text: 2000,
  short: 80,
  /** A long, explanatory post (ADR 0032) is a blog post: up to ~10 minutes of reading. */
  blocks: 40,
  items: 8,
  facts: 3,
  sources: 8,
  chartMin: 3,
  chartMax: 24,
  /** Sources one block can cite. */
  cite: 4,
  /** A text block this long in a post with sources needs a `cite` (ADR 0031). */
  citeFrom: 280,
} as const;

export const POST_ERRORS = {
  notObject: 'O post precisa ser um objeto.',
  topic: `Falta o assunto (até ${LIMITS.topic} caracteres), ex.: "Mercado".`,
  title: `Falta o título (até ${LIMITS.title} caracteres).`,
  summary: `Falta o resumo de uma ou duas frases (até ${LIMITS.summary} caracteres).`,
  blocks: `O corpo precisa de 1 a ${LIMITS.blocks} blocos.`,
  featured: 'Só um post com miniatura de imagem pode ser destaque.',
  uncited: 'Este post tem fontes, mas nenhum bloco as cita. Ponha cite (números das fontes, 1 é a primeira) nos blocos text com fatos.',
} as const;

type Result<T> = { ok: true; value: T } | { ok: false; reason: string };

const TONES: readonly Tone[] = ['neutral', 'good', 'bad', 'accent'];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Trimmed text up to [max], or null when missing, empty or too long. */
function str(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim();
  return s && s.length <= max ? s : null;
}

/** Like [str] but keeps line breaks, for the body's text. */
function para(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return s && s.length <= max ? s : null;
}

const opt = (v: unknown, max: number): string | undefined => str(v, max) ?? undefined;

function tone(v: unknown): Tone | undefined {
  return TONES.includes(v as Tone) ? (v as Tone) : undefined;
}

/** Only `https:` links: a post is opened with nobody checking what the model wrote. */
export function safeUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return /^https:\/\/[^\s/]+\.[^\s]+$/i.test(s) && s.length <= 2000 ? s : null;
}

/**
 * Scales any numbers to 0..1 between their lowest and highest, so the model
 * can pass prices or temperatures as they are. Null if there are too few or
 * too many, or any is not a finite number.
 */
export function scaleChart(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length < LIMITS.chartMin || v.length > LIMITS.chartMax) return null;
  if (!v.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  const nums = v as number[];
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  // A flat series still draws: every bar at half height.
  if (hi === lo) return nums.map(() => 0.5);
  // The lowest bar keeps a sliver, or it would vanish.
  return nums.map((n) => Math.round((0.08 + (0.92 * (n - lo)) / (hi - lo)) * 1000) / 1000);
}

/** Raw source numbers (1-based, as the model wrote them), or undefined when absent or unusable. */
function rawCite(v: unknown): Cite | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = [...new Set(v.filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= 99))].slice(0, LIMITS.cite);
  return out.length ? out : undefined;
}

function highlight(v: unknown, length: number): number | undefined {
  return Number.isInteger(v) && (v as number) >= 0 && (v as number) < length ? (v as number) : undefined;
}

function fact(v: unknown): Fact | null {
  if (!isObj(v)) return null;
  const label = str(v.label, 24);
  const value = str(v.value, 24);
  if (!label || !value) return null;
  return { label, value, ...(tone(v.tone) ? { tone: tone(v.tone) } : {}) };
}

function list<T>(v: unknown, max: number, item: (x: unknown) => T | null): T[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > max) return null;
  const out = v.map(item);
  return out.every((x): x is T => x !== null) ? out : null;
}

/** Reads the thumbnail; an unusable one is dropped (null), not an error: the row still shows. */
export function parseThumb(v: unknown): Thumb | null {
  if (!isObj(v)) return null;
  if (v.kind === 'image') {
    const url = safeUrl(v.url);
    return url ? { kind: 'image', url } : null;
  }
  if (v.kind === 'number') {
    const value = str(v.value, 8);
    if (!value) return null;
    return { kind: 'number', value, ...(opt(v.label, 10) ? { label: opt(v.label, 10) } : {}), ...(tone(v.tone) ? { tone: tone(v.tone) } : {}) };
  }
  if (v.kind === 'chart') {
    const values = scaleChart(v.values);
    const value = str(v.value, 8);
    if (!values || !value) return null;
    const from = highlight(v.highlightFrom, values.length);
    return { kind: 'chart', values: values.slice(-12), value, ...(tone(v.tone) ? { tone: tone(v.tone) } : {}), ...(from !== undefined ? { highlightFrom: Math.max(0, from - Math.max(0, values.length - 12)) } : {}) };
  }
  return null;
}

/** How long each field of a block can be (ADR 0030); the schema of `feed.publish` says the same. */
export const BLOCK_LIMITS = {
  heading: 60,
  factLabel: 24,
  factValue: 24,
  /** A `numbers` block is one strip of up to 4; more (up to 8) are split into strips. */
  numbersStrip: 4,
  numbersMax: 8,
  rowLabel: 60,
  rowValue: 24,
  rowDetail: 80,
  callout: 400,
  quote: 300,
  when: 24,
  timelineText: 200,
} as const;

const NUMBER_TONE = (v: unknown) => (tone(v) ? { tone: tone(v) } : {});

/** What is wrong with a text field, or null when it fits: missing, or how long it is against the limit. */
function tooLong(v: unknown, name: string, max: number, required = true): string | null {
  if (v === undefined || v === null || v === '') return required ? `falta ${name}` : null;
  if (typeof v !== 'string') return `${name} precisa ser texto`;
  const n = v.replace(/\s+/g, ' ').trim().length;
  if (!n) return required ? `falta ${name}` : null;
  return n > max ? `${name} tem ${n} caracteres, e o máximo é ${max}` : null;
}

/** Splits [n] items into strips of at most [size], as even as possible: 5 → 3 + 2, 7 → 4 + 3. */
function strips<T>(items: T[], size: number): T[][] {
  const count = Math.ceil(items.length / size);
  const per = Math.ceil(items.length / count);
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += per) out.push(items.slice(i, i + per));
  return out;
}

/** The problems of each item of a list block, as "item 2: ..." (empty when all fit). */
function itemProblems(v: unknown, max: number, noun: string, check: (x: Record<string, unknown>) => (string | null)[]): string[] {
  if (!Array.isArray(v) || v.length === 0) return [`falta ${noun === 'linha' ? 'rows' : 'items'} (de 1 a ${max})`];
  if (v.length > max) return [`tem ${v.length} ${noun}s, e o máximo é ${max}`];
  return v.flatMap((x, i) => (isObj(x) ? check(x) : ['não é um objeto']).filter((p): p is string => !!p).map((p) => `${noun} ${i + 1}: ${p}`));
}

/**
 * Reads one block. Returns the block (a `numbers` block with more than 4
 * items comes back as several strips) or every problem it has, in Portuguese,
 * so the model fixes them all in one try instead of guessing.
 */
export function readBlock(v: unknown): { ok: true; value: Block[] } | { ok: false; problems: string[] } {
  if (!isObj(v)) return { ok: false, problems: ['não é um objeto'] };
  const fail = (problems: (string | null)[]) => ({ ok: false as const, problems: problems.filter((p): p is string => !!p) });
  const one = (b: Block) => ({ ok: true as const, value: [b] });
  switch (v.kind) {
    case 'text': {
      const text = para(v.text, LIMITS.text);
      const cite = rawCite(v.cite);
      return text ? one({ kind: 'text', text, ...(cite ? { cite } : {}) }) : fail([tooLong(v.text, 'text', LIMITS.text) ?? 'text inválido']);
    }
    case 'heading': {
      const text = str(v.text, BLOCK_LIMITS.heading);
      return text ? one({ kind: 'heading', text }) : fail([tooLong(v.text, 'text', BLOCK_LIMITS.heading)]);
    }
    case 'numbers': {
      const problems = itemProblems(v.items, BLOCK_LIMITS.numbersMax, 'item', (x) => [
        tooLong(x.label, 'label', BLOCK_LIMITS.factLabel),
        tooLong(x.value, 'value', BLOCK_LIMITS.factValue),
      ]);
      if (problems.length) return fail(problems);
      const items = (v.items as Record<string, unknown>[]).map((x) => ({ label: str(x.label, BLOCK_LIMITS.factLabel)!, value: str(x.value, BLOCK_LIMITS.factValue)!, ...NUMBER_TONE(x.tone) }));
      return { ok: true, value: strips(items, BLOCK_LIMITS.numbersStrip).map((part) => ({ kind: 'numbers' as const, items: part })) };
    }
    case 'table': {
      const problems = itemProblems(v.rows, LIMITS.items, 'linha', (x) => [
        tooLong(x.label, 'label', BLOCK_LIMITS.rowLabel),
        tooLong(x.value, 'value', BLOCK_LIMITS.rowValue),
        tooLong(x.detail, 'detail', BLOCK_LIMITS.rowDetail, false),
      ]);
      if (problems.length) return fail(problems);
      const rows = (v.rows as Record<string, unknown>[]).map((r) => {
        const detail = opt(r.detail, BLOCK_LIMITS.rowDetail);
        return { label: str(r.label, BLOCK_LIMITS.rowLabel)!, value: str(r.value, BLOCK_LIMITS.rowValue)!, ...(detail ? { detail } : {}), ...NUMBER_TONE(r.tone) };
      });
      return one({ kind: 'table', rows });
    }
    case 'list': {
      const problems = itemProblems(v.items, LIMITS.items, 'item', (x) => [tooLong(x.title, 'title', LIMITS.title), tooLong(x.detail, 'detail', LIMITS.summary, false)]);
      if (problems.length) return fail(problems);
      const items = (v.items as Record<string, unknown>[]).map((r) => {
        const url = safeUrl(r.url);
        const detail = opt(r.detail, LIMITS.summary);
        return { title: str(r.title, LIMITS.title)!, ...(detail ? { detail } : {}), ...(url ? { url } : {}) };
      });
      return one({ kind: 'list', items, ...(v.numbered === true ? { numbered: true } : {}) });
    }
    case 'callout': {
      const title = str(v.title, LIMITS.short);
      const text = para(v.text, BLOCK_LIMITS.callout);
      const cite = rawCite(v.cite);
      if (!title || !text) return fail([tooLong(v.title, 'title', LIMITS.short), tooLong(v.text, 'text', BLOCK_LIMITS.callout)]);
      return one({ kind: 'callout', title, text, ...NUMBER_TONE(v.tone), ...(cite ? { cite } : {}) });
    }
    case 'quote': {
      const text = para(v.text, BLOCK_LIMITS.quote);
      return text ? one({ kind: 'quote', text, ...(opt(v.by, LIMITS.short) ? { by: opt(v.by, LIMITS.short) } : {}) }) : fail([tooLong(v.text, 'text', BLOCK_LIMITS.quote)]);
    }
    case 'timeline': {
      const problems = itemProblems(v.items, LIMITS.items, 'item', (x) => [tooLong(x.when, 'when', BLOCK_LIMITS.when), tooLong(x.text, 'text', BLOCK_LIMITS.timelineText)]);
      if (problems.length) return fail(problems);
      const items = (v.items as Record<string, unknown>[]).map((r) => ({ when: str(r.when, BLOCK_LIMITS.when)!, text: str(r.text, BLOCK_LIMITS.timelineText)! }));
      return one({ kind: 'timeline', items });
    }
    case 'chart': {
      const values = scaleChart(v.values);
      if (!values) return fail([`values precisa de ${LIMITS.chartMin} a ${LIMITS.chartMax} números`]);
      const from = highlight(v.highlightFrom, values.length);
      return one({
        kind: 'chart',
        values,
        ...(opt(v.caption, LIMITS.short) ? { caption: opt(v.caption, LIMITS.short) } : {}),
        ...NUMBER_TONE(v.tone),
        ...(from !== undefined ? { highlightFrom: from } : {}),
      });
    }
    case 'image': {
      const url = safeUrl(v.url);
      return url ? one({ kind: 'image', url, ...(opt(v.caption, LIMITS.short) ? { caption: opt(v.caption, LIMITS.short) } : {}) }) : fail(['url precisa ser um link https']);
    }
    case 'diagram': {
      const d = parseDiagram(v);
      return d.ok ? one(d.value) : fail([d.reason]);
    }
    default:
      return fail([`kind ${String(v.kind)} não existe; use text, heading, numbers, table, list, callout, quote, timeline, chart, image ou diagram`]);
  }
}

/** Reads one block; null when it doesn't fit its kind. */
export function parseBlock(v: unknown): Block | null {
  const r = readBlock(v);
  return r.ok ? r.value[0] : null;
}

/**
 * Renumbers the blocks' `cite` after bad sources were dropped: [kept] maps
 * the model's numbers to the kept ones; a cite of a dropped or missing source
 * goes away. Returns the reason when a cite points past the sources sent.
 */
function remapCites(blocks: Block[], kept: Map<number, number>, sent: number): { blocks: Block[]; reason?: string } {
  const out: Block[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if ((b.kind !== 'text' && b.kind !== 'callout') || !b.cite) {
      out.push(b);
      continue;
    }
    const over = b.cite.find((n) => n > sent);
    if (over !== undefined) return { blocks, reason: `O bloco ${i + 1} cita a fonte ${over}, mas o post tem ${sent} fonte${sent === 1 ? '' : 's'}.` };
    const cite = b.cite.map((n) => kept.get(n)).filter((n): n is number => n !== undefined);
    const { cite: _drop, ...rest } = b;
    out.push(cite.length ? { ...rest, cite } : rest);
  }
  return { blocks: out };
}

function source(v: unknown): Source | null {
  if (!isObj(v)) return null;
  const url = safeUrl(v.url);
  const title = str(v.title, LIMITS.title);
  return url && title ? { url, title } : null;
}

/**
 * Checks what an agent wants to publish. Never throws: a bad post gets a short
 * reason in Portuguese the model can fix. A bad block is an error (the model
 * meant it); a bad thumbnail or source is dropped, so the post still goes out.
 */
export function parsePostDraft(input: unknown): Result<PostDraft> {
  if (!isObj(input)) return { ok: false, reason: POST_ERRORS.notObject };
  const topic = str(input.topic, LIMITS.topic);
  if (!topic) return { ok: false, reason: POST_ERRORS.topic };
  const title = str(input.title, LIMITS.title);
  if (!title) return { ok: false, reason: POST_ERRORS.title };
  const summary = str(input.summary, LIMITS.summary);
  if (!summary) return { ok: false, reason: POST_ERRORS.summary };
  const rawBlocks = input.blocks;
  if (!Array.isArray(rawBlocks) || rawBlocks.length === 0 || rawBlocks.length > LIMITS.blocks) return { ok: false, reason: POST_ERRORS.blocks };
  const blocks: Block[] = [];
  const problems: string[] = [];
  rawBlocks.forEach((raw, i) => {
    const r = readBlock(raw);
    if (r.ok) blocks.push(...r.value);
    else problems.push(`bloco ${i + 1} (${isObj(raw) ? String(raw.kind) : '?'}): ${r.problems.join('; ')}`);
  });
  // Every problem at once, so one retry fixes them all.
  if (problems.length) return { ok: false, reason: `Nada publicado. Corrija e chame de novo: ${problems.join(' | ')}.` };
  const thumb = parseThumb(input.thumb);
  const featured = input.featured === true;
  if (featured && thumb?.kind !== 'image') return { ok: false, reason: POST_ERRORS.featured };
  const facts = Array.isArray(input.facts) ? input.facts.slice(0, LIMITS.facts).map(fact).filter((f): f is Fact => f !== null) : [];
  const rawSources = Array.isArray(input.sources) ? input.sources.slice(0, LIMITS.sources) : [];
  const sources: Source[] = [];
  const kept = new Map<number, number>();
  rawSources.forEach((raw, i) => {
    const s = source(raw);
    if (!s) return;
    sources.push(s);
    kept.set(i + 1, sources.length);
  });
  const cited = remapCites(blocks, kept, rawSources.length);
  if (cited.reason) return { ok: false, reason: cited.reason };
  // A post that came from the web says where each fact came from (ADR 0031): long text with sources and no cite is sent back.
  const needsCite = cited.blocks.filter((b) => b.kind === 'text' && b.text.length >= LIMITS.citeFrom);
  if (sources.length > 0 && needsCite.length > 0 && needsCite.every((b) => b.kind === 'text' && !b.cite)) return { ok: false, reason: POST_ERRORS.uncited };
  return { ok: true, value: { topic, title, summary, thumb, featured, facts, blocks: cited.blocks, sources } };
}

/** The post as plain text, for "Ouvir" and for asking the Edji about it. */
export function postText(post: Pick<PostDraft, 'title' | 'summary' | 'blocks'>): string {
  const parts: string[] = [post.title + '.', post.summary];
  for (const b of post.blocks) {
    switch (b.kind) {
      case 'text':
      case 'heading':
        parts.push(b.text);
        break;
      case 'numbers':
        parts.push(b.items.map((f) => `${f.label}: ${f.value}`).join('; ') + '.');
        break;
      case 'table':
        parts.push(b.rows.map((r) => `${r.label}, ${r.value}`).join('; ') + '.');
        break;
      case 'list':
        parts.push(b.items.map((it, i) => (b.numbered ? `${i + 1}. ` : '') + it.title).join('. ') + '.');
        break;
      case 'callout':
        parts.push(`${b.title}. ${b.text}`);
        break;
      case 'quote':
        parts.push(b.text);
        break;
      case 'timeline':
        parts.push(b.items.map((it) => `${it.when}: ${it.text}`).join('. ') + '.');
        break;
      case 'chart':
        if (b.caption) parts.push(b.caption);
        break;
      case 'image':
        if (b.caption) parts.push(b.caption);
        break;
      case 'diagram':
        parts.push(diagramText(b));
        break;
    }
  }
  return parts.join('\n');
}
