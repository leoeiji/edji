import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { McpAccess } from '@/core/mcp/store';
import { useTheme } from '@/theme';

type Props = { value: McpAccess; onChange(access: McpAccess): void; toolName: string };

const OPTIONS: { key: McpAccess; label: string; a11y: string }[] = [
  { key: 'off', label: 'Desligado', a11y: 'o agente não vê' },
  { key: 'ask', label: 'Perguntar', a11y: 'pede sua aprovação a cada uso' },
  { key: 'allow', label: 'Permitir', a11y: 'roda sem perguntar' },
];

/** The three access states of an MCP tool (ADR 0013), as a segmented control. */
export function AccessPicker({ value, onChange, toolName }: Props) {
  const t = useTheme();
  return (
    <View style={[styles.row, { borderColor: t.line, backgroundColor: t.bg }]} accessibilityRole="radiogroup">
      {OPTIONS.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${toolName}: ${o.label}, ${o.a11y}`}
            style={[styles.option, on && { backgroundColor: o.key === 'off' ? t.surface : t.heroBg }]}
          >
            <Text style={[styles.text, { color: on ? (o.key === 'off' ? t.text : t.heroHi) : t.muted }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', borderRadius: 999, borderWidth: StyleSheet.hairlineWidth, padding: 3, gap: 2 },
  option: { flex: 1, borderRadius: 999, paddingVertical: 7, alignItems: 'center' },
  text: { fontSize: 13, fontWeight: '700' },
});
