import { Linking, View } from 'react-native';
import { familyDot, speakerCorners, useTheme } from '@/theme';
import { Button, Dot, Row, Stack, Text } from '@/ui';
import type { ProposalProps } from '../cards';
import { FAMILY_NAMES } from '../graph/family';

const open = (url: string) => Linking.openURL(url).catch(() => {});

/**
 * What the chat shows after the agent creates or changes a routine (Figma 5m.2): the name, the path as dots and
 * "Ver grafo" / "Testar", which open the routine's screen.
 */
export function Proposal({ routineId: id, name, trigger, steps, total, changed }: ProposalProps) {
  const t = useTheme();
  return (
    <View style={[{ backgroundColor: t.surface, padding: 14, gap: 10 }, speakerCorners('edji', 16, 3)]}>
      <Stack gap="xs">
        <Text variant="caption" color="muted">
          {changed ? 'Rotina alterada' : 'Rotina criada'}
        </Text>
        <Text variant="label" numberOfLines={2}>
          {name}
        </Text>
        <Text variant="caption" color="muted" numberOfLines={2}>
          {trigger}
        </Text>
      </Stack>
      <Stack gap="xs">
        {steps.map((s, i) => (
          <Row key={i} gap="sm">
            <Dot color={familyDot(t, s.family)} size={8} />
            <Text numberOfLines={1} grow>
              {s.title}
            </Text>
            <Text variant="graphDetail" color="muted">
              {FAMILY_NAMES[s.family].toLowerCase()}
            </Text>
          </Row>
        ))}
        {total > steps.length - 1 && (
          <Text variant="caption" color="muted">
            +{total - (steps.length - 1)} {total - (steps.length - 1) === 1 ? 'passo' : 'passos'}
          </Text>
        )}
      </Stack>
      <Row gap="sm">
        <Button label="Ver grafo" size="sm" onPress={() => open(`edji://routines/${id}`)} accessibilityHint="Abre a rotina" />
        <Button label="Testar" role="secondary" size="sm" onPress={() => open(`edji://routines/${id}/test`)} accessibilityHint="Roda sem efeitos e mostra o caminho" />
      </Row>
    </View>
  );
}
