import type { ReactNode } from 'react';
import { radius, space, speakerCorners, TOUCH, useTheme } from '@/theme';
import { Row, Text, Touchable } from '@/ui';

type Props = {
  label: string;
  onPress(): void;
  onLongPress?(): void;
  active?: boolean;
  /** A place in the app, heavier than a conversation. */
  strong?: boolean;
  /** Inside a group. */
  nested?: boolean;
  /** A title still being written by the light model. */
  pending?: boolean;
  trailing?: ReactNode;
  accessibilityHint?: string;
  expanded?: boolean;
};

/** One line of the side panel. */
export function PanelItem({ label, onPress, onLongPress, active, strong, nested, pending, trailing, accessibilityHint, expanded }: Props) {
  const t = useTheme();
  return (
    <Touchable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ selected: active, expanded }}
      style={[{ paddingHorizontal: space.md, backgroundColor: active ? t.surface : 'transparent' }, speakerCorners('you', radius.control)]}
    >
      <Row style={{ minHeight: TOUCH - 4, paddingLeft: nested ? space.xxl : 0 }}>
        <Text variant={strong ? 'label' : 'body'} color={pending ? 'muted' : 'text'} grow numberOfLines={1}>
          {label}
        </Text>
        {trailing}
      </Row>
    </Touchable>
  );
}
