/**
 * Screens the agent draws in the chat (ADR 0016), in the A2UI v1.0 format
 * (https://a2ui.org/specification/v1.0-a2ui/): a flat list of components
 * that point at each other by id, one of them `root`. The Edji speaks only
 * its own catalog: in the core, generic primitives (a subset of the basic
 * catalog plus `KeyValue`), drawn with the app's components; and each
 * plugin's own components (`<plugin>.<Name>`), which only its tools use. No data binding, functions, media or theme: every prop
 * is a literal, and a button only sends an event back as the person's turn.
 */

export const A2UI_VERSION = '1.0';

/** The only catalog the app renders; a component from any other is refused. Not a fetchable URL. */
export const EDJI_CATALOG_ID = 'urn:edji:a2ui:catalog:1';

/** Values a button's event may carry back: flat, so the model reads them as data. */
export type ActionContext = Record<string, string | number | boolean>;

export type ButtonAction = { event: { name: string; context?: ActionContext } };

type Base = { id: string };

export type TextComponent = Base & { component: 'Text'; text: string; variant?: 'title' | 'body' | 'caption' };
export type BoxComponent = Base & { component: 'Row' | 'Column'; children: string[]; align?: 'start' | 'center' | 'end' | 'stretch' };
export type ListComponent = Base & { component: 'List'; children: string[] };
export type CardComponent = Base & { component: 'Card'; child: string };
export type DividerComponent = Base & { component: 'Divider' };
/** Edji's own: one line of a table, label on the left and value on the right. */
export type KeyValueComponent = Base & { component: 'KeyValue'; label: string; value: string; emphasis?: boolean };
/** [child] is the id of the `Text` with its label. */
export type ButtonComponent = Base & { component: 'Button'; child: string; variant?: 'default' | 'primary' | 'borderless'; action: ButtonAction };
/**
 * A plugin's own component, `<plugin>.<Name>` (`nutrition.Summary`): always a
 * leaf, with literal [props] checked by that plugin's [ComponentSpec]. On the
 * wire (A2UI) the props sit flat next to `id` and `component`.
 */
export type PluginNode = Base & { component: `${string}.${string}`; props: Record<string, unknown> };

export type Component =
  | TextComponent
  | BoxComponent
  | ListComponent
  | CardComponent
  | DividerComponent
  | KeyValueComponent
  | ButtonComponent
  | PluginNode;

/** The core's primitives: the only ones the model may use (`ui.show`). */
export type CoreComponentType = Exclude<Component, PluginNode>['component'];

export const COMPONENT_TYPES: CoreComponentType[] = ['Text', 'Row', 'Column', 'List', 'Card', 'Divider', 'KeyValue', 'Button'];

/** `<plugin>.<Name>`: the plugin id, a dot, then the name in PascalCase. */
export const PLUGIN_COMPONENT = /^[a-z][a-z0-9_]*\.[A-Z][A-Za-z0-9]{0,39}$/;

/**
 * How a plugin's component is checked and read, without its drawing (that is
 * `PluginComponent` in `core/plugin.ts`). [validate] gets the flat props and
 * returns a clean copy or the reason in Portuguese; [text] gives the lines a
 * screen reader or the voice would read.
 */
export type ComponentSpec<P extends object = any> = {
  type: string;
  validate(raw: Record<string, unknown>): P | string;
  text(props: P): string;
};

/** A whole screen, as a `createSurface` message carries it. Always valid: built only by [validateSurface]. */
export type Surface = { surfaceId: string; catalogId: string; components: Component[] };

/**
 * The person tapped a button: stored as their turn, shown as the button's
 * label, and read by the model as data ("a pessoa tocou em...").
 */
export type ActionPart = { type: 'action'; surfaceId: string; name: string; label: string; context?: ActionContext };

/** Limits that keep a screen small enough for a phone and for the database. */
export const SURFACE_LIMITS = {
  components: 60,
  depth: 8,
  buttons: 4,
  text: 600,
  label: 80,
  value: 120,
  context: 500,
  /** Props of one plugin component, as JSON. */
  pluginProps: 4000,
} as const;
