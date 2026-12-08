import type { AssistantPart, ToolPart } from '@/agent/agent';
import type { Surface } from './a2ui/types';
import type { Attachment } from '@/agent/attachments';
import { messageAttachments, type ChatPart, type Conversation, type MessageStatus, type StoredMessage } from './chatStore';

/**
 * One row of the chat list. A reply is split into rows in stream order: each
 * text part is a bubble, and each run of tool calls is one trail line; while
 * the reply streams, the newest run lives in the thinking balloon instead.
 * Calls that changed something also get a receipt below the reply. `error` is our own
 * message (no key, offline); `setup` ones get a button to the settings.
 */
export type ChatRow =
  | { kind: 'user'; key: string; text: string; attachments: Attachment[] }
  | { kind: 'text'; key: string; text: string; streaming: boolean }
  /**
   * A call that waits for the person, or that they just answered (ADR 0013): it stays on its own, as the Edji asking.
   * [approve]: it waits in this stored message; the card shows Permitir and Recusar.
   */
  | { kind: 'tool'; key: string; tool: ToolPart; approve?: { messageId: number } }
  /** The calls of a reply in a row, as one line (the trail): a tap opens one step per call. */
  | { kind: 'trail'; key: string; steps: ToolPart[] }
  /** A call that changed something (ADR 0020), below the reply. [undo]: it can still be taken back. */
  | { kind: 'receipt'; key: string; tool: ToolPart; undo?: { messageId: number } }
  /** A screen a tool drew (ADR 0016). [active]: its buttons answer; only the newest finished reply's do, so an old card can't fire twice. */
  | { kind: 'surface'; key: string; surface: Surface; active: boolean }
  | { kind: 'error'; key: string; text: string; setup: boolean }
  /** The Edji at work. [steps]: the calls of this stretch so far; the newest running one is what it says it is doing. */
  | { kind: 'thinking'; key: string; steps: ToolPart[] }
  | { kind: 'stopped'; key: string };

/**
 * The turn streaming now, as the screen shows it. The turn is stored as it
 * goes, so stored messages from [fromMessageId] on are this same turn and
 * are left out while it is live.
 */
export type LiveTurn = {
  userText: string;
  attachments?: Attachment[];
  parts: AssistantPart[];
  fromMessageId?: number;
  /** A paused reply going on after the person's answer (ADR 0013): [fromMessageId] is the reply itself, with no user row. */
  resumed?: boolean;
};

/**
 * Rows oldest first; the screen's inverted list reverses them. Tokens are not
 * a row: they live in the header's context ring and its sheet (ADR 0028).
 */
export function chatRows(
  messages: StoredMessage[],
  live: LiveTurn | null,
  now: number = Date.now(),
): ChatRow[] {
  const rows: ChatRow[] = [];
  const cut = live?.fromMessageId;
  const newest = live ? undefined : messages.at(-1);
  const activeId = newest?.role === 'assistant' && newest.status === 'done' ? newest.id : undefined;
  for (const m of messages) {
    if (live && cut !== undefined && m.id >= cut) continue;
    if (m.role === 'user') {
      rows.push({ kind: 'user', key: `m${m.id}`, text: partsText(m.parts), attachments: messageAttachments(m.parts) });
    } else {
      rows.push(...replyRows(`m${m.id}`, m.parts.filter(isAssistantPart), m.status, m.id, m.id === activeId, now));
    }
  }
  if (live) {
    if (!live.resumed) rows.push({ kind: 'user', key: 'live-user', text: live.userText, attachments: live.attachments ?? [] });
    rows.push(...replyRows(live.resumed ? `m${cut}` : 'live', live.parts, 'streaming'));
  }
  return rows;
}

function replyRows(key: string, parts: AssistantPart[], status: MessageStatus, messageId?: number, active = false, now = Date.now()): ChatRow[] {
  if (status === 'failed' || status === 'setup') {
    // The error text is the last part; what streamed before it (if anything) still shows.
    const before = partRows(key, parts.slice(0, -1), false, undefined, false, messageId, now);
    const last = parts.at(-1);
    return [
      ...before.rows,
      ...trailRow(key, before.run),
      ...before.receipts,
      { kind: 'error', key: `${key}-error`, text: last?.type === 'text' ? last.text : '', setup: status === 'setup' },
    ];
  }
  const streaming = status === 'streaming';
  const { rows, run, receipts } = partRows(key, parts, streaming, status === 'approval' ? messageId : undefined, active, messageId, now);
  const thinking = streaming && (parts.length === 0 || parts.at(-1)?.type === 'tool');
  // While the Edji works, the newest run of calls is in its balloon, not in the chat.
  if (!thinking) rows.push(...trailRow(key, run));
  rows.push(...receipts);
  if (thinking) rows.push({ kind: 'thinking', key: `${key}-thinking`, steps: run.steps });
  if (status === 'cancelled') rows.push({ kind: 'stopped', key: `${key}-stopped` });
  return rows;
}

/** Calls in a row with nothing shown between them, keyed by the first one so the line keeps its key as it grows. */
type Run = { first: number; steps: ToolPart[] };

function trailRow(key: string, run: Run): ChatRow[] {
  return run.steps.length ? [{ kind: 'trail', key: `${key}-${run.first}-trail`, steps: run.steps }] : [];
}

/** Rows of [parts], with the run of calls still open at the end apart, and the receipts of what changed. */
function partRows(
  key: string,
  parts: AssistantPart[],
  streaming: boolean,
  pausedMessageId: number | undefined,
  active: boolean,
  messageId?: number,
  now = Date.now(),
): { rows: ChatRow[]; run: Run; receipts: ChatRow[] } {
  const rows: ChatRow[] = [];
  const receipts: ChatRow[] = [];
  let run: Run = { first: 0, steps: [] };
  const flush = () => {
    rows.push(...trailRow(key, run));
    run = { first: 0, steps: [] };
  };
  parts.forEach((p, i) => {
    if (p.type === 'text') {
      const text = p.text.trim();
      if (!text) return;
      flush();
      rows.push({ kind: 'text', key: `${key}-${i}`, text, streaming: streaming && i === parts.length - 1 });
      return;
    }
    if (p.state === 'approval') {
      flush();
      const waits = pausedMessageId !== undefined && !p.approval?.decision;
      rows.push({ kind: 'tool', key: `${key}-${i}`, tool: p, ...(waits ? { approve: { messageId: pausedMessageId } } : {}) });
      return;
    }
    // The model's own screen is the answer itself: no step for it.
    if (p.name !== 'ui.show') {
      if (run.steps.length === 0) run.first = i;
      run.steps.push(p);
    }
    if (p.surface) {
      flush();
      rows.push({ kind: 'surface', key: `${key}-${i}-surface`, surface: p.surface, active });
    }
    if (p.state === 'done' && p.undo) {
      const undoable = messageId !== undefined && !p.undo.done && (p.undo.until === undefined || p.undo.until > now);
      receipts.push({ kind: 'receipt', key: `${key}-${i}-receipt`, tool: p, ...(undoable ? { undo: { messageId } } : {}) });
    }
  });
  return { rows, run, receipts };
}

function isAssistantPart(p: ChatPart): p is AssistantPart {
  return p.type === 'text' || p.type === 'tool';
}

/** A user row: what they wrote, or the label of the button they tapped. */
function partsText(parts: ChatPart[]): string {
  return parts.map((p) => (p.type === 'text' ? p.text : p.type === 'action' ? p.label : '')).join('');
}

/** "0,2 s", "1,4 s", "12 s": how long a tool took, as the card shows it. */
export function formatDuration(ms: number): string {
  const s = ms / 1000;
  return s < 10 ? `${s.toFixed(1).replace('.', ',')} s` : `${Math.round(s)} s`;
}

export type ConversationGroup = { title: string; items: Conversation[] };

const DAY_MS = 24 * 60 * 60 * 1000;

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Conversations whose title has every word of `query`, ignoring accents and case; a blank query keeps all. */
export function filterConversations(conversations: Conversation[], query: string): Conversation[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return conversations;
  return conversations.filter((c) => {
    const title = fold(c.title);
    return words.every((w) => title.includes(w));
  });
}

/** Group of the Edji's own conversation (ADR 0019), always first. */
export const EDJI_GROUP_TITLE = 'Do Edji';

/**
 * Conversations by last activity, in the side panel's groups: the Edji's own
 * conversation first (ADR 0019), then Hoje, Ontem, Esta semana (the last 7
 * days) and Antes. Empty groups are left out.
 */
export function groupConversations(conversations: Conversation[], now: number): ConversationGroup[] {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const today = midnight.getTime();
  const groups: ConversationGroup[] = [
    { title: EDJI_GROUP_TITLE, items: [] },
    { title: 'Hoje', items: [] },
    { title: 'Ontem', items: [] },
    { title: 'Esta semana', items: [] },
    { title: 'Antes', items: [] },
  ];
  for (const c of conversations) {
    const at = c.updatedAt;
    const index = c.origin === 'edji' ? 0 : at >= today ? 1 : at >= today - DAY_MS ? 2 : at >= today - 6 * DAY_MS ? 3 : 4;
    groups[index].items.push(c);
  }
  return groups.filter((g) => g.items.length > 0);
}
