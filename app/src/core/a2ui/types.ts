/**
 * Screens the agent draws in the chat (ADR 0016), in the A2UI v1.0 format
 * (https://a2ui.org/specification/v1.0-a2ui/): a flat list of components
 * that point at each other by id, one of them `root`. The Edji speaks only
 * its own catalog, a subset of the basic one plus `KeyValue`, drawn with the
 * app's components. No data binding, functions, media or theme: every prop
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

export type Component =
  | TextComponent
  | BoxComponent
  | ListComponent
  | CardComponent
  | DividerComponent
  | KeyValueComponent
  | ButtonComponent;

export type ComponentType = Component['component'];

export const COMPONENT_TYPES: ComponentType[] = ['Text', 'Row', 'Column', 'List', 'Card', 'Divider', 'KeyValue', 'Button'];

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
} as const;
