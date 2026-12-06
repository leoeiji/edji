import type { SQLiteDatabase } from 'expo-sqlite';
import { UNANSWERED_TOOL, type AssistantPart, type ChatMessage, type ToolApproval, type ToolPart } from '@/agent/agent';
import type { AttachmentPart, ModelAttachment } from '@/agent/attachments';
import { actionText } from './a2ui/text';
import type { ActionPart } from './a2ui/types';
import { fromEnvelope, toEnvelope } from './a2ui/validate';
import { removeFiles } from './attachmentFiles';
import { emitChanged } from './events';
import type { Migration } from './plugin';

/** Schema id of the chat tables in `plugin_schema`; the `_` keeps it apart from plugin ids. */
export const CHAT_SCHEMA_ID = '_chat';

/** Topic of `onChanged` for the conversation list (new, renamed, titled, deleted, touched). */
export const CHAT_TOPIC = '_chat';

/**
 * Conversations, kept on the phone only (ADR 0006). A message's content is
 * its parts, in stream order: text and tool calls. A user message is a single
 * text part.
 */
export const CHAT_MIGRATIONS: Migration[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE chat_conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        title_status TEXT NOT NULL,
        origin TEXT NOT NULL,
        voice_session_id TEXT UNIQUE,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX chat_messages_conversation ON chat_messages(conversation_id, id);
      CREATE TABLE chat_parts (
        message_id INTEGER NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        type TEXT NOT NULL,
        text TEXT,
        tool_call_id TEXT,
        tool_name TEXT,
        input_json TEXT,
        output TEXT,
        state TEXT,
        duration_ms INTEGER,
        PRIMARY KEY (message_id, seq)
      );
      CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `,
  },
  {
    // Attachments (ADR 0009): a part of type `attachment` points at a file of the app.
    version: 2,
    sql: `
      ALTER TABLE chat_parts ADD COLUMN att_kind TEXT;
      ALTER TABLE chat_parts ADD COLUMN att_uri TEXT;
      ALTER TABLE chat_parts ADD COLUMN att_name TEXT;
      ALTER TABLE chat_parts ADD COLUMN att_mime TEXT;
      ALTER TABLE chat_parts ADD COLUMN att_size INTEGER;
    `,
  },
  {
    // Tool calls that wait for the person's approval (ADR 0013): the SDK's approval id and the answer.
    version: 3,
    sql: `
      ALTER TABLE chat_parts ADD COLUMN approval_id TEXT;
      ALTER TABLE chat_parts ADD COLUMN approval_decision TEXT;
    `,
  },
  {
    // Screens (ADR 0016): the `createSurface` a tool drew, and the person's taps (`action` parts of a user message).
    version: 4,
    sql: `ALTER TABLE chat_parts ADD COLUMN surface_json TEXT;`,
  },
  {
    // Undo (ADR 0020): how to take a tool's change back, and whether the person did.
    version: 5,
    sql: `ALTER TABLE chat_parts ADD COLUMN undo_json TEXT;`,
  },
  {
    // Attachment notes (ADR 0009, emenda): one line on what an image or PDF holds, for the turns that no longer send it.
    version: 6,
    sql: `ALTER TABLE chat_parts ADD COLUMN att_note TEXT;`,
  },
  {
    // The "Agora" line (and the plugins' context) a user message went to the model with: sent the same on later
    // turns, so the provider's prompt cache keeps the whole history and not just what came before it.
    version: 7,
    sql: `ALTER TABLE chat_messages ADD COLUMN model_stamp TEXT;`,
  },
];

/** A stored part: what the assistant says and does, a file the user attached, or a button they tapped. */
export type ChatPart = AssistantPart | AttachmentPart | ActionPart;

/** `edji`: the fixed conversation where the Edji speaks on its own (ADR 0019); there is at most one. */
export type ConversationOrigin = 'app' | 'voice' | 'edji';

/**
 * Where the title came from. `pending`: the first words, waiting for the light
 * model; `done`: the light model's; `local`: the first words for good (no
 * light model or it failed); `manual`: the user's, never overwritten.
 */
export type TitleStatus = 'pending' | 'done' | 'local' | 'manual';

export type Conversation = {
  id: number;
  title: string;
  titleStatus: TitleStatus;
  origin: ConversationOrigin;
  voiceSessionId: string | null;
  createdAt: number;
  updatedAt: number;
};

/** `setup`: the turn needs a fix in the settings (key or model). `approval`: paused on a tool call that waits for the person (ADR 0013). */
export type MessageStatus = 'streaming' | 'done' | 'failed' | 'cancelled' | 'setup' | 'approval';

export type StoredMessage = {
  id: number;
  role: 'user' | 'assistant';
  status: MessageStatus;
  createdAt: number;
  parts: ChatPart[];
  /** User messages: the lines the model read before the text (see migration 7). */
  stamp?: string;
};

type ConversationRow = {
  id: number;
  title: string;
  title_status: TitleStatus;
  origin: ConversationOrigin;
  voice_session_id: string | null;
  created_at: number;
  updated_at: number;
};

const toConversation = (r: ConversationRow): Conversation => ({
  id: r.id,
  title: r.title,
  titleStatus: r.title_status,
  origin: r.origin,
  voiceSessionId: r.voice_session_id,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export async function createConversation(
  db: SQLiteDatabase,
  { title, origin, voiceSessionId = null, now = Date.now() }: { title: string; origin: ConversationOrigin; voiceSessionId?: string | null; now?: number },
): Promise<Conversation> {
  const r = await db.runAsync(
    'INSERT INTO chat_conversations (title, title_status, origin, voice_session_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    title,
    'pending',
    origin,
    voiceSessionId,
    now,
    now,
  );
  emitChanged(CHAT_TOPIC);
  return { id: r.lastInsertRowId, title, titleStatus: 'pending', origin, voiceSessionId, createdAt: now, updatedAt: now };
}

export async function getConversation(db: SQLiteDatabase, id: number): Promise<Conversation | null> {
  const r = await db.getFirstAsync<ConversationRow>('SELECT * FROM chat_conversations WHERE id = ?', id);
  return r ? toConversation(r) : null;
}

/** The conversation saved from a voice session, if any. */
export async function findVoiceConversation(db: SQLiteDatabase, sessionId: string): Promise<Conversation | null> {
  const r = await db.getFirstAsync<ConversationRow>('SELECT * FROM chat_conversations WHERE voice_session_id = ?', sessionId);
  return r ? toConversation(r) : null;
}

/** Title of the Edji's own conversation (ADR 0019). */
export const EDJI_CONVERSATION_TITLE = 'Edji';

/**
 * The fixed conversation where the Edji speaks on its own (ADR 0019): the
 * morning brief, reminders, moments. Created on first use, titled for good.
 */
export async function edjiConversation(db: SQLiteDatabase, now = Date.now()): Promise<Conversation> {
  const r = await db.getFirstAsync<ConversationRow>("SELECT * FROM chat_conversations WHERE origin = 'edji' ORDER BY id LIMIT 1");
  if (r) return toConversation(r);
  const c = await createConversation(db, { title: EDJI_CONVERSATION_TITLE, origin: 'edji', now });
  await db.runAsync("UPDATE chat_conversations SET title_status = 'manual' WHERE id = ?", c.id);
  return { ...c, titleStatus: 'manual' };
}

/** Most recently active first. */
export async function listConversations(db: SQLiteDatabase): Promise<Conversation[]> {
  const rows = await db.getAllAsync<ConversationRow>('SELECT * FROM chat_conversations ORDER BY updated_at DESC, id DESC');
  return rows.map(toConversation);
}

/** The user's title wins for good: the light model never overwrites it. Blank keeps the old one. */
export async function renameConversation(db: SQLiteDatabase, id: number, title: string): Promise<void> {
  const clean = title.trim();
  if (!clean) return;
  await db.runAsync("UPDATE chat_conversations SET title = ?, title_status = 'manual' WHERE id = ?", clean, id);
  emitChanged(CHAT_TOPIC);
}

/**
 * Stores the light model's title, or settles on the first words when it gave
 * none. Only while the title is still `pending`, so a rename in the meantime
 * is kept.
 */
export async function settleTitle(db: SQLiteDatabase, id: number, title: string | null): Promise<void> {
  if (title) {
    await db.runAsync("UPDATE chat_conversations SET title = ?, title_status = 'done' WHERE id = ? AND title_status = 'pending'", title, id);
  } else {
    await db.runAsync("UPDATE chat_conversations SET title_status = 'local' WHERE id = ? AND title_status = 'pending'", id);
  }
  emitChanged(CHAT_TOPIC);
}

/** Deletes the conversation with its messages and tool calls. There is no undo. */
export async function deleteConversation(db: SQLiteDatabase, id: number): Promise<void> {
  const files = await attachmentUris(db, id);
  await db.runAsync('DELETE FROM chat_conversations WHERE id = ?', id);
  await removeFiles(files);
  emitChanged(CHAT_TOPIC);
}

export async function deleteAllConversations(db: SQLiteDatabase): Promise<void> {
  const files = await attachmentUris(db, null);
  await db.runAsync('DELETE FROM chat_conversations');
  await removeFiles(files);
  emitChanged(CHAT_TOPIC);
}

/** The files attached in a conversation (or in all of them), to delete with it. */
async function attachmentUris(db: SQLiteDatabase, conversationId: number | null): Promise<string[]> {
  const rows = await db.getAllAsync<{ att_uri: string }>(
    `SELECT p.att_uri FROM chat_parts p JOIN chat_messages m ON m.id = p.message_id
     WHERE p.type = 'attachment' AND p.att_uri IS NOT NULL AND (? IS NULL OR m.conversation_id = ?)`,
    conversationId,
    conversationId,
  );
  return rows.map((r) => r.att_uri);
}

/** Adds a message with its parts so far and moves the conversation to the top of the list. */
export async function addMessage(
  db: SQLiteDatabase,
  conversationId: number,
  { role, status, parts, now = Date.now() }: { role: 'user' | 'assistant'; status: MessageStatus; parts: ChatPart[]; now?: number },
): Promise<number> {
  const r = await db.runAsync(
    'INSERT INTO chat_messages (conversation_id, role, status, created_at) VALUES (?, ?, ?, ?)',
    conversationId,
    role,
    status,
    now,
  );
  for (let i = 0; i < parts.length; i++) await savePart(db, r.lastInsertRowId, i, parts[i]);
  await db.runAsync('UPDATE chat_conversations SET updated_at = ? WHERE id = ?', now, conversationId);
  emitChanged(CHAT_TOPIC);
  return r.lastInsertRowId;
}

/** Writes part [seq] of a message, replacing what was there (a growing text, a tool that finished). */
export async function savePart(db: SQLiteDatabase, messageId: number, seq: number, part: ChatPart): Promise<void> {
  const tool = part.type === 'tool' ? part : null;
  const file = part.type === 'attachment' ? part : null;
  // A tap reuses the tool columns: the screen's id, the event's name and its context.
  const tap = part.type === 'action' ? part : null;
  await db.runAsync(
    `INSERT OR REPLACE INTO chat_parts
       (message_id, seq, type, text, tool_call_id, tool_name, input_json, output, state, duration_ms, att_kind, att_uri, att_name, att_mime, att_size,
        approval_id, approval_decision, surface_json, undo_json, att_note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    messageId,
    seq,
    part.type,
    part.type === 'text' ? part.text : (tap?.label ?? null),
    tool?.id ?? tap?.surfaceId ?? null,
    tool?.name ?? tap?.name ?? null,
    tool ? JSON.stringify(tool.input) : tap?.context ? JSON.stringify(tap.context) : null,
    tool?.output ?? null,
    tool?.state ?? null,
    tool?.durationMs ?? null,
    file?.kind ?? null,
    file?.uri ?? null,
    file?.name ?? null,
    file?.mime ?? null,
    file?.size ?? null,
    tool?.approval?.id ?? null,
    tool?.approval?.decision ?? null,
    tool?.surface ? toEnvelope(tool.surface) : null,
    tool?.undo ? JSON.stringify(tool.undo) : null,
    file?.note ?? null,
  );
}

/** Stores the light model's note on an attachment of a user message, found by its file. */
export async function setAttachmentNote(db: SQLiteDatabase, messageId: number, uri: string, note: string): Promise<void> {
  await db.runAsync("UPDATE chat_parts SET att_note = ? WHERE message_id = ? AND type = 'attachment' AND att_uri = ?", note, messageId, uri);
}

export async function setMessageStatus(db: SQLiteDatabase, messageId: number, status: MessageStatus): Promise<void> {
  await db.runAsync('UPDATE chat_messages SET status = ? WHERE id = ?', status, messageId);
}

/**
 * Turns left `streaming` by an app that died mid-reply into `cancelled`, and
 * their running tools (or answered calls that were resuming) into cut-off ones. Called once when the app opens.
 */
export async function closeInterruptedMessages(db: SQLiteDatabase): Promise<void> {
  await db.runAsync(
    "UPDATE chat_parts SET state = 'failed' WHERE state IN ('running', 'approval') AND message_id IN (SELECT id FROM chat_messages WHERE status = 'streaming')",
  );
  await db.runAsync("UPDATE chat_messages SET status = 'cancelled' WHERE status = 'streaming'");
}

type PartRow = {
  message_id: number;
  type: 'text' | 'tool' | 'attachment' | 'action';
  text: string | null;
  tool_call_id: string | null;
  tool_name: string | null;
  input_json: string | null;
  output: string | null;
  state: ToolPart['state'] | null;
  duration_ms: number | null;
  att_kind: 'image' | 'file' | null;
  att_uri: string | null;
  att_name: string | null;
  att_mime: string | null;
  att_size: number | null;
  att_note: string | null;
  approval_id: string | null;
  approval_decision: ToolApproval['decision'] | null;
  surface_json: string | null;
  undo_json: string | null;
};

/** The messages of a conversation, oldest first, with their parts in order. */
export async function loadMessages(db: SQLiteDatabase, conversationId: number): Promise<StoredMessage[]> {
  const messages = await db.getAllAsync<{ id: number; role: 'user' | 'assistant'; status: MessageStatus; created_at: number; model_stamp: string | null }>(
    'SELECT id, role, status, created_at, model_stamp FROM chat_messages WHERE conversation_id = ? ORDER BY id',
    conversationId,
  );
  const parts = await db.getAllAsync<PartRow>(
    `SELECT p.* FROM chat_parts p JOIN chat_messages m ON m.id = p.message_id
     WHERE m.conversation_id = ? ORDER BY p.message_id, p.seq`,
    conversationId,
  );
  const byMessage = new Map<number, ChatPart[]>();
  for (const p of parts) {
    const list = byMessage.get(p.message_id) ?? [];
    list.push(toPart(p));
    byMessage.set(p.message_id, list);
  }
  return messages.map((m) => ({
    id: m.id,
    role: m.role,
    status: m.status,
    createdAt: m.created_at,
    parts: byMessage.get(m.id) ?? [],
    ...(m.model_stamp ? { stamp: m.model_stamp } : {}),
  }));
}

/** Stores the lines a user message went to the model with, once: a resumed turn keeps the first ones. */
export async function setMessageStamp(db: SQLiteDatabase, messageId: number, stamp: string): Promise<void> {
  await db.runAsync('UPDATE chat_messages SET model_stamp = ? WHERE id = ? AND model_stamp IS NULL', stamp, messageId);
}

function toPart(p: PartRow): ChatPart {
  if (p.type === 'text') return { type: 'text', text: p.text ?? '' };
  if (p.type === 'attachment') {
    return {
      type: 'attachment',
      kind: p.att_kind ?? 'file',
      uri: p.att_uri ?? '',
      name: p.att_name ?? 'arquivo',
      mime: p.att_mime ?? '',
      size: p.att_size ?? 0,
      ...(p.att_note ? { note: p.att_note } : {}),
    };
  }
  let input: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(p.input_json ?? '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) input = parsed as Record<string, unknown>;
  } catch {
    // A broken row still shows as a card, with no input.
  }
  if (p.type === 'action') {
    const context = Object.keys(input).length ? (input as ActionPart['context']) : undefined;
    return { type: 'action', surfaceId: p.tool_call_id ?? '', name: p.tool_name ?? '', label: p.text ?? '', ...(context ? { context } : {}) };
  }
  const surface = fromEnvelope(p.surface_json);
  return {
    type: 'tool',
    id: p.tool_call_id ?? '',
    name: p.tool_name ?? '',
    input,
    state: p.state ?? 'failed',
    ...(p.output !== null ? { output: p.output } : {}),
    ...(p.duration_ms !== null ? { durationMs: p.duration_ms } : {}),
    ...(p.approval_id ? { approval: { id: p.approval_id, ...(p.approval_decision ? { decision: p.approval_decision } : {}) } } : {}),
    ...(surface ? { surface } : {}),
    ...undoOf(p.undo_json),
  };
}

function undoOf(json: string | null): { undo?: NonNullable<ToolPart['undo']> } {
  if (!json) return {};
  try {
    const u: unknown = JSON.parse(json);
    if (!u || typeof u !== 'object') return {};
    const { tool, input, label, until, done } = u as Record<string, unknown>;
    if (typeof tool !== 'string' || typeof label !== 'string' || !input || typeof input !== 'object') return {};
    return {
      undo: { tool, input: input as Record<string, unknown>, label, ...(typeof until === 'number' ? { until } : {}), ...(done === true ? { done: true } : {}) },
    };
  } catch {
    return {};
  }
}

/**
 * Marks a tool's change as taken back (ADR 0020), once: returns the undo it
 * had, or null when there is none or it was already done.
 */
export async function markUndone(db: SQLiteDatabase, messageId: number, toolCallId: string): Promise<NonNullable<ToolPart['undo']> | null> {
  const row = await db.getFirstAsync<{ undo_json: string | null }>(
    "SELECT undo_json FROM chat_parts WHERE message_id = ? AND tool_call_id = ? AND type = 'tool'",
    messageId,
    toolCallId,
  );
  const { undo } = undoOf(row?.undo_json ?? null);
  if (!undo || undo.done) return null;
  const r = await db.runAsync(
    'UPDATE chat_parts SET undo_json = ? WHERE message_id = ? AND tool_call_id = ? AND undo_json = ?',
    JSON.stringify({ ...undo, done: true }),
    messageId,
    toolCallId,
    row!.undo_json,
  );
  if (r.changes === 0) return null;
  emitChanged(CHAT_TOPIC);
  return undo;
}

/** The visible text of a message: its text parts, joined. */
export function messageText(parts: ChatPart[]): string {
  return parts
    .filter((p): p is Extract<AssistantPart, { type: 'text' }> => p.type === 'text')
    .map((p) => p.text)
    .join('')
    .trim();
}

/** What the model reads for a user message: what they wrote, then any button they tapped (ADR 0016). */
export function userContent(parts: ChatPart[]): string {
  const taps = parts.filter((p): p is ActionPart => p.type === 'action').map(actionText);
  return [messageText(parts), ...taps].filter(Boolean).join('\n');
}

/** The attachments of a stored message, in order. */
export function messageAttachments(parts: ChatPart[]): AttachmentPart[] {
  return parts.filter((p): p is AttachmentPart => p.type === 'attachment');
}

/**
 * What goes back to the model. Our own error replies (`failed`, `setup`) and
 * a reply still streaming are left out; a cancelled one goes back with what
 * it had, tools included.
 */
export function historyFor(messages: StoredMessage[], attachments: Map<number, ModelAttachment[]> = new Map()): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const m of messages) {
    if (m.role === 'user') {
      const loaded = attachments.get(m.id);
      out.push({ role: 'user', content: userContent(m.parts), ...(loaded?.length ? { attachments: loaded } : {}), ...(m.stamp ? { stamp: m.stamp } : {}) });
    } else if (m.status === 'done' || m.status === 'cancelled' || m.status === 'approval') {
      const parts = m.parts.filter((p): p is AssistantPart => p.type === 'text' || p.type === 'tool');
      if (parts.length === 0) continue;
      out.push({ role: 'assistant', content: messageText(parts), parts });
    }
  }
  return out;
}

/** The calls of a message still waiting for the person's answer (ADR 0013). */
export function waitingApprovals(parts: ChatPart[]): ToolPart[] {
  return parts.filter((p): p is ToolPart => p.type === 'tool' && p.state === 'approval' && !p.approval?.decision);
}

/**
 * Stores the person's answer to a paused call. Returns the message's parts,
 * or null when there is nothing to answer: the call is gone, already
 * answered, or the message no longer waits (a newer turn expired it).
 */
export async function decideApproval(
  db: SQLiteDatabase,
  messageId: number,
  toolCallId: string,
  decision: 'approved' | 'denied',
): Promise<ChatPart[] | null> {
  const r = await db.runAsync(
    `UPDATE chat_parts SET approval_decision = ?
     WHERE message_id = ? AND tool_call_id = ? AND state = 'approval' AND approval_decision IS NULL
       AND message_id IN (SELECT id FROM chat_messages WHERE status = 'approval')`,
    decision,
    messageId,
    toolCallId,
  );
  if (r.changes === 0) return null;
  emitChanged(CHAT_TOPIC);
  const row = await db.getFirstAsync<{ conversation_id: number }>('SELECT conversation_id FROM chat_messages WHERE id = ?', messageId);
  if (!row) return null;
  return (await loadMessages(db, row.conversation_id)).find((m) => m.id === messageId)?.parts ?? null;
}

/**
 * A new message while a reply waits for approval: the waiting calls never
 * run. They end `failed` with [UNANSWERED_TOOL], which is also what the
 * model reads, and the paused replies count as done.
 */
export async function expireApprovals(db: SQLiteDatabase, conversationId: number): Promise<void> {
  const paused = `SELECT id FROM chat_messages WHERE conversation_id = ? AND status = 'approval'`;
  await db.runAsync(
    `UPDATE chat_parts SET state = 'failed', output = ? WHERE state = 'approval' AND message_id IN (${paused})`,
    UNANSWERED_TOOL,
    conversationId,
  );
  await db.runAsync(`UPDATE chat_messages SET status = 'done' WHERE id IN (${paused})`, conversationId);
}

/** Whether voice sessions are saved as conversations. On unless the user turned it off. */
export const SAVE_VOICE_SETTING = 'chat.save_voice';

export async function getSetting(db: SQLiteDatabase, key: string): Promise<string | null> {
  const r = await db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', key);
  return r?.value ?? null;
}

export async function setSetting(db: SQLiteDatabase, key: string, value: string): Promise<void> {
  await db.runAsync('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
}

export async function savesVoiceConversations(db: SQLiteDatabase): Promise<boolean> {
  return (await getSetting(db, SAVE_VOICE_SETTING)) !== '0';
}
