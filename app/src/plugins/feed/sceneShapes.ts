import type { Diagram } from './diagram';
import { placeLabels, type LabelCandidate } from './sceneLabels';
import {
  arrowHead,
  baseline,
  boxText,
  formatNumber,
  lineHeight,
  MARGIN,
  overlaps,
  placeBox,
  SCENE_WIDTH as W,
  textWidth,
  wrap,
  type Pt,
  type Rect,
  type Scene,
} from './scene';

/** The layouts without routed arrows (ADR 0032): cycle, compare, steps, waterfall and quadrant. Each returns where it ends. */

const inside = (p: Pt, r: Rect, pad: number) => p.x > r.x - pad && p.x < r.x + r.w + pad && p.y > r.y - pad && p.y < r.y + r.h + pad;

/** Boxes on an ellipse, clockwise from the top, joined by arcs that stop short of each box. */
export function cycle(d: Diagram, scene: Scene, top: number): number {
  const n = d.nodes.length;
  const w = n <= 4 ? 118 : 100;
  const hs = d.nodes.map((node) => boxText(node, w).h);
  const rx = (W - 2 * MARGIN - w) / 2 - 4;
  const angle = (i: number) => -Math.PI / 2 + (2 * Math.PI * i) / n;
  const rects = (ry: number) => d.nodes.map((_, i) => ({ x: W / 2 + rx * Math.cos(angle(i)) - w / 2, y: ry * Math.sin(angle(i)) - hs[i] / 2, w, h: hs[i] }));
  let ry = 70;
  while (ry < 400 && rects(ry).some((a, i, all) => all.some((b, j) => j > i && overlaps(a, b, 22)))) ry += 4;
  const placed = rects(ry);
  const minY = Math.min(...placed.map((r) => r.y));
  const dy = top - minY + 6;
  placed.forEach((r, i) => {
    r.y += dy;
    placeBox(scene, d.nodes[i], r);
  });
  const cy = dy;
  const base = scene.edges.length;
  const labels: LabelCandidate[] = [];
  d.edges.forEach((e, i) => {
    const [a, b] = [d.nodes.findIndex((x) => x.id === e.from), d.nodes.findIndex((x) => x.id === e.to)];
    const t0 = angle(a);
    const t1 = angle(b) <= t0 ? angle(b) + 2 * Math.PI : angle(b);
    const at = (t: number) => ({ x: W / 2 + rx * Math.cos(t), y: cy + ry * Math.sin(t) });
    const pts: Pt[] = [];
    for (let k = 0; k <= 120; k++) {
      const p = at(t0 + ((t1 - t0) * k) / 120);
      if (!inside(p, placed[a], 4) && !inside(p, placed[b], 4)) pts.push({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
    }
    if (pts.length < 2) return;
    const thin = pts.filter((_, k) => k % 3 === 0 || k === pts.length - 1);
    scene.edges.push({ from: e.from, to: e.to, points: thin, arc: true, head: arrowHead(thin[thin.length - 2], thin[thin.length - 1]), style: e.style ?? 'solid', focus: !!d.nodes[b].focus });
    if (e.label) labels.push({ edge: base + i, text: e.label.toUpperCase() });
  });
  placeLabels(scene, labels);
  return Math.max(...placed.map((r) => r.y + r.h));
}

/** Columns side by side, boxes stacked, a hairline between columns. */
export function compare(d: Diagram, scene: Scene, top: number): number {
  const cols = [...new Set(d.nodes.map((n) => n.column ?? 0))].sort((a, b) => a - b);
  const gap = 16;
  const w = (W - 2 * MARGIN - (cols.length - 1) * gap) / cols.length;
  let bottom = top;
  cols.forEach((c, i) => {
    const x = MARGIN + i * (w + gap);
    let y = top;
    for (const node of d.nodes.filter((n) => (n.column ?? 0) === c)) {
      const h = boxText(node, w).h;
      placeBox(scene, node, { x, y, w, h });
      y += h + 10;
    }
    bottom = Math.max(bottom, y - 10);
  });
  for (let i = 1; i < cols.length; i++) {
    const x = MARGIN + i * (w + gap) - gap / 2;
    scene.shapes.push({ kind: 'line', points: [{ x, y: top }, { x, y: bottom }], stroke: 'rule', dashed: true });
  }
  return bottom;
}

/** A numbered rail on the left and one box per step. */
export function steps(d: Diagram, scene: Scene, top: number): number {
  const railX = MARGIN + 12;
  const x = MARGIN + 34;
  const w = W - MARGIN - x;
  let y = top;
  const centers: number[] = [];
  d.nodes.forEach((node) => {
    const h = boxText(node, w).h;
    placeBox(scene, node, { x, y, w, h });
    centers.push(y + h / 2);
    y += h + 12;
  });
  scene.shapes.push({ kind: 'line', points: [{ x: railX, y: centers[0] }, { x: railX, y: centers[centers.length - 1] }], stroke: 'rule' });
  d.nodes.forEach((node, i) => {
    scene.shapes.push({ kind: 'dot', x: railX, y: centers[i], r: 10, fill: node.focus ? 'focus' : 'paper', stroke: node.focus ? 'focus' : 'ink' });
    scene.texts.push({ x: railX, y: centers[i] + 3.2, text: String(i + 1).padStart(2, '0'), style: 'value', color: node.focus ? 'paper' : 'ink', anchor: 'middle' });
  });
  return y - 12;
}

/** Horizontal bars: where the number starts, what adds and takes away, and the totals; the value at the right. */
export function waterfall(d: Diagram, scene: Scene, top: number): number {
  const labelW = 118;
  const x0 = MARGIN + labelW + 10;
  const x1 = W - MARGIN - 56;
  let sum = 0;
  const bars = d.nodes.map((n, i) => {
    if (n.total) return { n, from: 0, to: sum, kind: 'total' as const };
    const from = i === 0 ? 0 : sum;
    sum = i === 0 ? (n.value ?? 0) : sum + (n.value ?? 0);
    return { n, from, to: sum, kind: i === 0 ? ('total' as const) : (n.value ?? 0) >= 0 ? ('up' as const) : ('down' as const) };
  });
  const lo = Math.min(0, ...bars.map((b) => Math.min(b.from, b.to)));
  const hi = Math.max(0, ...bars.map((b) => Math.max(b.from, b.to)));
  const sx = (v: number) => x0 + ((v - lo) / (hi - lo || 1)) * (x1 - x0);
  let y = top;
  let prev: { x: number; y: number } | null = null;
  for (const b of bars) {
    const label = wrap(b.n.label, 'name', labelW);
    const detail = b.n.detail ? wrap(b.n.detail.toUpperCase(), 'detail', labelW) : [];
    const h = Math.max(28, label.length * lineHeight('name') + detail.length * lineHeight('detail') + 8);
    let ty = y + (h - label.length * lineHeight('name') - detail.length * lineHeight('detail')) / 2;
    for (const line of label) {
      scene.texts.push({ x: MARGIN, y: baseline(ty, 'name'), text: line, style: 'name', color: b.n.focus ? 'focus' : 'ink', anchor: 'start' });
      ty += lineHeight('name');
    }
    for (const line of detail) {
      scene.texts.push({ x: MARGIN, y: baseline(ty, 'detail'), text: line, style: 'detail', color: 'muted', anchor: 'start' });
      ty += lineHeight('detail');
    }
    const [a, c] = [sx(Math.min(b.from, b.to)), sx(Math.max(b.from, b.to))];
    const barY = y + h / 2 - 7;
    const fill = b.kind === 'total' ? 'ink' : b.kind === 'up' ? (b.n.focus ? 'focus' : 'muted') : 'danger';
    scene.shapes.push({ kind: 'rect', x: a, y: barY, w: Math.max(2, c - a), h: 14, rx: 2, fill });
    if (prev) scene.shapes.push({ kind: 'line', points: [{ x: prev.x, y: prev.y }, { x: prev.x, y: barY }], stroke: 'rule', dashed: true });
    prev = { x: sx(b.to), y: barY + 14 };
    const value = b.kind === 'total' ? formatNumber(b.to) : formatNumber(b.to - b.from, true);
    scene.texts.push({ x: W - MARGIN, y: barY + 10, text: value, style: 'value', color: b.kind === 'down' ? 'danger' : b.n.focus ? 'focus' : 'ink', anchor: 'end' });
    y += h + 6;
  }
  if (lo < 0) scene.shapes.push({ kind: 'line', points: [{ x: sx(0), y: top - 4 }, { x: sx(0), y: y - 2 }], stroke: 'rule' });
  return y - 6;
}

/** Two axes crossing in the middle, a point per item with its name where it collides with nothing. */
export function quadrant(d: Diagram, scene: Scene, top: number): number {
  const a = d.axes!;
  const plot = { x: MARGIN, y: top, w: W - 2 * MARGIN, h: 300 };
  const [cx, cy] = [plot.x + plot.w / 2, plot.y + plot.h / 2];
  const focused = d.nodes.find((n) => n.focus);
  if (focused) {
    const right = (focused.x ?? 0) >= 0.5;
    const up = (focused.y ?? 0) >= 0.5;
    scene.shapes.push({ kind: 'rect', x: right ? cx : plot.x, y: up ? plot.y : cy, w: plot.w / 2, h: plot.h / 2, rx: 0, fill: 'focusFill' });
  }
  scene.shapes.push({ kind: 'rect', ...plot, rx: 6, stroke: 'rule' });
  scene.shapes.push({ kind: 'line', points: [{ x: plot.x, y: cy }, { x: plot.x + plot.w, y: cy }], stroke: 'rule' });
  scene.shapes.push({ kind: 'line', points: [{ x: cx, y: plot.y }, { x: cx, y: plot.y + plot.h }], stroke: 'rule' });
  const axis = (text: string, x: number, y: number, anchor: 'start' | 'end') => {
    const w = textWidth(text.toUpperCase(), 'edge') + 6;
    scene.labels.push({ x: anchor === 'start' ? x : x - w, y, w, h: 11, text: text.toUpperCase(), style: 'edge', color: 'muted', mask: true, upper: true });
  };
  axis(`← ${a.x[0]}`, plot.x + 6, cy + 4, 'start');
  axis(`${a.x[1]} →`, plot.x + plot.w - 6, cy + 4, 'end');
  axis(`↑ ${a.y[1]}`, cx + 6, plot.y + 6, 'start');
  axis(`↓ ${a.y[0]}`, cx + 6, plot.y + plot.h - 17, 'start');
  const pts = d.nodes.map((n) => ({ n, x: plot.x + 14 + (n.x ?? 0) * (plot.w - 28), y: plot.y + plot.h - 14 - (n.y ?? 0) * (plot.h - 28) }));
  const dots = pts.map((p) => ({ x: p.x - 5, y: p.y - 5, w: 10, h: 10 }));
  for (const p of pts) scene.shapes.push({ kind: 'dot', x: p.x, y: p.y, r: p.n.focus ? 5 : 4, fill: p.n.focus ? 'focus' : 'ink' });
  for (const p of pts) {
    const w = textWidth(p.n.label, 'point') + 4;
    const h = 13;
    const options: Rect[] = [
      { x: p.x + 8, y: p.y - h / 2, w, h },
      { x: p.x - 8 - w, y: p.y - h / 2, w, h },
      { x: p.x - w / 2, y: p.y - 8 - h, w, h },
      { x: p.x - w / 2, y: p.y + 8, w, h },
    ];
    const cost = (r: Rect) =>
      (r.x < plot.x + 2 || r.x + r.w > plot.x + plot.w - 2 || r.y < plot.y + 2 || r.y + r.h > plot.y + plot.h - 2 ? 100 : 0) +
      scene.labels.filter((l) => overlaps(r, l, 2)).length * 100 +
      dots.filter((dt) => overlaps(r, dt, 1)).length * 100 +
      (r.y < cy && r.y + r.h > cy ? 1 : 0) +
      (r.x < cx && r.x + r.w > cx ? 1 : 0);
    const best = options.reduce((x, y) => (cost(y) < cost(x) ? y : x));
    scene.labels.push({ ...best, text: p.n.label, style: 'point', color: p.n.focus ? 'focus' : 'ink', mask: false, upper: false });
  }
  return plot.y + plot.h;
}
