/**
 * Routines: a trigger, optional steps that transform what it hands over, and
 * the actions it runs (ADR 0005). The native side stores them
 * (`edji-routines.db`) and is the source of truth; these types are the JSON
 * that crosses the bridge, validated on both sides.
 */

/**
 * Version of the routine JSON. Not sent over the bridge: the native side
 * stores it next to the JSON and migrates on read. Bumped when a kind or
 * field changes meaning. 2: steps, references, `run_tool` and examples. 3: a
 * `graph` of nodes replaces the chain of steps and actions (ADR 0044); a
 * stored schema 2 routine is read as a chain graph and keeps running natively.
 */
export const ROUTINE_SCHEMA_VERSION = 3;

/** Max actions per routine; they run in order. */
export const MAX_ACTIONS = 5;

/** Max steps per routine; they run in order, before the actions. */
export const MAX_STEPS = 5;

/** Max senders a notification trigger listens to (ADR 0021). */
export const MAX_SENDERS = 10;

/** Max characters a `speak` action says; longer text is clipped on the device. */
export const MAX_SPEAK_LENGTH = 300;

/** Max examples kept with a routine. */
export const MAX_EXAMPLES = 10;

/** Where an `ask_agent` answer goes (ADR 0019, 0030). */
/** `return` (graph nodes only): the answer becomes the node's `text` output for the next nodes (ADR 0044). */
export type AgentReply = 'silent' | 'notify' | 'conversation' | 'feed' | 'return';

/** ISO weekday: 1 = Monday ... 7 = Sunday. */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type BluetoothDevice = { address: string; name: string };

export type Trigger =
  | { kind: 'bluetooth'; event: 'connected' | 'disconnected'; device: BluetoothDevice }
  | { kind: 'wifi'; event: 'connected' | 'disconnected'; ssid: string }
  | { kind: 'place'; event: 'enter' | 'exit'; placeId: string }
  /**
   * `at` is local time, `HH:mm`. No days means every day. `cron` (5 fields, local time,
   * at most 24 runs a day) replaces both for several times a day: then `at` is only
   * its first time of day and `days` is empty.
   */
  | { kind: 'time'; at: string; days: Weekday[]; cron?: string }
  /**
   * A notification posted by one app. Never "every app". Filtering by text is
   * a `match` step. Its text stays on the device unless an action sends it.
   * `senders` (ADR 0021): fire only for these people, whole words, case and
   * accents ignored ("Ana" finds "Ana Clara", not "Mariana"). Absent = everyone.
   */
  | { kind: 'notification'; packageName: string; appLabel: string; senders?: string[] }
  /** `minutesBefore` each timed event of the phone's calendar (ADR 0019). All-day events never fire. */
  | { kind: 'calendar'; minutesBefore: number };

export type TriggerKind = Trigger['kind'];

/** What each trigger hands to steps and actions, as `input.<name>`. Always text. */
export const TRIGGER_OUTPUTS: Record<TriggerKind, string[]> = {
  bluetooth: ['device_name', 'device_address'],
  wifi: ['ssid'],
  place: ['place_name'],
  time: ['time'],
  notification: [
    'app_name',
    'notification_title',
    'notification_message',
    'notification_sender',
    'notification_conversation',
    'notification_id',
    'posted_at',
  ],
  calendar: ['event_title', 'event_start', 'event_location'],
};

/** Max conditions of a `when` step, and max minutes an `after` step looks back. */
export const MAX_CONDITIONS = 5;
export const MAX_AFTER_MIN = 240;
export const MAX_MINUTES_BEFORE = 120;

/**
 * Something that must hold when the routine fires (ADR 0019). Places and links
 * come from the engine's state; Wi-Fi and charging are read live. `not` inverts it.
 */
export type Condition = (
  | { is: 'weekday' }
  | { is: 'weekend' }
  | { is: 'charging' }
  | { is: 'after'; time: string }
  | { is: 'before'; time: string }
  | { is: 'at_place'; placeId: string }
  | { is: 'bluetooth'; address: string; name: string }
  | { is: 'wifi'; ssid: string }
) & { not?: boolean };

/** Signals an `after` step can look back for, in the Contexto log. */
export const AFTER_SIGNALS = [
  'bluetooth.connected',
  'bluetooth.disconnected',
  'wifi.connected',
  'wifi.disconnected',
  'place.enter',
  'place.exit',
  'app.opened',
] as const;

export type AfterSignal = (typeof AFTER_SIGNALS)[number];

/** `input.<output>` or `<stepId>.output.<name>`. */
export type Ref = { ref: string };

/** Text with `{input.x}` or `{step.output.y}` placeholders. Always text once filled. */
export type Template = { template: string };

/**
 * A value handed to a step or a tool. A reference keeps its type (a number
 * stays a number); a reference is an object so a literal with dots is never
 * read as one.
 */
export type Value = string | number | boolean | Ref | Template;

/** What a step does when its text doesn't match: stop quietly, or go to the failure queue. */
export type OnNoMatch = 'skip' | 'fail';

export type Step =
  /** Goes on only if the text contains `contains`, ignoring case. Default `skip`. No outputs. */
  | { id: string; kind: 'match'; input: { text: Ref | Template }; contains: string; onNoMatch: OnNoMatch }
  /** RE2 regex searched in the text; each named group `(?<name>...)` becomes `<id>.output.<name>`. Default `fail`. */
  | { id: string; kind: 'extract'; input: { text: Ref | Template }; pattern: string; onNoMatch: OnNoMatch }
  /** "1.234,56" → 1234.56 as `<id>.output.value`. Invalid text always fails. */
  | { id: string; kind: 'number'; input: { text: Ref | Template }; format: 'pt-BR' | 'en-US' }
  /** Goes on only if every condition holds now (ADR 0019); otherwise stops quietly. No outputs. */
  | { id: string; kind: 'when'; all: Condition[]; onNoMatch: 'skip' }
  /**
   * Goes on only if [signal] on [subject] (address, SSID, place id or package)
   * happened in the last [withinMin] minutes. Needs the Contexto log; without
   * it, stops quietly. [label] names the subject for the sentence.
   */
  | { id: string; kind: 'after'; signal: AfterSignal; subject: string; label: string; withinMin: number; onNoMatch: 'skip' };

export type StepKind = Step['kind'];

/** Where a `speak` action may talk: `headset` only through a headset or the car; `any` also on the speaker, never on silent. */
export type SpeakRoute = 'headset' | 'any';

export type SoundMode = 'normal' | 'vibrate' | 'silent' | 'dnd';

export type Action =
  | { kind: 'open_app'; packageName: string; label: string }
  /** `text` may use `{ref}` placeholders. */
  | { kind: 'notify'; text: string }
  /** `https:` or an app deep link; never `intent:`, `file:` and the like. */
  | { kind: 'open_url'; url: string }
  /** Says `text` (with `{ref}` placeholders) with the phone's voice, on the device, never in a call (ADR 0021). */
  | { kind: 'speak'; text: string; route: SpeakRoute }
  | { kind: 'sound_mode'; mode: SoundMode }
  /**
   * Sends [prompt] (with `{ref}` placeholders filled) to the agent with nobody
   * present. Uses the network; blocked unless the user turned on the routines opt-in.
   */
  /**
   * `conversation`: the answer goes to the Edji's conversation, with a notification that opens it (ADR 0019).
   * `feed`: the agent publishes a post in the Feed (ADR 0030); the notification opens the post.
   */
  | { kind: 'ask_agent'; prompt: string; reply: AgentReply }
  /** Calls a plugin tool marked `routineAction`, with no model and no network. */
  | { kind: 'run_tool'; tool: string; input: Record<string, Value> };

export type ActionKind = Action['kind'];

/**
 * A test kept with the routine: trigger outputs (e.g. `notification_message`)
 * and what should happen. Runs on every save; a broken one blocks the save.
 */
export type Example = { input: Record<string, string>; skip?: boolean; outputs?: Record<string, string | number> };

/**
 * What the agent proposes; the native side adds id, dates and `enabled`.
 * With a [graph] (schema 3), `steps` and `actions` are only the native-kind
 * nodes in execution order, derived for permissions and descriptions: the
 * graph is what runs. Without it, the chain runs natively as before.
 */
export type RoutineDraft = { name: string; trigger: Trigger; steps: Step[]; actions: Action[]; examples: Example[]; graph?: Graph };

/** A stored routine. New routines start enabled. `edji`: one of the Edji's own moments (ADR 0019). */
export type Routine = RoutineDraft & {
  id: string;
  enabled: boolean;
  createdBy: 'agent' | 'user' | 'edji';
  createdAt: number;
  updatedAt: number;
  lastRunAt: number | null;
};

/** Max nodes of a graph, and max times one node may run in a firing (loops count each pass). */
export const MAX_GRAPH_NODES = 30;
export const MAX_NODE_RUNS = 200;
/** Max items a `foreach` walks, and the hard cap whatever the node asks. */
export const MAX_LOOP_ITEMS = 50;

/**
 * What a node does after it runs: `next` is the node that follows (absent or
 * null ends the path); `branches` names the exits of a node that chooses
 * (`true`/`false`, `each`, a label); `onError` takes over when the node fails.
 */
export type NodeLinks = { next?: string | null; branches?: Record<string, string | null>; onError?: string | null; /** The name the graph screen shows ("Listar e-mails"); optional, up to 40 characters. */ title?: string };

/** A comparison row of a `condition` node: [field] [operator] [value] (ADR 0044). */
export type ConditionRow = {
  field: Ref;
  type: FieldType;
  op: Operator;
  value?: string | number | Ref;
  /** Upper bound of `between`. */
  value2?: string | number | Ref;
};

export type FieldType = 'text' | 'number' | 'bool' | 'date';

export type Operator =
  | 'equals' | 'not_equals' | 'contains' | 'not_contains' | 'starts_with' | 'ends_with' | 'in_list' | 'not_in_list' | 'is_empty' | 'not_empty'
  | 'gt' | 'gte' | 'lt' | 'lte' | 'between'
  | 'is_true' | 'is_false'
  | 'before' | 'after' | 'is_today';

/** Nodes that only the JS runtime runs (ADR 0044). The native kinds are the existing [Step] and [Action] kinds. */
export type JsNode =
  | { id: string; kind: 'condition'; mode: 'all' | 'any'; rows: ConditionRow[] }
  | { id: string; kind: 'switch'; value: Ref | Template; cases: string[] }
  | { id: string; kind: 'foreach'; items: Ref; max?: number }
  | { id: string; kind: 'limit'; items: Ref; count: number }
  | { id: string; kind: 'split'; input: { text: Ref | Template }; separator: 'lines' | 'comma' | 'semicolon' }
  | { id: string; kind: 'json'; input: { text: Ref | Template }; path: string; as: 'text' | 'list' }
  | { id: string; kind: 'format'; template: string }
  | { id: string; kind: 'count'; items: Ref }
  | { id: string; kind: 'join'; items: Ref; separator: string }
  | { id: string; kind: 'replace'; input: { text: Ref | Template }; find: string; with: string }
  | { id: string; kind: 'math'; op: 'add' | 'sub' | 'mul' | 'div'; a: Ref | Template | number; b: Ref | Template | number }
  | { id: string; kind: 'set_var'; name: string; value: Value }
  | { id: string; kind: 'get_var'; name: string; default?: string }
  | { id: string; kind: 'wait'; seconds?: number; until?: string }
  | { id: string; kind: 'ask_user'; question: string; options: string[]; timeoutMin: number }
  | { id: string; kind: 'http'; method: 'GET' | 'POST'; url: string; body?: string }
  | { id: string; kind: 'classify'; input: { text: Ref | Template }; labels: string[]; hint?: string }
  | { id: string; kind: 'once'; key: string; withinMin: number }
  | { id: string; kind: 'stop' };

/** Native steps and actions as graph nodes: the same JSON as before, with an id and links. */
export type NativeStepNode = Step;
export type NativeActionNode = Action & { id: string };

export type GraphNode = (NativeStepNode | NativeActionNode | JsNode) & NodeLinks;

/** The nodes of a routine after its trigger; [start] is the first one (null: nothing to do). */
export type Graph = { start: string | null; nodes: GraphNode[] };

export type GraphNodeKind = GraphNode['kind'];

/** A saved place. Created on the device ("salvar aqui como casa"); the agent never invents coordinates. */
export type Place = { id: string; name: string; latitude: number; longitude: number; radiusM: number };

/** `blocked`: a permission or the opt-in was missing, so nothing ran. */
export type RunOutcome = 'done' | 'failed' | 'blocked';

/** One firing of a routine. `detail` is short and never holds the trigger text. */
export type RoutineRun = { id: number; routineId: string; firedAt: number; outcome: RunOutcome; detail: string };

/**
 * A failed firing kept on the device with its trigger input, so the routine
 * can be fixed and the input run again. Leaves after a retry, a discard or 30 days.
 */
export type RoutineFailure = {
  id: number;
  routineId: string;
  failedAt: number;
  stage: 'step' | 'action';
  /** Step id or "ação N". */
  where: string;
  reason: string;
  input: Record<string, string>;
};

/** One case of a dry run (`routines.test`). */
export type TestCaseResult =
  | { label: string; outcome: 'skip'; step: string }
  | { label: string; outcome: 'fail'; step: string; reason: string }
  | {
      label: string;
      outcome: 'run';
      /** `when` and `after` steps a test can't evaluate (they depend on the moment); they count as passed. */
      unchecked?: string[];
      /** Step outputs by reference. */
      values: Record<string, string | number>;
      actions: { kind: ActionKind; text?: string; prompt?: string; tool?: string; input?: Record<string, unknown> }[];
    };

/** How a retried failure ended; `skipped` means a step now ignores that input on purpose. */
export type RetryResult = { outcome: RunOutcome | 'skipped'; detail: string };
