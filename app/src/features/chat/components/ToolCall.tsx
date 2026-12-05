import { useState } from 'react';
import { Linking, StyleSheet } from 'react-native';
import type { ToolPart } from '@/agent/agent';
import { formatDuration } from '@/core/chatView';
import { toolLabel } from '@/core/registry';
import { PLUGINS } from '@/plugins';
import { radius, space, speakerCorners, useTheme, type ColorRole } from '@/theme';
import { Actions, Button, Card, Icon, Mark, Row, Speech, Stack, Tag, Text, Touchable, type MarkState } from '@/ui';
import { SkillRead } from './SkillRead';

type Props = {
  tool: ToolPart;
  /** Set while the call waits for the person (ADR 0013): the card shows Permitir and Recusar. */
  onDecide?(approved: boolean): void;
  /** Set while the change can be taken back (ADR 0020): the card shows Desfazer, without opening it. */
  onUndo?(): void;
};

const STATE: Record<ToolPart['state'], { mark: MarkState; label: string }> = {
  running: { mark: 'running', label: 'rodando' },
  done: { mark: 'done', label: 'concluída' },
  failed: { mark: 'failed', label: 'falhou' },
  approval: { mark: 'asking', label: 'esperando sua aprovação' },
};

/**
 * A tool call in the chat: one line with its state, "Plugin · Ação" and time.
 * A tap opens the technical name, the input and the handler's reply. A call
 * that waits for approval is the Edji asking.
 */
export function ToolCall({ tool, onDecide, onUndo }: Props) {
  const [open, setOpen] = useState(false);
  // Reading a skill is a quiet line and never shows the skill's text (ADR 0010).
  if (tool.name === 'skills.load') return <SkillRead tool={tool} />;
  if (tool.state === 'approval') return <Approval tool={tool} onDecide={onDecide} />;

  const { plugin, action } = names(tool);
  const { mark, label } = STATE[tool.state];
  const skillId = writtenSkill(tool);
  const line = (
    <Row gap="sm">
      <Mark state={mark} />
      <Text variant="label" numberOfLines={1}>
        {plugin}
      </Text>
      <Text color="muted" grow numberOfLines={1}>
        {action ? `· ${action}` : ''}
      </Text>
      {tool.durationMs !== undefined && (
        <Text variant="caption" color="muted" tabular>
          {formatDuration(tool.durationMs)}
        </Text>
      )}
      <Icon name={open ? 'down' : 'right'} size={20} color="muted" />
    </Row>
  );
  const toggle = { onPress: () => setOpen((v) => !v), accessibilityState: { expanded: open }, accessibilityLabel: `${plugin} ${action}, ${label}` };
  const undo = <Undo tool={tool} onUndo={onUndo} />;
  if (!open) {
    return (
      <Stack gap="sm">
        <Touchable {...toggle} hitSlop={10}>
          {line}
        </Touchable>
        {undo}
      </Stack>
    );
  }
  return (
    <Card gap="md">
      <Touchable {...toggle} hitSlop={10}>
        {line}
      </Touchable>
      <Details tool={tool} />
      <Text selectable color={tool.output === undefined ? 'muted' : 'text'}>
        {tool.output ?? (tool.state === 'running' ? 'Rodando...' : 'Interrompida antes de terminar.')}
      </Text>
      {skillId && tool.state === 'done' && (
        <Actions>
          <Button role="secondary" size="sm" onCard label="Abrir skill" onPress={() => Linking.openURL(`edji://skills/${skillId}`)} />
        </Actions>
      )}
      {undo}
    </Card>
  );
}

/** "Desfazer" while the change can be taken back, "Desfeito" once it was (ADR 0020). */
function Undo({ tool, onUndo }: Pick<Props, 'tool' | 'onUndo'>) {
  if (!tool.undo || tool.state !== 'done') return null;
  if (tool.undo.done) return <Tag label="Desfeito" tone="outline" />;
  if (!onUndo) return null;
  return (
    <Actions>
      <Button size="sm" label="Desfazer" accessibilityLabel={`Desfazer: ${tool.undo.label}`} onPress={onUndo} />
    </Actions>
  );
}

function Approval({ tool, onDecide }: Props) {
  const { plugin, action } = names(tool);
  const decision = tool.approval?.decision;
  return (
    <Speech mood={decision ? 'thinking' : 'asking'}>
      <Text variant="speech" color="onSpeech">
        {decision === 'approved' ? 'Permitido. Continuando...' : decision === 'denied' ? 'Recusado. Continuando...' : 'O Edji quer fazer isso. Você permite?'}
      </Text>
      <Text variant="label" color="onSpeechStrong">
        {[plugin, action].filter(Boolean).join(' · ')}
      </Text>
      <Details tool={tool} nameColor="onSpeech" />
      {onDecide && (
        <Actions>
          <Button role="speechQuiet" label="Recusar" onPress={() => onDecide(false)} />
          <Button role="speech" label="Permitir" onPress={() => onDecide(true)} />
        </Actions>
      )}
    </Speech>
  );
}

/** The technical name and the input, as the tool gets them. */
function Details({ tool, nameColor = 'muted' }: { tool: ToolPart; nameColor?: ColorRole }) {
  const t = useTheme();
  const entries = Object.entries(tool.input);
  return (
    <Stack gap="sm">
      <Text variant="mono" color={nameColor}>
        {tool.name}
      </Text>
      {entries.length > 0 && (
        <Stack gap="xs" style={[styles.input, { backgroundColor: t.bg }, speakerCorners('edji', radius.corner * 2)]}>
          {entries.map(([key, value]) => (
            <Text key={key} variant="mono">
              <Text variant="mono" color="muted">
                {key}{' '}
              </Text>
              {typeof value === 'string' ? value : JSON.stringify(value)}
            </Text>
          ))}
        </Stack>
      )}
    </Stack>
  );
}

function names(tool: ToolPart): { plugin: string; action: string } {
  const [plugin, ...action] = toolLabel(PLUGINS, tool.name).split(' · ');
  return { plugin, action: action.join(' · ') };
}

/** The skill a call created or changed, to link to it. */
function writtenSkill(tool: ToolPart): string | null {
  if (tool.name === 'skills.create') return tool.output?.match(/user\.[a-z0-9_]+/)?.[0] ?? null;
  if (tool.name === 'skills.update') return typeof tool.input.id === 'string' ? tool.input.id : null;
  return null;
}

const styles = StyleSheet.create({
  input: { paddingHorizontal: space.md, paddingVertical: space.sm },
});
