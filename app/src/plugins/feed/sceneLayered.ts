import { forwardEdges, levels, type Diagram } from './diagram';
import { placeLabels, type LabelCandidate } from './sceneLabels';
import { arrowHead, boxText, MARGIN, placeBox, SCENE_WIDTH as W, type Pt, type Rect, type Scene } from './scene';
import type { DiagramEdge, DiagramNode } from './types';

/**
 * `flow`, `tree` and `architecture` (ADR 0032): boxes in rows, arrows that
 * leave a box at the bottom and enter the next at the top, orthogonal with a
 * lane of their own in each gap, never through a box. An arrow that skips
 * rows takes a channel between the boxes or along the side; an arrow back up
 * (a reply, a retry) goes along the right side. In an architecture with zones,
 * each zone gets its own rows, so a zone never holds a box of another.
 */

const GAP_X = 18;
const LANE = 8;
const PORT_INSET = 12;
/** Zone padding: from the dashed top border to the boxes, and from the boxes to the bottom border. */
const ZONE_TOP = 20;
const ZONE_BOTTOM = 12;

type Place = Rect & { node: DiagramNode; row: number };
type Route = { e: DiagramEdge; u: Place; v: Place; back: boolean; sx: number; tx: number; via?: number; mode: 'straight' | 'below' | 'above' | 'channel' };
type Seg = { route: Route; corridor: number; a: number; b: number; lane: number };

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Rows (with the zone of each), ordered so a box sits under the boxes that lead to it. */
function buildRows(d: Diagram, fwd: DiagramEdge[]): { rows: DiagramNode[][]; zoneOf: (string | undefined)[] } {
  const groups = d.layout === 'architecture' && d.zones?.length ? d.zones.map((z) => ({ zone: z.id, nodes: d.nodes.filter((n) => n.zone === z.id) })) : [{ zone: undefined, nodes: d.nodes }];
  const rows: DiagramNode[][] = [];
  const zoneOf: (string | undefined)[] = [];
  for (const g of groups) {
    const ids = new Set(g.nodes.map((n) => n.id));
    const own = fwd.filter((e) => ids.has(e.from) && ids.has(e.to));
    for (const r of levels(g.nodes, own) ?? g.nodes.map((n) => [n])) {
      for (const part of chunk(r, 3)) {
        rows.push(part);
        zoneOf.push(g.zone);
      }
    }
  }
  // Barycenter: each row follows the order of the boxes that lead into it.
  const pos = new Map<string, number>();
  rows.forEach((row, i) => {
    if (i > 0) {
      const key = (n: DiagramNode, j: number) => {
        const from = fwd.filter((e) => e.to === n.id && pos.has(e.from)).map((e) => pos.get(e.from)!);
        return from.length ? from.reduce((a, b) => a + b, 0) / from.length : (j + 0.5) / row.length;
      };
      const keyed = row.map((n, j) => ({ n, k: key(n, j), j }));
      keyed.sort((a, b) => a.k - b.k || a.j - b.j);
      rows[i] = keyed.map((x) => x.n);
    }
    rows[i].forEach((n, j) => pos.set(n.id, (j + 0.5) / rows[i].length));
  });
  return { rows, zoneOf };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const portRange = (p: Place): [number, number] => [p.x + PORT_INSET, p.x + p.w - PORT_INSET];

/** Where each arrow leaves its box and enters the next: spread on a side with several, lined up when a straight line fits. */
function assignPorts(routes: Route[]): void {
  const count = new Map<string, Route[]>();
  const add = (k: string, r: Route) => count.set(k, [...(count.get(k) ?? []), r]);
  for (const r of routes) {
    add(`${r.u.node.id}:b`, r);
    add(`${r.v.node.id}:t`, r);
  }
  const center = (p: Place) => p.x + p.w / 2;
  const fixed = new Set<string>();
  for (const [key, list] of count) {
    if (list.length < 2) continue;
    const exit = key.endsWith(':b');
    const box = exit ? list[0].u : list[0].v;
    const other = (r: Route) => (r.back ? W + (exit ? 0 : 1) : center(exit ? r.v : r.u));
    const sorted = [...list].sort((a, b) => other(a) - other(b));
    const [lo, hi] = portRange(box);
    sorted.forEach((r, i) => {
      const x = lo + ((hi - lo) * (i + 0.5)) / sorted.length;
      if (exit) r.sx = x;
      else r.tx = x;
      fixed.add(`${key}#${routes.indexOf(r)}`);
    });
  }
  for (const r of routes) {
    const i = routes.indexOf(r);
    const exitFixed = fixed.has(`${r.u.node.id}:b#${i}`);
    const entryFixed = fixed.has(`${r.v.node.id}:t#${i}`);
    const [ulo, uhi] = portRange(r.u);
    const [vlo, vhi] = portRange(r.v);
    if (exitFixed && !entryFixed) r.tx = clamp(r.back ? center(r.v) : r.sx, vlo, vhi);
    else if (!exitFixed && entryFixed) r.sx = clamp(r.back ? center(r.u) : r.tx, ulo, uhi);
    else if (!exitFixed && !entryFixed) {
      const [lo, hi] = [Math.max(ulo, vlo), Math.min(uhi, vhi)];
      if (!r.back && hi - lo >= 0) r.sx = r.tx = (lo + hi) / 2;
      else {
        r.sx = clamp(center(r.v), ulo, uhi);
        r.tx = clamp(r.sx, vlo, vhi);
      }
    }
  }
}

/** The x ranges of a row that no box covers, with a little air. */
function freeRanges(row: Place[]): [number, number][] {
  const out: [number, number][] = [];
  let x = 6;
  for (const p of [...row].sort((a, b) => a.x - b.x)) {
    if (p.x - 5 > x) out.push([x, p.x - 5]);
    x = p.x + p.w + 5;
  }
  if (W - 6 > x) out.push([x, W - 6]);
  return out;
}

const isFree = (x: number, rows: Place[][]) => rows.every((row) => row.every((p) => x <= p.x - 3 || x >= p.x + p.w + 3));

/** A vertical channel free through [rows], near [want], away from the channels already taken. */
function channel(rows: Place[][], want: number, used: number[], preferRight: boolean): number {
  let ranges: [number, number][] = [[6, W - 6]];
  for (const row of rows) {
    const free = freeRanges(row);
    ranges = ranges.flatMap(([a, b]) => free.map(([c, d]) => [Math.max(a, c), Math.min(b, d)] as [number, number]).filter(([c, d]) => d - c >= 4));
  }
  const options: number[] = [];
  for (const [a, b] of ranges) for (let x = a + 2; x <= b - 2; x += 1) if (used.every((u) => Math.abs(u - x) >= 7)) options.push(x);
  if (!options.length) return preferRight ? W - 8 : 8;
  const target = preferRight ? W : want;
  return options.reduce((best, x) => (Math.abs(x - target) < Math.abs(best - target) ? x : best));
}

/** How each arrow goes down (or back up), and a lane for each horizontal piece in each corridor. */
function plan(routes: Route[], rowPlaces: Place[][]): { segs: Seg[]; lanes: number[] } {
  const used: number[] = [];
  for (const r of routes) {
    const between = rowPlaces.slice(Math.min(r.u.row, r.v.row) + (r.back ? 0 : 1), r.back ? r.u.row + 1 : r.v.row);
    if (r.back) {
      r.mode = 'channel';
      r.via = channel(rowPlaces.slice(r.v.row, r.u.row + 2), W, used, true);
      used.push(r.via);
    } else if (r.v.row === r.u.row + 1) r.mode = Math.abs(r.sx - r.tx) < 0.5 ? 'straight' : 'above';
    else if (isFree(r.sx, between)) r.mode = Math.abs(r.sx - r.tx) < 0.5 ? 'straight' : 'above';
    else if (isFree(r.tx, between)) r.mode = 'below';
    else {
      r.mode = 'channel';
      r.via = channel(between, (r.sx + r.tx) / 2, used, false);
      used.push(r.via);
    }
  }

  // Lanes: corridor c is the gap above row c (c = rows.length is below the last row).
  const segs: Seg[] = [];
  for (const r of routes) {
    const below = r.u.row + 1;
    const above = r.v.row;
    if (r.mode === 'above') segs.push({ route: r, corridor: above, a: r.sx, b: r.tx, lane: 0 });
    if (r.mode === 'below') segs.push({ route: r, corridor: below, a: r.sx, b: r.tx, lane: 0 });
    if (r.mode === 'channel') {
      segs.push({ route: r, corridor: below, a: r.sx, b: r.via!, lane: 0 });
      segs.push({ route: r, corridor: above, a: r.via!, b: r.tx, lane: 0 });
    }
  }
  const lanes = rowPlaces.map(() => 0).concat(0);
  for (let c = 0; c <= rowPlaces.length; c++) {
    const here = segs.filter((s) => s.corridor === c).sort((s, t) => Math.min(s.a, s.b) - Math.min(t.a, t.b));
    const taken: Seg[][] = [];
    for (const s of here) {
      const [lo, hi] = [Math.min(s.a, s.b), Math.max(s.a, s.b)];
      let lane = taken.findIndex((list) => list.every((t) => hi + 6 < Math.min(t.a, t.b) || lo - 6 > Math.max(t.a, t.b)));
      if (lane < 0) lane = taken.push([]) - 1;
      taken[lane].push(s);
      s.lane = lane;
    }
    lanes[c] = taken.length;
  }

  return { segs, lanes };
}

/** A vertical piece of an arrow in a corridor, from lane [a] to lane [b] (-1 is the top of the corridor, 99 the bottom). */
type Piece = { route: Route; corridor: number; x: number; a: number; b: number; entry: boolean };

function pieces(r: Route, segs: Seg[]): Piece[] {
  const out: Piece[] = [];
  const lane = (c: number) => segs.find((s) => s.route === r && s.corridor === c)?.lane ?? 0;
  const full = (from: number, to: number, x: number) => {
    for (let c = from; c <= to; c++) out.push({ route: r, corridor: c, x, a: -1, b: 99, entry: c === r.v.row });
  };
  const [below, above] = [r.u.row + 1, r.v.row];
  if (r.mode === 'straight') full(below, above, r.sx);
  if (r.mode === 'above') {
    full(below, above - 1, r.sx);
    out.push({ route: r, corridor: above, x: r.sx, a: -1, b: lane(above), entry: false });
    out.push({ route: r, corridor: above, x: r.tx, a: lane(above), b: 99, entry: true });
  }
  if (r.mode === 'below') {
    out.push({ route: r, corridor: below, x: r.sx, a: -1, b: lane(below), entry: false });
    out.push({ route: r, corridor: below, x: r.tx, a: lane(below), b: below === above ? 99 : 99, entry: below === above });
    full(below + 1, above, r.tx);
  }
  if (r.mode === 'channel') {
    out.push({ route: r, corridor: below, x: r.sx, a: -1, b: lane(below), entry: false });
    out.push({ route: r, corridor: above, x: r.tx, a: lane(above), b: 99, entry: true });
  }
  return out;
}

/** Two arrows that would run on top of each other in a corridor: the one to move. */
function findClash(routes: Route[], segs: Seg[], rows: number): Route | null {
  const all = routes.flatMap((r) => pieces(r, segs));
  for (let c = 0; c <= rows; c++) {
    const here = all.filter((p) => p.corridor === c);
    for (const p of here) {
      for (const q of here) {
        if (p.route === q.route || Math.abs(p.x - q.x) >= 3) continue;
        if (Math.min(p.b, q.b) <= Math.max(p.a, q.a)) continue;
        return p.entry ? p.route : q.entry ? q.route : p.route;
      }
    }
  }
  return null;
}

/** Moves an arrow's arrival along the top of its box, to a spot no other arrival uses. */
function shiftEntry(r: Route, routes: Route[]): boolean {
  const [lo, hi] = portRange(r.v);
  const taken = routes.filter((o) => o !== r && o.v === r.v).map((o) => o.tx);
  for (const d of [9, -9, 18, -18, 27, -27]) {
    const x = r.tx + d;
    if (x >= lo && x <= hi && taken.every((t) => Math.abs(t - x) >= 8)) {
      r.tx = x;
      return true;
    }
  }
  return false;
}

export function layered(d: Diagram, scene: Scene, top: number): number {
  const zoned = d.layout === 'architecture' && !!d.zones?.length;
  const fwd = d.layout === 'architecture' ? forwardEdges(d.nodes, d.edges) : d.edges;
  const { rows, zoneOf } = buildRows(d, fwd);
  const side = zoned ? 30 : 24;
  const area = W - side * 2;

  // Boxes: widths by how many share the row, one height per row.
  const places = new Map<string, Place>();
  const rowPlaces: Place[][] = rows.map((row, r) => {
    const k = row.length;
    const w = Math.min(k === 1 ? 200 : k === 2 ? 150 : Infinity, (area - (k - 1) * GAP_X) / k);
    const h = Math.max(...row.map((n) => boxText(n, w).h));
    const x0 = (W - (k * w + (k - 1) * GAP_X)) / 2;
    return row.map((node, j) => {
      const p: Place = { node, row: r, x: x0 + j * (w + GAP_X), y: 0, w, h };
      places.set(node.id, p);
      return p;
    });
  });

  // Routes: ports, then the way down (or back up).
  const routes: Route[] = d.edges.map((e) => {
    const [u, v] = [places.get(e.from)!, places.get(e.to)!];
    return { e, u, v, back: v.row <= u.row, sx: 0, tx: 0, mode: 'straight' };
  });
  assignPorts(routes);
  let planned = plan(routes, rowPlaces);
  for (let i = 0; i < 12; i++) {
    const clash = findClash(routes, planned.segs, rows.length);
    if (!clash || !shiftEntry(clash, routes)) break;
    planned = plan(routes, rowPlaces);
  }
  const { segs, lanes } = planned;

  // Heights of the corridors, then every y.
  const labeledInto = (c: number) => routes.some((r) => r.e.label && r.v.row === c);
  const zoneTop = (c: number) => zoned && c < rows.length && (c === 0 || zoneOf[c] !== zoneOf[c - 1]);
  const zoneBottom = (c: number) => zoned && c > 0 && (c === rows.length || zoneOf[c] !== zoneOf[c - 1]);
  const laneStart: number[] = [];
  const heights = lanes.map((n, c) => {
    const edge = c === 0 || c === rows.length;
    let h = zoneBottom(c) ? ZONE_BOTTOM + 8 : c === 0 ? 0 : 10;
    laneStart[c] = h;
    h += n ? (n - 1) * LANE : 0;
    if (zoneTop(c)) h += (n ? 12 : edge ? 6 : 8) + ZONE_TOP;
    else if (!edge) h += labeledInto(c) ? 26 : n ? 14 : 18;
    else if (n) h += c === 0 ? 14 : 4;
    return h;
  });
  let y = top;
  const corridorTop: number[] = [];
  for (let c = 0; c <= rows.length; c++) {
    corridorTop[c] = y;
    y += heights[c];
    if (c < rows.length) {
      for (const p of rowPlaces[c]) p.y = y;
      y += rowPlaces[c][0].h;
    }
  }
  const laneY = (c: number, lane: number) => corridorTop[c] + laneStart[c] + lane * LANE;

  // Zones around their rows.
  if (zoned) {
    for (const z of d.zones!) {
      const mine = rowPlaces.filter((_, r) => zoneOf[r] === z.id).flat();
      if (!mine.length) continue;
      const y0 = Math.min(...mine.map((p) => p.y)) - ZONE_TOP;
      const y1 = Math.max(...mine.map((p) => p.y + p.h)) + ZONE_BOTTOM;
      scene.zones.push({ x: side - 18, y: y0, w: W - (side - 18) * 2, h: y1 - y0, label: z.label });
    }
  }

  for (const p of places.values()) placeBox(scene, p.node, p);

  // The arrows.
  const base = scene.edges.length;
  const segOf = (r: Route, c: number) => segs.find((s) => s.route === r && s.corridor === c)!;
  routes.forEach((r) => {
    const start: Pt = { x: r.sx, y: r.u.y + r.u.h };
    const end: Pt = { x: r.tx, y: r.v.y };
    let pts: Pt[];
    if (r.mode === 'straight') pts = [start, end];
    else if (r.mode === 'above' || r.mode === 'below') {
      const s = segOf(r, r.mode === 'above' ? r.v.row : r.u.row + 1);
      const ly = laneY(s.corridor, s.lane);
      pts = [start, { x: r.sx, y: ly }, { x: r.tx, y: ly }, end];
    } else {
      const ly1 = laneY(r.u.row + 1, segOf(r, r.u.row + 1).lane);
      const ly2 = laneY(r.v.row, segOf(r, r.v.row).lane);
      pts = [start, { x: r.sx, y: ly1 }, { x: r.via!, y: ly1 }, { x: r.via!, y: ly2 }, { x: r.tx, y: ly2 }, end];
    }
    pts = pts.filter((p, i) => i === 0 || p.x !== pts[i - 1].x || p.y !== pts[i - 1].y);
    scene.edges.push({ from: r.e.from, to: r.e.to, points: pts, arc: false, head: arrowHead(pts[pts.length - 2], end), style: r.e.style ?? 'solid', focus: !!r.v.node.focus });
  });

  // Zone names on the top border, then the arrow labels where they collide with nothing.
  for (const z of scene.zones) {
    scene.labels.push({ x: z.x + 10, y: z.y - 6, w: 0, h: 12, text: z.label.toUpperCase(), style: 'edge', color: 'muted', mask: true, upper: true });
  }
  const candidates: LabelCandidate[] = [];
  routes.forEach((r, i) => {
    if (r.e.label) candidates.push({ edge: base + i, text: r.e.label.toUpperCase() });
  });
  placeLabels(scene, candidates);
  return y;
}
