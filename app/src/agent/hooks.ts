import type { AgentStatus, ChatMessage } from './agent';
import type { StepMetrics } from './metrics';

/**
 * Where a model call or tool call came from (ADR 0011): the text chat, a
 * voice session, a routine firing, the Edji speaking on its own (a moment or
 * a wake-up, ADR 0019), a conversation title (light model), or the memory
 * reading a finished turn (light model, ADR 0012), or a deep search taking
 * notes on web pages (light model, ADR 0031).
 */
export type HookSource = 'chat' | 'voice' | 'routine' | 'proactive' | 'title' | 'memory' | 'attachment' | 'research';

/** What a hook event belongs to. Only `source` is always there: an unsaved voice session has no conversation. */
export type HookOrigin = {
  source: HookSource;
  conversationId?: number | null;
  messageId?: number | null;
  voiceSessionId?: string | null;
  /** The routine firing (`ask_agent` or `run_tool`), for `source: 'routine'`. */
  routineRunId?: number | null;
  /**
   * A firing that has minutes, not the 60 s of the background task: a Feed
   * post run in the foreground service, or with the app open (ADR 0031).
   * Tools that can take long (a deep search) use it to size their budget.
   */
  longRun?: boolean;
};

/** One tool call, as the agent loop or a routine `run_tool` makes it. */
export type ToolCall = {
  /** The model's tool call id, or `routine-<run id>` for a `run_tool` firing. */
  callId: string;
  origin: HookOrigin;
  /** Aborts when the turn is cancelled (voice session closed, chat stopped). Routine runs have none. */
  signal?: AbortSignal;
};

/**
 * Before the model is called. Handlers may add instructions, or context that
 * changes every turn (ADR 0018), which rides on the newest message in the chat
 * and the voice so the instructions stay cacheable.
 */
export type TurnStartEvent = {
  origin: HookOrigin;
  model: string;
  /** The instructions so far, with what earlier handlers added. */
  instructions: string;
  messages: ChatMessage[];
  /** Plugin names of the tools offered (`finance.add`); empty for the light model. */
  tools: string[];
  /** Aborts when the turn is cancelled: there is no timeout, so a slow handler should listen to it. */
  signal?: AbortSignal;
};
export type TurnStartResult = { addInstructions?: string; addContext?: string } | void;

/** What `turn.start` handlers made of a turn: the final instructions and the context lines, in plugin order. */
export type TurnStart = { instructions: string; context: string[] };

/** After the model call ends, whatever the outcome. Observe only. */
export type TurnEndEvent = {
  origin: HookOrigin;
  model: string;
  status: AgentStatus;
  reply: string;
  durationMs: number;
  /** Plugin names of the tools the model called in this turn (`nutrition.log`), in call order, once each. */
  tools?: string[];
  /** A called tool handles data that must never become a memory (food, the diet plan): the memory skips this turn. */
  keepOutOfMemory?: boolean;
};

/** After each model step (ADR 0008 metrics). Observe only. */
export type StepEndEvent = { origin: HookOrigin; metrics: StepMetrics };

/** Before a tool handler runs. Handlers may veto the call or change its input. */
export type ToolBeforeEvent = ToolCall & { name: string; input: Record<string, unknown> };
/** `veto` is the short reply the model (or the routine log) gets instead of running the tool. */
export type ToolBeforeResult = { veto: string } | { input: Record<string, unknown> } | void;

/** After a tool handler ran (or was vetoed). Observe only. */
export type ToolAfterEvent = ToolBeforeEvent & { ok: boolean; reply: string; durationMs: number; vetoed: boolean };

/** Every event, by name. */
export type HookEvents = {
  'turn.start': TurnStartEvent;
  'turn.end': TurnEndEvent;
  'step.end': StepEndEvent;
  'tool.before': ToolBeforeEvent;
  'tool.after': ToolAfterEvent;
};
export type HookName = keyof HookEvents;
export const HOOK_NAMES: HookName[] = ['turn.start', 'turn.end', 'step.end', 'tool.before', 'tool.after'];

/** Events whose handlers only watch: they never delay a reply. */
export type ObserverEvent = { name: 'turn.end'; event: TurnEndEvent } | { name: 'step.end'; event: StepEndEvent } | { name: 'tool.after'; event: ToolAfterEvent };

/**
 * What the agent loop sees of the hooks. Built by the core from the enabled
 * plugins (`core/hooks.ts`), so `agent/` never knows the plugin registry.
 */
export type HookDispatcher = {
  /** Runs `turn.start` handlers in order; returns the final instructions and the context lines. */
  turnStart(event: TurnStartEvent): Promise<TurnStart>;
  /** Runs `tool.before` handlers in order; the first veto wins. */
  toolBefore(event: ToolBeforeEvent): Promise<{ veto: string } | { input: Record<string, unknown> }>;
  /** Queues an observer event: handlers run in order, after whatever was queued before, without blocking the caller. */
  emit(observed: ObserverEvent): void;
  /** Resolves once every queued observer ran: Headless JS awaits it before the runtime may die. */
  flush(): Promise<void>;
};

/**
 * [work], or `null` as soon as [signal] aborts. Interceptors have no timeout
 * (ADR 0011), but a cancelled turn must not wait for one: the voice and
 * routine queues are single-flight.
 */
export function unlessAborted<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T | null> {
  if (!signal) return work;
  if (signal.aborted) return Promise.resolve(null);
  return new Promise<T | null>((resolve, reject) => {
    const onAbort = () => resolve(null);
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

/** No plugin hooks: instructions and input go through unchanged. */
export const NO_HOOKS: HookDispatcher = {
  turnStart: async (e) => ({ instructions: e.instructions, context: [] }),
  toolBefore: async (e) => ({ input: e.input }),
  emit: () => {},
  flush: async () => {},
};
