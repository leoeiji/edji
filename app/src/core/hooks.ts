import { INTERRUPTED_TOOL } from '@/agent/agent';
import { HOOK_NAMES, NO_HOOKS, unlessAborted, type HookDispatcher, type HookName, type ObserverEvent } from '@/agent/hooks';
import type { PluginContext, PluginHooks, Tool, ToolResult } from './plugin';

/** One enabled plugin's hooks, bound to its context. */
export type HookEntry = { pluginId: string; hooks: PluginHooks; ctx: PluginContext };

/** What a vetoed call returns when the handler gave no reason. */
export const VETO_REPLY = 'Ação bloqueada.';

/**
 * Builds the dispatcher of ADR 0011 from the enabled plugins' hooks, in
 * [entries] order. Interceptors run one after another and are awaited (no
 * timeout, by decision); observers are queued and run in the same order
 * without blocking the caller. A handler that throws is logged by plugin and
 * event, never with its message (it may quote the conversation), and skipped.
 */
export function createDispatcher(entries: HookEntry[], log: (line: string) => void): HookDispatcher {
  const active = entries.filter((e) => HOOK_NAMES.some((name) => e.hooks[name]));
  if (active.length === 0) return NO_HOOKS;
  const failed = (pluginId: string, name: HookName) => log(`hook: ${pluginId} falhou em ${name}`);
  let queue: Promise<void> = Promise.resolve();

  return {
    async turnStart(event) {
      let instructions = event.instructions;
      const context: string[] = [];
      for (const { pluginId, hooks, ctx } of active) {
        const handler = hooks['turn.start'];
        if (!handler) continue;
        try {
          const result = await handler({ ...event, instructions }, ctx);
          const added = result?.addInstructions?.trim();
          if (added) instructions = `${instructions}\n\n${added}`;
          const line = result?.addContext?.trim();
          if (line) context.push(line);
        } catch {
          failed(pluginId, 'turn.start');
        }
      }
      return { instructions, context };
    },

    async toolBefore(event) {
      let input = event.input;
      for (const { pluginId, hooks, ctx } of active) {
        const handler = hooks['tool.before'];
        if (!handler) continue;
        try {
          const result = await handler({ ...event, input }, ctx);
          if (result && 'veto' in result) return { veto: result.veto.trim() || VETO_REPLY };
          if (result && 'input' in result && isRecord(result.input)) input = result.input;
        } catch {
          failed(pluginId, 'tool.before');
        }
      }
      return { input };
    },

    emit(observed: ObserverEvent) {
      queue = queue.then(async () => {
        for (const { pluginId, hooks, ctx } of active) {
          const handler = hooks[observed.name] as ((event: unknown, ctx: PluginContext) => unknown) | undefined;
          if (!handler) continue;
          try {
            await handler(observed.event, ctx);
          } catch {
            failed(pluginId, observed.name);
          }
        }
      });
    },

    flush: () => queue,
  };
}

/**
 * The tool decorator: the same tool, with `tool.before` and `tool.after`
 * around its handler. Used for the agent's tools and for a routine's
 * `run_tool`, so a tool call never skips the hooks. A call with no [call]
 * info (the app calling a tool itself) runs as is. A handler error is
 * reported to `tool.after` and thrown again: callers keep their own message.
 */
export function withHooks<P>(tool: Tool<P>, hooks: HookDispatcher): Tool<P> {
  if (hooks === NO_HOOKS) return tool;
  return {
    ...tool,
    async run(params, ctx, call) {
      if (!call) return tool.run(params, ctx, call);
      const base = { ...call, name: tool.name };
      const before = await unlessAborted(hooks.toolBefore({ ...base, input: asRecord(params) }), call.signal);
      if (before === null) return { ok: false, reply: INTERRUPTED_TOOL }; // turn cancelled while an interceptor ran
      if ('veto' in before) {
        hooks.emit({ name: 'tool.after', event: { ...base, input: asRecord(params), ok: false, reply: before.veto, durationMs: 0, vetoed: true } });
        return { ok: false, reply: before.veto };
      }
      const startedAt = Date.now();
      const after = (result: ToolResult) =>
        hooks.emit({
          name: 'tool.after',
          event: { ...base, input: before.input, ...result, durationMs: Date.now() - startedAt, vetoed: false },
        });
      try {
        const result = await tool.run(before.input as P, ctx, call);
        after(result);
        return result;
      } catch (e) {
        after({ ok: false, reply: '' });
        throw e;
      }
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}
