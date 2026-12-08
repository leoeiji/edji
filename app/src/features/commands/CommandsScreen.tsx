import { useState } from 'react';
import { View } from 'react-native';
import { originLabel, type Command } from '@/core/commands';
import { getDb } from '@/core/db';
import { createUserCommand, deleteUserCommand, updateUserCommand } from '@/core/userCommands';
import { useCommands } from '@/hooks/useCommands';
import { PLUGINS } from '@/plugins';
import { space } from '@/theme';
import { Actions, Button, ListItem, Screen, Section, Tag, Text } from '@/ui';
import { CommandForm, type CommandDraft } from './components/CommandForm';

type Mode = { kind: 'list' } | { kind: 'form'; editing: string | null; draft: CommandDraft };

const EMPTY: CommandDraft = { name: '', description: '', prompt: '' };

const row = (c: Command, onPress?: () => void) => (
  <ListItem
    key={c.name}
    title={`/${c.name}${c.arg ? ` ${c.arg}` : ''}`}
    detail={c.description}
    trailing={<Tag label={originLabel(c)} tone={c.kind === 'action' ? 'quiet' : 'outline'} />}
    onPress={onPress}
  />
);

/**
 * Slash commands (ADR 0036): the app's actions and the plugins' requests,
 * read-only, and the person's own, which they write here or ask the Edji to
 * write ("crie o comando /resumo").
 */
export function CommandsScreen() {
  const { commands, user } = useCommands();
  const [mode, setMode] = useState<Mode>({ kind: 'list' });
  if (!user) return null;

  const save = async (draft: CommandDraft): Promise<string | null> => {
    const db = await getDb();
    const editing = mode.kind === 'form' ? mode.editing : null;
    const r = editing ? await updateUserCommand(db, editing, draft) : await createUserCommand(db, PLUGINS, draft, 'user');
    if (!r.ok) return r.reason;
    setMode({ kind: 'list' });
    return null;
  };

  if (mode.kind === 'form') {
    const taken = commands.map((c) => c.name).filter((n) => n !== mode.editing);
    return (
      <Screen>
        <CommandForm
          key={mode.editing ?? 'new'}
          initial={mode.draft}
          editing={mode.editing !== null}
          taken={taken}
          onCancel={() => setMode({ kind: 'list' })}
          onSave={save}
          onDelete={
            mode.editing
              ? async () => {
                  await deleteUserCommand(await getDb(), mode.editing!);
                  setMode({ kind: 'list' });
                }
              : undefined
          }
        />
      </Screen>
    );
  }

  const mine = new Set(user.map((c) => c.name));
  const actions = commands.filter((c) => c.kind === 'action');
  const plugins = commands.filter((c) => c.kind === 'prompt' && c.origin.kind === 'plugin');
  const own = commands.filter((c) => mine.has(c.name) && c.kind === 'prompt' && c.origin.kind === 'user');
  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <Text color="muted">Digite / no chat para usar. Ações rodam na hora; pedidos são enviados ao Edji, que executa.</Text>
        <Section title="Ações do app" note="rodam na hora, sem modelo" card={false}>
          {actions.map((c) => row(c))}
        </Section>
        {plugins.length > 0 && (
          <Section title="Pedidos de plugins" note="só com o plugin ligado" card={false}>
            {plugins.map((c) => row(c))}
          </Section>
        )}
        <Section title="Seus" note="peça ao Edji para criar um, ou escreva aqui" card={false}>
          {own.length === 0 && <Text color="muted">Você ainda não tem comandos.</Text>}
          {own.map((c) => {
            const u = user.find((x) => x.name === c.name)!;
            return row(c, () => setMode({ kind: 'form', editing: u.name, draft: { name: u.name, description: u.description, prompt: u.prompt } }));
          })}
        </Section>
      </Screen>
      <Actions style={{ paddingHorizontal: space.xl, paddingVertical: space.md }}>
        <Button label="Novo comando" onPress={() => setMode({ kind: 'form', editing: null, draft: EMPTY })} />
      </Actions>
    </View>
  );
}
