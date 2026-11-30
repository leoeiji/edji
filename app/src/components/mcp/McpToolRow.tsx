import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { McpAccess, McpTool } from '@/core/mcp/store';
import { useTheme } from '@/theme';
import { AccessPicker } from './AccessPicker';

type Props = { tool: McpTool; onAccess(access: McpAccess): void };

/**
 * One tool of a server: name, the server's hints and the access picker. The
 * description opens on a tap; it is the server's text, shown as is.
 */
export function McpToolRow({ tool, onAccess }: Props) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const hint = tool.readOnly ? 'Só leitura' : tool.destructive ? 'Pode apagar' : tool.readOnly === false ? 'Escreve' : null;
  const params = Object.keys(tool.parameters.properties ?? {});
  return (
    <View style={styles.root}>
      <Pressable onPress={() => setOpen((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.name, { color: t.text }]}>{tool.title ?? tool.name}</Text>
          {tool.title && <Text style={[styles.raw, { color: t.muted }]}>{tool.name}</Text>}
        </View>
        {hint && (
          <Text style={[styles.badge, { color: tool.destructive ? t.danger : t.muted, borderColor: t.line }]}>{hint}</Text>
        )}
      </Pressable>
      {open && (
        <View style={styles.body}>
          {tool.description ? <Text style={[styles.desc, { color: t.text }]}>{tool.description}</Text> : null}
          {params.length > 0 && <Text style={[styles.raw, { color: t.muted }]}>{params.join(', ')}</Text>}
        </View>
      )}
      <AccessPicker value={tool.access} onChange={onAccess} toolName={tool.title ?? tool.name} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 8, paddingVertical: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { fontSize: 15, fontWeight: '700' },
  raw: { fontFamily: 'monospace', fontSize: 12 },
  badge: { fontSize: 11, fontWeight: '700', borderWidth: StyleSheet.hairlineWidth, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  body: { gap: 6 },
  desc: { fontSize: 13, lineHeight: 19 },
});
