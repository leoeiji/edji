import { StyleSheet, View } from 'react-native';
import { HOME } from '@/navigation/destinations';
import { barShortcuts, MAX_SHORTCUTS, moveShortcut, toggleShortcut, type Shortcut, type ShortcutKey } from '@/navigation/shortcuts';
import { space, TOUCH } from '@/theme';
import { Button, Checkbox, DragList, Icon, Row, Sheet, Stack, Text, Touchable } from '@/ui';
import { shortcutIcon } from './shortcutIcons';

type Props = {
  saved: ShortcutKey[];
  options: Shortcut[];
  onChange(keys: ShortcutKey[]): void;
  onClose(): void;
};

const ROW = TOUCH + space.sm;

/**
 * "Atalhos" (ADR 0023, Figma 8.1.5): Conversa always first, up to four picked
 * items that drag into order, then the rest. Every change is saved at once;
 * "Pronto" only closes.
 */
export function ShortcutsSheet({ saved, options, onChange, onClose }: Props) {
  const picked = barShortcuts(saved, options);
  const keys = picked.map((s) => s.key);
  const rest = options.filter((o) => !keys.includes(o.key));
  const full = picked.length >= MAX_SHORTCUTS;
  const toggle = (key: ShortcutKey) => onChange(toggleShortcut(saved, key, options));

  return (
    <Sheet
      title="Atalhos"
      onClose={onClose}
      footer={
        <Stack gap="md">
          <Text variant="caption" color="muted" align="center">
            {`${picked.length} de ${MAX_SHORTCUTS} escolhidos`}
          </Text>
          <Button full label="Pronto" onPress={onClose} />
        </Stack>
      }
    >
      <Text variant="caption" color="muted">
        {`Escolha até ${MAX_SHORTCUTS}. Arraste para mudar a ordem.`}
      </Text>
      <View>
        <Line shortcut={{ key: HOME.key, title: HOME.title }} detail="Sempre o primeiro" checked locked />
        <DragList
          items={picked}
          keyOf={(s) => s.key}
          labelOf={(s) => s.title}
          rowHeight={ROW}
          onMove={(from, to) => onChange(moveShortcut(keys, from, to))}
          renderRow={(s) => <Line shortcut={s} checked onPress={() => toggle(s.key)} />}
        />
        {rest.map((s) => (
          <Line key={s.key} shortcut={s} checked={false} disabled={full} onPress={() => toggle(s.key)} />
        ))}
      </View>
    </Sheet>
  );
}

type LineProps = { shortcut: Shortcut; detail?: string; checked: boolean; locked?: boolean; disabled?: boolean; onPress?(): void };

function Line({ shortcut, detail, checked, locked, disabled, onPress }: LineProps) {
  const body = (
    <Row gap="md" style={[styles.line, disabled && styles.disabled]}>
      <Checkbox checked={checked} locked={locked} />
      <Icon name={shortcutIcon(shortcut.key)} />
      <Stack gap="xs" grow>
        <Text variant="label" numberOfLines={1}>
          {shortcut.title}
        </Text>
        {detail && (
          <Text variant="caption" color="muted">
            {detail}
          </Text>
        )}
      </Stack>
    </Row>
  );
  if (!onPress) return body;
  return (
    <Touchable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled: !!disabled }}
      accessibilityLabel={shortcut.title}
      accessibilityHint={disabled ? `Tire um para escolher outro; cabem ${MAX_SHORTCUTS}` : undefined}
    >
      {body}
    </Touchable>
  );
}

const styles = StyleSheet.create({
  line: { minHeight: ROW },
  disabled: { opacity: 0.4 },
});
