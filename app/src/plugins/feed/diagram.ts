import type { Block, DiagramEdge, DiagramLayout, DiagramNode, Tone } from './types';

/**
 * The `diagram` block (ADR 0031): parsing what the model sends and laying it
 * out top to bottom for a phone, without SVG or WebView. Pure; the screen only
 * draws the rows this returns.
 */

export type Diagram = Extract<Block, { kind: 'diagram' }>;

export const DIAGRAM_LIMITS = { nodes: 8, edges: 10, perRow: 3, columns: 3, treeRows: 4, label: 40, detail: 100, edgeLabel: 24, title: 60, caption: 80 } as const;

const LAYOUTS: readonly DiagramLayout[] = ['flow', 'cycle', 'tree', 'compare'];
const TONES: readonly Tone[] = ['neutral', 'good', 'bad', 'accent'];
const ID = /^[a-z0-9_-]{1,20}$/i;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function text(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim();
  return s && s.length <= max ? s : null;
}

/** One row of a laid-out diagram: its boxes, side by side, and the labels of the arrows that lead into it. */
export type DiagramRow = { nodes: DiagramNode[]; arrowLabels: string[] };

export type DiagramLayoutResult =
  | { kind: 'rows'; rows: DiagramRow[]; loopsTo?: string }
  | { kind: 'columns'; columns: DiagramNode[][] };

/**
 * Rows by longest path from the start: a box sits one row below the lowest of
 * the boxes that lead to it, so branches land side by side and meet again
 * below. Null when the arrows loop.
 */
export function levels(nodes: DiagramNode[], edges: DiagramEdge[]): DiagramRow[] | null {
  const level = new Map(nodes.map((n) => [n.id, 0]));
  const incoming = new Map(nodes.map((n) => [n.id, 0]));
  for (const e of edges) incoming.set(e.to, (incoming.get(e.to) ?? 0) + 1);
  const queue = nodes.filter((n) => incoming.get(n.id) === 0).map((n) => n.id);
  let seen = 0;
  while (queue.length) {
    const id = queue.shift()!;
    seen++;
    for (const e of edges.filter((x) => x.from === id)) {
      level.set(e.to, Math.max(level.get(e.to)!, level.get(id)! + 1));
      incoming.set(e.to, incoming.get(e.to)! - 1);
      if (incoming.get(e.to) === 0) queue.push(e.to);
    }
  }
  if (seen < nodes.length) return null;
  const rows: DiagramRow[] = [];
  for (const n of nodes) {
    const l = level.get(n.id)!;
    while (rows.length <= l) rows.push({ nodes: [], arrowLabels: [] });
    rows[l].nodes.push(n);
  }
  for (const e of edges) {
    if (!e.label) continue;
    const row = rows[level.get(e.to)!];
    if (!row.arrowLabels.includes(e.label)) row.arrowLabels.push(e.label);
  }
  return rows;
}

/** How the screen draws a valid diagram. */
export function layoutDiagram(d: Diagram): DiagramLayoutResult {
  switch (d.layout) {
    case 'compare': {
      const cols = [...new Set(d.nodes.map((n) => n.column ?? 0))].sort((a, b) => a - b);
      return { kind: 'columns', columns: cols.map((c) => d.nodes.filter((n) => (n.column ?? 0) === c)) };
    }
    case 'cycle':
      return { kind: 'rows', rows: d.nodes.map((n) => ({ nodes: [n], arrowLabels: [] })), loopsTo: d.nodes[0].label };
    case 'tree':
      return { kind: 'rows', rows: levels(d.nodes, d.edges) ?? [] };
    case 'flow':
      return { kind: 'rows', rows: levels(d.nodes, d.edges) ?? [] };
  }
}

/** The steps one after another, when a flow comes without arrows. */
function inOrder(nodes: DiagramNode[]): DiagramEdge[] {
  return nodes.slice(1).map((n, i) => ({ from: nodes[i].id, to: n.id }));
}

/**
 * Reads a diagram block. Returns the block or a short Portuguese reason the
 * model can fix: a diagram is easy to get subtly wrong (an arrow to a box that
 * doesn't exist, a loop in a flow), and "fora do formato" alone doesn't help.
 */
export function parseDiagram(v: Record<string, unknown>): { ok: true; value: Diagram } | { ok: false; reason: string } {
  const layout = LAYOUTS.find((l) => l === v.layout);
  if (!layout) return { ok: false, reason: 'layout precisa ser flow, cycle, tree ou compare' };
  if (!Array.isArray(v.nodes)) return { ok: false, reason: 'faltam os nodes' };
  const min = layout === 'cycle' ? 3 : 2;
  const max = layout === 'cycle' ? 6 : DIAGRAM_LIMITS.nodes;
  if (v.nodes.length < min || v.nodes.length > max) return { ok: false, reason: `um ${layout} tem de ${min} a ${max} nodes` };
  const nodes: DiagramNode[] = [];
  for (const raw of v.nodes) {
    if (!isObj(raw)) return { ok: false, reason: 'cada node é um objeto com id e label' };
    const id = typeof raw.id === 'string' && ID.test(raw.id) ? raw.id : null;
    const label = text(raw.label, DIAGRAM_LIMITS.label);
    if (!id) return { ok: false, reason: 'id de node: letras, números, - ou _, até 20' };
    if (nodes.some((n) => n.id === id)) return { ok: false, reason: `id repetido: ${id}` };
    if (!label) return { ok: false, reason: `o node ${id} precisa de label de até ${DIAGRAM_LIMITS.label} caracteres` };
    const detail = text(raw.detail, DIAGRAM_LIMITS.detail);
    const tone = TONES.find((t) => t === raw.tone);
    const node: DiagramNode = { id, label, ...(detail ? { detail } : {}), ...(tone ? { tone } : {}) };
    if (layout === 'tree' && typeof raw.parent === 'string' && raw.parent) node.parent = raw.parent;
    if (layout === 'compare') {
      if (!Number.isInteger(raw.column) || (raw.column as number) < 0 || (raw.column as number) >= DIAGRAM_LIMITS.columns) {
        return { ok: false, reason: `no compare, cada node tem column de 0 a ${DIAGRAM_LIMITS.columns - 1}` };
      }
      node.column = raw.column as number;
    }
    nodes.push(node);
  }
  const ids = new Set(nodes.map((n) => n.id));

  let edges: DiagramEdge[] = [];
  if (layout === 'flow') {
    if (v.edges !== undefined && !Array.isArray(v.edges)) return { ok: false, reason: 'edges é uma lista' };
    const rawEdges = Array.isArray(v.edges) ? v.edges : [];
    if (rawEdges.length > DIAGRAM_LIMITS.edges) return { ok: false, reason: `no máximo ${DIAGRAM_LIMITS.edges} edges` };
    for (const raw of rawEdges) {
      if (!isObj(raw)) return { ok: false, reason: 'cada edge é {from, to, label}' };
      const from = String(raw.from ?? '');
      const to = String(raw.to ?? '');
      if (!ids.has(from) || !ids.has(to)) return { ok: false, reason: `a edge ${from} → ${to} aponta para um node que não existe` };
      if (from === to) return { ok: false, reason: `a edge ${from} → ${to} sai e chega no mesmo node` };
      const label = text(raw.label, DIAGRAM_LIMITS.edgeLabel);
      edges.push({ from, to, ...(label ? { label } : {}) });
    }
    if (edges.length === 0) edges = inOrder(nodes);
  }
  if (layout === 'tree') {
    const roots = nodes.filter((n) => !n.parent);
    if (roots.length !== 1) return { ok: false, reason: 'uma tree tem exatamente um node sem parent (a raiz)' };
    const missing = nodes.find((n) => n.parent && !ids.has(n.parent));
    if (missing) return { ok: false, reason: `o parent ${missing.parent} do node ${missing.id} não existe` };
    edges = nodes.filter((n) => n.parent).map((n) => ({ from: n.parent!, to: n.id }));
  }
  if (layout === 'compare') {
    const cols = new Set(nodes.map((n) => n.column));
    if (cols.size < 2) return { ok: false, reason: 'um compare precisa de 2 ou 3 colunas' };
  }

  const title = text(v.title, DIAGRAM_LIMITS.title);
  const caption = text(v.caption, DIAGRAM_LIMITS.caption);
  const value: Diagram = { kind: 'diagram', layout, ...(title ? { title } : {}), nodes, edges, ...(caption ? { caption } : {}) };

  if (layout === 'flow' || layout === 'tree') {
    const rows = levels(nodes, edges);
    if (!rows) return { ok: false, reason: layout === 'tree' ? 'a tree tem um ciclo nos parents' : 'o flow tem um ciclo; para um processo que volta ao início, use cycle' };
    if (rows.some((r) => r.nodes.length > DIAGRAM_LIMITS.perRow)) return { ok: false, reason: `no máximo ${DIAGRAM_LIMITS.perRow} nodes lado a lado; divida em mais etapas` };
    if (layout === 'tree' && rows.length > DIAGRAM_LIMITS.treeRows) return { ok: false, reason: `uma tree tem até ${DIAGRAM_LIMITS.treeRows} níveis` };
  }
  return { ok: true, value };
}

/** The diagram in words, for "Ouvir" and for asking the Edji about the post. */
export function diagramText(d: Diagram): string {
  const name = (id: string) => d.nodes.find((n) => n.id === id)?.label ?? id;
  const head = d.title ? `${d.title}: ` : '';
  const box = (n: DiagramNode) => (n.detail ? `${n.label} (${n.detail})` : n.label);
  switch (d.layout) {
    case 'cycle':
      return `${head}${d.nodes.map(box).join(', depois ')}, e volta para ${d.nodes[0].label}.`;
    case 'compare': {
      const layout = layoutDiagram(d);
      if (layout.kind !== 'columns') return head;
      return `${head}${layout.columns.map((col) => col.map(box).join(', ')).join('; versus ')}.`;
    }
    case 'tree':
      return `${head}${d.nodes.filter((n) => n.parent).map((n) => `${name(n.parent!)} inclui ${box(n)}`).join('; ')}.`;
    case 'flow':
      return `${head}${d.edges.map((e) => `${name(e.from)} leva a ${name(e.to)}${e.label ? ` (${e.label})` : ''}`).join('; ')}.`;
  }
}
