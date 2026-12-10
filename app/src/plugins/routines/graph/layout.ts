import { pathLabel } from './flow';
import { exitsOf } from './validate';
import type { Graph, GraphNode } from '../types';

export const NODE_H = 52;
export const GAP = 40;
export const PAD = 14;
/** A node never gets narrower than this; a row with more nodes makes the canvas wider (and it scrolls). */
export const MIN_W = 112;
const MAX_W = 250;
const SIDE_GAP = 12;

export const TRIGGER_ID = 'trigger';

export type Placed = { id: string; x: number; y: number; w: number; h: number };
export type Wire = {
  from: string;
  to: string;
  /** `next`, `onError` or the name of an exit. */
  via: string;
  points: [number, number][];
  /** The wire carries a list (one item or many), drawn in amber. */
  list: boolean;
  /** The exit's name for the person ("Verdadeiro"), when the wire leaves a node that chooses. */
  label?: string;
  labelAt?: [number, number];
  error: boolean;
};
export type Layout = { width: number; height: number; nodes: Placed[]; wires: Wire[] };

type Edge = { from: string; to: string; via: string; label?: string };

function carriesList(node: GraphNode | undefined): boolean {
  return node?.kind === 'split' || node?.kind === 'limit' || (node?.kind === 'json' && node.as === 'list');
}

/**
 * Lays the graph out in rows (Figma 5m.3): the trigger on top and each node one row below its deepest parent. Nodes
 * of one row sit side by side; an edge that skips rows keeps a lane in the rows it passes, so no wire crosses a node.
 * Pure: positions and wires in canvas points, for the screen to draw.
 */
export function layoutGraph(graph: Graph, width: number): Layout {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const edges: Edge[] = [];
  if (graph.start && byId.has(graph.start)) edges.push({ from: TRIGGER_ID, to: graph.start, via: 'next' });
  for (const n of graph.nodes) {
    for (const key of exitsOf(n)) {
      const to = n.branches?.[key];
      if (to && byId.has(to)) edges.push({ from: n.id, to, via: key, label: pathLabel(n, key) });
    }
    if (n.next && byId.has(n.next)) edges.push({ from: n.id, to: n.next, via: 'next' });
    if (n.onError && byId.has(n.onError)) edges.push({ from: n.id, to: n.onError, via: 'onError' });
  }

  // Rows: the longest way from the trigger (the graph has no cycles, the validators say so).
  const layerOf = new Map<string, number>([[TRIGGER_ID, 0]]);
  const incoming = new Map<string, Edge[]>();
  const outgoing = new Map<string, Edge[]>();
  for (const e of edges) {
    incoming.set(e.to, [...(incoming.get(e.to) ?? []), e]);
    outgoing.set(e.from, [...(outgoing.get(e.from) ?? []), e]);
  }
  const pending = new Map([...byId.keys()].map((id) => [id, (incoming.get(id) ?? []).length]));
  const queue = [TRIGGER_ID];
  const order: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    order.push(id);
    for (const e of outgoing.get(id) ?? []) {
      layerOf.set(e.to, Math.max(layerOf.get(e.to) ?? 0, (layerOf.get(id) ?? 0) + 1));
      const left = (pending.get(e.to) ?? 1) - 1;
      pending.set(e.to, left);
      if (left === 0) queue.push(e.to);
    }
  }
  // Nodes nobody reaches (a half-built draft) go to the bottom, so the screen still shows them.
  for (const n of graph.nodes) if (!layerOf.has(n.id)) layerOf.set(n.id, 1 + Math.max(0, ...layerOf.values()));

  const rows = 1 + Math.max(0, ...layerOf.values());
  const ids: string[][] = Array.from({ length: rows }, () => []);
  for (const id of [...order, ...graph.nodes.map((n) => n.id)]) if (!ids[layerOf.get(id)!].includes(id)) ids[layerOf.get(id)!].push(id);

  // Edges that skip rows keep a lane in each row they cross.
  type Lane = { edge: Edge };
  const lanes: Lane[][] = Array.from({ length: rows }, () => []);
  for (const e of edges) {
    for (let l = layerOf.get(e.from)! + 1; l < layerOf.get(e.to)!; l++) lanes[l].push({ edge: e });
  }

  const slotsIn = (l: number) => ids[l].length + lanes[l].length;
  const maxSlots = Math.max(1, ...ids.map((_, l) => slotsIn(l)));
  const canvasW = Math.max(width, maxSlots === 1 ? 0 : maxSlots * (MIN_W + SIDE_GAP) + 2 * PAD - SIDE_GAP);

  const placed = new Map<string, Placed>();
  const centerOf = new Map<string, number>();
  const laneX = new Map<Edge, Map<number, number>>();
  /** Where each edge leaves its source, left to right in the order the exits are declared. */
  const outX = new Map<Edge, number>();
  const portsOut = (id: string) => {
    const p = placed.get(id)!;
    const list = outgoing.get(id) ?? [];
    list.forEach((e, i) => outX.set(e, p.x + (p.w * (i + 1)) / (list.length + 1)));
  };

  for (let l = 0; l < rows; l++) {
    const items: { key: number; id?: string; lane?: Edge }[] = [
      ...ids[l].map((id) => {
        const inc = incoming.get(id) ?? [];
        const key = inc.length ? inc.reduce((s, e) => s + (outX.get(e) ?? canvasW / 2), 0) / inc.length : canvasW / 2;
        return { key, id };
      }),
      ...lanes[l].map((lane) => ({ key: outX.get(lane.edge) ?? canvasW / 2, lane: lane.edge })),
    ];
    items.sort((a, b) => a.key - b.key);
    const n = items.length;
    const slot = (canvasW - 2 * PAD) / n;
    const w = n === 1 ? Math.min(MAX_W, canvasW - 2 * PAD) : Math.max(MIN_W, Math.min(164, slot - SIDE_GAP));
    const y = PAD + l * (NODE_H + GAP);
    items.forEach((item, i) => {
      const cx = PAD + slot * (i + 0.5);
      if (item.id) {
        placed.set(item.id, { id: item.id, x: Math.round(cx - w / 2), y, w: Math.round(w), h: NODE_H });
        centerOf.set(item.id, cx);
      } else if (item.lane) {
        const m = laneX.get(item.lane) ?? new Map<number, number>();
        m.set(l, cx);
        laneX.set(item.lane, m);
      }
    });
    for (const item of items) if (item.id) portsOut(item.id);
  }

  // Where each edge arrives: left to right by where it comes from.
  const inX = new Map<Edge, number>();
  for (const [id, inc] of incoming) {
    const p = placed.get(id);
    if (!p) continue;
    const lastX = (e: Edge) => laneX.get(e)?.get(layerOf.get(e.to)! - 1) ?? outX.get(e) ?? 0;
    [...inc].sort((a, b) => lastX(a) - lastX(b)).forEach((e, i) => inX.set(e, p.x + (p.w * (i + 1)) / (inc.length + 1)));
  }

  const wires: Wire[] = edges.map((e) => {
    const from = placed.get(e.from)!;
    const to = placed.get(e.to)!;
    const l0 = layerOf.get(e.from)!;
    const l1 = layerOf.get(e.to)!;
    const xs = [outX.get(e) ?? from.x + from.w / 2];
    for (let l = l0 + 1; l < l1; l++) xs.push(laneX.get(e)?.get(l) ?? xs[xs.length - 1]);
    xs.push(inX.get(e) ?? to.x + to.w / 2);
    const pts: [number, number][] = [[xs[0], from.y + from.h]];
    for (let j = 0; j < xs.length - 1; j++) {
      const mid = PAD + (l0 + j) * (NODE_H + GAP) + NODE_H + GAP / 2;
      pts.push([xs[j], mid], [xs[j + 1], mid]);
    }
    pts.push([xs[xs.length - 1], to.y]);
    const wire: Wire = {
      from: e.from,
      to: e.to,
      via: e.via,
      points: pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]),
      list: carriesList(byId.get(e.from)),
      error: e.via === 'onError',
    };
    if (e.label) {
      wire.label = e.label;
      wire.labelAt = [xs[0] + 5, from.y + from.h + 4];
    }
    return wire;
  });

  return { width: canvasW, height: PAD * 2 + rows * NODE_H + (rows - 1) * GAP, nodes: [...placed.values()], wires };
}
