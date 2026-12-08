import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { Conversation } from '@/core/chatStore';
import { AGENT_GROUP_TITLE, HEALTH_GROUP_TITLE, isFixed, type Destination } from '@/navigation/destinations';
import { radius, space, useTheme } from '@/theme';
import { Button, Edji, Icon, Row, Segmented, Tag, Text, useBackHandler } from '@/ui';
import { ConversationList } from './ConversationList';
import { PanelItem } from './PanelItem';

type Props = {
  conversations: Conversation[];
  /** The open conversation, when the chat is the current screen. */
  activeConversationId: number | null;
  /** Plugin views and fixed screens, below the conversations. */
  destinations: Destination[];
  activeKey: string | null;
  onNewConversation(): void;
  onOpenConversation(id: number): void;
  onRename(id: number, title: string): void;
  onDelete(id: number): void;
  onSelect(key: string): void;
  onClose(): void;
  /** Screens and groups (`group:<id>`) on the bottom bar, tagged "na barra" (ADR 0023). */
  onBar: string[];
  onEditShortcuts(): void;
};

type PanelTab = 'chats' | 'menu';

/**
 * Side panel over the current screen, closed by tapping the scrim: new
 * conversation and a two-tab switch. "Conversas" is the saved ones by day,
 * with a search, using the whole height; "Menu" is the plugin views and the
 * fixed screens, so a long history never pushes them out of reach. Opens on
 * "Menu" when a screen other than the chat is current. Android's back closes it.
 */
export function SidePanel(props: Props) {
  const t = useTheme();
  useBackHandler(props.onClose);
  const agent = props.destinations.filter((d) => d.group === 'agent');
  const health = props.destinations.filter((d) => d.group === 'health');
  const plugins = props.destinations.filter((d) => !d.group && !isFixed(d));
  const fixed = props.destinations.filter(isFixed);
  const [agentOpen, setAgentOpen] = useState(agent.some((d) => d.key === props.activeKey));
  const [healthOpen, setHealthOpen] = useState(health.some((d) => d.key === props.activeKey));
  const [tab, setTab] = useState<PanelTab>(props.activeKey === null ? 'chats' : 'menu');
  const current = props.conversations.find((c) => c.id === props.activeConversationId);
  const count = props.conversations.length;

  const barTag = (key: string) => (props.onBar.includes(key) ? <Tag label="na barra" tone="outline" /> : null);
  const groupTrailing = (key: string, open: boolean) => (
    <Row gap="sm">
      {barTag(key)}
      <Icon name={open ? 'up' : 'down'} size={20} color="muted" />
    </Row>
  );
  const place = (d: Destination, nested = false) => (
    <PanelItem
      key={d.key}
      label={d.title}
      strong={!nested}
      nested={nested}
      active={d.key === props.activeKey}
      onPress={() => props.onSelect(d.key)}
      trailing={barTag(d.key)}
    />
  );

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: t.scrim }]} onPress={props.onClose} accessibilityRole="button" accessibilityLabel="Fechar menu" />
      <View style={[styles.panel, { backgroundColor: t.bg }]}>
        <Row gap="md" style={styles.brand}>
          <Edji mood="idle" size={60} />
          <Text variant="display">Edji</Text>
        </Row>
        <View style={styles.newChat}>
          <Button full label="Nova conversa" onPress={props.onNewConversation} />
        </View>
        <View style={styles.tabs}>
          <Segmented
            options={[
              { key: 'chats', label: count > 0 ? `Conversas (${count})` : 'Conversas', accessibilityLabel: 'Conversas' },
              { key: 'menu', label: 'Menu' },
            ]}
            value={tab}
            onChange={setTab}
          />
        </View>
        {tab === 'chats' ? (
          <ConversationList
            conversations={props.conversations}
            activeId={props.activeConversationId}
            onOpen={props.onOpenConversation}
            onRename={props.onRename}
            onDelete={props.onDelete}
          />
        ) : (
          <ScrollView style={styles.scroll} contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
            {current && (
              <PanelItem
                label={current.title}
                onPress={props.onClose}
                accessibilityHint="Volta à conversa aberta"
                trailing={<Icon name="right" size={20} color="muted" />}
              />
            )}
            {agent.length > 0 && (
              <PanelItem
                strong
                label={AGENT_GROUP_TITLE}
                expanded={agentOpen}
                onPress={() => setAgentOpen((v) => !v)}
                trailing={groupTrailing('group:agent', agentOpen)}
              />
            )}
            {agentOpen && agent.map((d) => place(d, true))}
            {health.length > 0 && (
              <PanelItem
                strong
                label={HEALTH_GROUP_TITLE}
                expanded={healthOpen}
                onPress={() => setHealthOpen((v) => !v)}
                trailing={groupTrailing('group:health', healthOpen)}
              />
            )}
            {healthOpen && health.map((d) => place(d, true))}
            {plugins.map((d) => place(d))}
            <Divider />
            <PanelItem strong label="Editar atalhos" onPress={props.onEditShortcuts} accessibilityHint="Escolhe o que fica na barra de baixo" />
            {fixed.map((d) => place(d))}
          </ScrollView>
        )}
      </View>
    </View>
  );
}

function Divider() {
  const t = useTheme();
  return <View style={[styles.divider, { backgroundColor: t.surface }]} />;
}

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: '84%',
    maxWidth: 344,
    paddingTop: space.xxl * 2,
    borderTopRightRadius: radius.sheet,
    borderBottomRightRadius: radius.corner,
  },
  brand: { paddingHorizontal: space.xl, paddingBottom: space.lg },
  newChat: { paddingHorizontal: space.xl, paddingBottom: space.sm },
  tabs: { paddingHorizontal: space.xl, paddingBottom: space.sm },
  scroll: { flex: 1 },
  list: { paddingHorizontal: space.md, paddingBottom: space.xxl, gap: space.xs },
  divider: { height: 2, marginVertical: space.sm, marginHorizontal: space.md },
});
