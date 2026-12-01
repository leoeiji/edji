import { StyleSheet, View } from 'react-native';
import type { Attachment } from '@/agent/attachments';
import { radius, space, speakerCorners, useTheme } from '@/theme';
import { Actions, Button, Card, Mark, Row, Speech, Text } from '@/ui';
import { AttachmentList } from './AttachmentList';

/** What the person said, on their side. */
export function UserMessage({ text, attachments = [] }: { text: string; attachments?: Attachment[] }) {
  const t = useTheme();
  return (
    <View style={[styles.user, { backgroundColor: t.surface }, speakerCorners('you', radius.control)]}>
      {attachments.length > 0 && <AttachmentList items={attachments} />}
      {text !== '' && <Text selectable>{text}</Text>}
    </View>
  );
}

/** Past this many characters a reply is reading, not speech, and gets the smaller text. */
const SPEECH_MAX_CHARS = 140;

/** The Edji's reply: text across the whole width, with no bubble. A short one is said louder; it only ever gets smaller as it streams. */
export function ReplyMessage({ text }: { text: string }) {
  return (
    <Text selectable variant={text.length <= SPEECH_MAX_CHARS ? 'speech' : 'body'}>
      {text}
    </Text>
  );
}

/** The Edji at work, before the first words. */
export function ThinkingMessage() {
  return (
    <Speech mood="thinking">
      <Text variant="speech" color="onSpeech" accessibilityLiveRegion="polite">
        Pensando...
      </Text>
    </Speech>
  );
}

/** Our own message when a reply didn't come. [latest] speaks with the body; older ones stay quiet. [onSettings] when the key or the model is missing: the Edji is asleep. */
export function ErrorMessage({ text, latest, onSettings }: { text: string; latest: boolean; onSettings?: () => void }) {
  if (!latest) {
    return (
      <Card>
        <Row align="flex-start">
          <Mark state="failed" label="Falhou" />
          <Text selectable grow>
            {text}
          </Text>
        </Row>
      </Card>
    );
  }
  return (
    <Speech mood={onSettings ? 'asleep' : 'failed'}>
      <Text selectable variant="speech" color="onSpeech">
        {text}
      </Text>
      {onSettings && (
        <Actions>
          <Button role="speech" label="Abrir configurações" onPress={onSettings} />
        </Actions>
      )}
    </Speech>
  );
}

/** A short state line. */
export function NoteMessage({ text }: { text: string }) {
  return (
    <Text variant="caption" color="muted">
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  user: { alignSelf: 'flex-end', maxWidth: '86%', paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.md },
});
