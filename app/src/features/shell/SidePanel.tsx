import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { Conversation } from '@/core/chatStore';
import { groupConversations } from '@/core/chatView';
import { AGENT_GROUP_TITLE, HEALTH_GROUP_TITLE, isFixed, type Destination } from '@/navigation/destinations';
import { radius, space, useTheme } from '@/theme';
import { Button, Edji, Icon, Row, Stack, Tag, Text, useBackHandler } from '@/ui';
import { ConversationItem } from './ConversationItem';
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

/**
 * Side panel over the current screen, closed by tapping the scrim: new
 * conversation, the saved ones by day, then the plugin views and the fixed
 * screens. Android's back closes it.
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
  const groups = groupConversations(props.conversations, Date.now());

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
        <ScrollView style={styles.scroll} contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
          {groups.map((g) => (
            <Stack key={g.title} gap="xs">
              <Text variant="caption" color="muted" style={styles.day} accessibilityRole="header">
                {g.title}
              </Text>
              {g.items.map((c) => (
                <ConversationItem
                  key={c.id}
                  conversation={c}
                  active={c.id === props.activeConversationId}
                  onOpen={() => props.onOpenConversation(c.id)}
                  onRename={(title) => props.onRename(c.id, title)}
                  onDelete={() => props.onDelete(c.id)}
                />
              ))}
            </Stack>
          ))}
          <Divider />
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
  scroll: { flex: 1 },
  list: { paddingHorizontal: space.md, paddingBottom: space.xxl, gap: space.xs },
  day: { paddingHorizontal: space.md, paddingTop: space.md },
  divider: { height: 2, marginVertical: space.sm, marginHorizontal: space.md },
});
