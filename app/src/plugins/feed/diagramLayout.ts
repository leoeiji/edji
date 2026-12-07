import { DIAGRAM_LIMITS, type Diagram } from './diagram';
import { baseline, emptyScene, lineHeight, MARGIN, SCENE_WIDTH as W, textWidth, wrap, type LineStyle, type Scene } from './scene';
import { layered } from './sceneLayered';
import { compare, cycle, quadrant, steps, waterfall } from './sceneShapes';

/**
 * Lays a diagram out (ADR 0032): the model sends only structure, and this
 * places every box, arrow, label, note and legend, pure, for `DiagramSvg` to
 * draw. Saved posts from before 0032 come through here too, so a `tone` still
 * means focus and longer texts just wrap.
 */

const LEGEND: Record<Exclude<LineStyle, 'solid'>, string> = { async: 'assíncrono', net: 'pela rede', bad: 'falha' };

/** Old diagrams marked boxes with `tone`; good and accent became focus, at most two. */
function normalize(d: Diagram): Diagram {
  let focus = 0;
  const nodes = d.nodes.map((n) => {
    const on = (n.focus || n.tone === 'good' || n.tone === 'accent') && focus < DIAGRAM_LIMITS.focus;
    if (on) focus++;
    return { ...n, focus: on };
  });
  return { ...d, nodes };
}

export function layoutDiagram(input: Diagram): Scene {
  const d = normalize(input);
  const scene = emptyScene();
  const top = MARGIN;
  let bottom: number;
  switch (d.layout) {
    case 'cycle':
      bottom = cycle(d, scene, top);
      break;
    case 'compare':
      bottom = compare(d, scene, top);
      break;
    case 'steps':
      bottom = steps(d, scene, top);
      break;
    case 'waterfall':
      bottom = waterfall(d, scene, top);
      break;
    case 'quadrant':
      bottom = d.axes ? quadrant(d, scene, top) : compare({ ...d, nodes: d.nodes.map((n) => ({ ...n, column: 0 })) }, scene, top);
      break;
    default:
      bottom = layered(d, scene, top);
  }
  bottom = Math.max(bottom, ...scene.labels.map((l) => l.y + l.h));

  if (d.note) {
    let y = bottom + 14;
    for (const line of wrap(d.note, 'note', W - 2 * MARGIN)) {
      scene.texts.push({ x: MARGIN, y: baseline(y, 'note'), text: line, style: 'note', color: 'ink', anchor: 'start' });
      y += lineHeight('note');
    }
    bottom = y;
  }

  const styles = (Object.keys(LEGEND) as (keyof typeof LEGEND)[]).filter((s) => scene.edges.some((e) => e.style === s));
  if (styles.length) {
    const y = bottom + 14;
    scene.shapes.push({ kind: 'line', points: [{ x: MARGIN, y }, { x: W - MARGIN, y }], stroke: 'rule' });
    let x = MARGIN;
    for (const s of styles) {
      const ly = y + 14;
      const stroke = s === 'net' ? 'net' : s === 'bad' ? 'danger' : 'muted';
      scene.shapes.push({ kind: 'line', points: [{ x, y: ly }, { x: x + 18, y: ly }], stroke, dashed: s === 'async' });
      const text = LEGEND[s].toUpperCase();
      scene.texts.push({ x: x + 24, y: ly + 2.6, text, style: 'edge', color: 'muted', anchor: 'start', upper: true });
      x += 24 + textWidth(text, 'edge') + 16;
    }
    bottom = y + 22;
  }
  scene.height = Math.ceil(bottom + MARGIN);
  return scene;
}
