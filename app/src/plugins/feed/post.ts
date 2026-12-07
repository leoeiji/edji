import { diagramText, parseDiagram } from './diagram';
import type { Block, Cite, Fact, PostDraft, Source, Thumb, Tone } from './types';

/** Limits of a post: the list and the open post have room for this much, and the model pays for every token. */
export const LIMITS = {
  topic: 24,
  title: 120,
  summary: 240,
  text: 1200,
  short: 80,
  blocks: 12,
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

/** Reads one block; null when it doesn't fit its kind. */
export function parseBlock(v: unknown): Block | null {
  if (!isObj(v)) return null;
  switch (v.kind) {
    case 'text': {
      const text = para(v.text, LIMITS.text);
      const cite = rawCite(v.cite);
      return text ? { kind: 'text', text, ...(cite ? { cite } : {}) } : null;
    }
    case 'heading': {
      const text = str(v.text, 40);
      return text ? { kind: 'heading', text } : null;
    }
    case 'numbers': {
      const items = list(v.items, 4, fact);
      return items ? { kind: 'numbers', items } : null;
    }
    case 'table': {
      const rows = list(v.rows, LIMITS.items, (r) => {
        if (!isObj(r)) return null;
        const label = str(r.label, 40);
        const value = str(r.value, 16);
        if (!label || !value) return null;
        return { label, value, ...(opt(r.detail, 24) ? { detail: opt(r.detail, 24) } : {}), ...(tone(r.tone) ? { tone: tone(r.tone) } : {}) };
      });
      return rows ? { kind: 'table', rows } : null;
    }
    case 'list': {
      const items = list(v.items, LIMITS.items, (r) => {
        if (!isObj(r)) return null;
        const title = str(r.title, LIMITS.title);
        if (!title) return null;
        const url = safeUrl(r.url);
        return { title, ...(opt(r.detail, LIMITS.summary) ? { detail: opt(r.detail, LIMITS.summary) } : {}), ...(url ? { url } : {}) };
      });
      return items ? { kind: 'list', items, ...(v.numbered === true ? { numbered: true } : {}) } : null;
    }
    case 'callout': {
      const title = str(v.title, LIMITS.short);
      const text = para(v.text, 400);
      const cite = rawCite(v.cite);
      return title && text ? { kind: 'callout', title, text, ...(tone(v.tone) ? { tone: tone(v.tone) } : {}), ...(cite ? { cite } : {}) } : null;
    }
    case 'quote': {
      const text = para(v.text, 300);
      return text ? { kind: 'quote', text, ...(opt(v.by, LIMITS.short) ? { by: opt(v.by, LIMITS.short) } : {}) } : null;
    }
    case 'timeline': {
      const items = list(v.items, LIMITS.items, (r) => {
        if (!isObj(r)) return null;
        const when = str(r.when, 20);
        const text = str(r.text, 160);
        return when && text ? { when, text } : null;
      });
      return items ? { kind: 'timeline', items } : null;
    }
    case 'chart': {
      const values = scaleChart(v.values);
      if (!values) return null;
      const from = highlight(v.highlightFrom, values.length);
      return {
        kind: 'chart',
        values,
        ...(opt(v.caption, LIMITS.short) ? { caption: opt(v.caption, LIMITS.short) } : {}),
        ...(tone(v.tone) ? { tone: tone(v.tone) } : {}),
        ...(from !== undefined ? { highlightFrom: from } : {}),
      };
    }
    case 'image': {
      const url = safeUrl(v.url);
      return url ? { kind: 'image', url, ...(opt(v.caption, LIMITS.short) ? { caption: opt(v.caption, LIMITS.short) } : {}) } : null;
    }
    case 'diagram': {
      const d = parseDiagram(v);
      return d.ok ? d.value : null;
    }
    default:
      return null;
  }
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
  for (let i = 0; i < rawBlocks.length; i++) {
    const raw = rawBlocks[i];
    if (isObj(raw) && raw.kind === 'diagram') {
      const d = parseDiagram(raw);
      if (!d.ok) return { ok: false, reason: `O bloco ${i + 1} (diagram): ${d.reason}.` };
    }
    const b = parseBlock(raw);
    if (!b) {
      const kind = isObj(raw) ? String(raw.kind) : '?';
      return { ok: false, reason: `O bloco ${i + 1} (${kind}) está fora do formato.` };
    }
    blocks.push(b);
  }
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
