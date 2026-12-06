import { IconButton, Icon, Row, Text, Touchable } from '@/ui';
import { space } from '@/theme';

type Props = {
  title: string;
  onMenu(): void;
  /** Starts a new conversation; shown on an open one. */
  onNew?(): void;
  /** On a screen of a group: the title gets ▾ and opens the group's screens (ADR 0022). */
  onTitlePress?(): void;
};

/** Screen title with the button that opens the side panel. */
export function Header({ title, onMenu, onNew, onTitlePress }: Props) {
  const text = (
    <Text variant="title" numberOfLines={1} accessibilityRole="header" style={{ flexShrink: 1 }}>
      {title}
    </Text>
  );
  return (
    <Row gap="xs" style={{ paddingHorizontal: space.md, paddingVertical: space.sm }}>
      <IconButton role="bare" icon="menu" label="Abrir menu" onPress={onMenu} />
      {onTitlePress ? (
        <Row grow>
          <Touchable onPress={onTitlePress} accessibilityLabel={`${title}, trocar de tela`} hitSlop={space.sm} style={{ flexShrink: 1 }}>
            <Row gap="xs">
              {text}
              <Icon name="down" size={20} />
            </Row>
          </Touchable>
        </Row>
      ) : (
        <Row grow>{text}</Row>
      )}
      {onNew && <IconButton role="bare" icon="plus" label="Nova conversa" onPress={onNew} />}
    </Row>
  );
}
