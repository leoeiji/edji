import { useCallback, useEffect, useRef, useState } from 'react';
import { CHAT_INSTRUCTIONS, type AssistantPart } from '@/agent/agent';
import type { Attachment } from '@/agent/attachments';
import type { ActionPart } from '@/core/a2ui/types';
import { fallbackTitle } from '@/agent/light';
import { createModel } from '@/agent/models';
import { loadModelSettings } from '@/agent/settings';
import { attachmentReader } from '@/core/attachmentFiles';
import {
  CHAT_TOPIC,
  createConversation,
  decideApproval,
  getConversation,
  loadMessages,
  messageText,
  waitingApprovals,
  type StoredMessage,
} from '@/core/chatStore';
import { describeAttachments, resumePersistedTurn, runPersistedTurn, titleConversation } from '@/core/chatTurn';
import type { LiveTurn } from '@/core/chatView';
import { getDb } from '@/core/db';
import { onChanged } from '@/core/events';
import { agentInstructions, conversationTools, ensureReady, loadHooks, undoToolCall } from '@/core/runtime';
import { USAGE_TOPIC, conversationSteps, type UsageStep } from '@/core/usage';

/** What every chat turn needs, new or resumed: settings, hooks, instructions and tools (MCP included, ADR 0013). */
async function turnDeps() {
  const settings = await loadModelSettings();
  const hooks = await loadHooks();
  return {
    settings,
    hooks,
    createModel,
    reader: attachmentReader,
    instructions: await agentInstructions(CHAT_INSTRUCTIONS),
    tools: await conversationTools(hooks, { approvals: true, screens: true }),
  };
}

/**
 * One conversation of the text chat. `conversationId` null is a new chat:
 * the first message creates it and reports its id through [onCreated]. A
 * reply keeps streaming into the database if the user switches chats; the
 * screen only shows it live for its own conversation.
 */
export function useChat(conversationId: number | null, onCreated: (id: number) => void) {
  const [messages, setMessages] = useState<StoredMessage[]>([]);
  const [steps, setSteps] = useState<UsageStep[]>([]);
  const [live, setLive] = useState<(LiveTurn & { conversationId: number }) | null>(null);
  const controller = useRef<AbortController | null>(null);
  const shown = useRef(conversationId);
  shown.current = conversationId;
  const lastShownId = useRef(0);
  lastShownId.current = messages.at(-1)?.id ?? 0;

  const reload = useCallback(async () => {
    const id = shown.current;
    if (id === null) return setMessages([]);
    await ensureReady();
    const loaded = await loadMessages(await getDb(), id);
    if (shown.current === id) setMessages(loaded);
  }, []);

  const reloadSteps = useCallback(async () => {
    const id = shown.current;
    if (id === null) return setSteps([]);
    await ensureReady();
    const loaded = await conversationSteps(await getDb(), id);
    if (shown.current === id) setSteps(loaded);
  }, []);

  useEffect(() => {
    setMessages([]);
    setSteps([]);
    reload();
    reloadSteps();
    // A voice turn of this conversation may land while it is open; usage lands step by step.
    const offChat = onChanged(CHAT_TOPIC, () => {
      reload();
    });
    const offUsage = onChanged(USAGE_TOPIC, () => {
      reloadSteps();
    });
    return () => {
      offChat();
      offUsage();
    };
  }, [conversationId, reload, reloadSteps]);

  const send = useCallback(
    async (text: string, attachments: Attachment[] = [], action?: ActionPart) => {
      const userText = action ? '' : text.trim();
      if ((!userText && attachments.length === 0 && !action) || controller.current) return;
      await ensureReady();
      const db = await getDb();
      const conversation =
        (conversationId !== null ? await getConversation(db, conversationId) : null) ??
        (await createConversation(db, { title: fallbackTitle(userText || action?.label || attachments[0]?.name || 'Anexo'), origin: 'app' }));
      if (conversation.id !== conversationId) onCreated(conversation.id);

      const abort = new AbortController();
      controller.current = abort;
      // Stored rows of this turn reload while it streams; until its id is known, hide anything newer than what is shown.
      let fromMessageId = conversation.id === conversationId ? lastShownId.current + 1 : 0;
      let storedUserId: number | null = null;
      // A tap shows as its label, like something the person said.
      const shownText = action?.label ?? userText;
      setLive({ conversationId: conversation.id, userText: shownText, attachments, parts: [], fromMessageId });
      try {
        const deps = await turnDeps();
        const { settings, hooks } = deps;
        const result = await runPersistedTurn({
          ...deps,
          db,
          conversationId: conversation.id,
          userText,
          attachments,
          ...(action ? { action } : {}),
          signal: abort.signal,
          onStored: (id) => {
            fromMessageId = id;
            storedUserId = id;
            setLive((l) => (l ? { ...l, fromMessageId: id } : l));
          },
          onParts: (parts) => setLive({ conversationId: conversation.id, userText: shownText, attachments, parts, fromMessageId }),
        });
        controller.current = null;
        if (shown.current === conversation.id) setMessages(await loadMessages(db, conversation.id));
        setLive(null);
        await titleConversation(db, conversation, shownText || attachments[0]?.name || 'Anexo', result, { settings, createModel, hooks });
        // After the reply and the title: a note per image or PDF, for the turns that will no longer send the file.
        if (storedUserId !== null && attachments.length) {
          await describeAttachments(db, storedUserId, attachments, attachmentReader, { settings, createModel, hooks, conversationId: conversation.id }).catch(() => {});
        }
      } finally {
        controller.current = null;
        setLive(null);
      }
    },
    [conversationId, onCreated],
  );

  /**
   * The person's answer to a call that waits for approval (ADR 0013). Once
   * the reply has no call left waiting, it goes on in the same message.
   */
  const decide = useCallback(
    async (messageId: number, toolCallId: string, approved: boolean) => {
      const id = shown.current;
      if (id === null || controller.current) return;
      await ensureReady();
      const db = await getDb();
      const parts = await decideApproval(db, messageId, toolCallId, approved ? 'approved' : 'denied');
      if (!parts || waitingApprovals(parts).length) return reload();

      const abort = new AbortController();
      controller.current = abort;
      // Starts from what the reply already shows, so it doesn't blink empty until the first event.
      const shownParts = parts.filter((p): p is AssistantPart => p.type === 'text' || p.type === 'tool');
      setLive({ conversationId: id, userText: '', parts: shownParts, fromMessageId: messageId, resumed: true });
      try {
        const deps = await turnDeps();
        const result = await resumePersistedTurn({
          ...deps,
          db,
          conversationId: id,
          messageId,
          signal: abort.signal,
          onParts: (p) => setLive({ conversationId: id, userText: '', parts: p, fromMessageId: messageId, resumed: true }),
        });
        controller.current = null;
        const stored = await loadMessages(db, id);
        if (shown.current === id) setMessages(stored);
        // A first turn that paused had no title yet: it comes from the finished reply.
        const conversation = await getConversation(db, id);
        const asked = stored.filter((m) => m.role === 'user' && m.id < messageId).at(-1);
        if (result && conversation && asked) {
          await titleConversation(db, conversation, messageText(asked.parts) || 'Anexo', result, { settings: deps.settings, createModel: deps.createModel, hooks: deps.hooks });
        }
      } finally {
        controller.current = null;
        setLive(null);
      }
    },
    [reload],
  );

  const stop = useCallback(() => controller.current?.abort(), []);

  /** "Desfazer" on a tool's card (ADR 0020): runs the undo directly, no model; the conversation reloads by its change event. */
  const undo = useCallback(
    async (messageId: number, toolCallId: string) => {
      const id = shown.current;
      if (id === null || controller.current) return;
      await undoToolCall(id, messageId, toolCallId);
      await reload();
    },
    [reload],
  );

  /** A button tapped on a screen (ADR 0016): the person's next turn, shown as the button's label. */
  const tap = useCallback(
    (action: Omit<ActionPart, 'type'>) => send('', [], { type: 'action', ...action }),
    [send],
  );

  return {
    messages,
    steps,
    live: live && live.conversationId === conversationId ? live : null,
    busy: live !== null,
    send,
    tap,
    decide,
    undo,
    stop,
  };
}
