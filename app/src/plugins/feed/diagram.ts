import { formatNumber } from './scene';
import type { Block, DiagramAxes, DiagramEdge, DiagramEdgeStyle, DiagramLayout, DiagramNode, DiagramNodeKind, DiagramZone } from './types';

/**
 * The `diagram` block (ADR 0031, 0032): parsing what the model sends. The
 * model sends only structure (boxes, arrows, zones); `diagramLayout.ts` places
 * everything, so a diagram can't come out with lines through boxes.
 */

export type Diagram = Extract<Block, { kind: 'diagram' }>;

export const DIAGRAM_LIMITS = {
  nodes: 9,
  edges: 12,
  focus: 2,
  perRow: 3,
  columns: 3,
  treeRows: 4,
  cycle: 6,
  zones: 3,
  label: 28,
  detail: 40,
  tag: 8,
  edgeLabel: 14,
  zoneLabel: 20,
  axis: 14,
  title: 60,
  caption: 80,
  note: 90,
} as const;

export const DIAGRAM_LAYOUTS: readonly DiagramLayout[] = ['flow', 'cycle', 'tree', 'compare', 'quadrant', 'steps', 'waterfall', 'architecture'];
export const NODE_KINDS: readonly DiagramNodeKind[] = ['step', 'start', 'store', 'external', 'optional', 'hero'];
export const EDGE_STYLES: readonly DiagramEdgeStyle[] = ['async', 'net', 'bad'];
const ID = /^[a-z0-9_-]{1,20}$/i;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function text(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim();
  return s && s.length <= max ? s : null;
}

const unit = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 ? v : null);

type Rows = DiagramNode[][];

/**
 * Rows by longest path from the start: a box sits one row below the lowest of
 * the boxes that lead to it, so branches land side by side and meet again
 * below. Null when the arrows loop.
 */
export function levels(nodes: DiagramNode[], edges: Pick<DiagramEdge, 'from' | 'to'>[]): Rows | null {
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
  const rows: Rows = [];
  for (const n of nodes) {
    const l = level.get(n.id)!;
    while (rows.length <= l) rows.push([]);
    rows[l].push(n);
  }
  return rows;
}

/**
 * The arrows that go forward, in the order of the boxes: an arrow back to a
 * box seen earlier on the way (a reply, a retry) is left out, so a system with
 * loops still gets rows.
 */
export function forwardEdges(nodes: DiagramNode[], edges: DiagramEdge[]): DiagramEdge[] {
  const state = new Map<string, 'open' | 'done'>();
  const back = new Set<DiagramEdge>();
  const visit = (id: string) => {
    state.set(id, 'open');
    for (const e of edges.filter((x) => x.from === id)) {
      const s = state.get(e.to);
      if (s === 'open') back.add(e);
      else if (!s) visit(e.to);
    }
    state.set(id, 'done');
  };
  for (const n of nodes) if (!state.has(n.id)) visit(n.id);
  return edges.filter((e) => !back.has(e));
}

/** The steps one after another, when a flow comes without arrows. */
function inOrder(nodes: DiagramNode[]): DiagramEdge[] {
  return nodes.slice(1).map((n, i) => ({ from: nodes[i].id, to: n.id }));
}

const SIZES: Partial<Record<DiagramLayout, [number, number]>> = { cycle: [3, DIAGRAM_LIMITS.cycle], steps: [2, 7], waterfall: [2, 8], quadrant: [2, 8] };

type Parsed<T> = { ok: true; value: T } | { ok: false; reason: string };

function parseNode(raw: unknown, layout: DiagramLayout, focused: number): Parsed<DiagramNode> {
  if (!isObj(raw)) return { ok: false, reason: 'cada node é um objeto com id e label' };
  const id = typeof raw.id === 'string' && ID.test(raw.id) ? raw.id : null;
  if (!id) return { ok: false, reason: 'id de node: letras, números, - ou _, até 20' };
  const label = text(raw.label, DIAGRAM_LIMITS.label);
  if (!label) return { ok: false, reason: `o node ${id} precisa de label de até ${DIAGRAM_LIMITS.label} caracteres; o resto vai em detail` };
  if (raw.detail !== undefined && !text(raw.detail, DIAGRAM_LIMITS.detail)) return { ok: false, reason: `o detail do node ${id} passa de ${DIAGRAM_LIMITS.detail} caracteres` };
  const detail = text(raw.detail, DIAGRAM_LIMITS.detail);
  const kind = NODE_KINDS.find((k) => k === raw.kind && k !== 'step');
  // Before ADR 0032 a box was highlighted by tone; good and accent now mean focus.
  const focus = raw.focus === true || raw.tone === 'good' || raw.tone === 'accent';
  if (focus && focused >= DIAGRAM_LIMITS.focus) return { ok: false, reason: `no máximo ${DIAGRAM_LIMITS.focus} nodes em foco: o foco é o que importa, não tudo` };
  const node: DiagramNode = { id, label, ...(detail ? { detail } : {}), ...(kind ? { kind } : {}), ...(focus ? { focus } : {}), ...(raw.tone === 'bad' ? { tone: 'bad' as const } : {}) };
  switch (layout) {
    case 'tree':
      if (typeof raw.parent === 'string' && raw.parent) node.parent = raw.parent;
      break;
    case 'compare':
      if (!Number.isInteger(raw.column) || (raw.column as number) < 0 || (raw.column as number) >= DIAGRAM_LIMITS.columns) {
        return { ok: false, reason: `no compare, cada node tem column de 0 a ${DIAGRAM_LIMITS.columns - 1}` };
      }
      node.column = raw.column as number;
      break;
    case 'architecture': {
      if (typeof raw.zone === 'string' && raw.zone) node.zone = raw.zone;
      const tag = text(raw.tag, DIAGRAM_LIMITS.tag);
      if (raw.tag !== undefined && !tag) return { ok: false, reason: `o tag do node ${id} tem até ${DIAGRAM_LIMITS.tag} caracteres, ex.: "API", "DB"` };
      if (tag) node.tag = tag;
      break;
    }
    case 'quadrant': {
      const [x, y] = [unit(raw.x), unit(raw.y)];
      if (x === null || y === null) return { ok: false, reason: `no quadrant, o node ${id} precisa de x e y de 0 a 1` };
      Object.assign(node, { x, y });
      break;
    }
    case 'waterfall':
      if (typeof raw.value !== 'number' || !Number.isFinite(raw.value)) {
        if (raw.total !== true) return { ok: false, reason: `no waterfall, o node ${id} precisa de value (número) ou total: true` };
      } else node.value = raw.value;
      if (raw.total === true) node.total = true;
      break;
  }
  return { ok: true, value: node };
}

function parseEdges(v: unknown, ids: Set<string>): Parsed<DiagramEdge[]> {
  if (v !== undefined && !Array.isArray(v)) return { ok: false, reason: 'edges é uma lista' };
  const raws = Array.isArray(v) ? v : [];
  if (raws.length > DIAGRAM_LIMITS.edges) return { ok: false, reason: `no máximo ${DIAGRAM_LIMITS.edges} edges` };
  const edges: DiagramEdge[] = [];
  for (const raw of raws) {
    if (!isObj(raw)) return { ok: false, reason: 'cada edge é {from, to, label}' };
    const from = String(raw.from ?? '');
    const to = String(raw.to ?? '');
    if (!ids.has(from) || !ids.has(to)) return { ok: false, reason: `a edge ${from} → ${to} aponta para um node que não existe` };
    if (from === to) return { ok: false, reason: `a edge ${from} → ${to} sai e chega no mesmo node` };
    if (edges.some((e) => e.from === from && e.to === to)) return { ok: false, reason: `a edge ${from} → ${to} está repetida` };
    if (raw.label !== undefined && !text(raw.label, DIAGRAM_LIMITS.edgeLabel)) return { ok: false, reason: `o label da edge ${from} → ${to} tem até ${DIAGRAM_LIMITS.edgeLabel} caracteres` };
    const label = text(raw.label, DIAGRAM_LIMITS.edgeLabel);
    const style = EDGE_STYLES.find((s) => s === raw.style);
    edges.push({ from, to, ...(label ? { label } : {}), ...(style ? { style } : {}) });
  }
  return { ok: true, value: edges };
}

function parseZones(v: unknown, nodes: DiagramNode[]): Parsed<DiagramZone[] | undefined> {
  const zoned = nodes.filter((n) => n.zone).length;
  if (v === undefined && zoned === 0) return { ok: true, value: undefined };
  if (!Array.isArray(v) || v.length === 0 || v.length > DIAGRAM_LIMITS.zones) return { ok: false, reason: `zones é uma lista de 1 a ${DIAGRAM_LIMITS.zones} {id, label}` };
  const zones: DiagramZone[] = [];
  for (const raw of v) {
    const id = isObj(raw) && typeof raw.id === 'string' && ID.test(raw.id) ? raw.id : null;
    const label = isObj(raw) ? text(raw.label, DIAGRAM_LIMITS.zoneLabel) : null;
    if (!id || !label) return { ok: false, reason: `cada zone tem id e label de até ${DIAGRAM_LIMITS.zoneLabel} caracteres` };
    zones.push({ id, label });
  }
  if (zoned !== nodes.length) return { ok: false, reason: 'com zones, todo node diz a sua zone (ou nenhum diz e não há zones)' };
  const stray = nodes.find((n) => !zones.some((z) => z.id === n.zone));
  if (stray) return { ok: false, reason: `a zone ${stray.zone} do node ${stray.id} não existe` };
  const empty = zones.find((z) => !nodes.some((n) => n.zone === z.id));
  if (empty) return { ok: false, reason: `a zone ${empty.id} não tem nenhum node` };
  return { ok: true, value: zones };
}

function parseAxes(v: unknown): DiagramAxes | null {
  if (!isObj(v) || !Array.isArray(v.x) || !Array.isArray(v.y)) return null;
  const pair = (a: unknown[]) => (a.length === 2 ? a.map((s) => text(s, DIAGRAM_LIMITS.axis)) : [null]);
  const [x, y] = [pair(v.x), pair(v.y)];
  return [...x, ...y].every(Boolean) ? { x: x as [string, string], y: y as [string, string] } : null;
}

/** Rows that a flow or tree would get, and whether they fit on a phone. */
function rowsReason(layout: DiagramLayout, nodes: DiagramNode[], edges: DiagramEdge[]): string | null {
  const rows = levels(nodes, edges);
  if (!rows) return layout === 'tree' ? 'a tree tem um ciclo nos parents' : 'o flow tem um ciclo; para um processo que volta ao início, use cycle (ou architecture, que aceita setas de volta)';
  if (rows.some((r) => r.length > DIAGRAM_LIMITS.perRow)) return `no máximo ${DIAGRAM_LIMITS.perRow} nodes lado a lado; divida em mais etapas`;
  if (layout === 'tree' && rows.length > DIAGRAM_LIMITS.treeRows) return `uma tree tem até ${DIAGRAM_LIMITS.treeRows} níveis`;
  return null;
}

/**
 * Reads a diagram block. Returns the block or a short Portuguese reason the
 * model can fix: a diagram is easy to get subtly wrong (an arrow to a box that
 * doesn't exist, a loop in a flow), and "fora do formato" alone doesn't help.
 */
export function parseDiagram(v: Record<string, unknown>): Parsed<Diagram> {
  const layout = DIAGRAM_LAYOUTS.find((l) => l === v.layout);
  if (!layout) return { ok: false, reason: `layout precisa ser ${DIAGRAM_LAYOUTS.slice(0, -1).join(', ')} ou architecture` };
  if (!Array.isArray(v.nodes)) return { ok: false, reason: 'faltam os nodes' };
  const [min, max] = SIZES[layout] ?? [2, DIAGRAM_LIMITS.nodes];
  if (v.nodes.length < min || v.nodes.length > max) return { ok: false, reason: `um ${layout} tem de ${min} a ${max} nodes` };
  const nodes: DiagramNode[] = [];
  for (const raw of v.nodes) {
    const node = parseNode(raw, layout, nodes.filter((n) => n.focus).length);
    if (!node.ok) return node;
    if (nodes.some((n) => n.id === node.value.id)) return { ok: false, reason: `id repetido: ${node.value.id}` };
    nodes.push(node.value);
  }
  const ids = new Set(nodes.map((n) => n.id));
  const parsed = parseEdges(v.edges, ids);
  if (!parsed.ok) return parsed;

  let edges: DiagramEdge[] = [];
  let zones: DiagramZone[] | undefined;
  let axes: DiagramAxes | undefined;
  switch (layout) {
    case 'flow':
      edges = parsed.value.length ? parsed.value : inOrder(nodes);
      break;
    case 'architecture': {
      if (!parsed.value.length) return { ok: false, reason: 'um architecture precisa de edges' };
      edges = parsed.value;
      const z = parseZones(v.zones, nodes);
      if (!z.ok) return z;
      zones = z.value;
      break;
    }
    case 'cycle': {
      // The loop is the order of the boxes; arrows sent only lend their labels.
      const ring = [...inOrder(nodes), { from: nodes[nodes.length - 1].id, to: nodes[0].id }];
      edges = ring.map((e) => {
        const sent = parsed.value.find((x) => x.from === e.from && x.to === e.to);
        return sent?.label ? { ...e, label: sent.label } : e;
      });
      break;
    }
    case 'tree': {
      const roots = nodes.filter((n) => !n.parent);
      if (roots.length !== 1) return { ok: false, reason: 'uma tree tem exatamente um node sem parent (a raiz)' };
      const missing = nodes.find((n) => n.parent && !ids.has(n.parent));
      if (missing) return { ok: false, reason: `o parent ${missing.parent} do node ${missing.id} não existe` };
      edges = nodes.filter((n) => n.parent).map((n) => ({ from: n.parent!, to: n.id }));
      break;
    }
    case 'compare':
      if (new Set(nodes.map((n) => n.column)).size < 2) return { ok: false, reason: 'um compare precisa de 2 ou 3 colunas' };
      break;
    case 'quadrant': {
      const a = parseAxes(v.axes);
      if (!a) return { ok: false, reason: `um quadrant precisa de axes {x: [baixo, alto], y: [baixo, alto]}, cada um até ${DIAGRAM_LIMITS.axis} caracteres` };
      axes = a;
      break;
    }
    case 'waterfall':
      if (nodes[0].total) return { ok: false, reason: 'o primeiro node do waterfall é o valor de partida, com value' };
      break;
  }
  if (layout === 'flow' || layout === 'tree') {
    const reason = rowsReason(layout, nodes, edges);
    if (reason) return { ok: false, reason };
  }
  if (layout === 'architecture') {
    const reason = archReason(nodes, edges, zones);
    if (reason) return { ok: false, reason };
  }

  const title = text(v.title, DIAGRAM_LIMITS.title);
  const caption = text(v.caption, DIAGRAM_LIMITS.caption);
  const note = text(v.note, DIAGRAM_LIMITS.note);
  return {
    ok: true,
    value: {
      kind: 'diagram',
      layout,
      ...(title ? { title } : {}),
      nodes,
      edges,
      ...(zones ? { zones } : {}),
      ...(axes ? { axes } : {}),
      ...(note ? { note } : {}),
      ...(caption ? { caption } : {}),
    },
  };
}

/** An architecture's rows (per zone when there are zones) have to fit side by side. */
function archReason(nodes: DiagramNode[], edges: DiagramEdge[], zones?: DiagramZone[]): string | null {
  const groups = zones ? zones.map((z) => nodes.filter((n) => n.zone === z.id)) : [nodes];
  for (const g of groups) {
    const ids = new Set(g.map((n) => n.id));
    const rows = levels(g, forwardEdges(g, edges.filter((e) => ids.has(e.from) && ids.has(e.to))))!;
    if (rows.some((r) => r.length > DIAGRAM_LIMITS.perRow)) return `no máximo ${DIAGRAM_LIMITS.perRow} nodes lado a lado${zones ? ' numa zone' : ''}; ligue-os em sequência ou divida`;
  }
  return null;
}


/** The diagram in words, for "Ouvir" and for asking the Edji about the post. */
export function diagramText(d: Diagram): string {
  const name = (id: string) => d.nodes.find((n) => n.id === id)?.label ?? id;
  const head = d.title ? `${d.title}: ` : '';
  const box = (n: DiagramNode) => (n.detail ? `${n.label} (${n.detail})` : n.label);
  const tail = d.note ? ` ${d.note}` : '';
  const arrows = () => d.edges.map((e) => `${name(e.from)} leva a ${name(e.to)}${e.label ? ` (${e.label})` : ''}`).join('; ');
  switch (d.layout) {
    case 'cycle':
      return `${head}${d.nodes.map(box).join(', depois ')}, e volta para ${d.nodes[0].label}.${tail}`;
    case 'steps':
      return `${head}${d.nodes.map((n, i) => `${i + 1}. ${box(n)}`).join('; ')}.${tail}`;
    case 'compare': {
      const cols = [...new Set(d.nodes.map((n) => n.column ?? 0))].sort((a, b) => a - b);
      return `${head}${cols.map((c) => d.nodes.filter((n) => (n.column ?? 0) === c).map(box).join(', ')).join('; versus ')}.${tail}`;
    }
    case 'tree':
      return `${head}${d.nodes.filter((n) => n.parent).map((n) => `${name(n.parent!)} inclui ${box(n)}`).join('; ')}.${tail}`;
    case 'quadrant': {
      const a = d.axes!;
      const side = (v: number, [lo, hi]: [string, string]) => (v >= 0.5 ? hi : lo);
      return `${head}${d.nodes.map((n) => `${box(n)}: ${side(n.x ?? 0, a.x)}, ${side(n.y ?? 0, a.y)}`).join('; ')}.${tail}`;
    }
    case 'waterfall': {
      let sum = 0;
      const parts = d.nodes.map((n, i) => {
        if (n.total) return `${n.label}: ${formatNumber(sum)}`;
        sum += n.value ?? 0;
        return i === 0 ? `${n.label}: ${formatNumber(n.value ?? 0)}` : `${n.label}: ${formatNumber(n.value ?? 0, true)}`;
      });
      return `${head}${parts.join('; ')}.${tail}`;
    }
    case 'architecture': {
      const zones = d.zones?.map((z) => `${z.label}: ${d.nodes.filter((n) => n.zone === z.id).map(box).join(', ')}`).join('; ');
      return `${head}${zones ? `${zones}. ` : ''}${arrows()}.${tail}`;
    }
    case 'flow':
      return `${head}${arrows()}.${tail}`;
  }
}
