import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { deleteConversation, findVoiceConversation, renameConversation } from '@/core/chatStore';
import { getDb } from '@/core/db';
import { openTarget } from '@/core/events';
import { ensureReady } from '@/core/runtime';
import { ChatScreen } from '@/features/chat/ChatScreen';
import { useAppUpdate } from '@/hooks/useAppUpdate';
import type { DeepLink } from '@/navigation/deepLink';
import { destinationsFor, HOME } from '@/navigation/destinations';
import { GROUP_TITLES, groupScreens } from '@/navigation/shortcuts';
import { useTheme } from '@/theme';
import { TabBar, useBackHandler, useKeyboardInset } from '@/ui';
import { GroupSheet } from './GroupSheet';
import { Header } from './Header';
import { ContextMeter } from '@/features/chat/components/ContextMeter';
import type { ContextNow } from '@/core/usageView';
import { ShortcutsSheet } from './ShortcutsSheet';
import { SidePanel } from './SidePanel';
import { useConversations } from './useConversations';
import { useShortcutBar } from './useShortcutBar';
import { useDeepLink } from './useDeepLink';
import { useInbox } from './useInbox';
import { useChatCommands } from './useChatCommands';
import { OtherScreen } from './OtherScreen';
import { useMcpLoginRequests } from './useMcpLoginRequests';
import { usePlugins } from './usePlugins';
type Props = { /** Called once the app has something to show. */ onReady(): void };

/** Header, current screen, bottom bar (ADR 0023) and side panel. Home is the chat; `conversationId` null is a new chat. Owns the in-app update state. */
export function Shell({ onReady }: Props) {
  const t = useTheme();
  const { plugins, states, contexts, views, reload } = usePlugins();
  const conversations = useConversations();
  const update = useAppUpdate();
  const mcpLoginSheet = useMcpLoginRequests();
  const [current, setCurrent] = useState<string>(HOME.key);
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [skillId, setSkillId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [chatContext, setChatContext] = useState<ContextNow | null>(null);
  const [openUsage, setOpenUsage] = useState(0);

  const keyboard = useKeyboardInset();
  const destinations = useMemo(() => destinationsFor(views), [views]);
  const active = destinations.find((d) => d.key === current) ?? destinations[0];
  const onChat = active.key === HOME.key;
  const conversation = conversations.find((c) => c.id === conversationId);
  const bar = useShortcutBar({ destinations, current: active.key, show: setCurrent });
  const { go } = bar;

  const ready = states !== null;
  useEffect(() => {
    if (ready) onReady();
  }, [ready, onReady]);

  const openConversation = useCallback(
    (id: number | null) => {
      go(HOME.key);
      setConversationId(id);
      setPanelOpen(false);
    },
    [go],
  );

  // App commands typed in the chat composer (ADR 0037): they act here and never reach the model.
  const commands = useChatCommands({
    states,
    conversationId,
    hasContext: chatContext !== null,
    onNew: () => openConversation(null),
    onUsage: () => setOpenUsage((n) => n + 1),
    onDeleted: () => setConversationId(null),
  });

  // OPEN_CHAT, a share (ADR 0025, left in the composer) and askEdji (ADR 0029, sent): each opens a new conversation.
  const inbox = useInbox(openConversation);

  // Android's back (ADR 0023): the side panel closes, then the previous screen, down to Conversa, where it leaves the app.
  // Mounted first, so a detail's `BackLink` and the panel's own listener run before this one.
  useBackHandler(() => {
    if (panelOpen) return setPanelOpen(false);
    return bar.back();
  });

  useDeepLink(
    useCallback(
      async (link: DeepLink) => {
        setPanelOpen(false);
        if (link.kind === 'screen') return go(link.screen);
        if (link.kind === 'skill') {
          setSkillId(link.id);
          return go('skills');
        }
        if (link.kind === 'conversation') return openConversation(link.id);
        if (link.kind === 'routine' || link.kind === 'post') {
          const [screen, target] = link.kind === 'post' ? ['feed', String(link.id)] : ['routines', link.test ? `${link.id}/test` : link.id];
          openTarget(screen, target);
          return go(screen);
        }
        await ensureReady();
        const found = await findVoiceConversation(await getDb(), link.sessionId);
        openConversation(found?.id ?? null);
      },
      [openConversation, go],
    ),
  );

  const screen = () => {
    if (!states) return null;
    if (onChat) {
      return (
        <ChatScreen
          conversationId={conversationId}
          onCreated={setConversationId}
          onOpenSettings={() => go('settings')}
          update={update}
          scrollToEnd={bar.chatScroll}
          incoming={inbox.incoming}
          onIncomingTaken={inbox.takeIncoming}
          outgoing={inbox.outgoing}
          onOutgoingTaken={inbox.takeOutgoing}
          onContext={setChatContext}
          openUsage={openUsage}
          commands={commands.list}
          onCommand={commands.run}
        />
      );
    }
    return (
      <OtherScreen screen={active.key} plugins={plugins} states={states} views={views} contexts={contexts} onStatesChanged={reload} update={update} skillId={skillId} onSkill={setSkillId} />
    );
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
      <StatusBar style="auto" />
      <Header
        title={onChat ? (conversation?.title ?? 'Edji') : active.title}
        onMenu={() => setPanelOpen(true)}
        onNew={onChat && conversationId !== null ? () => openConversation(null) : undefined}
        onTitlePress={bar.openGroup}
        accessory={onChat && chatContext ? <ContextMeter context={chatContext} onPress={() => setOpenUsage((n) => n + 1)} /> : undefined}
      />
      <View key={`${active.key}:${bar.epoch}`} style={{ flex: 1 }} onTouchStart={bar.markTouched}>
        {screen()}
      </View>
      {keyboard === 0 && (
        <TabBar
          items={bar.items}
          activeKey={bar.activeKey}
          onPress={bar.press}
          onLongPress={bar.edit}
          longPressHint="Toque longo para editar os atalhos"
        />
      )}
      {commands.sheets}
      {panelOpen && (
        <SidePanel
          conversations={conversations}
          activeConversationId={onChat ? conversationId : null}
          destinations={destinations.filter((d) => d.key !== HOME.key)}
          activeKey={onChat ? null : active.key}
          onNewConversation={() => openConversation(null)}
          onOpenConversation={openConversation}
          onRename={async (id, title) => renameConversation(await getDb(), id, title)}
          onDelete={async (id) => {
            await deleteConversation(await getDb(), id);
            if (id === conversationId) setConversationId(null);
          }}
          onSelect={(key) => {
            if (key === 'skills') setSkillId(null);
            go(key);
            setPanelOpen(false);
          }}
          onClose={() => setPanelOpen(false)}
          onBar={bar.onBar}
          onEditShortcuts={() => {
            setPanelOpen(false);
            bar.edit();
          }}
        />
      )}
      {bar.editing && <ShortcutsSheet saved={bar.saved} options={bar.options} onChange={bar.save} onClose={bar.closeEdit} />}
      {bar.groupSheet && (
        <GroupSheet
          title={GROUP_TITLES[bar.groupSheet]}
          screens={groupScreens(destinations, bar.groupSheet)}
          currentKey={active.key}
          onSelect={go}
          onClose={bar.closeGroup}
        />
      )}
      {mcpLoginSheet}
    </SafeAreaView>
  );
}
