import type { AssistantPart, ToolPart } from '@/agent/agent';
import type { Surface } from './a2ui/types';
import type { Attachment } from '@/agent/attachments';
import { messageAttachments, type ChatPart, type Conversation, type MessageStatus, type StoredMessage } from './chatStore';
import type { UsageSummary } from './usage';

/**
 * One row of the chat list. A reply is split into rows: each text part is a
 * bubble and each tool call a card, in stream order. `error` is our own
 * message (no key, offline); `setup` ones get a button to the settings.
 */
export type ChatRow =
  | { kind: 'user'; key: string; text: string; attachments: Attachment[] }
  | { kind: 'text'; key: string; text: string; streaming: boolean }
  /**
   * [approve]: the call waits for the person in this stored message (ADR 0013); the card shows Permitir and Recusar.
   * [undo]: its change can be taken back (ADR 0020); the card shows Desfazer.
   */
  | { kind: 'tool'; key: string; tool: ToolPart; approve?: { messageId: number }; undo?: { messageId: number } }
  /** A screen a tool drew (ADR 0016). [active]: its buttons answer; only the newest finished reply's do, so an old card can't fire twice. */
  | { kind: 'surface'; key: string; surface: Surface; active: boolean }
  | { kind: 'error'; key: string; text: string; setup: boolean }
  | { kind: 'thinking'; key: string }
  | { kind: 'stopped'; key: string }
  | { kind: 'usage'; key: string; messageId: number; usage: UsageSummary };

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
 * Rows oldest first; the screen's inverted list reverses them. A finished
 * reply with counted tokens in [usage] (by message id) ends with its usage line.
 */
export function chatRows(
  messages: StoredMessage[],
  live: LiveTurn | null,
  usage: Map<number, UsageSummary> = new Map(),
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
      const u = usage.get(m.id);
      if (u && u.totalTokens > 0 && m.status !== 'streaming') rows.push({ kind: 'usage', key: `m${m.id}-usage`, messageId: m.id, usage: u });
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
    const before = parts.slice(0, -1);
    const last = parts.at(-1);
    return [
      ...partRows(key, before, false, undefined, false, messageId, now),
      { kind: 'error', key: `${key}-error`, text: last?.type === 'text' ? last.text : '', setup: status === 'setup' },
    ];
  }
  const rows = partRows(key, parts, status === 'streaming', status === 'approval' ? messageId : undefined, active, messageId, now);
  if (status === 'streaming' && (parts.length === 0 || parts.at(-1)?.type === 'tool')) rows.push({ kind: 'thinking', key: `${key}-thinking` });
  if (status === 'cancelled') rows.push({ kind: 'stopped', key: `${key}-stopped` });
  return rows;
}

function partRows(
  key: string,
  parts: AssistantPart[],
  streaming: boolean,
  pausedMessageId: number | undefined,
  active: boolean,
  messageId?: number,
  now = Date.now(),
): ChatRow[] {
  return parts.flatMap((p, i): ChatRow[] => {
    if (p.type === 'tool') {
      const waits = pausedMessageId !== undefined && p.state === 'approval' && !p.approval?.decision;
      const undoable = messageId !== undefined && p.state === 'done' && p.undo && !p.undo.done && (p.undo.until === undefined || p.undo.until > now);
      const card: ChatRow = {
        kind: 'tool',
        key: `${key}-${i}`,
        tool: p,
        ...(waits ? { approve: { messageId: pausedMessageId } } : {}),
        ...(undoable ? { undo: { messageId } } : {}),
      };
      if (!p.surface) return [card];
      const surface: ChatRow = { kind: 'surface', key: `${key}-${i}-surface`, surface: p.surface, active };
      // The model's own screen is the answer itself: no card line above it.
      return p.name === 'ui.show' ? [surface] : [card, surface];
    }
    const text = p.text.trim();
    return text ? [{ kind: 'text', key: `${key}-${i}`, text, streaming: streaming && i === parts.length - 1 }] : [];
  });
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
