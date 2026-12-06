import { StatusBar } from 'expo-status-bar';
import type { SharedContent } from '../../../modules/edji-assistant';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { deleteConversation, findVoiceConversation, renameConversation } from '@/core/chatStore';
import { getDb } from '@/core/db';
import { onChanged, OPEN_CHAT } from '@/core/events';
import { ensureReady } from '@/core/runtime';
import { ChatScreen } from '@/features/chat/ChatScreen';
import { LogScreen } from '@/features/log/LogScreen';
import { McpScreen } from '@/features/mcp/McpScreen';
import { PermissionsScreen } from '@/features/permissions/PermissionsScreen';
import { SettingsScreen } from '@/features/settings/SettingsScreen';
import { SkillsScreen } from '@/features/skills/SkillsScreen';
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
import { useShare } from './useShare';
import { usePlugins } from './usePlugins';

type Props = { /** Called once the app has something to show. */ onReady(): void };

/** Header, current screen, bottom bar (ADR 0023) and side panel. Home is the chat; `conversationId` null is a new chat. Owns the in-app update state. */
export function Shell({ onReady }: Props) {
  const t = useTheme();
  const { plugins, states, contexts, views, reload } = usePlugins();
  const conversations = useConversations();
  const update = useAppUpdate();
  const [current, setCurrent] = useState<string>(HOME.key);
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [skillId, setSkillId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [chatContext, setChatContext] = useState<ContextNow | null>(null);
  const [openUsage, setOpenUsage] = useState(0);
  const [incoming, setIncoming] = useState<{ id: number; shared: SharedContent } | null>(null);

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

  useEffect(() => onChanged(OPEN_CHAT, () => openConversation(null)), [openConversation]);

  // Android's back (ADR 0023): the side panel closes, then the previous screen, down to Conversa, where it leaves the app.
  // Mounted first, so a detail's `BackLink` and the panel's own listener run before this one.
  useBackHandler(() => {
    if (panelOpen) return setPanelOpen(false);
    return bar.back();
  });

  // "Compartilhar com o Edji" (ADR 0025): a new conversation with the share in the composer, never sent on its own.
  useShare(
    useCallback(
      (shared: SharedContent) => {
        openConversation(null);
        setIncoming({ id: Date.now(), shared });
      },
      [openConversation],
    ),
  );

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
          incoming={incoming}
          onIncomingTaken={() => setIncoming(null)}
          onContext={setChatContext}
          openUsage={openUsage}
        />
      );
    }
    if (active.key === 'settings') return <SettingsScreen plugins={plugins} states={states} onStatesChanged={reload} update={update} />;
    if (active.key === 'permissions') return <PermissionsScreen />;
    if (active.key === 'log') return <LogScreen />;
    if (active.key === 'skills') return <SkillsScreen selectedId={skillId} onSelect={setSkillId} />;
    if (active.key === 'mcp') return <McpScreen />;
    const plugin = views.find((p) => p.id === active.key);
    const ctx = contexts[active.key];
    if (!plugin?.view || !ctx) return null;
    const PluginView = plugin.view.Component;
    return <PluginView ctx={ctx} />;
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
    </SafeAreaView>
  );
}
