import { useState } from 'react';
import type { Conversation } from '@/core/chatStore';
import { Actions, Button, Card, Stack, Tag, Text, TextField } from '@/ui';
import { PanelItem } from './PanelItem';

type Props = {
  conversation: Conversation;
  active: boolean;
  onOpen(): void;
  onRename(title: string): void;
  onDelete(): void;
};

type Menu = 'closed' | 'open' | 'rename' | 'delete';

/** A saved conversation in the side panel. Holding it offers to rename or delete, right below; holding again closes. */
export function ConversationItem({ conversation: c, active, onOpen, onRename, onDelete }: Props) {
  const [menu, setMenu] = useState<Menu>('closed');
  const [draft, setDraft] = useState(c.title);

  return (
    <Stack gap="xs">
      <PanelItem
        label={c.title}
        active={active}
        pending={c.titleStatus === 'pending'}
        onPress={onOpen}
        onLongPress={() => setMenu((m) => (m === 'closed' ? 'open' : 'closed'))}
        accessibilityHint="Toque e segure para renomear ou apagar"
        trailing={c.origin === 'voice' && <Tag label="voz" tone="outline" align="center" />}
      />
      {menu !== 'closed' && (
        <Card>
          {menu === 'open' && (
            <Actions>
              <Button role="secondary" size="sm" onCard label="Renomear" onPress={() => {
                setDraft(c.title);
                setMenu('rename');
              }} />
              <Button role="danger" size="sm" label="Apagar" onPress={() => setMenu('delete')} />
            </Actions>
          )}
          {menu === 'rename' && (
            <Rename
              draft={draft}
              onChange={setDraft}
              onCancel={() => setMenu('closed')}
              onSave={() => {
                onRename(draft);
                setMenu('closed');
              }}
            />
          )}
          {menu === 'delete' && (
            <>
              <Text variant="label">Apagar esta conversa? Não dá para desfazer.</Text>
              <Actions>
                <Button role="text" size="sm" label="Cancelar" onPress={() => setMenu('closed')} />
                <Button role="danger" size="sm" label="Apagar" onPress={() => {
                  onDelete();
                  setMenu('closed');
                }} />
              </Actions>
            </>
          )}
        </Card>
      )}
    </Stack>
  );
}

function Rename({ draft, onChange, onCancel, onSave }: { draft: string; onChange(v: string): void; onCancel(): void; onSave(): void }) {
  return (
    <>
      <TextField onCard value={draft} onChangeText={onChange} autoFocus onSubmitEditing={onSave} accessibilityLabel="Novo nome da conversa" />
      <Actions>
        <Button role="text" size="sm" label="Cancelar" onPress={onCancel} />
        <Button size="sm" label="Salvar" onPress={onSave} />
      </Actions>
    </>
  );
}
