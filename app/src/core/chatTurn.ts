import type { SQLiteDatabase } from 'expo-sqlite';
import { INTERRUPTED_TOOL, runAgent, type AgentResult, type AgentTool, type AssistantPart, type ChatMessage, type ToolEvent } from '@/agent/agent';
import { classify, cleanNote, KEEP_FULL_TURNS, loadForModel, type Attachment, type AttachmentReader, type ModelAttachment } from '@/agent/attachments';
import type { HookDispatcher } from '@/agent/hooks';
import { describeAttachment, generateTitle } from '@/agent/light';
import type { CreateModel } from '@/agent/providers';
import type { ModelSettings } from '@/agent/settings';
import type { ActionPart } from './a2ui/types';
import {
  addMessage,
  expireApprovals,
  historyFor,
  loadMessages,
  messageAttachments,
  savePart,
  setAttachmentNote,
  setMessageStamp,
  setMessageStatus,
  settleTitle,
  userContent,
  type ChatPart,
  type Conversation,
  type MessageStatus,
  type StoredMessage,
  waitingApprovals,
} from './chatStore';
import { recordStep, usageRecorder } from './usage';

/** How often a growing text is written to the database while it streams. */
export const TEXT_SAVE_MS = 250;

export type TurnInput = {
  db: SQLiteDatabase;
  conversationId: number;
  userText: string;
  /** Files added to this message, already copied into the app. */
  attachments?: Attachment[];
  /** A button tapped on a screen (ADR 0016): the turn is that tap, shown as its label. */
  action?: ActionPart;
  /** Reads the stored files for the model. */
  reader?: AttachmentReader;
  settings: ModelSettings;
  createModel: CreateModel;
  instructions?: string;
  tools?: AgentTool[];
  /** Plugin hooks (ADR 0011); the tools must be wrapped by the same dispatcher. */
  hooks?: HookDispatcher;
  signal?: AbortSignal;
  /** The reply's parts so far, after every change: for the chat screen. */
  onParts?(parts: AssistantPart[]): void;
  /** The stored id of the user message, before the reply starts: the screen hides stored rows from it on while it shows the live turn. */
  onStored?(userMessageId: number): void;
  /** Same as [runAgent]'s, for the voice session. */
  onText?(textSoFar: string): void;
  onActivity?(): void;
  onToolEvent?(event: ToolEvent): void;
  /** Where the turn's model steps are counted (ADR 0008): the text chat, or a voice session with its id. */
  source?: 'chat' | 'voice';
  voiceSessionId?: string | null;
  now?(): number;
};

export type TurnResult = AgentResult & { messageId: number };

/** A paused reply to continue (ADR 0013): every waiting call of [messageId] already has the person's answer. */
export type ResumeInput = Omit<TurnInput, 'userText' | 'attachments' | 'action' | 'onStored'> & { messageId: number };

/**
 * One persisted turn, for the chat screen and the voice session alike: stores
 * the user message, runs the agent on the stored history (tools included),
 * and saves the reply as it streams, text and tool calls in order. Our own
 * error replies are stored with their status, so they show but never go
 * back to the model. Never throws for model or network trouble. Calls still
 * waiting for approval in this conversation expire first: the person moved on.
 */
export async function runPersistedTurn(input: TurnInput): Promise<TurnResult> {
  const { db, conversationId, userText } = input;
  const now = input.now ?? Date.now;
  const attachments = input.attachments ?? [];
  await expireApprovals(db, conversationId);
  const stored = await loadMessages(db, conversationId);
  const history = historyFor(stored, await earlierAttachments(stored, input.reader, KEEP_FULL_TURNS));
  const current = input.reader && attachments.length ? await loadForModel(attachments, input.reader, true) : [];
  const userParts: ChatPart[] = [
    ...attachments.map((a): ChatPart => ({ type: 'attachment', ...a })),
    ...(userText ? [{ type: 'text' as const, text: userText }] : []),
    ...(input.action ? [input.action] : []),
  ];
  const userMessageId = await addMessage(db, conversationId, { role: 'user', status: 'done', parts: userParts, now: now() });
  input.onStored?.(userMessageId);
  const messageId = await addMessage(db, conversationId, { role: 'assistant', status: 'streaming', parts: [], now: now() });
  const messages: ChatMessage[] = [...history, { role: 'user', content: userContent(userParts), ...(current.length ? { attachments: current } : {}) }];
  return streamReply(withAttachmentTool(input, stored, KEEP_FULL_TURNS), messageId, messages, [], userMessageId);
}

/**
 * Continues a reply that paused for approval (ADR 0013), into the same
 * message: the answered calls run (or are refused) and the model goes on.
 * Returns null when the message is not paused or still has a call waiting.
 */
export async function resumePersistedTurn(input: ResumeInput): Promise<TurnResult | null> {
  const { db, conversationId, messageId } = input;
  const stored = await loadMessages(db, conversationId);
  const at = stored.findIndex((m) => m.id === messageId);
  const paused = stored[at];
  if (!paused || paused.role !== 'assistant' || paused.status !== 'approval' || waitingApprovals(paused.parts).length) return null;
  const upTo = stored.slice(0, at + 1);
  // The turn being resumed is part of [upTo]: its own message counts as the current one.
  const messages = historyFor(upTo, await earlierAttachments(upTo, input.reader, KEEP_FULL_TURNS + 1));
  await setMessageStatus(db, messageId, 'streaming');
  const parts = paused.parts.filter((p): p is AssistantPart => p.type === 'text' || p.type === 'tool');
  const asked = upTo.findLast((m) => m.role === 'user');
  return streamReply(withAttachmentTool(input, upTo, KEEP_FULL_TURNS + 1), messageId, messages, parts, asked?.id);
}

/**
 * Earlier turns' files for the model: text files in full; images and PDFs in
 * full for the last [fullTurns] user messages, and as a note (with the ref
 * `attachments.read` takes) before that, so they are paid for a few times, not forever.
 */
async function earlierAttachments(stored: StoredMessage[], reader: AttachmentReader | undefined, fullTurns: number): Promise<Map<number, ModelAttachment[]>> {
  const earlier = new Map<number, ModelAttachment[]>();
  if (!reader) return earlier;
  const users = stored.filter((m) => m.role === 'user');
  for (const [i, m] of users.entries()) {
    const files = messageAttachments(m.parts);
    if (files.length) earlier.set(m.id, await loadForModel(files, reader, i >= users.length - fullTurns, String(m.id)));
  }
  return earlier;
}

/** The images and PDFs that went back as a note, by the ref in that note. */
export function readableAttachments(stored: StoredMessage[], fullTurns: number): Map<string, Attachment> {
  const out = new Map<string, Attachment>();
  const users = stored.filter((m) => m.role === 'user');
  for (const [i, m] of users.entries()) {
    if (i >= users.length - fullTurns) continue;
    for (const [at, a] of messageAttachments(m.parts).entries()) {
      const kind = classify(a.name, a.mime);
      if (kind === 'image' || kind === 'pdf') out.set(`${m.id}.${at}`, a);
    }
  }
  return out;
}

/** Name of the core tool that loads an earlier attachment again. */
export const ATTACHMENTS_READ = 'attachments.read';

/**
 * `attachments.read`: loads an image or PDF of an earlier turn again, for
 * this reply only (the agent shows it in the next step and never stores it).
 * Offered only when some file of the conversation went back as a note.
 */
export function attachmentTool(files: Map<string, Attachment>, reader: AttachmentReader): AgentTool | null {
  if (files.size === 0) return null;
  return {
    name: ATTACHMENTS_READ,
    description:
      'Carrega de novo uma imagem ou PDF que a pessoa anexou antes nesta conversa, para responder sobre o conteúdo. ' +
      'Use só quando a nota do anexo não bastar; o id está na nota ("[Anexo enviado antes: ...]").',
    parameters: { type: 'object', properties: { id: { type: 'string', description: 'O id do anexo, como "12.0".' } }, required: ['id'] },
    async execute(params) {
      const id = typeof params.id === 'string' ? params.id.trim() : '';
      const file = files.get(id);
      if (!file) return { ok: false, reply: 'Não achei esse anexo nesta conversa.' };
      const [loaded] = await loadForModel([file], reader, true);
      if (!loaded || loaded.type === 'omitted') return { ok: false, reply: `O arquivo ${file.name} não está mais no aparelho.` };
      return { ok: true, reply: `Carreguei ${file.name}; ele vem logo abaixo.`, files: [loaded] };
    },
  };
}

/** [input] with `attachments.read` added to its tools when the history has files to read again. */
function withAttachmentTool<T extends { tools?: AgentTool[]; reader?: AttachmentReader }>(input: T, stored: StoredMessage[], fullTurns: number): T {
  if (!input.reader) return input;
  const tool = attachmentTool(readableAttachments(stored, fullTurns), input.reader);
  return tool ? { ...input, tools: [...(input.tools ?? []), tool] } : input;
}

/**
 * Writes a one-line note on each image and PDF of a user message (ADR 0009,
 * emenda), from the light model, once, after the reply: later turns that no
 * longer send the file send the note. Best effort; a file without a note just
 * goes back by its name.
 */
export async function describeAttachments(
  db: SQLiteDatabase,
  userMessageId: number,
  attachments: Attachment[],
  reader: AttachmentReader,
  deps: { settings: ModelSettings; createModel: CreateModel; hooks?: HookDispatcher; conversationId?: number },
): Promise<void> {
  for (const a of attachments) {
    const kind = classify(a.name, a.mime);
    if ((kind !== 'image' && kind !== 'pdf') || a.note) continue;
    const [loaded] = await loadForModel([a], reader, true);
    if (!loaded || (loaded.type !== 'image' && loaded.type !== 'pdf')) continue;
    const origin = { source: 'attachment' as const, conversationId: deps.conversationId ?? null, messageId: userMessageId };
    const usage = usageRecorder(db, origin);
    const note = cleanNote(await describeAttachment(loaded, { ...deps, origin, onStep: usage.onStep }));
    await usage.flush();
    if (note) await setAttachmentNote(db, userMessageId, a.uri, note);
  }
}

/** Runs the agent on [messages] and saves its reply into [messageId] as it streams, after the [initial] parts. */
async function streamReply(
  input: Omit<TurnInput, 'userText' | 'attachments' | 'action' | 'onStored'>,
  messageId: number,
  messages: ChatMessage[],
  initial: AssistantPart[],
  userMessageId?: number,
): Promise<TurnResult> {
  const { db, conversationId } = input;
  const now = input.now ?? Date.now;

  // Writes run one after another: a slow text save must not land after the tool that followed it.
  let queue: Promise<void> = Promise.resolve();
  const write = (fn: () => Promise<void>) => {
    queue = queue.then(fn).catch(() => {});
  };

  const parts: AssistantPart[] = initial.slice();
  let streamed = ''; // the whole text of this run so far
  let consumed = 0; // characters of [streamed] already in closed text parts
  let openText: number | null = null; // index of the text part still growing
  let textTimer: ReturnType<typeof setTimeout> | null = null;
  const saveText = () => {
    textTimer = null;
    if (openText === null) return;
    const seq = openText;
    const part = parts[seq];
    write(() => savePart(db, messageId, seq, part));
  };
  const changed = () => input.onParts?.(parts.slice());
  const origin = { source: input.source ?? 'chat', conversationId, messageId, voiceSessionId: input.voiceSessionId ?? null };

  const result = await runAgent({
    messages,
    settings: input.settings,
    createModel: input.createModel,
    instructions: input.instructions,
    tools: input.tools,
    signal: input.signal,
    onActivity: input.onActivity,
    hooks: input.hooks,
    origin,
    ...(input.now ? { now: input.now } : {}),
    onStamp: (stamp) => {
      if (userMessageId !== undefined) write(() => setMessageStamp(db, userMessageId, stamp));
    },
    onStep: (m) => {
      const at = now();
      write(() => recordStep(db, origin, m, at));
    },
    onText: (full) => {
      streamed = full;
      const text = full.slice(consumed);
      if (openText === null) {
        if (!text.trim()) return;
        openText = parts.length;
        parts.push({ type: 'text', text });
      } else {
        parts[openText] = { type: 'text', text };
      }
      textTimer ??= setTimeout(saveText, TEXT_SAVE_MS);
      changed();
      input.onText?.(full);
    },
    onToolEvent: (e) => {
      const at = parts.findIndex((p) => p.type === 'tool' && p.id === e.id);
      if (at === -1) {
        // A tool call closes the text before it; later text starts a new part.
        if (openText !== null) {
          if (textTimer) clearTimeout(textTimer);
          saveText();
          openText = null;
        }
        consumed = Math.max(consumed, streamed.length);
      }
      const seq = at === -1 ? parts.length : at;
      const part: AssistantPart = { type: 'tool', ...e };
      parts[seq] = part;
      write(() => savePart(db, messageId, seq, part));
      changed();
      input.onToolEvent?.(e);
    },
  });

  if (textTimer) clearTimeout(textTimer);
  saveText();
  // Trimmed reply replaces the last text part; errors are shown as the reply.
  if (result.status === 'done' && openText !== null) {
    parts[openText] = { type: 'text', text: (parts[openText] as { text: string }).text.trimEnd() };
    const seq = openText;
    const part = parts[seq];
    write(() => savePart(db, messageId, seq, part));
  } else if (result.status === 'failed' || result.status === 'setup') {
    const seq = parts.length;
    const part: AssistantPart = { type: 'text', text: result.reply };
    parts.push(part);
    write(() => savePart(db, messageId, seq, part));
  }
  if (result.status !== 'approval') {
    // A resume that was cut off or failed: an answered call that never ran must not replay its approval on a later turn.
    parts.forEach((p, seq) => {
      if (p.type !== 'tool' || p.state !== 'approval') return;
      const part: AssistantPart = { type: 'tool', id: p.id, name: p.name, input: p.input, state: 'failed', output: INTERRUPTED_TOOL };
      parts[seq] = part;
      write(() => savePart(db, messageId, seq, part));
    });
  }
  const status: MessageStatus = result.status;
  write(() => setMessageStatus(db, messageId, status));
  await queue;
  changed();
  return { ...result, messageId };
}

/**
 * Gives a conversation its title after the first answered turn: the light
 * model's, or the first words for good. Only while the title is `pending`.
 */
export async function titleConversation(
  db: SQLiteDatabase,
  conversation: Pick<Conversation, 'id' | 'titleStatus'>,
  userText: string,
  result: AgentResult,
  deps: { settings: ModelSettings; createModel: CreateModel; hooks?: HookDispatcher },
): Promise<void> {
  if (conversation.titleStatus !== 'pending' || result.status !== 'done') return;
  const origin = { source: 'title' as const, conversationId: conversation.id };
  const usage = usageRecorder(db, origin);
  const title = await generateTitle(userText, result.reply, { ...deps, origin, onStep: usage.onStep });
  await usage.flush();
  await settleTitle(db, conversation.id, title);
}
