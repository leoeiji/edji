import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Attachment } from '@/agent/attachments';
import { mergeDraftText } from '@/core/share';
import { space } from '@/theme';
import { Actions, Button, IconButton, Row, Speech, Text, TextField } from '@/ui';
import type { AttachmentsState } from '../useAttachments';
import { AttachmentStrip } from './AttachmentStrip';
import { AttachSheet } from './AttachSheet';

type Props = {
  busy: boolean;
  attachments: AttachmentsState;
  onSend(text: string, attachments: Attachment[]): void;
  onStop(): void;
  onOpenSettings(): void;
  /** Text to add to the box once per id: what another app shared (ADR 0025). */
  draft?: { id: number; text: string } | null;
};

/**
 * Text box with attach and send; send turns into stop while a reply streams.
 * Files wait above the box until sent (ADR 0009). No microphone here.
 */
export function Composer({ busy, attachments, onSend, onStop, onOpenSettings, draft }: Props) {
  const [text, setText] = useState('');
  useEffect(() => {
    if (draft) setText((typed) => mergeDraftText(typed, draft.text));
  }, [draft]);
  const [menu, setMenu] = useState(false);
  const { items, error, blockedModel } = attachments;
  const canSend = (text.trim().length > 0 || items.length > 0) && !busy && !blockedModel;

  const send = () => {
    if (!canSend) return;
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
      <Row align="flex-end">
        <IconButton icon="plus" label="Anexar" onPress={() => setMenu(true)} disabled={busy} />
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
  root: { gap: space.md, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md },
});
