import { Pressable, View } from 'react-native';
import { space, speakerCorners, useTheme } from '@/theme';
import { Text } from './Text';

type Option<K extends string> = { key: K; label: string; accessibilityLabel?: string };

type Props<K extends string> = {
  options: readonly Option<K>[];
  value: NoInfer<K>;
  onChange(key: NoInfer<K>): void;
  /** `tabs` switch what is below; `choice` picks a value. */
  kind?: 'tabs' | 'choice';
  onCard?: boolean;
};

/** A few options in one bar, one of them on. */
export function Segmented<K extends string>({ options, value, onChange, kind = 'tabs', onCard }: Props<K>) {
  const t = useTheme();
  return (
    <View
      accessibilityRole={kind === 'tabs' ? 'tablist' : 'radiogroup'}
      style={[{ flexDirection: 'row', backgroundColor: onCard ? t.bg : t.surface, padding: 3 }, speakerCorners('you', 22, 5)]}
    >
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            hitSlop={{ top: 4, bottom: 4 }}
            accessibilityRole={kind === 'tabs' ? 'tab' : 'radio'}
            accessibilityState={kind === 'tabs' ? { selected: on } : { checked: on }}
            accessibilityLabel={o.accessibilityLabel}
            style={[
              { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xs, backgroundColor: on ? t.accent : 'transparent' },
              speakerCorners('you', 19, 4),
            ]}
          >
            <Text variant="caption" color={on ? 'onAccent' : 'muted'} align="center" numberOfLines={1} adjustsFontSizeToFit>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
