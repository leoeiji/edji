import type { ComponentType } from 'react';
import type { SQLiteDatabase } from 'expo-sqlite';
import type {
  StepEndEvent,
  ToolAfterEvent,
  ToolBeforeEvent,
  ToolBeforeResult,
  ToolCall,
  TurnEndEvent,
  TurnStartEvent,
  TurnStartResult,
} from '@/agent/hooks';
import type { ComponentSpec, Surface } from './a2ui/types';
import type { PluginCommand } from './commands';
import type { PluginSkill } from './skills/types';

/** What a plugin's tools and views receive. */
export type PluginContext = {
  db: SQLiteDatabase;
  /** Tells open views that this plugin's data changed. */
  notifyChanged(): void;
  /** Tools of the enabled plugins, e.g. for routines to check a `run_tool` action. */
  enabledTools(): Promise<Tool<any>[]>;
};

/**
 * Result of running a tool: a short reply for the voice session ("Anotado.").
 * [notify]: a routine `run_tool` firing shows it as a notification (the
 * reminder "o jantar ainda está vazio"); ignored anywhere else. [surface]:
 * a screen for the chat (ADR 0016), already valid (`validateSurface`); the
 * model still reads only [reply], and the voice session ignores it.
 * [undo]: how to take the change back (ADR 0020); the chat shows a
 * "Desfazer" button that runs that tool directly, without the model.
 */
export type ToolResult = { ok: boolean; reply: string; notify?: string; surface?: Surface; undo?: ToolUndo };

/**
 * A tool call that takes back what another one did (ADR 0020): [tool] is a
 * `<pluginId>.<action>` of the same plugin, run with [input]; [label] names
 * the change for the chat ("Dentista, sexta, 14:00"); [until] (epoch ms):
 * the chat stops offering it then.
 */
export type ToolUndo = { tool: string; input: Record<string, unknown>; label: string; until?: number };

/** Subset of JSON Schema for one value. Nested objects and lists describe richer inputs, like a routine. */
export type ValueSchema =
  | { type: 'string'; description?: string; enum?: string[] }
  | { type: 'number' | 'integer' | 'boolean'; description?: string }
  | { type: 'array'; description?: string; items: ValueSchema; minItems?: number; maxItems?: number }
  | ObjectSchema
  | { anyOf: ValueSchema[]; description?: string };

export type ObjectSchema = {
  type: 'object';
  description?: string;
  properties: Record<string, ValueSchema>;
  required?: string[];
};

/** Subset of JSON Schema used to describe tool parameters to the agent. */
export type ParameterSchema = ObjectSchema;

/** An action the agent can call. `name` is namespaced: `<pluginId>.<action>`. */
export type Tool<P = Record<string, unknown>> = {
  name: string;
  /** Short Portuguese name of the action ("Registrar gasto"), shown on the chat's tool card next to the plugin name. */
  label: string;
  /** What the Edji says while it runs, in the thinking balloon ("Lendo a agenda"); without it, "Plugin · Ação". */
  doing?: string;
  description: string;
  parameters: ParameterSchema;
  /** [call] says who called (ADR 0011): chat, voice, routine; absent when the app calls a tool itself. */
  run(params: P, ctx: PluginContext, call?: ToolCall): Promise<ToolResult>;
  /**
   * Skill ids (`<pluginId>.<skillId>`) that unlock it (ADR 0028): in a chat or
   * voice turn its schema goes to the model only once one of them was loaded
   * in the conversation, so a big schema is not paid for on every request.
   */
  afterSkills?: string[];
  /**
   * A routine may call it with no model and nobody present (`run_tool`, ADR
   * 0005). Only local tools (no network) with flat parameters (string,
   * number, integer, boolean); the handler must validate its input and
   * avoid duplicates, since a failure can be retried.
   */
  routineAction?: boolean;
  /**
   * The data this tool handles never becomes a memory (what the person ate,
   * their diet plan): a turn that calls it is skipped by the memory's
   * extraction, whatever else was said in it.
   */
  keepOutOfMemory?: boolean;
  /**
   * Only reads data on the device, with no network and no change: the only
   * tools a turn where the Edji speaks on its own gets (ADR 0019), since nobody
   * is there to check what it does.
   */
  readOnly?: boolean;
  /**
   * Reads a public page on the internet (ADR 0030), sending only the query
   * (a city, a search, a ticker): no account, no key and no data of the
   * person. Turning its plugin on is the opt-in. A proactive turn gets it
   * along with the `readOnly` tools; a routine never calls it directly.
   */
  web?: boolean;
  /**
   * Whether this call waits for the person first (ADR 0020): checked before it
   * runs. In the chat the turn pauses on the approval card (ADR 0013); where
   * nobody can answer (an unsaved voice session), the call refuses to run.
   */
  needsApproval?(params: P, ctx: PluginContext): Promise<boolean>;
};

/**
 * A component only this plugin's tools put in a chat screen (ADR 0016):
 * `<plugin>.<Name>`, a leaf whose literal props [validate] checks when the
 * screen is built and again before [Component] draws them. The model never
 * sees it: `ui.show` takes only the core's primitives.
 */
export type PluginComponent<P extends object = any> = ComponentSpec<P> & { Component: ComponentType<P> };

/** A screen shown as an item of the app's side panel. */
export type PluginView = {
  title: string;
  /** `agent` puts the item inside the side panel's "Agente" group, after Skills; `health` in the "Saúde" group. */
  group?: 'agent' | 'health';
  Component: ComponentType<{ ctx: PluginContext }>;
};

type Maybe<T> = T | Promise<T>;

/**
 * Functions a plugin runs around the agent's actions (ADR 0011). They fire for
 * every source (`event.origin.source`: chat, voice, routine, title) while the
 * plugin is on, in [PLUGINS] order, with no timeout: a slow interceptor delays
 * the reply. A handler that throws is logged and skipped. `turn.start` and
 * `tool.before` intercept; the rest only observe and never delay the reply.
 */
export type PluginHooks = {
  /** May add instructions for this model call. */
  'turn.start'?(event: TurnStartEvent, ctx: PluginContext): Maybe<TurnStartResult>;
  'turn.end'?(event: TurnEndEvent, ctx: PluginContext): Maybe<void>;
  'step.end'?(event: StepEndEvent, ctx: PluginContext): Maybe<void>;
  /** May veto the call (`{ veto: 'reply' }`) or replace its input (`{ input }`); the next plugin sees the new input. */
  'tool.before'?(event: ToolBeforeEvent, ctx: PluginContext): Maybe<ToolBeforeResult>;
  'tool.after'?(event: ToolAfterEvent, ctx: PluginContext): Maybe<void>;
};

/** A schema step for the plugin's own tables (prefixed with the plugin id). */
export type Migration = { version: number; sql: string };

/**
 * A first-party plugin compiled into the app (ADR 0003). Tools and view are
 * optional; disabling a plugin hides both but keeps its data.
 */
export type Plugin = {
  id: string;
  name: string;
  version: string;
  enabledByDefault: boolean;
  tools?: Tool<any>[];
  /** Skills the agent can load while this plugin is on (ADR 0010). Read-only for the user. */
  skills?: PluginSkill[];
  /** Requests to the agent the person can type as `/name` while this plugin is on (ADR 0036). */
  commands?: PluginCommand[];
  view?: PluginView;
  /** Components its tools draw in chat screens (ADR 0016). */
  components?: PluginComponent[];
  /** Functions run around the agent's actions (ADR 0011). */
  hooks?: PluginHooks;
  migrations?: Migration[];
  /**
   * Called with the plugin's state at startup and whenever the user flips
   * its switch, for plugins with work outside JS (e.g. native triggers).
   */
  onEnabledChange?(enabled: boolean): void | Promise<void>;
};
