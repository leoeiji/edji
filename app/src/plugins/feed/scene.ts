import { diagramTextProps, diagramType, type DiagramColors, type DiagramTextStyle } from '@/theme';
import type { DiagramEdgeStyle, DiagramNode, DiagramNodeKind } from './types';

/**
 * What a diagram is drawn from (ADR 0032): every box, line and word already
 * placed, in the diagram's own units. `diagramLayout.ts` builds it, pure and
 * tested; `DiagramSvg` only draws it.
 */

/** The diagram's width; the screen scales it to fit. */
export const SCENE_WIDTH = 372;
export const MARGIN = 12;

export type Pt = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };
export type ColorName = keyof DiagramColors;
export type LineStyle = 'solid' | DiagramEdgeStyle;

export type SceneBox = Rect & { id: string; kind: DiagramNodeKind; focus: boolean; danger: boolean };

/** An arrow: an orthogonal polyline with rounded elbows, or a sampled arc in a cycle. */
export type SceneEdge = { from: string; to: string; points: Pt[]; arc: boolean; head: Pt[]; style: LineStyle; focus: boolean };

/** Words that must not collide with anything: arrow labels and zone names sit on a mask of paper; point labels don't. */
export type SceneLabel = Rect & { text: string; style: DiagramTextStyle; color: ColorName; mask: boolean; upper: boolean; edge?: number };

export type SceneZone = Rect & { label: string };

/** Text inside boxes, axes, values, the note and the legend. [y] is the baseline. */
export type SceneText = { x: number; y: number; text: string; style: DiagramTextStyle; color: ColorName; anchor: 'start' | 'middle' | 'end'; upper?: boolean };

export type SceneShape =
  | ({ kind: 'rect'; rx: number; fill?: ColorName; stroke?: ColorName; dashed?: boolean } & Rect)
  | { kind: 'line'; points: Pt[]; stroke: ColorName; dashed?: boolean; width?: number }
  | { kind: 'dot'; x: number; y: number; r: number; fill: ColorName; stroke?: ColorName };

export type Scene = {
  width: number;
  height: number;
  zones: SceneZone[];
  /** Drawn first: tints, bars, axes, rails. */
  shapes: SceneShape[];
  edges: SceneEdge[];
  boxes: SceneBox[];
  labels: SceneLabel[];
  texts: SceneText[];
};

export const emptyScene = (): Scene => ({ width: SCENE_WIDTH, height: 0, zones: [], shapes: [], edges: [], boxes: [], labels: [], texts: [] });

/** Average advance per character, in em: a little generous, so text never spills out of a box. */
const ADVANCE: Record<DiagramTextStyle, number> = { name: 0.58, point: 0.58, detail: 0.62, edge: 0.62, tag: 0.62, value: 0.62, note: 0.46 };

export function textWidth(text: string, style: DiagramTextStyle): number {
  const t = diagramTextProps(style);
  return text.length * (t.fontSize * ADVANCE[style] + t.letterSpacing);
}

/** Lines of at most [max] wide, broken between words; a word longer than a line is cut. */
export function wrap(text: string, style: DiagramTextStyle, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, style) <= max) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    let rest = word;
    while (textWidth(rest, style) > max) {
      const fit = Math.max(1, Math.floor(max / textWidth('m', style)));
      lines.push(rest.slice(0, fit));
      rest = rest.slice(fit);
    }
    line = rest;
  }
  if (line) lines.push(line);
  return lines;
}

/** The baseline of a line whose box starts at [top]. */
export const baseline = (top: number, style: DiagramTextStyle) => top + diagramType[style].lineHeight / 2 + diagramType[style].fontSize * 0.35;
export const lineHeight = (style: DiagramTextStyle) => diagramType[style].lineHeight;

const PAD_X = 10;
const PAD_Y = 9;
export const MIN_BOX_H = 44;

/** The words of a box laid out for a width: tag, name lines and detail lines, and the height they need. */
export function boxText(node: DiagramNode, w: number): { tag?: string; label: string[]; detail: string[]; h: number } {
  const inner = w - PAD_X * 2;
  const label = wrap(node.label, 'name', inner);
  const detail = node.detail ? wrap(node.detail.toUpperCase(), 'detail', inner) : [];
  const tagH = node.tag ? 12 + 6 : 0;
  const h = PAD_Y * 2 + tagH + label.length * lineHeight('name') + (detail.length ? 3 + detail.length * lineHeight('detail') : 0);
  return { ...(node.tag ? { tag: node.tag.toUpperCase() } : {}), label, detail, h: Math.max(MIN_BOX_H, Math.ceil(h)) };
}

/** Puts a box and its words in the scene; the words are centered, or left-aligned under a tag. */
export function placeBox(scene: Scene, node: DiagramNode, r: Rect): void {
  const { tag, label, detail } = boxText(node, r.w);
  const kind = node.kind ?? 'step';
  const hero = kind === 'hero';
  scene.boxes.push({ ...r, id: node.id, kind, focus: !!node.focus, danger: node.tone === 'bad' });
  const content = (tag ? 18 : 0) + label.length * lineHeight('name') + (detail.length ? 3 + detail.length * lineHeight('detail') : 0);
  let y = r.y + (r.h - content) / 2;
  const left = !!tag;
  const x = left ? r.x + PAD_X : r.x + r.w / 2;
  const anchor = left ? 'start' : 'middle';
  if (tag) {
    scene.shapes.push({ kind: 'rect', x: r.x + 8, y, w: textWidth(tag, 'tag') + 8, h: 12, rx: 2, stroke: hero ? 'onHero' : node.focus ? 'focus' : 'muted' });
    scene.texts.push({ x: r.x + 12, y: baseline(y + 1.5, 'tag'), text: tag, style: 'tag', color: hero ? 'onHero' : node.focus ? 'focus' : 'muted', anchor: 'start' });
    y += 18;
  }
  const nameColor: ColorName = hero ? 'onHero' : node.tone === 'bad' ? 'danger' : node.focus ? 'focus' : kind === 'optional' ? 'muted' : 'ink';
  for (const line of label) {
    scene.texts.push({ x, y: baseline(y, 'name'), text: line, style: 'name', color: nameColor, anchor });
    y += lineHeight('name');
  }
  if (detail.length) y += 3;
  for (const line of detail) {
    scene.texts.push({ x, y: baseline(y, 'detail'), text: line, style: 'detail', color: hero ? 'onHero' : 'muted', anchor });
    y += lineHeight('detail');
  }
}

export const overlaps = (a: Rect, b: Rect, gap = 0) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/** Whether the segment p→q passes through the inside of [r] (touching the border doesn't count). */
export function segmentHits(p: Pt, q: Pt, r: Rect, inset = 0.5): boolean {
  const [x0, x1, y0, y1] = [r.x + inset, r.x + r.w - inset, r.y + inset, r.y + r.h - inset];
  if (p.x === q.x) return p.x > x0 && p.x < x1 && Math.max(p.y, q.y) > y0 && Math.min(p.y, q.y) < y1;
  if (p.y === q.y) return p.y > y0 && p.y < y1 && Math.max(p.x, q.x) > x0 && Math.min(p.x, q.x) < x1;
  // A short straight piece of an arc: sample it.
  for (let i = 0; i <= 8; i++) {
    const x = p.x + ((q.x - p.x) * i) / 8;
    const y = p.y + ((q.y - p.y) * i) / 8;
    if (x > x0 && x < x1 && y > y0 && y < y1) return true;
  }
  return false;
}

/** The arrowhead at the end of a line arriving from [from] at [tip]. */
export function arrowHead(from: Pt, tip: Pt): Pt[] {
  const len = Math.hypot(tip.x - from.x, tip.y - from.y) || 1;
  const [dx, dy] = [(tip.x - from.x) / len, (tip.y - from.y) / len];
  const [l, hw] = [6, 3.2];
  return [tip, { x: tip.x - dx * l - dy * hw, y: tip.y - dy * l + dx * hw }, { x: tip.x - dx * l + dy * hw, y: tip.y - dy * l - dx * hw }];
}

/** The SVG path of a polyline with rounded elbows ([r] at most half of each piece). */
export function roundedPath(points: Pt[], r = 8): string {
  const f = (n: number) => Math.round(n * 10) / 10;
  if (points.length < 2) return '';
  let d = `M${f(points[0].x)} ${f(points[0].y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    const k = Math.min(r, Math.hypot(b.x - a.x, b.y - a.y) / 2, Math.hypot(c.x - b.x, c.y - b.y) / 2);
    const inLen = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const outLen = Math.hypot(c.x - b.x, c.y - b.y) || 1;
    const p = { x: b.x - ((b.x - a.x) / inLen) * k, y: b.y - ((b.y - a.y) / inLen) * k };
    const q = { x: b.x + ((c.x - b.x) / outLen) * k, y: b.y + ((c.y - b.y) / outLen) * k };
    d += ` L${f(p.x)} ${f(p.y)} Q${f(b.x)} ${f(b.y)} ${f(q.x)} ${f(q.y)}`;
  }
  const last = points[points.length - 1];
  return `${d} L${f(last.x)} ${f(last.y)}`;
}

/** A number in pt-BR without Intl (Hermes): thousands with a dot, decimals with a comma. */
export function formatNumber(n: number, signed = false): string {
  const abs = Math.abs(n);
  const [int, dec] = (Math.round(abs * 100) / 100).toString().split('.');
  const body = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (dec ? `,${dec}` : '');
  return `${n < 0 ? '−' : signed && n > 0 ? '+' : ''}${body}`;
}
