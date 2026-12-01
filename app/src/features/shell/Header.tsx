import { IconButton, Row, Text } from '@/ui';
import { space } from '@/theme';

type Props = {
  title: string;
  onMenu(): void;
  /** Starts a new conversation; shown on an open one. */
  onNew?(): void;
};

/** Screen title with the button that opens the side panel. */
export function Header({ title, onMenu, onNew }: Props) {
  return (
    <Row gap="xs" style={{ paddingHorizontal: space.md, paddingVertical: space.sm }}>
      <IconButton role="bare" icon="menu" label="Abrir menu" onPress={onMenu} />
      <Text variant="title" grow numberOfLines={1} accessibilityRole="header">
        {title}
      </Text>
      {onNew && <IconButton role="bare" icon="plus" label="Nova conversa" onPress={onNew} />}
    </Row>
  );
}
