import { useEffect, useState } from 'react';
import { deleteAllConversations, SAVE_VOICE_SETTING, savesVoiceConversations, setSetting } from '@/core/chatStore';
import { getDb } from '@/core/db';
import { ensureReady } from '@/core/runtime';
import { Confirm, Mark, Row, Section, SwitchItem, Text } from '@/ui';

/** Whether voice sessions are saved, and erasing every conversation. */
export function ConversationSettings() {
  const [saveVoice, setSaveVoice] = useState<boolean | null>(null);
  const [erased, setErased] = useState(false);

  useEffect(() => {
    (async () => {
      await ensureReady();
      setSaveVoice(await savesVoiceConversations(await getDb()));
    })();
  }, []);

  const toggle = async (value: boolean) => {
    setSaveVoice(value);
    await setSetting(await getDb(), SAVE_VOICE_SETTING, value ? '1' : '0');
  };

  return (
    <Section title="Conversas">
      <SwitchItem
        title="Guardar conversas por voz"
        detail="Desligado, fechar a sessão de voz apaga a conversa."
        value={saveVoice ?? true}
        disabled={saveVoice === null}
        onChange={toggle}
      />
      <Confirm
        title="Apagar todas as conversas"
        size="sm"
        label="Apagar"
        confirm="Apagar tudo"
        question="Apagar todas as conversas deste celular? Não dá para desfazer."
        onConfirm={async () => {
          await deleteAllConversations(await getDb());
          setErased(true);
        }}
      />
      {erased && (
        <Row accessibilityLiveRegion="polite">
          <Mark state="done" />
          <Text variant="label">Conversas apagadas.</Text>
        </Row>
      )}
      <Text variant="caption" color="muted">
        As conversas ficam só neste celular.
      </Text>
    </Section>
  );
}
