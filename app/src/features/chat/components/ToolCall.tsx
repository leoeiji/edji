import { Linking, StyleSheet } from 'react-native';
import type { ToolPart } from '@/agent/agent';
import { toolLabel } from '@/core/registry';
import { PLUGINS } from '@/plugins';
import { radius, space, speakerCorners, useTheme, type ColorRole } from '@/theme';
import { Actions, Button, Speech, Stack, Text } from '@/ui';

type Props = {
  tool: ToolPart;
  /** Set while the call waits for the person (ADR 0013): the card shows Permitir and Recusar. */
  onDecide?(approved: boolean): void;
};

/**
 * A call that waits for the person, or that they just answered (ADR 0013):
 * the Edji asking, on its own in the chat. Every other call is a step of the
 * reply's trail (`Trail`).
 */
export function ToolCall({ tool, onDecide }: Props) {
  const { plugin, action } = toolNames(tool);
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

/** A step opened in the trail: the technical name, the input and the handler's reply. */
export function StepDetails({ tool }: { tool: ToolPart }) {
  const skillId = writtenSkill(tool);
  return (
    <Stack gap="sm">
      <Details tool={tool} />
      <Text selectable color={tool.output === undefined ? 'muted' : 'text'}>
        {tool.output ?? (tool.state === 'running' ? 'Rodando...' : 'Interrompida antes de terminar.')}
      </Text>
      {skillId && tool.state === 'done' && (
        <Actions>
          <Button role="secondary" size="sm" onCard label="Abrir skill" onPress={() => Linking.openURL(`edji://skills/${skillId}`)} />
        </Actions>
      )}
    </Stack>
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

/** "Agenda" and "Marcar evento", from "Agenda · Marcar evento". */
export function toolNames(tool: Pick<ToolPart, 'name'>): { plugin: string; action: string } {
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
