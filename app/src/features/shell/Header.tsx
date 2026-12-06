import type { ReactNode } from 'react';
import { IconButton, Icon, Row, Text, Touchable } from '@/ui';
import { space } from '@/theme';

type Props = {
  title: string;
  onMenu(): void;
  /** Starts a new conversation; shown on an open one. */
  onNew?(): void;
  /** On a screen of a group: the title gets ▾ and opens the group's screens (ADR 0023). */
  onTitlePress?(): void;
  /** Beside the title's end, such as the chat's context ring (ADR 0028). */
  accessory?: ReactNode;
};

/** Screen title with the button that opens the side panel. */
export function Header({ title, onMenu, onNew, onTitlePress, accessory }: Props) {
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
      {accessory}
      {onNew && <IconButton role="bare" icon="plus" label="Nova conversa" onPress={onNew} />}
    </Row>
  );
}
