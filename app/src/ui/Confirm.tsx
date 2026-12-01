import { useState } from 'react';
import { Button } from './Button';
import { Actions, Row, Stack } from './layout';
import { Text } from './Text';

type Props = {
  /** Beside the button that starts it. */
  title?: string;
  /** The button that starts it. */
  label: string;
  /** What is about to be lost. */
  question: string;
  /** The button that does it; [label] by default. */
  confirm?: string;
  onConfirm(): void | Promise<void>;
  size?: 'md' | 'sm';
};

/** A delete button that asks in place before doing it. Every destructive action in the app goes through here. */
export function Confirm({ title, label, question, confirm = label, onConfirm, size }: Props) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    const start = <Button role="danger" size={size} label={label} onPress={() => setAsking(true)} />;
    return title ? (
      <Row gap="md">
        <Text variant="label" grow>
          {title}
        </Text>
        {start}
      </Row>
    ) : (
      <Actions>{start}</Actions>
    );
  }
  return (
    <Stack gap="md" accessibilityLiveRegion="polite">
      <Text variant="label">{question}</Text>
      <Actions>
        <Button role="text" size={size} label="Cancelar" onPress={() => setAsking(false)} />
        <Button
          role="danger"
          size={size}
          label={confirm}
          onPress={async () => {
            await onConfirm();
            setAsking(false);
          }}
        />
      </Actions>
    </Stack>
  );
}
