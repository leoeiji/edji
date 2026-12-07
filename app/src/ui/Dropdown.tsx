import { useState } from 'react';
import { View } from 'react-native';
import { radius, space, speakerCorners, useTheme } from '@/theme';
import { Icon } from './Icon';
import { Row, Stack } from './layout';
import { Text } from './Text';
import { Touchable } from './Touchable';

export type DropdownOption<K extends string> = {
  key: K;
  label: string;
  detail?: string;
  /** Up to three colors that say what the option looks like. */
  swatch?: readonly string[];
};

type Props<K extends string> = {
  options: readonly DropdownOption<K>[];
  value: NoInfer<K>;
  onChange(key: NoInfer<K>): void;
  label: string;
  onCard?: boolean;
};

function Swatch({ colors, ring }: { colors: readonly string[]; ring: string }) {
  return (
    <Row gap="xs" style={{ gap: -6 }}>
      {colors.map((c, i) => (
        <View key={i} style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: c, borderWidth: 1, borderColor: ring }} />
      ))}
    </Row>
  );
}

/** One value picked from a short list that opens under the field. */
export function Dropdown<K extends string>({ options, value, onChange, label, onCard }: Props<K>) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.key === value) ?? options[0];
  return (
    <Stack gap="sm">
      <Touchable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="combobox"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        style={[{ minHeight: 50, paddingHorizontal: space.lg, backgroundColor: onCard ? t.bg : t.surface }, speakerCorners('you', radius.control, 5)]}
      >
        <Row gap="md" align="center" style={{ minHeight: 50 }}>
          {current.swatch ? <Swatch colors={current.swatch} ring={t.muted} /> : null}
          <Text variant="label" grow>
            {current.label}
          </Text>
          <Icon name={open ? 'up' : 'down'} color="text" />
        </Row>
      </Touchable>
      {open && (
        <Stack gap="xs" accessibilityRole="menu" style={[{ padding: space.sm, backgroundColor: onCard ? t.bg : t.surface }, speakerCorners('edji', radius.control)]}>
          {options.map((o) => {
            const on = o.key === value;
            return (
              <Touchable
                key={o.key}
                onPress={() => {
                  onChange(o.key);
                  setOpen(false);
                }}
                accessibilityRole="menuitem"
                accessibilityState={{ selected: on }}
                style={[{ paddingHorizontal: space.md, paddingVertical: space.sm, backgroundColor: on ? t.surface : 'transparent' }, speakerCorners('you', 18, 4)]}
              >
                <Row gap="md" align="center">
                  {o.swatch ? <Swatch colors={o.swatch} ring={t.muted} /> : null}
                  <Stack gap="xs" grow>
                    <Text variant="label">{o.label}</Text>
                    {o.detail ? (
                      <Text variant="caption" color="muted">
                        {o.detail}
                      </Text>
                    ) : null}
                  </Stack>
                  {on ? <Icon name="check" color="text" /> : null}
                </Row>
              </Touchable>
            );
          })}
        </Stack>
      )}
    </Stack>
  );
}
