import { overlaps, segmentHits, textWidth, type Pt, type Rect, type Scene, type SceneLabel } from './scene';

/** An arrow's label to place: [edge] is the arrow's index in `scene.edges`. */
export type LabelCandidate = { edge: number; text: string };

const H = 11;
const PAD = 3;

/** Spots beside each piece of the arrow, the last piece first (the arrival reads best), then on the line itself. */
function spots(points: Pt[], w: number, arc: boolean): { r: Rect; onLine: boolean }[] {
  const pieces = points.slice(1).map((q, i) => ({ p: points[i], q, len: Math.hypot(q.x - points[i].x, q.y - points[i].y) }));
  const order = arc ? [...pieces].sort((a, b) => Math.abs(pieces.indexOf(a) - pieces.length / 2) - Math.abs(pieces.indexOf(b) - pieces.length / 2)) : [...pieces].reverse();
  const out: { r: Rect; onLine: boolean }[] = [];
  for (const { p, q, len } of order) {
    if (len < H + 4 && !arc) continue;
    for (const t of arc ? [0.5] : [0.5, 0.3, 0.7, 0.15, 0.85]) {
      const m = { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
      if (p.x === q.x) {
        out.push({ r: { x: m.x + 5, y: m.y - H / 2, w, h: H }, onLine: false });
        out.push({ r: { x: m.x - 5 - w, y: m.y - H / 2, w, h: H }, onLine: false });
      } else if (p.y === q.y) {
        if (len < w + 8) continue;
        out.push({ r: { x: m.x - w / 2, y: m.y - H - 4, w, h: H }, onLine: false });
        out.push({ r: { x: m.x - w / 2, y: m.y + 4, w, h: H }, onLine: false });
      } else {
        // A piece of an arc: step out to either side of it.
        const [nx, ny] = [-(q.y - p.y) / len, (q.x - p.x) / len];
        for (const s of [1, -1]) {
          const c = { x: m.x + nx * s * (8 + w / 2), y: m.y + ny * s * (8 + H / 2) };
          out.push({ r: { x: c.x - w / 2, y: c.y - H / 2, w, h: H }, onLine: false });
        }
      }
    }
  }
  // On the line itself, over a mask: anywhere along the longest pieces.
  for (const { p, q, len } of [...order].sort((a, b) => b.len - a.len).slice(0, 3)) {
    if (len < H + 4) continue;
    for (const t of [0.5, 0.3, 0.7]) {
      const m = { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
      out.push({ r: { x: m.x - w / 2, y: m.y - H / 2, w, h: H }, onLine: true });
    }
  }
  return out;
}

function edgeHits(scene: Scene, r: Rect, skip: number): number {
  let n = 0;
  scene.edges.forEach((e, i) => {
    if (i === skip) return;
    for (let k = 1; k < e.points.length; k++) if (segmentHits(e.points[k - 1], e.points[k], r, -1)) n++;
  });
  return n;
}

/** How bad a spot is: a box, another label or the edge of the diagram rule it out; crossing a line costs a little. */
export function labelCost(scene: Scene, r: Rect, edge: number, onLine: boolean): number {
  let cost = 0;
  if (r.x < 2 || r.x + r.w > scene.width - 2 || r.y < 2) cost += 1000;
  for (const b of scene.boxes) if (overlaps(r, b, 2)) cost += 1000;
  for (const l of scene.labels) if (overlaps(r, l, 2)) cost += 1000;
  cost += edgeHits(scene, r, edge) * 10;
  if (!onLine) {
    const own = scene.edges[edge];
    for (let k = 1; k < own.points.length; k++) if (segmentHits(own.points[k - 1], own.points[k], r, -1)) cost += 10;
  }
  return cost + (onLine ? 1 : 0);
}

/** Places each arrow label at its cheapest spot, on a mask of paper. */
export function placeLabels(scene: Scene, candidates: LabelCandidate[]): void {
  for (const l of scene.labels) if (!l.w) l.w = textWidth(l.text, l.style) + PAD * 2;
  for (const c of candidates) {
    const e = scene.edges[c.edge];
    const w = textWidth(c.text, 'edge') + PAD * 2;
    let best: { r: Rect; cost: number } | null = null;
    for (const s of spots(e.points, w, e.arc)) {
      const cost = labelCost(scene, s.r, c.edge, s.onLine);
      if (!best || cost < best.cost) best = { r: s.r, cost };
      if (cost <= 1) break;
    }
    if (!best) continue;
    const color = e.style === 'bad' ? 'danger' : e.style === 'net' ? 'net' : e.focus ? 'focus' : 'muted';
    const label: SceneLabel = { ...best.r, text: c.text, style: 'edge', color, mask: true, upper: true, edge: c.edge };
    scene.labels.push(label);
  }
}
