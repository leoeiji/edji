import {
  A2UI_VERSION,
  COMPONENT_TYPES,
  EDJI_CATALOG_ID,
  SURFACE_LIMITS as L,
  PLUGIN_COMPONENT,
  type ActionContext,
  type Component,
  type ComponentSpec,
  type CoreComponentType,
  type Surface,
} from './types';

export type Validation = { ok: true; surface: Surface } | { ok: false; reason: string };

/**
 * Which plugin components a screen may hold: none (the model's `ui.show`),
 * the specs of the plugin building it, or `stored` for a screen read back
 * from the database, already checked when built: kept as they are, and
 * checked again by the plugin's spec when drawn.
 */
export type PluginComponents = readonly ComponentSpec[] | 'stored';

const ID = /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/;
const EVENT = /^[a-z_][a-z0-9_]{0,39}$/;

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/**
 * Checks a screen against the Edji catalog and returns a clean copy, or the
 * first problem in Portuguese for the model to fix. Nothing half-valid is
 * drawn: unknown props are dropped, unknown components, broken references,
 * cycles, orphans and oversized text refuse the whole screen.
 */
export function validateSurface(input: unknown, fallbackId = 'tela', plugins?: PluginComponents): Validation {
  if (!isObject(input)) return fail('A tela precisa ser um objeto com components.');
  const catalogId = input.catalogId ?? EDJI_CATALOG_ID;
  if (catalogId !== EDJI_CATALOG_ID) return fail(`Só o catálogo ${EDJI_CATALOG_ID} é aceito.`);
  const surfaceId = input.surfaceId ?? fallbackId;
  if (typeof surfaceId !== 'string' || !ID.test(surfaceId)) return fail('surfaceId inválido: use letras, números, _ ou -.');
  const list = input.components;
  if (!Array.isArray(list) || list.length === 0) return fail('Faltam os components.');
  if (list.length > L.components) return fail(`No máximo ${L.components} components.`);

  const components: Component[] = [];
  const byId = new Map<string, Component>();
  for (const raw of list) {
    const c = component(raw, plugins);
    if (typeof c === 'string') return fail(c);
    if (byId.has(c.id)) return fail(`Id repetido: ${c.id}.`);
    byId.set(c.id, c);
    components.push(c);
  }
  if (!byId.has('root')) return fail('Um component precisa ter id "root".');

  // Every reference resolves, each component has at most one parent, and everything hangs from root.
  const parent = new Map<string, string>();
  for (const c of components) {
    for (const child of childrenOf(c)) {
      const target = byId.get(child);
      if (!target) return fail(`${c.id} aponta para ${child}, que não existe.`);
      if (child === 'root') return fail('root não pode ser filho de outro component.');
      if (parent.has(child)) return fail(`${child} tem mais de um pai.`);
      if (c.component === 'Button' && target.component !== 'Text') return fail(`O child do botão ${c.id} precisa ser um Text.`);
      parent.set(child, c.id);
    }
  }
  const depth = depthFrom('root', byId, 1, new Set());
  if (depth === null) return fail('Há um ciclo entre os components.');
  if (depth > L.depth) return fail(`No máximo ${L.depth} níveis.`);
  const orphan = components.find((c) => c.id !== 'root' && !parent.has(c.id));
  if (orphan) return fail(`${orphan.id} não está ligado ao root.`);

  const buttons = components.filter((c) => c.component === 'Button');
  if (buttons.length > L.buttons) return fail(`No máximo ${L.buttons} botões.`);
  if (buttons.filter((b) => b.variant === 'primary').length > 1) return fail('No máximo um botão primary por tela.');
  return { ok: true, surface: { surfaceId, catalogId: EDJI_CATALOG_ID, components } };
}

function fail(reason: string): Validation {
  return { ok: false, reason: `Tela recusada: ${reason}` };
}

function childrenOf(c: Component): string[] {
  if (c.component === 'Row' || c.component === 'Column' || c.component === 'List') return c.children;
  if (c.component === 'Card' || c.component === 'Button') return [c.child];
  return []; // Leaves, plugin components included.
}

function depthFrom(id: string, byId: Map<string, Component>, level: number, seen: Set<string>): number | null {
  if (seen.has(id)) return null;
  seen.add(id);
  let max = level;
  for (const child of childrenOf(byId.get(id)!)) {
    const d = depthFrom(child, byId, level + 1, seen);
    if (d === null) return null;
    max = Math.max(max, d);
  }
  return max;
}

const str = (v: unknown, max: number, what: string): string => {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`falta ${what}`);
  if (v.length > max) throw new Error(`${what} passa de ${max} caracteres`);
  return v;
};
const pick = <T extends string>(v: unknown, allowed: readonly T[], what: string): T | undefined => {
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'string' && (allowed as readonly string[]).includes(v)) return v as T;
  throw new Error(`${what} deve ser ${allowed.join(', ')}`);
};
const ids = (v: unknown): string[] => {
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw new Error('children deve ser uma lista de ids');
  return v as string[];
};

/** One component, cleaned; a string is the reason it was refused. */
function component(raw: unknown, plugins?: PluginComponents): Component | string {
  if (!isObject(raw)) return 'Cada component precisa ser um objeto.';
  const id = raw.id;
  if (typeof id !== 'string' || !ID.test(id)) return `Id inválido: ${String(id)}.`;
  if (typeof raw.component === 'string' && PLUGIN_COMPONENT.test(raw.component)) return pluginNode(id, raw, plugins);
  const type = raw.component as CoreComponentType;
  if (!COMPONENT_TYPES.includes(type)) return `${id}: component ${String(raw.component)} não existe no catálogo (${COMPONENT_TYPES.join(', ')}).`;
  try {
    switch (type) {
      case 'Text': {
        const variant = pick(raw.variant, ['title', 'body', 'caption'] as const, 'variant');
        return { id, component: type, text: str(raw.text, L.text, 'text'), ...(variant ? { variant } : {}) };
      }
      case 'Row':
      case 'Column': {
        const align = pick(raw.align, ['start', 'center', 'end', 'stretch'] as const, 'align');
        return { id, component: type, children: ids(raw.children), ...(align ? { align } : {}) };
      }
      case 'List':
        return { id, component: type, children: ids(raw.children) };
      case 'Card':
        return { id, component: type, child: str(raw.child, 40, 'child') };
      case 'Divider':
        return { id, component: type };
      case 'KeyValue':
        return {
          id,
          component: type,
          label: str(raw.label, L.label, 'label'),
          value: str(raw.value, L.value, 'value'),
          ...(raw.emphasis === true ? { emphasis: true } : {}),
        };
      case 'Button': {
        const variant = pick(raw.variant, ['default', 'primary', 'borderless'] as const, 'variant');
        return { id, component: type, child: str(raw.child, 40, 'child'), action: action(raw.action), ...(variant ? { variant } : {}) };
      }
    }
  } catch (e) {
    return `${id}: ${(e as Error).message}.`;
  }
}

/** A plugin's component: only where its plugin built the screen, or read back from the database. */
function pluginNode(id: string, raw: Raw, plugins?: PluginComponents): Component | string {
  const { id: _id, component: type, ...rest } = raw;
  const name = type as `${string}.${string}`;
  if (!plugins) return `${id}: ${name} é de um plugin; aqui só ${COMPONENT_TYPES.join(', ')}.`;
  let props: Record<string, unknown> = rest;
  if (plugins !== 'stored') {
    const spec = plugins.find((p) => p.type === name);
    if (!spec) return `${id}: component ${name} não existe no catálogo.`;
    const clean = spec.validate(rest);
    if (typeof clean === 'string') return `${id}: ${clean}`;
    props = clean as Record<string, unknown>;
  }
  if (JSON.stringify(props).length > L.pluginProps) return `${id}: os props passam de ${L.pluginProps} caracteres.`;
  return { id, component: name, props };
}

/** The A2UI wire form of a component: a plugin's props sit flat next to `id` and `component`. */
function wire(c: Component): Record<string, unknown> {
  if (!('props' in c)) return c;
  return { ...c.props, id: c.id, component: c.component };
}

function action(v: unknown): { event: { name: string; context?: ActionContext } } {
  if (!isObject(v) || !isObject(v.event)) throw new Error('o botão precisa de action.event');
  const { name, context } = v.event;
  if (typeof name !== 'string' || !EVENT.test(name)) throw new Error('action.event.name deve ser snake_case');
  if (context === undefined || context === null) return { event: { name } };
  if (!isObject(context)) throw new Error('action.event.context deve ser um objeto');
  const clean: ActionContext = {};
  for (const [k, x] of Object.entries(context)) {
    if (typeof x !== 'string' && typeof x !== 'number' && typeof x !== 'boolean') throw new Error('o context só aceita texto, número ou sim/não');
    clean[k] = x;
  }
  if (JSON.stringify(clean).length > L.context) throw new Error(`o context passa de ${L.context} caracteres`);
  return { event: { name, context: clean } };
}

/** The `createSurface` message stored with the tool call, in the v1.0 envelope. */
export function toEnvelope(s: Surface): string {
  return JSON.stringify({ version: A2UI_VERSION, createSurface: { ...s, components: s.components.map(wire) } });
}

/** Reads a stored envelope back; a broken or outdated one is simply not drawn. */
export function fromEnvelope(json: string | null): Surface | null {
  if (!json) return null;
  try {
    const parsed: unknown = JSON.parse(json);
    if (!isObject(parsed) || parsed.version !== A2UI_VERSION) return null;
    const v = validateSurface(parsed.createSurface, undefined, 'stored');
    return v.ok ? v.surface : null;
  } catch {
    return null;
  }
}

/**
 * A screen a plugin builds in code, with the core's primitives and its own
 * [specs] (never another plugin's). Invalid is a bug in the plugin, so it
 * throws (the tests catch it).
 */
export function buildSurface(surfaceId: string, components: Component[], specs: readonly ComponentSpec[] = []): Surface {
  const v = validateSurface({ surfaceId, components: components.map(wire) }, undefined, specs);
  if (!v.ok) throw new Error(v.reason);
  return v.surface;
}
