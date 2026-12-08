/** The inline half of the chat's markdown (ADR 0040): spans inside one block. Pure; no dependency. */

export type Inline =
  | { t: 'text'; text: string }
  | { t: 'strong' | 'em' | 'del'; children: Inline[] }
  | { t: 'code'; text: string }
  | { t: 'link'; href: string; children: Inline[] };

const ESCAPABLE = /[\\`*_{}[\]()#+\-.!|~<>]/;
const SPACE = /\s/;
const WORD = /[\p{L}\p{N}]/u;

/** Only these open from the chat: a model-written `javascript:` or `intent:` link is just its text. */
export function safeUrl(raw: string): string | null {
  const url = raw.trim().replace(/^<(.*)>$/, '$1');
  return /^(https?:\/\/|mailto:|tel:)\S+$/i.test(url) && !/[\u0000-\u001f]/.test(url) ? url : null;
}

/** The plain text of some spans: what a table column measures, and what a short reply says. */
export function inlineText(nodes: Inline[]): string {
  return nodes.map((n) => (n.t === 'text' || n.t === 'code' ? n.text : inlineText(n.children))).join('');
}

/** Index of the `]` that closes the `[` at [open], or -1. */
function closeBracket(src: string, open: number): number {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') i++;
    else if (c === '[') depth++;
    else if (c === ']' && --depth === 0) return i;
  }
  return -1;
}

/** Index of the `)` that closes the `(` before [from], or -1. */
function closeParen(src: string, from: number): number {
  let depth = 1;
  for (let i = from; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') i++;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return -1;
}

/** `[label](url "title")` at [i]. A link still streaming in (`[label](https://x` and nothing after) shows only its label until it closes. */
function readLink(src: string, i: number): { nodes: Inline[]; end: number } | null {
  const close = closeBracket(src, i);
  if (close < 0 || src[close + 1] !== '(') return null;
  const label = src.slice(i + 1, close);
  const end = closeParen(src, close + 2);
  if (end < 0) return /^\S*$/.test(src.slice(close + 2)) ? { nodes: parseInline(label, true), end: src.length } : null;
  const target = src.slice(close + 2, end).trim();
  const url = safeUrl(target.replace(/\s+["'(].*$/s, ''));
  const children = parseInline(label, true);
  return { nodes: url ? [{ t: 'link', href: url, children }] : children, end: end + 1 };
}

/** A bare `https://...` at [i], without the punctuation that ends the sentence. */
function readBareUrl(src: string, i: number): { href: string; end: number } | null {
  if (!/^https?:\/\//i.test(src.slice(i, i + 8)) || (i > 0 && WORD.test(src[i - 1]))) return null;
  let url = /^\S+/.exec(src.slice(i))![0].replace(/[<>].*$/, '');
  for (;;) {
    const trimmed = url.replace(/[.,;:!?'"]+$/, '');
    const unbalanced = trimmed.endsWith(')') && trimmed.split(')').length > trimmed.split('(').length;
    url = unbalanced ? trimmed.slice(0, -1) : trimmed;
    if (url === trimmed) break;
  }
  const href = safeUrl(url);
  return href && href.length > 8 ? { href, end: i + url.length } : null;
}

/** Closing `marker` (one or two characters) of an emphasis opened before [from]; -1 if it never closes. */
function findClose(src: string, from: number, marker: string): number {
  const c = marker[0];
  const double = marker.length === 2;
  for (let k = from; k < src.length; k++) {
    if (src[k] === '\\') k++;
    else if (src[k] === '`') k = src.indexOf('`', k + 1) < 0 ? k : src.indexOf('`', k + 1);
    else if (src.startsWith(marker, k) && k > from && !SPACE.test(src[k - 1])) {
      if (double) {
        while (src[k + 2] === c) k++;
        return k;
      }
      if (src[k + 1] !== c && src[k - 1] !== c) return k;
    }
  }
  return -1;
}

function emphasis(src: string, i: number, inLink: boolean): { node: Inline; end: number } | null {
  const c = src[i];
  if (c === '~') {
    const k = src[i + 1] === '~' ? src.indexOf('~~', i + 2) : -1;
    return k > i + 2 ? { node: { t: 'del', children: parseInline(src.slice(i + 2, k), inLink) }, end: k + 2 } : null;
  }
  const n = src[i + 1] === c ? 2 : 1;
  const marker = c.repeat(n);
  const start = i + n;
  if (start >= src.length || SPACE.test(src[start])) return null;
  if (c === '_' && i > 0 && WORD.test(src[i - 1])) return null;
  const k = findClose(src, start, marker);
  if (k < 0 || (c === '_' && WORD.test(src[k + n] ?? ' '))) return null;
  return { node: { t: n === 2 ? 'strong' : 'em', children: parseInline(src.slice(start, k), inLink) }, end: k + n };
}

/** Spans of one block. Whatever is not closed (`**bold` while it streams) stays as the text it is. */
export function parseInline(src: string, inLink = false): Inline[] {
  const out: Inline[] = [];
  let buf = '';
  const push = (...nodes: Inline[]) => {
    if (buf) out.push({ t: 'text', text: buf });
    buf = '';
    out.push(...nodes);
  };
  for (let i = 0; i < src.length; ) {
    const c = src[i];
    if (c === '\\' && i + 1 < src.length && ESCAPABLE.test(src[i + 1])) {
      buf += src[i + 1];
      i += 2;
      continue;
    }
    if (c === '`') {
      let n = 1;
      while (src[i + n] === '`') n++;
      const ticks = '`'.repeat(n);
      const end = src.indexOf(ticks, i + n);
      if (end > i + n) {
        push({ t: 'code', text: src.slice(i + n, end).replace(/^ (.+) $/, '$1') });
        i = end + n;
      } else {
        buf += ticks;
        i += n;
      }
      continue;
    }
    if (c === '[' && !inLink) {
      const link = readLink(src, i);
      if (link) {
        push(...link.nodes);
        i = link.end;
        continue;
      }
    }
    if (c === 'h' && !inLink) {
      const bare = readBareUrl(src, i);
      if (bare) {
        push({ t: 'link', href: bare.href, children: [{ t: 'text', text: src.slice(i, bare.end) }] });
        i = bare.end;
        continue;
      }
    }
    if (c === '*' || c === '_' || c === '~') {
      const em = emphasis(src, i, inLink);
      if (em) {
        push(em.node);
        i = em.end;
        continue;
      }
    }
    buf += c;
    i++;
  }
  push();
  return out;
}
