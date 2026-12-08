import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Attachment } from '@/agent/attachments';
import { commandQuery, expandPrompt, matchCommands, resolveCommand, type Command, type CommandAction } from '@/core/commands';
import { mergeDraftText } from '@/core/share';
import { space } from '@/theme';
import { Actions, Button, IconButton, Row, Speech, Text, TextField, Touchable } from '@/ui';
import type { AttachmentsState } from '../useAttachments';
import { AttachmentStrip } from './AttachmentStrip';
import { AttachSheet } from './AttachSheet';
import { CommandList } from './CommandList';

type Props = {
  busy: boolean;
  attachments: AttachmentsState;
  onSend(text: string, attachments: Attachment[]): void;
  onStop(): void;
  onOpenSettings(): void;
  /** The commands the box can run (ADR 0037), actions first. */
  commands: readonly Command[];
  /** An app action was run from the box: it never becomes a message. */
  onCommand(action: CommandAction, args: string): void;
  /** A request command: [typed] shows in the chat, the model reads [expanded]. */
  onPrompt(command: Command, typed: string, expanded: string): void;
  /** Text to add to the box once per id: what another app shared (ADR 0025). */
  draft?: { id: number; text: string } | null;
};

/**
 * Text box with attach and send; send turns into stop while a reply streams.
 * Files wait above the box until sent (ADR 0009). No microphone here.
 */
export function Composer({ busy, attachments, onSend, onStop, onOpenSettings, commands, onCommand, onPrompt, draft }: Props) {
  const [text, setText] = useState('');
  useEffect(() => {
    if (draft) setText((typed) => mergeDraftText(typed, draft.text));
  }, [draft]);
  const [menu, setMenu] = useState(false);
  const { items, error, blockedModel } = attachments;
  const canSend = (text.trim().length > 0 || items.length > 0) && !busy && !blockedModel;

  // Suggestions while only a name is typed; with attachments the box is a message.
  const query = busy || items.length > 0 ? null : commandQuery(text);
  const suggestions = query === null ? [] : matchCommands(query, commands);

  const run = (command: Command, args: string) => {
    if (command.kind === 'prompt') {
      setText('');
      return onPrompt(command, args ? `/${command.name} ${args}` : `/${command.name}`, expandPrompt(command.prompt, args));
    }
    setText(command.action === 'help' ? '/' : '');
    if (command.action !== 'help') onCommand(command.action, args);
  };

  const pick = (command: Command) => {
    // A command that takes an argument waits for it; the rest run at once.
    if (command.arg) setText(`/${command.name} `);
    else run(command, '');
  };

  const send = () => {
    if (!canSend) return;
    const command = items.length === 0 ? resolveCommand(text, commands) : null;
    if (command) return run(command.command, command.args);
    onSend(text, attachments.take());
    setText('');
  };

  return (
    <View style={styles.root}>
      {items.length > 0 && <AttachmentStrip items={items} onRemove={attachments.remove} />}
      {items.length > 0 && !blockedModel && (
        <Text variant="caption" color="muted">
          Os anexos vão ao provedor do modelo junto com a mensagem. Ficam guardados só neste aparelho.
        </Text>
      )}
      {blockedModel && (
        <Speech mood="failed">
          <Text color="onSpeech">
            O modelo{' '}
            <Text variant="label" color="onSpeech">
              {blockedModel}
            </Text>{' '}
            não lê imagens. Troque de modelo ou tire a imagem da mensagem.
          </Text>
          <Actions>
            <Button role="speech" label="Abrir configurações" onPress={onOpenSettings} />
          </Actions>
        </Speech>
      )}
      {error && (
        <Text variant="caption" color="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      )}
      {suggestions.length > 0 && <CommandList commands={suggestions} onPick={pick} />}
      <Row align="flex-end">
        <IconButton icon="plus" label="Anexar" onPress={() => setMenu(true)} disabled={busy} />
        <Touchable accessibilityLabel="Comandos" onPress={() => setText((typed) => (typed === '' ? '/' : typed))} disabled={busy || items.length > 0} style={styles.slash}>
          <Text variant="mono" color="accent">
            /
          </Text>
        </Touchable>
        <TextField grow multiline maxHeight={140} value={text} onChangeText={setText} placeholder="Mensagem" accessibilityLabel="Mensagem para o Edji" />
        {busy ? (
          <IconButton role="primary" icon="stop" label="Parar resposta" onPress={onStop} />
        ) : (
          <IconButton role="primary" icon="send" label="Enviar" onPress={send} disabled={!canSend} />
        )}
      </Row>
      {menu && (
        <AttachSheet onCamera={attachments.takePhoto} onGallery={attachments.pickImages} onFile={attachments.pickFiles} onClose={() => setMenu(false)} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  slash: { width: 40, height: 48, alignItems: 'center', justifyContent: 'center' },
  root: { gap: space.md, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md },
});
