import type { Skill } from '@/core/skills/types';
import { Card, Row, Stack, Tag, Text } from '@/ui';
import { originLabel } from '../origin';

type Props = { skill: Skill; onPress(): void };

/** One skill in the list: name, origin, when to use and (for the user's own) who made it. */
export function SkillCard({ skill, onPress }: Props) {
  const note = skill.editable
    ? `${skill.enabled ? '' : 'Desligada · '}${skill.createdBy === 'agent' ? 'Criada pelo agente' : 'Criada por você'}`
    : skill.enabled
      ? null
      : 'Plugin desligado';
  return (
    <Card onPress={onPress} gap="xs" accessibilityLabel={`${skill.name}, ${originLabel(skill.origin)}${skill.enabled ? '' : ', desligada'}`} style={{ opacity: skill.enabled ? 1 : 0.55 }}>
      <Row align="flex-start">
        <Text variant="label" grow numberOfLines={1}>
          {skill.name}
        </Text>
        <Tag label={originLabel(skill.origin)} />
      </Row>
      <Stack gap="xs">
        <Text variant="caption" color="muted" numberOfLines={2}>
          {skill.when}
        </Text>
        {note && (
          <Text variant="caption" color="muted">
            {note}
          </Text>
        )}
      </Stack>
    </Card>
  );
}
