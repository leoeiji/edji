import { fetch as expoFetch } from 'expo/fetch';
import { EdjiAssistant, type RoutineGraphRun } from '../../modules/edji-assistant';
import { runLight } from '@/agent/light';
import { createModel } from '@/agent/models';
import { ROUTINE_INSTRUCTIONS, runAgent } from '@/agent/agent';
import { loadModelSettings } from '@/agent/settings';
import { NO_HOOKS, type HookDispatcher } from '@/agent/hooks';
import { getDb } from './db';
import { usageRecorder } from './usage';
import { blockedHost } from '@/plugins/routines/graph/validate';
import { runGraph, startState, type GraphEnv, type RunOutcome, type RunState } from '@/plugins/routines/graph/run';
import { getVar, saveGraphRun, seen, setVar } from '@/plugins/routines/store';
import type { Json } from '@/plugins/routines/graph/values';
import type { AgentTool } from '@/agent/agent';
import type { RoutineReport } from './runtime';

/** What the interpreter needs from the runtime; [runtime.ts] provides it, tests fake it. */
export type GraphRunDeps = {
  hooks: HookDispatcher;
  /** A plugin tool on the routine allow-list; the reply is kept as the node's output. */
  tool(run: { id: number; tool: string; args: Record<string, unknown> }, hooks: HookDispatcher): Promise<{ ok: boolean; reply: string; notify?: string | null; blocked?: boolean }>;
  /** Tools of an `ask_agent` node: only `routineAction`, never routines tools (ADR 0013). */
  agentTools(hooks: HookDispatcher): Promise<AgentTool[]>;
  /** Puts a reply in a conversation; resolves what the notification shows and where it opens. */
  deliver(reply: string): Promise<{ notifyText: string | null; link?: string | null }>;
};

/** Longest wait for a node's HTTP answer, and the part of the body that is kept. */
const HTTP_TIMEOUT_MS = 15_000;
const MAX_BODY = 8000;
/** A failed attempt at the agent is tried again after this long (no network, rate limit). */
const RETRY_AFTER_MS = 2 * 60_000;

/**
 * Runs one graph firing (ADR 0044) from where it stopped: interprets [run.graph], calls the native steps and
 * actions through the bridge, and either finishes (a report for `completeRoutineRun`) or suspends on a `wait`
 * or a question (null: the native side brings it back). Never throws.
 */
export async function runGraphRun(run: RoutineGraphRun, deps: GraphRunDeps): Promise<RoutineReport | null> {
  if (!EdjiAssistant) return { outcome: 'failed', detail: 'Sem o módulo nativo', notifyText: null };
  const native = EdjiAssistant;
  const db = await getDb();
  if (!run.graph) return { outcome: 'failed', detail: 'A rotina não existe mais ou perdeu o grafo', notifyText: null };
  const name = run.name ?? 'Rotina';
  const state: RunState = run.state ?? startState(run.graph, run.input);
  let delivered: { notifyText: string | null; link?: string | null } | null = null;

  const env: GraphEnv = {
    now: () => Date.now(),
    dry: false,
    step: async (step, values) => {
      const r = await native.runGraphStep(step, values, false);
      return r.outcome === 'pass' ? { outcome: 'pass', outputs: r.outputs, unchecked: r.unchecked } : r;
    },
    action: (action, values) => native.runNativeAction(run.routineId, action, values, null),
    tool: async (tool, args) => {
      const r = await deps.tool({ id: run.id, tool, args }, deps.hooks);
      return { ok: r.ok, reply: r.reply, ...(r.notify ? { notify: r.notify } : {}) };
    },
    agent: async (prompt, reply) => {
      // Same gate as a chain's `ask_agent`: the person must have allowed routines to write to the agent.
      if (!native.isRoutinesAgentAllowed()) return { outcome: 'blocked', text: '', detail: 'Rotinas não podem enviar texto ao agente (Configurações)' };
      const settings = await loadModelSettings();
      const tools = await deps.agentTools(deps.hooks);
      const usage = usageRecorder(db, { source: 'routine' });
      const result = await runAgent({
        messages: [{ role: 'user', content: prompt }],
        settings,
        tools,
        instructions: ROUTINE_INSTRUCTIONS,
        createModel,
        onStep: usage.onStep,
        hooks: deps.hooks,
        origin: { source: 'routine', routineRunId: run.id },
      });
      await usage.flush();
      switch (result.status) {
        case 'done':
          // `notify` and `conversation` hand the reply to the person at the end; `return` keeps it for the next node.
          if (reply === 'notify') delivered = { notifyText: result.reply, link: '' };
          else if (reply === 'conversation' || reply === 'feed') delivered = await deps.deliver(result.reply);
          return { outcome: 'done', text: result.reply, detail: 'Agente respondeu' };
        case 'setup':
          return { outcome: 'blocked', text: '', detail: result.reply };
        case 'cancelled':
          return { outcome: 'retry', text: '', detail: 'Interrompida' };
        case 'approval':
          return { outcome: 'blocked', text: '', detail: 'Pediu aprovação sem ninguém presente' };
        case 'failed':
          return /rede|conex|limite|offline/i.test(result.reply)
            ? { outcome: 'retry', text: '', detail: result.reply }
            : { outcome: 'failed', text: '', detail: result.reply };
      }
    },
    classify: async (text, labels, hint) => {
      // The text goes to the light model: same opt-in as the agent.
      if (!native.isRoutinesAgentAllowed()) return null;
      const settings = await loadModelSettings();
      const usage = usageRecorder(db, { source: 'routine' });
      const reply = await runLight(
        { settings, createModel, onStep: usage.onStep, hooks: deps.hooks, origin: { source: 'routine', routineRunId: run.id } },
        `Classifique o texto em exatamente uma categoria. Responda só com a categoria, sem aspas nem pontuação. Categorias: ${labels.join(', ')}.${hint ? ` ${hint}` : ''}`,
        text.slice(0, 2000),
      );
      await usage.flush();
      const answer = reply?.trim().toLowerCase();
      return labels.find((l) => l.toLowerCase() === answer) ?? labels.find((l) => answer?.includes(l.toLowerCase())) ?? null;
    },
    http: async ({ method, url, body }) => {
      // The address may carry the trigger's text, so it needs the same opt-in as the agent.
      if (!native.isRoutinesAgentAllowed() || !/^https:\/\//i.test(url) || blockedHost(url)) return null;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);
      try {
        const res = await expoFetch(url, {
          method,
          ...(method === 'POST' && body !== undefined ? { body, headers: { 'content-type': 'text/plain; charset=utf-8' } } : {}),
          signal: controller.signal,
          // A redirect could point at the home network; it is never followed.
          redirect: 'manual',
        } as RequestInit);
        const text = await res.text();
        return { status: res.status, body: text.slice(0, MAX_BODY) };
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    },
    getVar: (n) => getVar(db, n),
    setVar: (n, v) => setVar(db, n, v),
    seen: (key, withinMs) => seen(db, `${run.routineId}|${key}`, withinMs),
    ask: async (question, options) => {
      await native.askRoutineQuestion(run.id, name, question, options);
    },
  };

  let outcome: RunOutcome;
  try {
    outcome = await runGraph(run.graph, state, env);
  } catch {
    outcome = { status: 'failed', detail: 'Algo falhou no grafo', state };
  }
  const record = (o: 'waiting' | 'done' | 'skipped' | 'failed' | 'blocked' | 'retry', detail: string, finished: boolean) =>
    saveGraphRun(db, {
      queueId: run.id,
      routineId: run.routineId,
      firedAt: run.firedAt,
      finishedAt: finished ? Date.now() : null,
      outcome: o,
      detail,
      trace: outcome.state.trace,
    }).catch(() => undefined);

  if (outcome.status === 'suspended') {
    await record('waiting', 'Esperando', false);
    await native.suspendRoutineRun(run.id, outcome.until, outcome.state);
    return null;
  }
  if (outcome.status === 'fork') {
    await record('failed', 'Caminho indefinido', true);
    return { outcome: 'failed', detail: 'Caminho indefinido', notifyText: null };
  }
  if (outcome.status === 'retry') {
    await record('retry', outcome.detail, false);
    // The cursor stays on the node that asked to try again, so the run goes on from there.
    await native.suspendRoutineRun(run.id, Date.now() + RETRY_AFTER_MS, outcome.state);
    return null;
  }
  await native.clearRoutineQuestion(run.id).catch(() => false);
  await record(outcome.status, outcome.detail, true);
  const notify = delivered as { notifyText: string | null; link?: string | null } | null;
  // The native log has no "skipped": a path that ended without doing anything is a quiet `done`.
  const reported = outcome.status === 'skipped' ? 'done' : outcome.status;
  return { outcome: reported, detail: outcome.detail.slice(0, 120), notifyText: notify?.notifyText ?? null, link: notify?.link || null };
}

export { NO_HOOKS };
export type { Json };
