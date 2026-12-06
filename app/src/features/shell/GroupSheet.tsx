import { View } from 'react-native';
import type { Destination } from '@/navigation/destinations';
import { radius, space, speakerCorners, useTheme } from '@/theme';
import { Icon, ListItem, Sheet, Text } from '@/ui';
import { shortcutIcon } from './shortcutIcons';

type Props = {
  title: string;
  screens: Destination[];
  currentKey: string;
  onSelect(key: string): void;
  onClose(): void;
};

/** The screens of a group (ADR 0023, Figma 8.2.2), opened from the title's ▾ or the lit bar item. */
export function GroupSheet({ title, screens, currentKey, onSelect, onClose }: Props) {
  const t = useTheme();
  return (
    <Sheet title={title} onClose={onClose}>
      <Text variant="caption" color="muted">
        Telas deste grupo. A barra volta sempre para a última que você abriu.
      </Text>
      <View>
        {screens.map((d) => {
          const current = d.key === currentKey;
          return (
            <View
              key={d.key}
              style={[{ paddingHorizontal: space.md, backgroundColor: current ? t.surface : 'transparent' }, speakerCorners('you', radius.control)]}
            >
              <ListItem
                title={d.title}
                leading={<Icon name={shortcutIcon(d.key)} />}
                trailing={current ? <Icon name="check" /> : undefined}
                onPress={() => onSelect(d.key)}
                accessibilityLabel={current ? `${d.title}, aberta` : d.title}
              />
            </View>
          );
        })}
      </View>
    </Sheet>
  );
}
