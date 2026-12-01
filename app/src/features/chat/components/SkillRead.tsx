import type { ToolPart } from '@/agent/agent';
import { skillDisplayName } from '@/core/skills/types';
import { useSkills } from '@/hooks/useSkills';
import { Icon, Row, Text } from '@/ui';

/** The agent read a skill: one quiet line with a book. It never opens and never shows the skill's text (ADR 0010). */
export function SkillRead({ tool }: { tool: ToolPart }) {
  const { skills } = useSkills();
  const id = typeof tool.input.id === 'string' ? tool.input.id : '';
  const name = skillDisplayName(id, skills ?? []);
  const failed = tool.state === 'failed';
  const verb = tool.state === 'running' ? 'Lendo a skill' : failed ? 'Não achou a skill' : 'Leu a skill';
  return (
    <Row accessible accessibilityLabel={`${verb} ${name}`}>
      <Icon name="book" size={20} color={failed ? 'danger' : 'muted'} />
      <Text variant="caption" color={failed ? 'danger' : 'muted'}>
        {verb}
      </Text>
      <Text variant="label" color={failed ? 'danger' : 'text'} grow numberOfLines={1}>
        {name}
      </Text>
    </Row>
  );
}
