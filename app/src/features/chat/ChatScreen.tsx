import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import type { SharedContent } from '../../../modules/edji-assistant';
import { chatRows, type ChatRow } from '@/core/chatView';
import { COMMAND_SURFACE, type Command, type CommandAction } from '@/core/commands';
import { shareDraft } from '@/core/share';
import { conversationUsage, replies, type ContextNow } from '@/core/usageView';
import type { AppUpdate } from '@/hooks/useAppUpdate';
import { space } from '@/theme';
import { Edji, Text, useKeyboardInset } from '@/ui';
import { Composer } from './components/Composer';
import { ConversationSheet } from './components/ConversationSheet';
import { ErrorMessage, NoteMessage, ReplyMessage, ThinkingMessage, UserMessage } from './components/Message';
import { requestMcpLogin } from '@/core/events';
import { LOGIN_EVENT } from '@/core/mcp/loginSurface';
import { Surface } from './components/Surface';
import { Receipt } from './components/Receipt';
import { ToolCall } from './components/ToolCall';
import { Trail } from './components/Trail';
import { UpdateBanner } from './components/UpdateBanner';
import { UsageSheet } from './components/UsageSheet';
import { useAttachments } from './useAttachments';
import { useChat } from './useChat';
import { useConversationContext } from './useConversationContext';
import { useLoginResume } from './useLoginResume';

type Props = {
  conversationId: number | null;
  onCreated(id: number): void;
  onOpenSettings(): void;
  update: AppUpdate;
  /** Each new value scrolls to the newest message: the bar's Conversa tapped on the chat (ADR 0023). */
  scrollToEnd?: number;
  /** What another app shared (ADR 0025): it fills the composer once, then [onIncomingTaken] clears it. */
  incoming?: { id: number; shared: SharedContent } | null;
  onIncomingTaken?(): void;
  /** A request another screen sends for the person (ADR 0029): sent once, then [onOutgoingTaken] clears it. */
  outgoing?: { id: number; text: string } | null;
  onOutgoingTaken?(): void;
  /** The context now, for the header's ring (ADR 0028); `null` before the first reply. */
  onContext?(context: ContextNow | null): void;
  /** Each new value opens "Esta conversa": the header's ring tapped. */
  openUsage?: number;
  /** What `/` offers in the composer (ADR 0037). */
  commands: readonly Command[];
  /** An app action typed in the composer; the shell runs it. */
  onCommand(action: CommandAction, args: string): void;
};

/**
 * The home screen: a text chat with the agent, tool calls in the stream, and
 * a notice when an update is out. Tokens stay out of the chat: the header's
 * ring opens them (ADR 0028), and each reply's own sheet opens from there.
 */
export function ChatScreen({
  conversationId,
  onCreated,
  onOpenSettings,
  update,
  scrollToEnd,
  incoming,
  onIncomingTaken,
  outgoing,
  onOutgoingTaken,
  onContext,
  openUsage,
  commands,
  onCommand,
}: Props) {
  const { messages, steps, live, busy, send, tap, decide, undo, stop } = useChat(conversationId, onCreated);
  useLoginResume(tap);
  const attachments = useAttachments();
  const keyboard = useKeyboardInset();
  const [detail, setDetail] = useState<number | null>(null);
  const [draft, setDraft] = useState<{ id: number; text: string } | null>(null);
  useEffect(() => {
    if (!incoming) return;
    onIncomingTaken?.();
    const next = shareDraft(incoming.shared, attachments.items.length);
    setDraft({ id: incoming.id, text: next.text });
    attachments.addShared(next.files, next.error).catch(() => {});
    // Once per share: the id changes with each one.
  }, [incoming?.id]);
  useEffect(() => {
    if (!outgoing) return;
    onOutgoingTaken?.();
    // A reply still streaming can't take a new turn: the request waits in the composer instead.
    if (busy) setDraft({ id: outgoing.id, text: outgoing.text });
    else send(outgoing.text).catch(() => {});
    // Once per request: the id changes with each one.
  }, [outgoing?.id]);
  /** A request command (ADR 0037): the chat shows what was typed, the model reads the expanded text. */
  const sendPrompt = (command: Command, typed: string, expanded: string) =>
    send('', [], { type: 'action', surfaceId: COMMAND_SURFACE, name: command.name, label: typed, context: { prompt: expanded } });
  const list = useRef<FlatList<ChatRow>>(null);
  useEffect(() => {
    // Inverted: the newest message is at offset 0.
    if (scrollToEnd) list.current?.scrollToOffset({ offset: 0, animated: true });
  }, [scrollToEnd]);
  const [sheetOpen, setSheetOpen] = useState(false);
  useEffect(() => {
    if (openUsage) setSheetOpen(true);
  }, [openUsage]);
  const context = useConversationContext(steps, onContext);
  const stepsByReply = useMemo(() => new Map(replies(steps).map((r) => [r.messageId, r.steps])), [steps]);
  // Inverted list: newest at the bottom, and it stays there as the reply grows.
  const rows = useMemo(() => chatRows(messages, live).reverse(), [messages, live]);
  const toolNames = useMemo(() => {
    const names: Record<string, string> = {};
    for (const m of messages) for (const p of m.parts) if (p.type === 'tool') names[p.id] = p.name;
    return names;
  }, [messages]);

  const render = ({ item, index }: { item: ChatRow; index: number }) => {
    switch (item.kind) {
      case 'user':
        return <UserMessage text={item.text} attachments={item.attachments} />;
      case 'text':
        return <ReplyMessage text={item.text} />;
      case 'tool':
        return (
          <ToolCall tool={item.tool} onDecide={item.approve && !busy ? (approved) => decide(item.approve!.messageId, item.tool.id, approved) : undefined} />
        );
      case 'trail':
        return <Trail steps={item.steps} />;
      case 'receipt':
        return <Receipt tool={item.tool} onUndo={item.undo && !busy ? () => undo(item.undo!.messageId, item.tool.id) : undefined} />;
      case 'surface':
        return (
          <Surface
            surface={item.surface}
            onAction={
              item.active && !busy
                ? (button, label) => {
                    // The login card (ADR 0038): the button asks the shell for the login sheet; only a login that worked is a turn.
                    if (button.action.event.name === LOGIN_EVENT) return requestMcpLogin(String(button.action.event.context?.server ?? ''));
                    tap({
                      surfaceId: item.surface.surfaceId,
                      name: button.action.event.name,
                      label,
                      ...(button.action.event.context ? { context: button.action.event.context } : {}),
                    });
                  }
                : undefined
            }
          />
        );
      case 'error':
        return <ErrorMessage text={item.text} latest={index === 0} onSettings={item.setup ? onOpenSettings : undefined} />;
      case 'thinking':
        return <ThinkingMessage steps={item.steps} />;
      case 'stopped':
        return <NoteMessage text="Interrompida." />;
    }
  };

  return (
    <View style={[styles.root, { paddingBottom: keyboard }]}>
      <UpdateBanner update={update} />
      {rows.length === 0 ? (
        <View style={styles.empty}>
          {keyboard === 0 && <Edji mood="idle" size={180} />}
          <Text variant="display" align="center">
            O que você precisa?
          </Text>
          <Text color="muted" align="center">
            Pergunte, registre um gasto ou peça uma rotina.
          </Text>
        </View>
      ) : (
        <FlatList
          ref={list}
          inverted
          data={rows}
          keyExtractor={(r) => r.key}
          renderItem={render}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
        />
      )}
      <Composer busy={busy} attachments={attachments} draft={draft} onSend={send} onStop={stop} onOpenSettings={onOpenSettings} commands={commands} onCommand={onCommand} onPrompt={sendPrompt} />
      {sheetOpen && detail === null && (
        <ConversationSheet context={context} usage={conversationUsage(steps)} onReply={setDetail} onClose={() => setSheetOpen(false)} />
      )}
      {detail !== null && stepsByReply.get(detail) && <UsageSheet steps={stepsByReply.get(detail)!} toolNames={toolNames} onClose={() => setDetail(null)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  list: { paddingHorizontal: space.xl, paddingVertical: space.md, gap: space.md },
  empty: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space.xxl, gap: space.md },
});
