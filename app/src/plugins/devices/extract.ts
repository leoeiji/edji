/**
 * Local parsing (ADR 0043 amendment): a small JSONPath and a small XPath run in the
 * app over a device's response, so the model gets only what it asked for.
 * Subsets on purpose: no filters, no unions, no functions beyond `text()`.
 */

type Json = unknown;

/** `$.a.b[0].c`, `$..name`, `$.items[*].id`, `$['a-b']`. Returns every match. */
export function jsonPath(data: Json, expr: string): Json[] {
  if (!expr.startsWith('$')) return [];
  let rest = expr.slice(1);
  let nodes: Json[] = [data];
  const re = /^(\.\.|\.)?(?:([A-Za-z0-9_$-]+|\*)|\[(?:(\d+)|\*|'([^']*)'|"([^"]*)")\])/;
  while (rest.length) {
    const m = re.exec(rest);
    if (!m) return [];
    rest = rest.slice(m[0].length);
    const deep = m[1] === '..';
    const key = m[2] ?? m[4] ?? m[5];
    const idx = m[3] !== undefined ? Number(m[3]) : null;
    const wildcard = key === '*' || (m[0].includes('[*]') && key === undefined && idx === null);
    const next: Json[] = [];
    const visit = (n: Json) => {
      if (Array.isArray(n)) {
        if (idx !== null) n[idx] !== undefined && next.push(n[idx]);
        else if (wildcard) next.push(...n);
        else if (key !== undefined && deep) for (const x of n) visit(x);
      } else if (n && typeof n === 'object') {
        const o = n as Record<string, Json>;
        if (wildcard) next.push(...Object.values(o));
        else if (key !== undefined && key in o) next.push(o[key]);
        if (deep) for (const v of Object.values(o)) visit(v);
      }
    };
    for (const n of nodes) {
      if (deep) {
        // `..key`: the key anywhere below the node.
        const walk = (x: Json) => {
          if (Array.isArray(x)) for (const y of x) walk(y);
          else if (x && typeof x === 'object') {
            const o = x as Record<string, Json>;
            if (key !== undefined && key !== '*' && key in o) next.push(o[key]);
            for (const v of Object.values(o)) walk(v);
          }
        };
        walk(n);
      } else visit(n);
    }
    nodes = next;
    if (!nodes.length) return [];
  }
  return nodes;
}

type XNode = { name: string; attrs: Record<string, string>; children: XNode[]; text: string };

/** A forgiving XML reader: elements, attributes and text; comments, CDATA and the prolog are skipped. */
export function parseXml(xml: string): XNode | null {
  const root: XNode = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  const local = (n: string) => n.replace(/^.*:/, '');
  const dec = (t: string) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2] !== undefined) {
      if (stack.length > 1) stack.pop();
    } else if (m[3] !== undefined) {
      const attrs: Record<string, string> = {};
      for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[local(a[1])] = dec(a[2] ?? a[3] ?? '');
      const node: XNode = { name: local(m[3]), attrs, children: [], text: '' };
      top.children.push(node);
      if (m[5] !== '/') stack.push(node);
    } else if (m[6] !== undefined) top.text += dec(m[6]);
  }
  return root.children[0] ? root : null;
}

const allText = (n: XNode): string => n.text + n.children.map(allText).join('');

/** `/a/b`, `//b`, `/a/b[2]`, `//b[@id='x']/c`, ending in `/@attr` or `/text()`. Returns strings (the text of each match). */
export function xPath(xml: string, expr: string): string[] {
  const doc = parseXml(xml);
  if (!doc || !expr.startsWith('/')) return [];
  const steps = [...expr.matchAll(/(\/\/|\/)([^/]+)/g)].map((m) => ({ deep: m[1] === '//', raw: m[2] }));
  if (!steps.length || steps.map((s) => (s.deep ? '//' : '/') + s.raw).join('') !== expr) return [];
  let nodes: XNode[] = [doc];
  for (let i = 0; i < steps.length; i++) {
    const { deep, raw } = steps[i];
    const last = i === steps.length - 1;
    if (last && raw === 'text()') return nodes.map((n) => allText(n).trim()).filter(Boolean);
    if (last && raw.startsWith('@')) return nodes.flatMap((n) => (raw.slice(1) in n.attrs ? [n.attrs[raw.slice(1)]] : []));
    const t = /^([A-Za-z0-9_.:-]+|\*)(?:\[(\d+)\]|\[@([\w:-]+)=['"]([^'"]*)['"]\])?$/.exec(raw);
    if (!t) return [];
    const name = t[1].replace(/^.*:/, '');
    const pool = (n: XNode): XNode[] => (deep ? descend(n) : n.children);
    const descend = (n: XNode): XNode[] => n.children.flatMap((c) => [c, ...descend(c)]);
    let next = nodes.flatMap((n) => pool(n).filter((c) => name === '*' || c.name === name));
    if (t[2]) next = nodes.flatMap((n) => pool(n).filter((c) => name === '*' || c.name === name).slice(Number(t[2]) - 1, Number(t[2])));
    if (t[3]) next = next.filter((c) => c.attrs[t[3]] === t[4]);
    nodes = next;
    if (!nodes.length) return [];
  }
  return nodes.map((n) => allText(n).trim());
}

/** Runs a JSONPath (`$...`) or XPath (`/...`) over a response body; the matches as short strings. */
export function extract(body: string, expr: string): string[] {
  const e = expr.trim();
  const out: string[] = [];
  if (e.startsWith('$')) {
    let data: Json;
    try {
      data = JSON.parse(body);
    } catch {
      return [];
    }
    for (const v of jsonPath(data, e)) out.push(typeof v === 'string' ? v : JSON.stringify(v));
  } else if (e.startsWith('/')) out.push(...xPath(body, e));
  return out.slice(0, 50).map((s) => s.slice(0, 500));
}
