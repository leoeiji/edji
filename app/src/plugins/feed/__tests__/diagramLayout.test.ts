import { parseDiagram, type Diagram } from '../diagram';
import { layoutDiagram } from '../diagramLayout';
import { overlaps, segmentHits, SCENE_WIDTH, type Pt, type Rect, type Scene } from '../scene';

const ok = (v: Record<string, unknown>): Diagram => {
  const r = parseDiagram(v);
  if (!r.ok) throw new Error(r.reason);
  return r.value;
};
const n = (id: string, label = id.toUpperCase(), extra: Record<string, unknown> = {}) => ({ id, label, ...extra });

type Seg = { p: Pt; q: Pt; edge: number };
const segments = (s: Scene): Seg[] => s.edges.flatMap((e, edge) => e.points.slice(1).map((q, i) => ({ p: e.points[i], q, edge })));

/** Two pieces of different arrows lying on each other. */
function collinear(a: Seg, b: Seg): boolean {
  const vert = (s: Seg) => s.p.x === s.q.x;
  const horiz = (s: Seg) => s.p.y === s.q.y;
  const span = (u: number, v: number, w: number, z: number) => Math.min(Math.max(u, v), Math.max(w, z)) - Math.max(Math.min(u, v), Math.min(w, z));
  if (vert(a) && vert(b) && Math.abs(a.p.x - b.p.x) < 2) return span(a.p.y, a.q.y, b.p.y, b.q.y) > 1;
  if (horiz(a) && horiz(b) && Math.abs(a.p.y - b.p.y) < 2) return span(a.p.x, a.q.x, b.p.x, b.q.x) > 1;
  return false;
}

/** Every rule of a good diagram (ADR 0032), as a list of what breaks; empty when the scene is clean. */
function problems(s: Scene, d: Diagram): string[] {
  const out: string[] = [];
  const box = (id: string) => s.boxes.find((b) => b.id === id)!;
  const within = (r: Rect) => r.x >= 0 && r.x + r.w <= SCENE_WIDTH && r.y >= 0 && r.y + r.h <= s.height;
  s.boxes.forEach((a, i) => {
    if (!within(a)) out.push(`box ${a.id} outside`);
    s.boxes.slice(i + 1).forEach((b) => overlaps(a, b, 4) && out.push(`boxes ${a.id} and ${b.id} overlap`));
  });
  s.edges.forEach((e, i) => {
    if (!e.arc) {
      e.points.slice(1).forEach((q, k) => {
        const p = e.points[k];
        if (p.x !== q.x && p.y !== q.y) out.push(`edge ${i} has a diagonal`);
      });
    }
    for (const b of s.boxes) {
      for (let k = 1; k < e.points.length; k++) if (segmentHits(e.points[k - 1], e.points[k], b)) out.push(`edge ${e.from}→${e.to} goes through ${b.id}`);
    }
    const tip = e.points[e.points.length - 1];
    const t = box(e.to);
    const onBorder = tip.x >= t.x - 8 && tip.x <= t.x + t.w + 8 && tip.y >= t.y - 8 && tip.y <= t.y + t.h + 8;
    if (!onBorder) out.push(`edge ${e.from}→${e.to} ends away from its box`);
    if (e.points.some((p) => p.x < 0 || p.x > SCENE_WIDTH || p.y < 0 || p.y > s.height)) out.push(`edge ${i} outside`);
  });
  const segs = segments(s);
  segs.forEach((a, i) => segs.slice(i + 1).forEach((b) => a.edge !== b.edge && collinear(a, b) && out.push(`edges ${a.edge} and ${b.edge} overlap`)));
  s.labels.forEach((l, i) => {
    if (!within(l)) out.push(`label ${l.text} outside`);
    for (const b of s.boxes) if (overlaps(l, b, 1)) out.push(`label ${l.text} on box ${b.id}`);
    s.labels.slice(i + 1).forEach((m) => overlaps(l, m, 1) && out.push(`labels ${l.text} and ${m.text} overlap`));
    if (l.edge !== undefined) for (const sg of segs) if (sg.edge !== l.edge && segmentHits(sg.p, sg.q, l, -0.5)) out.push(`label ${l.text} crosses edge ${sg.edge}`);
  });
  for (const z of s.zones) {
    const mine = new Set(d.nodes.filter((x) => d.zones?.find((zz) => zz.label === z.label)?.id === x.zone).map((x) => x.id));
    for (const b of s.boxes) {
      const inZone = b.x >= z.x && b.x + b.w <= z.x + z.w && b.y >= z.y && b.y + b.h <= z.y + z.h;
      if (mine.has(b.id) && !inZone) out.push(`box ${b.id} outside its zone ${z.label}`);
      if (!mine.has(b.id) && overlaps(b, z)) out.push(`zone ${z.label} holds ${b.id}`);
    }
    s.zones.forEach((o) => o !== z && overlaps(o, z) && out.push(`zones ${z.label} and ${o.label} overlap`));
  }
  return out;
}

const clean = (v: Record<string, unknown>) => {
  const d = ok(v);
  const s = layoutDiagram(d);
  expect(problems(s, d)).toEqual([]);
  return s;
};

describe('layoutDiagram', () => {
  it('lines a flow up top to bottom, straight', () => {
    const s = clean({ layout: 'flow', nodes: [n('a'), n('b'), n('c')] });
    expect(s.edges.every((e) => e.points.length === 2 && e.points[0].x === e.points[1].x)).toBe(true);
    expect(s.boxes.map((b) => b.y)).toEqual([...s.boxes.map((b) => b.y)].sort((x, y) => x - y));
  });

  it('splits and joins branches with labels beside the lines', () => {
    const s = clean({
      layout: 'flow',
      nodes: [n('a', 'Selic sobe'), n('b', 'Crédito encarece', { detail: 'juros do cartão' }), n('c', 'Renda fixa paga mais', { focus: true }), n('d', 'Consumo cai')],
      edges: [
        { from: 'a', to: 'b', label: 'bancos' },
        { from: 'a', to: 'c', label: 'títulos' },
        { from: 'b', to: 'd' },
        { from: 'c', to: 'd', label: 'poupança' },
      ],
    });
    expect(s.labels.map((l) => l.text).sort()).toEqual(['BANCOS', 'POUPANÇA', 'TÍTULOS']);
  });

  it('takes a channel around boxes when an arrow skips rows', () => {
    clean({
      layout: 'flow',
      nodes: [n('a'), n('b'), n('c'), n('d'), n('e')],
      edges: [
        { from: 'a', to: 'b' },
        { from: 'b', to: 'c' },
        { from: 'c', to: 'd' },
        { from: 'a', to: 'd', label: 'atalho' },
        { from: 'b', to: 'e' },
        { from: 'e', to: 'd' },
      ],
    });
  });

  it('lays a tree out by level', () => {
    const s = clean({
      layout: 'tree',
      nodes: [n('r', 'Carteira'), n('a', 'Renda fixa', { parent: 'r' }), n('b', 'ETFs', { parent: 'r' }), n('c', 'Tesouro IPCA+', { parent: 'a' }), n('d', 'CDB', { parent: 'a' }), n('e', 'IVVB11', { parent: 'b' })],
    });
    const y = (id: string) => s.boxes.find((b) => b.id === id)!.y;
    expect(y('a')).toBe(y('b'));
    expect(y('c')).toBeGreaterThan(y('a'));
  });

  it('draws an architecture in zones, with replies going back up the side', () => {
    const s = clean({
      layout: 'architecture',
      zones: [
        { id: 'phone', label: 'Aparelho' },
        { id: 'cloud', label: 'Nuvem' },
      ],
      nodes: [
        n('app', 'App', { zone: 'phone', tag: 'RN' }),
        n('db', 'edji.db', { zone: 'phone', tag: 'DB', kind: 'store' }),
        n('agent', 'Agente', { zone: 'phone', tag: 'TS', focus: true }),
        n('or', 'OpenRouter', { zone: 'cloud', tag: 'API', kind: 'external' }),
        n('exa', 'Exa', { zone: 'cloud', tag: 'API', kind: 'external' }),
      ],
      edges: [
        { from: 'app', to: 'agent', label: 'turno' },
        { from: 'agent', to: 'db', label: 'grava' },
        { from: 'agent', to: 'or', label: 'prompt', style: 'net' },
        { from: 'agent', to: 'exa', label: 'busca', style: 'net' },
        { from: 'or', to: 'agent', label: 'stream', style: 'async' },
      ],
    });
    expect(s.zones.map((z) => z.label)).toEqual(['Aparelho', 'Nuvem']);
    expect(s.texts.some((t) => t.text === 'PELA REDE')).toBe(true);
  });

  it('routes a loop back without zones', () => {
    clean({
      layout: 'architecture',
      nodes: [n('a', 'Cliente'), n('b', 'API', { tag: 'HTTP' }), n('c', 'Fila', { tag: 'SQS' }), n('d', 'Worker')],
      edges: [
        { from: 'a', to: 'b' },
        { from: 'b', to: 'c', style: 'async' },
        { from: 'c', to: 'd' },
        { from: 'd', to: 'b', label: 'retry', style: 'bad' },
        { from: 'd', to: 'a', label: 'resposta' },
      ],
    });
  });

  it('puts the boxes of a cycle on a ring without overlaps', () => {
    for (let k = 3; k <= 6; k++) {
      const nodes = Array.from({ length: k }, (_, i) => n(`n${i}`, `Etapa número ${i + 1}`, { detail: 'algo acontece' }));
      const s = clean({ layout: 'cycle', nodes, edges: [{ from: 'n0', to: 'n1', label: 'dispara' }] });
      expect(s.edges).toHaveLength(k);
      expect(s.edges.every((e) => e.arc)).toBe(true);
    }
  });

  it('draws compare, steps, waterfall and quadrant', () => {
    clean({ layout: 'compare', nodes: [n('a', 'CDB', { column: 0 }), n('b', 'Liquidez diária', { column: 0 }), n('c', 'Tesouro', { column: 1 }), n('d', 'Marcação a mercado', { column: 1 })] });
    clean({ layout: 'steps', nodes: [n('a', 'Abrir conta'), n('b', 'Transferir', { focus: true }), n('c', 'Comprar o título')] });
    const w = clean({
      layout: 'waterfall',
      nodes: [n('a', 'Salário', { value: 10000 }), n('b', 'Aluguel', { value: -3500 }), n('c', 'Mercado', { value: -1800 }), n('d', 'Freela', { value: 1200 }), n('e', 'Sobra', { total: true, focus: true })],
    });
    expect(w.texts.find((t) => t.text === '5.900')).toBeDefined();
    expect(w.texts.find((t) => t.text === '−3.500')).toBeDefined();
    const q = clean({
      layout: 'quadrant',
      axes: { x: ['pouco esforço', 'muito esforço'], y: ['pouco impacto', 'muito impacto'] },
      nodes: [
        n('a', 'Reserva', { x: 0.2, y: 0.8, focus: true }),
        n('b', 'Previdência', { x: 0.8, y: 0.7 }),
        n('c', 'Cripto', { x: 0.7, y: 0.25 }),
        n('d', 'Poupança', { x: 0.15, y: 0.2 }),
        n('e', 'Tesouro', { x: 0.25, y: 0.75 }),
        n('f', 'Ações', { x: 0.78, y: 0.72 }),
      ],
    });
    expect(q.labels.filter((l) => l.style === 'point')).toHaveLength(6);
  });

  it('still draws a diagram saved before ADR 0032, with long texts and tones', () => {
    const d: Diagram = {
      kind: 'diagram',
      layout: 'flow',
      nodes: [
        { id: 'a', label: 'Um rótulo bem comprido que tinha até quarenta', tone: 'good', detail: 'e um detalhe ainda maior, de até cem caracteres, que agora só quebra em mais linhas' },
        { id: 'b', label: 'B', tone: 'bad' },
        { id: 'c', label: 'C', tone: 'accent' },
        { id: 'd', label: 'D', tone: 'good' },
      ],
      edges: [
        { from: 'a', to: 'b', label: 'um rótulo de seta longo' },
        { from: 'a', to: 'c' },
        { from: 'a', to: 'd' },
      ],
    };
    const s = layoutDiagram(d);
    expect(problems(s, d)).toEqual([]);
    expect(s.boxes.filter((b) => b.focus)).toHaveLength(2);
    expect(s.boxes.find((b) => b.id === 'b')!.danger).toBe(true);
  });

  it('adds the note and a legend only for the line styles used', () => {
    const s = clean({ layout: 'flow', note: 'O juro alto segura a inflação, mas trava o crédito.', nodes: [n('a'), n('b')], edges: [{ from: 'a', to: 'b', style: 'async' }] });
    expect(s.texts.filter((t) => t.style === 'note').length).toBeGreaterThan(0);
    expect(s.texts.filter((t) => t.style === 'edge').map((t) => t.text)).toEqual(['ASSÍNCRONO']);
  });
});

/** A small seeded generator, so a failure always comes back the same. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

describe('layoutDiagram on many random diagrams', () => {
  const words = ['Juros', 'Crédito caro', 'Inflação', 'Consumo', 'Banco Central', 'Dólar', 'Exportação', 'Bolsa', 'Renda fixa paga mais'];

  it('keeps every rule for random flows and architectures', () => {
    const rand = rng(Number(process.env.SEED ?? 42));
    let checked = 0;
    const failures: string[] = [];
    for (let t = 0; t < Number(process.env.FUZZ ?? 400); t++) {
      const k = 2 + Math.floor(rand() * 8);
      const arch = rand() < 0.5;
      const zoned = arch && rand() < 0.5;
      const nodes = Array.from({ length: k }, (_, i) => ({
        id: `n${i}`,
        label: words[Math.floor(rand() * words.length)],
        ...(rand() < 0.3 ? { detail: 'detalhe curto' } : {}),
        ...(arch && rand() < 0.5 ? { tag: 'API' } : {}),
        ...(zoned ? { zone: i < k / 2 ? 'z1' : 'z2' } : {}),
      }));
      const edges: { from: string; to: string; label?: string; style?: string }[] = [];
      for (let e = 0; e < k + 2 && edges.length < 12; e++) {
        const a = Math.floor(rand() * k);
        const b = Math.floor(rand() * k);
        if (a === b || (!arch && a > b) || edges.some((x) => x.from === `n${a}` && x.to === `n${b}`)) continue;
        edges.push({ from: `n${a}`, to: `n${b}`, ...(rand() < 0.4 ? { label: 'passa' } : {}), ...(arch && rand() < 0.3 ? { style: 'net' } : {}) });
      }
      const raw = { layout: arch ? 'architecture' : 'flow', nodes, edges, ...(zoned ? { zones: [{ id: 'z1', label: 'Aparelho' }, { id: 'z2', label: 'Nuvem' }] } : {}) };
      const r = parseDiagram(raw);
      if (!r.ok) continue;
      checked++;
      const s = layoutDiagram(r.value);
      const found = problems(s, r.value);
      if (found.length) failures.push(`diagram ${t}: ${found.join('; ')}\n${JSON.stringify(raw)}`);
    }
    expect(checked).toBeGreaterThan(100);
    expect(failures.length + ' / ' + checked + '\n' + failures.slice(0, 6).join('\n')).toBe('0 / ' + checked + '\n');
  });
});
