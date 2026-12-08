import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import type { Conversation } from '@/core/chatStore';
import { filterConversations, groupConversations } from '@/core/chatView';
import { space } from '@/theme';
import { Stack, Text, TextField } from '@/ui';
import { ConversationItem } from './ConversationItem';

type Props = {
  conversations: Conversation[];
  activeId: number | null;
  onOpen(id: number): void;
  onRename(id: number, title: string): void;
  onDelete(id: number): void;
};

/** The side panel's "Conversas" tab: a search over the titles and the conversations by day, using the whole height. */
export function ConversationList({ conversations, activeId, onOpen, onRename, onDelete }: Props) {
  const [query, setQuery] = useState('');
  const shown = filterConversations(conversations, query);
  const groups = groupConversations(shown, Date.now());
  return (
    <>
      {conversations.length > 0 && (
        <View style={styles.search}>
          <TextField
            accessibilityLabel="Buscar conversas"
            placeholder={`Buscar em ${conversations.length} conversas`}
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
        </View>
      )}
      <ScrollView style={styles.scroll} contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
        {query.trim() !== '' && shown.length === 0 && (
          <Text color="muted" style={styles.day}>
            Nenhuma conversa com “{query.trim()}”.
          </Text>
        )}
        {groups.map((g) => (
          <Stack key={g.title} gap="xs">
            <Text variant="caption" color="muted" style={styles.day} accessibilityRole="header">
              {g.title}
            </Text>
            {g.items.map((c) => (
              <ConversationItem
                key={c.id}
                conversation={c}
                active={c.id === activeId}
                onOpen={() => onOpen(c.id)}
                onRename={(title) => onRename(c.id, title)}
                onDelete={() => onDelete(c.id)}
              />
            ))}
          </Stack>
        ))}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  search: { paddingHorizontal: space.xl, paddingBottom: space.xs },
  scroll: { flex: 1 },
  list: { paddingHorizontal: space.md, paddingBottom: space.xxl, gap: space.xs },
  day: { paddingHorizontal: space.md, paddingTop: space.md },
});
