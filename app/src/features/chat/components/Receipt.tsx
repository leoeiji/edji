import type { ToolPart } from '@/agent/agent';
import { radius, space, speakerCorners, useTheme } from '@/theme';
import { Button, Icon, Row, Stack, Tag, Text } from '@/ui';
import { toolNames } from './ToolCall';

/**
 * What a call changed (ADR 0020), below the reply: the action, the change and
 * Desfazer while it can be taken back; "Desfeito" once it was.
 */
export function Receipt({ tool, onUndo }: { tool: ToolPart; onUndo?: () => void }) {
  const t = useTheme();
  const { plugin, action } = toolNames(tool);
  const undo = tool.undo;
  if (!undo) return null;
  return (
    <Row
      gap="md"
      style={[{ borderWidth: 1.5, borderColor: t.accent, paddingLeft: space.lg, paddingRight: space.xs, paddingVertical: space.xs, minHeight: 56 }, speakerCorners('edji', radius.control)]}
    >
      <Icon name="check" size={20} />
      <Stack gap="xs" grow>
        <Text variant="caption" color="muted" numberOfLines={1}>
          {[plugin, action].filter(Boolean).join(' · ')}
        </Text>
        <Text variant="label" numberOfLines={2}>
          {undo.label}
        </Text>
      </Stack>
      {undo.done ? (
        <Tag label="Desfeito" tone="outline" />
      ) : (
        onUndo && <Button role="text" size="sm" label="Desfazer" accessibilityLabel={`Desfazer: ${undo.label}`} onPress={onUndo} />
      )}
    </Row>
  );
}
