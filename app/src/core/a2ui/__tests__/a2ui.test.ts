import { actionText, surfaceText } from '../text';
import { uiTools } from '../tools';
import { EDJI_CATALOG_ID, type Component, type ComponentSpec } from '../types';
import { buildSurface, fromEnvelope, toEnvelope, validateSurface } from '../validate';

const LABEL: Component[] = [
  { id: 'root', component: 'Column', children: ['title', 'card', 'save'] },
  { id: 'title', component: 'Text', text: 'Beef Whey Cacau', variant: 'title' },
  { id: 'card', component: 'Card', child: 'rows' },
  { id: 'rows', component: 'Column', children: ['kcal', 'protein'] },
  { id: 'kcal', component: 'KeyValue', label: 'Energia', value: '118 kcal' },
  { id: 'protein', component: 'KeyValue', label: 'Proteína', value: '24 g' },
  { id: 'save', component: 'Button', child: 'save_label', variant: 'primary', action: { event: { name: 'guardar', context: { draft: 7 } } } },
  { id: 'save_label', component: 'Text', text: 'Guardar' },
];

const reason = (components: unknown[]) => {
  const v = validateSurface({ components });
  return v.ok ? null : v.reason;
};

describe('validateSurface', () => {
  it('accepts a screen of the Edji catalog and drops props it does not know', () => {
    const v = validateSurface({ surfaceId: 'rotulo', components: [...LABEL.slice(0, 1).map((c) => ({ ...c, theme: 'dark' })), ...LABEL.slice(1)] });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.surface.catalogId).toBe(EDJI_CATALOG_ID);
    expect(v.surface.components[0]).toEqual({ id: 'root', component: 'Column', children: ['title', 'card', 'save'] });
  });

  it('refuses the whole screen for components outside the catalog, broken trees and too much', () => {
    expect(reason([{ id: 'root', component: 'Image', url: 'https://rastreio.example/p.gif' }])).toMatch(/não existe no catálogo/);
    expect(reason([{ id: 'x', component: 'Text', text: 'oi' }])).toMatch(/root/);
    expect(reason([{ id: 'root', component: 'Column', children: ['nada'] }])).toMatch(/não existe/);
    expect(reason([{ id: 'root', component: 'Column', children: [] }, { id: 'solto', component: 'Divider' }])).toMatch(/não está ligado/);
    expect(reason([{ id: 'root', component: 'Card', child: 'a' }, { id: 'a', component: 'Card', child: 'root' }])).toMatch(/root não pode ser filho/);
    expect(reason([{ id: 'root', component: 'Column', children: ['a', 'a'] }, { id: 'a', component: 'Divider' }])).toMatch(/mais de um pai/);
    expect(reason([{ id: 'root', component: 'Text', text: 'x'.repeat(601) }])).toMatch(/600/);
    const twoPrimary = [
      { id: 'root', component: 'Row', children: ['a', 'b'] },
      { id: 'a', component: 'Button', child: 'la', variant: 'primary', action: { event: { name: 'sim' } } },
      { id: 'b', component: 'Button', child: 'lb', variant: 'primary', action: { event: { name: 'nao' } } },
      { id: 'la', component: 'Text', text: 'Sim' },
      { id: 'lb', component: 'Text', text: 'Não' },
    ];
    expect(reason(twoPrimary)).toMatch(/um botão primary/);
    expect(reason([{ id: 'root', component: 'Button', child: 'l', action: { event: { name: 'x', context: { deep: { a: 1 } } } } }, { id: 'l', component: 'Text', text: 'X' }])).toMatch(
      /context só aceita/,
    );
  });

  it('round-trips through the stored v1.0 envelope, and an old or broken one is not drawn', () => {
    const surface = buildSurface('rotulo', LABEL);
    expect(JSON.parse(toEnvelope(surface))).toMatchObject({ version: '1.0', createSurface: { surfaceId: 'rotulo' } });
    expect(fromEnvelope(toEnvelope(surface))).toEqual(surface);
    expect(fromEnvelope(JSON.stringify({ version: '0.8', createSurface: surface }))).toBeNull();
    expect(fromEnvelope('{')).toBeNull();
  });

  it('makes a plugin bug loud', () => {
    expect(() => buildSurface('x', [{ id: 'root', component: 'Card', child: 'nada' }])).toThrow(/não existe/);
  });
});

describe('plugin components', () => {
  const BARS: ComponentSpec<{ value: number }> = {
    type: 'nutrition.Bars',
    validate: (raw) => (typeof raw.value === 'number' ? { value: raw.value } : 'value deve ser um número.'),
    text: (p) => `Barras: ${p.value}`,
  };
  const screen: Component[] = [
    { id: 'root', component: 'Column', children: ['bars'] },
    { id: 'bars', component: 'nutrition.Bars', props: { value: 3, extra: 'fora' } },
  ];

  it('takes only the components of the plugin that builds the screen, checked by its spec', () => {
    const s = buildSurface('dia', screen, [BARS]);
    expect(s.components[1]).toEqual({ id: 'bars', component: 'nutrition.Bars', props: { value: 3 } });
    expect(() => buildSurface('dia', screen)).toThrow(/não existe no catálogo/);
    expect(() => buildSurface('dia', [screen[0], { id: 'bars', component: 'nutrition.Bars', props: {} }], [BARS])).toThrow(/bars: value deve ser/);
  });

  it('keeps the props flat on the wire and reads a stored screen back as it was', () => {
    const s = buildSurface('dia', screen, [BARS]);
    expect(JSON.parse(toEnvelope(s)).createSurface.components[1]).toEqual({ id: 'bars', component: 'nutrition.Bars', value: 3 });
    expect(fromEnvelope(toEnvelope(s))).toEqual(s);
  });

  it('reads through the spec, or by name when the plugin is gone', () => {
    const s = buildSurface('dia', screen, [BARS]);
    expect(surfaceText(s, [BARS])).toBe('Barras: 3');
    expect(surfaceText(s)).toBe('[nutrition.Bars]');
  });

  it('never lets the model use them', async () => {
    const [show] = uiTools();
    const r = await show.run({ components: [{ id: 'root', component: 'nutrition.Bars', value: 3 }] }, {} as never);
    expect(r).toEqual({ ok: false, reply: expect.stringMatching(/nutrition\.Bars é de um plugin/) });
  });
});

describe('text for the model and the voice', () => {
  it('reads a screen top to bottom', () => {
    expect(surfaceText(buildSurface('rotulo', LABEL))).toBe('Beef Whey Cacau\nEnergia: 118 kcal\nProteína: 24 g\n[botão Guardar]');
  });

  it('frames a tap as something the person did on a screen, with the label they saw', () => {
    expect(actionText({ type: 'action', surfaceId: 'rotulo', name: 'guardar', label: 'Guardar', context: { draft: 7 } })).toBe(
      '[A pessoa tocou no botão "Guardar" da tela rotulo (evento guardar, contexto {"draft":7}).]',
    );
  });
});

describe('ui.show', () => {
  const [show] = uiTools();
  const ctx = {} as never;

  it('returns the screen apart from the short reply the model reads', async () => {
    const r = await show.run({ surfaceId: 'rotulo', components: LABEL }, ctx);
    expect(r.ok).toBe(true);
    expect(r.reply).toBe('Tela rotulo mostrada. Botões: Guardar (guardar). Um toque chega como o próximo turno da pessoa.');
    expect(r.surface?.components).toHaveLength(LABEL.length);
  });

  it('tells the model what to fix instead of drawing half a screen', async () => {
    const r = await show.run({ components: [{ id: 'root', component: 'Video' }] }, ctx);
    expect(r).toEqual({ ok: false, reply: expect.stringMatching(/^Tela recusada: root: component Video/) });
  });
});
