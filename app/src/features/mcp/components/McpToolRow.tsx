import { useState } from 'react';
import type { McpAccess, McpTool } from '@/core/mcp/store';
import { Row, Stack, Tag, Text, Touchable } from '@/ui';
import { AccessPicker } from './AccessPicker';

type Props = { tool: McpTool; onAccess(access: McpAccess): void };

/**
 * One tool of a server: name, the server's hints and the access picker. The
 * description opens on a tap; it is the server's text, shown as is.
 */
export function McpToolRow({ tool, onAccess }: Props) {
  const [open, setOpen] = useState(false);
  const hint = tool.readOnly ? 'Só leitura' : tool.destructive ? 'Pode apagar' : tool.readOnly === false ? 'Escreve' : null;
  const params = Object.keys(tool.parameters.properties ?? {});
  return (
    <Stack>
      <Touchable onPress={() => setOpen((v) => !v)} accessibilityState={{ expanded: open }} hitSlop={8}>
        <Row align="flex-start">
          <Stack gap="xs" grow>
            <Text variant="label">{tool.title ?? tool.name}</Text>
            {tool.title && (
              <Text variant="mono" color="muted">
                {tool.name}
              </Text>
            )}
          </Stack>
          {hint && <Tag label={hint} tone={tool.destructive ? 'danger' : 'quiet'} />}
        </Row>
      </Touchable>
      {open && tool.description ? <Text variant="caption">{tool.description}</Text> : null}
      {open && params.length > 0 && (
        <Text variant="mono" color="muted">
          {params.join(', ')}
        </Text>
      )}
      <AccessPicker value={tool.access} onChange={onAccess} toolName={tool.title ?? tool.name} />
    </Stack>
  );
}
