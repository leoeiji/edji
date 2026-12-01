import type { ReactNode } from 'react';
import { Card } from './Card';
import { Row, Stack } from './layout';
import { Text } from './Text';
import { space } from '@/theme';

type Props = {
  /** The small label on top. */
  title: string;
  /** Beside the label. */
  note?: string;
  /** A sentence that says what the section found. */
  headline?: string | null;
  lead?: string | null;
  /** Below the card. */
  footnote?: string;
  /** Content goes in a card; off when it brings its own cards. */
  card?: boolean;
  children?: ReactNode;
};

/** One chapter of a screen: a label, what it says, and its card. */
export function Section({ title, note, headline, lead, footnote, card = true, children }: Props) {
  return (
    <Stack gap="sm" style={{ marginTop: space.sm }}>
      <Row align="baseline">
        <Text variant="label" color="muted" accessibilityRole="header">
          {title}
        </Text>
        {note && (
          <Text variant="caption" color="muted">
            {note}
          </Text>
        )}
      </Row>
      {headline ? <Text variant="speech">{headline}</Text> : null}
      {lead ? (
        <Text variant="caption" color="muted">
          {lead}
        </Text>
      ) : null}
      {children ? card ? <Card>{children}</Card> : children : null}
      {footnote && (
        <Text variant="caption" color="muted">
          {footnote}
        </Text>
      )}
    </Stack>
  );
}
