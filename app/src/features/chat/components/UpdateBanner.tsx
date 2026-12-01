import { useState } from 'react';
import { View } from 'react-native';
import { canAct, statusLine } from '@/core/appUpdate';
import type { AppUpdate } from '@/hooks/useAppUpdate';
import { space } from '@/theme';
import { Actions, Button, Speech, Text } from '@/ui';

/** Shown above the chat when a newer version is out (ADR 0007). "Depois" hides it until the next start. */
export function UpdateBanner({ update }: { update: AppUpdate }) {
  const [dismissed, setDismissed] = useState(false);
  const { check, phase, message } = update;
  if (dismissed || check?.status !== 'available') return null;
  const busy = !canAct(phase);

  return (
    <View style={{ paddingHorizontal: space.xl, paddingTop: space.sm }}>
      <Speech mood={busy ? 'thinking' : message ? 'failed' : 'idle'}>
        <Text variant="speech" color="onSpeech">
          Edji {check.release.version} disponível
        </Text>
        <Text variant="caption" color={message ? 'onSpeechStrong' : 'onSpeech'} accessibilityLiveRegion="polite">
          {message ?? (phase === 'idle' ? 'O Android pede para confirmar.' : statusLine(check, phase, update.progress))}
        </Text>
        <Actions>
          {!busy && <Button role="speechQuiet" size="sm" label="Depois" onPress={() => setDismissed(true)} />}
          <Button role="speech" size="sm" label="Atualizar" onPress={update.install} loading={busy} />
        </Actions>
      </Speech>
    </View>
  );
}
