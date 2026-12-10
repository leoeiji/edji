import { fetch as expoFetch } from 'expo/fetch';
import { EdjiAssistant, assistantLog, type AgentRoutineRun, type PendingCommand, type RoutineToolRun } from '../../modules/edji-assistant';
import { PLUGINS } from '@/plugins';
import { postByRun, votesSince } from '@/plugins/feed/store';
import { TASTE_DAYS, tasteText } from '@/plugins/feed/taste';
import {
  INSTRUCTIONS,
  MESSAGES,
  PROACTIVE_INSTRUCTIONS,
  ROUTINE_INSTRUCTIONS,
  runAgent,
  type AgentResult,
  type AgentTool,
  type ChatMessage,
  type ToolEvent,
  type ToolPart,
} from '@/agent/agent';
import { NO_HOOKS, type HookDispatcher } from '@/agent/hooks';
import { uiTools } from './a2ui/tools';
import { applyMigrations, getDb, loadPluginStates, migratePlugins } from './db';
import { fallbackTitle } from '@/agent/light';
import {
  CHAT_MIGRATIONS,
  CHAT_SCHEMA_ID,
  addMessage,
  createConversation,
  edjiConversation,
  findVoiceConversation,
  getConversation,
  markUndone,
  savesVoiceConversations,
} from './chatStore';
import { runPersistedTurn, titleConversation } from './chatTurn';
import { emitChanged } from './events';
import { createDispatcher, withHooks } from './hooks';
import { MCP_MIGRATIONS, MCP_SCHEMA_ID } from './mcp/store';
import { NEEDS_CHAT, mcpTools } from './mcp/tools';
import { catalogText, listSkills } from './skills/catalog';
import { SKILLS_MIGRATIONS, SKILLS_SCHEMA_ID } from './skills/store';
import { skillTools } from './skills/tools';
import { commandTools } from './commandTools';
import { COMMANDS_MIGRATIONS, COMMANDS_SCHEMA_ID } from './userCommands';
import { skillDisplayName, type Skill } from './skills/types';
import { USAGE_MIGRATIONS, USAGE_SCHEMA_ID, usageRecorder } from './usage';
import { createModel } from '@/agent/models';
import type { PluginContext, Tool, ToolResult } from './plugin';
import { availableTools, enabledPlugins, toolLabel, validatePlugins } from './registry';
import { loadConnections, loadModelSettings, type ModelSettings } from '@/agent/settings';
import { runGraphRun } from './graphRuns';
import { runRoutineSpeech, speakReplyInCloud } from './speech';
import { transcribe } from './transcription';
import { readRecording, saveSpeechAudio } from './speechFiles';

let ready: Promise<void> | null = null;

/** Validates plugins and runs the chat and plugin migrations once per JS runtime (app or headless). */
export function ensureReady(): Promise<void> {
  ready ??= (async () => {
    validatePlugins(PLUGINS);
    const db = await getDb();
    await applyMigrations(db, CHAT_SCHEMA_ID, CHAT_MIGRATIONS);
    await applyMigrations(db, USAGE_SCHEMA_ID, USAGE_MIGRATIONS);
    await applyMigrations(db, SKILLS_SCHEMA_ID, SKILLS_MIGRATIONS);
    await applyMigrations(db, COMMANDS_SCHEMA_ID, COMMANDS_MIGRATIONS);
    await applyMigrations(db, MCP_SCHEMA_ID, MCP_MIGRATIONS);
    await migratePlugins(db, PLUGINS);
  })();
  return ready;
}

export async function contextFor(pluginId: string): Promise<PluginContext> {
  const db = await getDb();
  return {
    db,
    notifyChanged: () => emitChanged(pluginId),
    enabledTools: async () => availableTools(PLUGINS, await loadPluginStates(db)),
  };
}

/**
 * The hooks of the enabled plugins (ADR 0011), in [PLUGINS] order, each
 * bound to its plugin's context. Load once per turn or run: a plugin turned
 * off mid-turn keeps its hooks until the turn ends, like its tools.
 */
export async function loadHooks(): Promise<HookDispatcher> {
  if (!PLUGINS.some((p) => p.hooks)) return NO_HOOKS;
  const states = await loadPluginStates(await getDb());
  const withHooksOn = enabledPlugins(PLUGINS, states).filter((p) => p.hooks);
  const entries = await Promise.all(withHooksOn.map(async (p) => ({ pluginId: p.id, hooks: p.hooks!, ctx: await contextFor(p.id) })));
  return createDispatcher(entries, assistantLog);
}

/**
 * Tools of the enabled plugins that pass [include], bound to their context
 * and wrapped by [hooks] (`tool.before`, `tool.after`),
 * for the agent, plus the core's `skills.*` tools (ADR 0010; plugin id
 * `skills` for [include]). The routine filter drops the skill tools: they
 * are not `routineAction`.
 */
export async function agentTools(
  include: (tool: Tool<any>, pluginId: string) => boolean = () => true,
  hooks: HookDispatcher = NO_HOOKS,
  { screens = false, approvals = false }: { screens?: boolean; approvals?: boolean } = {},
): Promise<AgentTool[]> {
  const states = await loadPluginStates(await getDb());
  const plugins = enabledPlugins(PLUGINS, states);
  const bind = async (pluginId: string, tools: Tool<any>[]) => {
    const ctx = await contextFor(pluginId);
    return tools
      .filter((t) => include(t, pluginId))
      .map((t) => withHooks(t, hooks))
      .map(
        (t): AgentTool => ({
          name: t.name,
          description: t.description,
          parameters: t.parameters,
          ...(t.keepOutOfMemory ? { keepOutOfMemory: true } : {}),
          ...(t.afterSkills?.length ? { afterSkills: t.afterSkills } : {}),
          // A call that must wait for the person (ADR 0020) pauses the turn where it can, and refuses where nobody can answer.
          ...(t.needsApproval && approvals ? { needsApproval: (params: Record<string, unknown>) => t.needsApproval!(params, ctx) } : {}),
          execute: async (params, call) => {
            if (t.needsApproval && !approvals && (await t.needsApproval(params, ctx).catch(() => true))) return { ok: false, reply: NEEDS_CHAT };
            return t.run(params, ctx, call);
          },
        }),
      );
  };
  const bound = await Promise.all([
    ...plugins.map((p) => bind(p.id, p.tools ?? [])),
    bind('skills', skillTools(PLUGINS)),
    bind('commands', commandTools(PLUGINS)),
    ...(screens ? [bind('ui', uiTools())] : []),
  ]);
  return bound.flat();
}

/**
 * Every tool of a chat or voice turn: the plugins' and the skills', then the
 * MCP servers' (ADR 0013). Routines never come here: they get [agentTools]
 * with their filter and no MCP. [approvals]: whether a paused call can wait
 * in a saved conversation; without one, `ask` tools refuse to run.
 * [screens]: the text chat also gets `ui.show` (ADR 0016); the voice session
 * can't draw a screen.
 */
export async function conversationTools(
  hooks: HookDispatcher,
  { approvals, screens = false }: { approvals: boolean; screens?: boolean },
): Promise<AgentTool[]> {
  const [own, mcp] = await Promise.all([agentTools(undefined, hooks, { screens, approvals }), mcpTools(await getDb(), { hooks, approvals })]);
  return [...own, ...mcp];
}

/** What the chat shows when the tool that takes a change back is gone (its plugin turned off). */
export const UNDO_UNAVAILABLE = 'Não deu para desfazer: o plugin dessa ação está desligado.';

/**
 * The chat's "Desfazer" (ADR 0020): runs the undo a tool left on its card,
 * directly, without the model, and stores it as a tool call of its own in the
 * conversation, so the model reads later that the change was taken back. Runs
 * once: the card loses the button first. If the undo fails, the button comes
 * back, so the person can try again.
 */
export async function undoToolCall(conversationId: number, messageId: number, toolCallId: string): Promise<ToolResult | null> {
  await ensureReady();
  const db = await getDb();
  const undo = await markUndone(db, messageId, toolCallId);
  if (!undo) return null;
  const hooks = await loadHooks();
  const [tool] = await agentTools((t) => t.name === undo.tool, hooks);
  const id = `undo-${toolCallId}`;
  const startedAt = Date.now();
  let result: ToolResult;
  try {
    result = tool ? await tool.execute(undo.input, { callId: id, origin: { source: 'chat' } }) : { ok: false, reply: UNDO_UNAVAILABLE };
  } catch {
    result = { ok: false, reply: 'Algo falhou ao desfazer.' };
  }
  await hooks.flush();
  await addMessage(db, conversationId, {
    role: 'assistant',
    status: 'done',
    parts: [{ type: 'tool', id, name: undo.tool, input: undo.input, state: result.ok ? 'done' : 'failed', output: result.reply, durationMs: Date.now() - startedAt }],
  });
  if (!result.ok) await restoreUndo(db, messageId, toolCallId, undo);
  return result;
}

async function restoreUndo(db: Awaited<ReturnType<typeof getDb>>, messageId: number, toolCallId: string, undo: NonNullable<ToolPart['undo']>) {
  await db.runAsync('UPDATE chat_parts SET undo_json = ? WHERE message_id = ? AND tool_call_id = ?', JSON.stringify({ ...undo, done: false }), messageId, toolCallId);
}

/** What the voice session says when a call waits for approval: the person answers in the chat. */
export const VOICE_APPROVAL = 'Preciso da sua aprovação. Toque em Abrir no Edji para responder.';

/** [base] followed by the skill catalog (ADR 0010), when there is any enabled skill. */
export async function agentInstructions(base: string): Promise<string> {
  const catalog = catalogText(await listSkills(await getDb(), PLUGINS));
  return catalog ? `${base}\n\n${catalog}` : base;
}

/** How a tool call reads on the voice session's chip; skills are read as "Leu a skill X" with a book. */
export function voiceChip(name: string, skills: Pick<Skill, 'id' | 'name'>[], input: Record<string, unknown>): { label: string; kind: 'tool' | 'skill' } {
  if (name === 'skills.load') {
    const id = typeof input.id === 'string' ? input.id : '';
    return { label: `Leu a skill ${skillDisplayName(id, skills)}`, kind: 'skill' };
  }
  return { label: toolLabel(PLUGINS, name), kind: 'tool' };
}

let processing: Promise<number> | null = null;

/**
 * Answers every pending voice command with the agent, streaming the reply to
 * the open session. Single-flight: running twice would call the model twice.
 * Only the headless task calls this; commands of a closed session are
 * cancelled natively, so nothing is ever sent after the fact.
 */
export function processPendingCommands(): Promise<number> {
  processing ??= run().finally(() => {
    processing = null;
  });
  return processing;
}

/** How often a running turn checks that its session still waits for it. */
export const WAITING_POLL_MS = 1000;

async function run(): Promise<number> {
  if (!EdjiAssistant) return 0;
  await ensureReady();
  let total = 0;
  // Titles run after every queued command is answered: they must never delay a reply.
  const afterReplies: Promise<void>[] = [];
  // Loop until empty: a command stored while this run was busy must not be dropped.
  for (;;) {
    const commands = await EdjiAssistant.pendingCommands();
    if (commands.length === 0) break;
    for (const pending of commands) {
      const c = pending.audioPath && !pending.text ? await transcribeCommand(pending) : pending;
      // A failed or abandoned transcription is the session's to handle: it falls back on the device.
      if (!c) continue;
      const { result, afterReply, hooks } = await answer(c);
      // Only a saved turn can pause for approval, and [answer] turns that into a reply; never `approval` here.
      await EdjiAssistant.completeCommand(c.id, result.status === 'approval' ? 'done' : result.status, result.reply);
      assistantLog(`agente: comando ${c.id} → ${result.status}${result.status === 'done' ? '' : `: ${result.reply}`}`);
      // The title's hook events go to the same queue, so flush after it.
      // With a cloud voice chosen, the reply is read here; otherwise the session reads it natively.
      if (result.status === 'done') afterReplies.push(speakReplyOutLoud(result.reply).catch(() => {}));
      afterReplies.push((afterReply?.() ?? Promise.resolve()).catch(() => {}).then(() => hooks?.flush()));
      total++;
    }
  }
  await Promise.all(afterReplies);
  return total;
}

async function speakReplyOutLoud(reply: string): Promise<void> {
  const { openrouterKey } = await loadConnections();
  const deps = { fetch: expoFetch as unknown as typeof globalThis.fetch, key: openrouterKey, save: saveSpeechAudio };
  await speakReplyInCloud(reply, EdjiAssistant!, deps);
}

/**
 * Transcribes a recorded command with the cloud model (ADR 0027). Null when it
 * failed (the session then transcribes the same audio on the device) or when
 * the session no longer waits. The recording belongs to the session.
 */
async function transcribeCommand(c: PendingCommand): Promise<PendingCommand | null> {
  const assistant = EdjiAssistant!;
  const [{ openrouterKey }, config] = await Promise.all([loadConnections(), assistant.getSttConfig()]);
  const deps = { fetch: expoFetch as unknown as typeof globalThis.fetch, key: openrouterKey, read: readRecording };
  const got = await transcribe(deps, config.cloudModel, c.audioPath!);
  if (!got.ok) {
    assistantLog(`agente: transcrição do comando ${c.id} falhou: ${got.reason}`);
    await assistant.failCommandTranscript(c.id, got.reason);
    return null;
  }
  if (!(await assistant.setCommandTranscript(c.id, got.text))) return null;
  return { ...c, text: got.text };
}

type Answer = { result: AgentResult; afterReply?: () => Promise<void>; hooks?: HookDispatcher };

/**
 * Answers one voice command. With saving on (the default), the session is a
 * conversation like any other: the history comes from `edji.db`, tools
 * included, and the turn is stored. With it off, nothing is stored and the
 * history is the session's own, as before.
 */
async function answer(c: PendingCommand): Promise<Answer> {
  const assistant = EdjiAssistant!;
  const controller = new AbortController();
  // The session may give up (timeout, closed) while the model sends nothing; stop then too.
  const poll = setInterval(() => {
    if (!assistant.isWaiting(c.id)) controller.abort();
  }, WAITING_POLL_MS);
  const startedAt = Date.now();
  let first = true;
  try {
    const db = await getDb();
    const settings = await loadModelSettings();
    const skills = await listSkills(db, PLUGINS);
    const hooks = await loadHooks();
    const saving = Boolean(c.sessionId) && (await savesVoiceConversations(db));
    const live = {
      instructions: await agentInstructions(INSTRUCTIONS),
      signal: controller.signal,
      createModel,
      tools: await conversationTools(hooks, { approvals: saving }),
      hooks,
      onToolEvent: (e: ToolEvent) => {
        const chip = voiceChip(e.name, skills, e.input);
        // A change that can be taken back gets "Desfazer" on its chip (ADR 0020); a tap says "Desfaz" as the next turn.
        const kind = chip.kind === 'tool' && e.state === 'done' && e.undo ? 'undo' : chip.kind;
        if (!assistant.pushTool(c.id, e.id, chip.label, e.state, kind)) controller.abort();
      },
      onText: (text: string) => {
        if (first) {
          first = false;
          assistantLog(`agente: primeiro texto em ${Date.now() - startedAt} ms`);
        }
        if (!assistant.pushReply(c.id, text)) controller.abort(); // session closed
      },
      onActivity: () => {
        if (!assistant.heartbeat(c.id)) controller.abort();
      },
    };
    if (saving && c.sessionId) {
      const conversation =
        (await findVoiceConversation(db, c.sessionId)) ??
        (await createConversation(db, { title: fallbackTitle(c.text), origin: 'voice', voiceSessionId: c.sessionId }));
      const turn = await runPersistedTurn({
        db,
        conversationId: conversation.id,
        userText: c.text,
        settings,
        source: 'voice',
        voiceSessionId: c.sessionId,
        ...live,
      });
      assistant.markSaved(c.id);
      // A paused turn is answered in the chat: the session says so and offers "Abrir no Edji".
      const result: AgentResult = turn.status === 'approval' ? { status: 'done', reply: VOICE_APPROVAL } : turn;
      return {
        result,
        // A paused turn is titled once it resumes in the chat (`turn`, not the canned voice reply).
        afterReply: () => titleConversation(db, conversation, c.text, turn, { settings, createModel, hooks }),
        hooks,
      };
    }
    const origin = { source: 'voice' as const, voiceSessionId: c.sessionId ?? null };
    const usage = usageRecorder(db, origin);
    const result = await runAgent({ messages: messagesFor(c), settings, onStep: usage.onStep, origin, ...live });
    await usage.flush();
    return { result, hooks };
  } finally {
    clearInterval(poll);
  }
}

/** The session's earlier turns followed by the new transcript. */
export function messagesFor(c: Pick<PendingCommand, 'text' | 'history'>): ChatMessage[] {
  return [...c.history, { role: 'user', content: c.text }];
}

let routineProcessing: Promise<number> | null = null;

/**
 * Runs every queued routine firing (ADR 0005): `run_tool` calls the plugin
 * tool directly; `ask_agent` asks the agent. Single-flight, like the voice
 * commands. Routines run with nobody present, so the agent gets
 * [ROUTINE_INSTRUCTIONS] and only the tools marked `routineAction` (never
 * routines tools, never ones that delete): text from a notification must not
 * be able to create or change routines, or erase data.
 */
export function processPendingRoutineRuns({ long = false }: { long?: boolean } = {}): Promise<number> {
  routineProcessing ??= runRoutines(long).finally(() => {
    routineProcessing = null;
  });
  return routineProcessing;
}

/** Failures worth trying again later instead of giving up. */
const RETRYABLE: string[] = [MESSAGES.offline, MESSAGES.rateLimited];

async function runRoutines(long: boolean): Promise<number> {
  if (!EdjiAssistant) return 0;
  await ensureReady();
  const runs = await EdjiAssistant.pendingRoutineRuns();
  if (runs.length === 0) return 0;
  const hooks = await loadHooks();
  // The model and its tools load only when some firing asks the agent, once per kind of firing.
  const loaded = new Map<string, Promise<[ModelSettings, AgentTool[]]>>();
  for (const run of runs) {
    let report: RoutineReport;
    if (run.kind === 'run_tool') {
      report = await runRoutineTool(run, hooks);
    } else if (run.kind === 'graph') {
      // A graph routine (ADR 0044): interpreted here, with the native steps and actions called back one by one.
      const done = await runGraphRun(run, {
        hooks,
        tool: callRoutineTool,
        agentTools: (h) => agentTools(routineToolFilter(false, false), h),
        deliver: (reply) => deliver({ conversationId: null }, reply),
      });
      if (!done) continue; // waiting: the native queue brings it back
      report = done;
    } else if (run.kind === 'speak') {
      const { openrouterKey } = await loadConnections();
      const deps = { fetch: expoFetch as unknown as typeof globalThis.fetch, key: openrouterKey, save: saveSpeechAudio };
      report = { ...(await runRoutineSpeech(run, EdjiAssistant, deps)), notifyText: null };
    } else {
      // The Edji speaking on its own (ADR 0019) reads only: no routine action, no wake-up of its own, no MCP.
      const own = run.proactive;
      const feed = run.reply === 'feed';
      const key = `${own}:${feed}`;
      if (!loaded.has(key)) loaded.set(key, Promise.all([loadModelSettings(), agentTools(routineToolFilter(own, feed), hooks)]));
      const [settings, tools] = await loaded.get(key)!;
      // Without the Feed (plugin off), a feed firing answers like a conversation one (`deliverPost`).
      const publishes = feed && tools.some((t) => t.name === FEED_PUBLISH);
      const base = own ? PROACTIVE_INSTRUCTIONS : ROUTINE_INSTRUCTIONS;
      const source = own ? ('proactive' as const) : ('routine' as const);
      const usage = usageRecorder(await getDb(), { source });
      const result = await runAgent({
        messages: [{ role: 'user', content: promptFor(run) }],
        settings,
        tools,
        instructions: publishes ? await feedInstructions(base) : base,
        createModel,
        onStep: usage.onStep,
        hooks,
        origin: { source, routineRunId: run.id, ...(publishes && long ? { longRun: true } : {}) },
        ...(publishes && long ? { maxSteps: FEED_MAX_STEPS } : {}),
      });
      await usage.flush();
      report = routineReport(run, result);
      if (result.status === 'done' && run.reply === 'feed') report = { ...report, ...(await deliverPost(run, result.reply)) };
      if (result.status === 'done' && run.reply === 'conversation') report = { ...report, ...(await deliver(run, result.reply)) };
    }
    await EdjiAssistant.completeRoutineRun(run.id, report.outcome, report.detail, report.notifyText, report.link ?? null);
    assistantLog(`rotina: execução ${run.id} → ${report.outcome}`);
  }
  await hooks.flush();
  return runs.length;
}

/** Routine id of the agent's wake-ups (ADR 0019), as the native queue stores them. */
export const WAKE_ROUTINE_ID = 'edji:wake';

/**
 * Tools of a proactive turn (ADR 0019): reading only, on the device or a
 * public page (ADR 0030), never a plugin of routines (no wake-up of its own).
 */
export function proactiveTool(tool: Tool<any>, pluginId: string): boolean {
  return (tool.readOnly === true || tool.web === true) && pluginId !== 'routines';
}

/** The tool that writes a post (ADR 0030); only the chat and firings with reply `feed` get it. */
export const FEED_PUBLISH = 'feed.publish';

/** Tools only a feed firing gets on top of its usual ones. */
function feedOnly(name: string): boolean {
  return name === FEED_PUBLISH;
}

/**
 * Tools of an `ask_agent` firing. A routine of the person gets the routine
 * actions; one of the Edji's own, the proactive ones. A firing with reply
 * `feed` also gets the public sources, the Feed's history and `feed.publish`,
 * but never the person's other data in a routine of the person: its prompt
 * may carry a notification's text, which must not send memories to a search.
 */
export function routineToolFilter(proactive: boolean, feed: boolean): (tool: Tool<any>, pluginId: string) => boolean {
  if (proactive) return (t, id) => proactiveTool(t, id) || (feed && feedOnly(t.name));
  if (!feed) return (t) => t.routineAction === true;
  return (t, id) => id !== 'routines' && (t.routineAction === true || t.web === true || (id === 'feed' && (t.readOnly === true || feedOnly(t.name))));
}

/**
 * Steps of a Feed firing with time (ADR 0031): reading what was published,
 * the data sources, a deep search or two, the post and a retry if
 * `feed.publish` sends it back. Without time (the 60 s task) it keeps [MAX_STEPS].
 */
export const FEED_MAX_STEPS = 16;

/** A feed firing's instructions: the routine's, the Feed's and what the person voted on recent posts (Figma 5l). */
async function feedInstructions(base: string): Promise<string> {
  const votes = await votesSince(await getDb(), Date.now() - TASTE_DAYS * 86_400_000).catch(() => []);
  const taste = tasteText(votes);
  return `${base} ${FEED_INSTRUCTIONS}${taste ? ` ${taste}` : ''}`;
}

/** Added to a feed firing's instructions (ADR 0030). */
export const FEED_INSTRUCTIONS = [
  'Desta vez a resposta é um post no Feed do Edji, que a pessoa lê depois, como um artigo.',
  'Junte os dados com as ferramentas e publique exatamente um post com feed__publish; depois responda só "Publicado.".',
  'Veja antes com feed__recent o que já saiu e não repita: sem novidade, publique um post curto dizendo isso.',
  // ADR 0031: explain, don't list. The deep search is there only when the person turned on Pesquisa and put in the key.
  'Para notícias e assuntos, se research__deep estiver entre as ferramentas, use-o (quick por item de um resumo, standard para o assunto principal) em vez de só manchetes;',
  'sem ele, use feed__news e diga só o que as manchetes permitem.',
  // ADR 0032: short or long by the subject; a long post explains from zero.
  'Escolha o tamanho pelo assunto: curto (3 a 8 blocos) para notícia simples; longo (15 a 40 blocos, como um post de blog) para assunto difícil ou quando o pedido disser "explica" ou "a fundo".',
  'No longo, escreva para quem nunca ouviu falar, com um heading por seção: o problema do zero com um exemplo, por que importa, a ideia da solução (intuição, depois o mecanismo), o que mudou e o que ainda falta; a linha do tempo é só apoio.',
  'Explique, não liste: defina termos difíceis na primeira vez; cada parágrafo conta o fato com as próprias palavras, nunca "segundo fulano" ou uma lista de links.',
  'Quando houver um processo, uma causa e efeito, uma estrutura, uma comparação ou um sistema, mostre num bloco diagram: mande só a estrutura (caixas curtas, setas, zonas) e o app desenha.',
  'Em sources, ponha as fontes que você usou, na ordem do dossiê; cada bloco text com fatos leva cite com os números delas.',
  'O título diz a novidade; o resumo cabe em duas frases; use a imagem que a fonte trouxe na miniatura, ou um número.',
  'Respeite os tamanhos de cada campo do schema. Use só o que as ferramentas trouxeram; nunca invente números, notícias nem links. Se feed__publish recusar, ele lista todos os problemas: corrija todos e publique de novo, sem trocar o tipo do bloco.',
].join(' ');

/** A wake-up carries the person's own request; the model writes the reminder from it. */
export function promptFor(run: Pick<AgentRoutineRun, 'routineId' | 'prompt'>): string {
  if (run.routineId !== WAKE_ROUTINE_ID) return run.prompt;
  return `Lembrete que a pessoa pediu para receber agora: “${run.prompt}”. Escreva o lembrete em uma ou duas frases.`;
}

/** Longest notification text for a reply delivered to a conversation; the whole reply is in the chat. */
const MAX_NOTIFY_LENGTH = 180;

/**
 * Puts the agent's reply in a conversation (ADR 0019): the one a wake-up was
 * asked in, if it still exists, else the Edji's own. The notification shows
 * the start and opens the conversation.
 */
async function deliver(run: Pick<AgentRoutineRun, 'conversationId'>, reply: string): Promise<Pick<RoutineReport, 'notifyText' | 'link'>> {
  const db = await getDb();
  const asked = run.conversationId ? await getConversation(db, run.conversationId) : null;
  const conversation = asked ?? (await edjiConversation(db));
  await addMessage(db, conversation.id, { role: 'assistant', status: 'done', parts: [{ type: 'text', text: reply }] });
  const notifyText = reply.length > MAX_NOTIFY_LENGTH ? `${reply.slice(0, MAX_NOTIFY_LENGTH - 1).trimEnd()}…` : reply;
  return { notifyText, link: `edji://chat/${conversation.id}` };
}

/**
 * Ties a feed firing to its post (ADR 0030): the notification shows the
 * post's title and opens it. A firing that published nothing answers in the
 * Edji's conversation instead, so the person still gets it.
 */
async function deliverPost(run: AgentRoutineRun, reply: string): Promise<Pick<RoutineReport, 'notifyText' | 'link'>> {
  const post = await postByRun(await getDb(), run.id).catch(() => null);
  if (!post) return deliver(run, reply);
  emitChanged('feed');
  return { notifyText: post.title, link: `edji://feed/${post.id}` };
}

export type RoutineReport = {
  outcome: 'done' | 'failed' | 'blocked' | 'retry';
  detail: string;
  notifyText: string | null;
  /** `edji://...` opened by tapping the notification. */
  link?: string | null;
};

/** Longest tool reply kept in the run log. */
const MAX_DETAIL_LENGTH = 120;

/**
 * Calls the tool of a `run_tool` firing. Checked again here: the plugin may
 * have been turned off, or the tool unmarked, since the routine was saved.
 * Goes through the tool hooks like any agent call (ADR 0011).
 */
export async function runRoutineTool(run: Pick<RoutineToolRun, 'id' | 'tool' | 'args'>, hooks: HookDispatcher = NO_HOOKS): Promise<RoutineReport> {
  const states = await loadPluginStates(await getDb());
  const plugin = enabledPlugins(PLUGINS, states).find((p) => p.tools?.some((t) => t.name === run.tool && t.routineAction));
  const tool = plugin?.tools?.find((t) => t.name === run.tool);
  if (!plugin || !tool) return { outcome: 'blocked', detail: `${run.tool} não está disponível (plugin desligado?)`, notifyText: null };
  try {
    const call = { callId: `routine-${run.id}`, origin: { source: 'routine' as const, routineRunId: run.id } };
    const result = await withHooks(tool, hooks).run(run.args, await contextFor(plugin.id), call);
    // A success reply may quote the notification ("gasto em PADARIA X"), so the run log keeps a generic detail.
    if (result.ok) return { outcome: 'done', detail: `${run.tool}: feito`, notifyText: result.notify ?? null };
    return { outcome: 'failed', detail: result.reply.slice(0, MAX_DETAIL_LENGTH), notifyText: null };
  } catch {
    return { outcome: 'failed', detail: `Algo falhou em ${run.tool}`, notifyText: null };
  }
}

/**
 * Calls a routine tool and returns its reply too (a graph node reads it as `text`). Same checks as [runRoutineTool]:
 * the plugin may be off or the tool unmarked by now.
 */
export async function callRoutineTool(
  run: { id: number; tool: string; args: Record<string, unknown> },
  hooks: HookDispatcher = NO_HOOKS,
): Promise<{ ok: boolean; reply: string; notify?: string | null; blocked?: boolean }> {
  const states = await loadPluginStates(await getDb());
  const plugin = enabledPlugins(PLUGINS, states).find((p) => p.tools?.some((t) => t.name === run.tool && t.routineAction));
  const tool = plugin?.tools?.find((t) => t.name === run.tool);
  if (!plugin || !tool) return { ok: false, blocked: true, reply: `${run.tool} não está disponível (plugin desligado?)` };
  try {
    const call = { callId: `routine-${run.id}`, origin: { source: 'routine' as const, routineRunId: run.id } };
    const result = await withHooks(tool, hooks).run(run.args, await contextFor(plugin.id), call);
    return { ok: result.ok, reply: result.reply, notify: result.notify ?? null };
  } catch {
    return { ok: false, reply: `Algo falhou em ${run.tool}` };
  }
}

/**
 * How an `ask_agent` firing ended. The detail goes to the run log, so it
 * never carries the agent's reply (which may quote the notification).
 */
export function routineReport(run: Pick<AgentRoutineRun, 'reply'>, result: AgentResult): RoutineReport {
  switch (result.status) {
    case 'done':
      return { outcome: 'done', detail: 'Agente respondeu', notifyText: run.reply === 'notify' ? result.reply : null };
    case 'setup':
      return { outcome: 'blocked', detail: result.reply, notifyText: null };
    case 'cancelled':
      return { outcome: 'retry', detail: 'Interrompida', notifyText: null };
    case 'approval':
      // Routines never get tools that ask (ADR 0013); kept for the exhaustive switch.
      return { outcome: 'blocked', detail: 'Pediu aprovação sem ninguém presente', notifyText: null };
    case 'failed':
      return RETRYABLE.includes(result.reply)
        ? { outcome: 'retry', detail: result.reply, notifyText: null }
        : { outcome: 'failed', detail: result.reply, notifyText: null };
  }
}
