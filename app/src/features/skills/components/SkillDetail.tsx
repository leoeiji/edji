import type { Skill } from '@/core/skills/types';
import { Actions, Button, Card, Confirm, Row, Section, Speech, SwitchItem, Tag, Text } from '@/ui';
import { originLabel } from '../origin';

type Props = {
  skill: Skill;
  onToggle(enabled: boolean): void;
  onEdit(): void;
  onDelete(): void | Promise<void>;
  /** Opens the form with a copy of this skill, to edit as the user's own. */
  onCopy(): void;
};

/** A skill's text. System and plugin skills are read-only, with "Criar cópia"; the user's can be edited, switched off or deleted. */
export function SkillDetail({ skill, onToggle, onEdit, onDelete, onCopy }: Props) {
  const source = skill.origin.kind === 'plugin' ? `do plugin ${skill.origin.pluginName}` : 'do Edji';
  return (
    <>
      <Row>
        <Tag label={originLabel(skill.origin)} tone="outline" align="center" />
        {skill.createdBy && (
          <Text variant="caption" color="muted">
            {skill.createdBy === 'agent' ? 'criada pelo agente' : 'criada por você'}
          </Text>
        )}
      </Row>
      <Text variant="display">{skill.name}</Text>
      <Text color="muted">{skill.when}</Text>

      {skill.editable ? (
        <Card>
          <SwitchItem title="Ligada" detail="Aparece no catálogo do agente" value={skill.enabled} onChange={onToggle} label="Skill ligada" />
        </Card>
      ) : (
        <Speech>
          <Text color="onSpeech">
            Somente leitura. Vem {source} e muda quando ele atualizar. Nem você nem o agente podem editar. Para ajustar, crie uma cópia sua.
            {!skill.enabled ? ' O plugin está desligado, então o agente não vê esta skill.' : ''}
          </Text>
        </Speech>
      )}

      <Section title="Instruções">
        <Text selectable variant="mono">
          {skill.instructions}
        </Text>
      </Section>
      <Text variant="caption" color="muted">
        {skill.editable ? `Carregada ${skill.loadCount ?? 0} ${skill.loadCount === 1 ? 'vez' : 'vezes'} · ` : ''}
        {skill.id}
      </Text>

      {skill.editable ? (
        <>
          <Button full label="Editar" onPress={onEdit} />
          <Confirm label="Apagar" question="Apagar esta skill? Não dá para desfazer." onConfirm={onDelete} />
        </>
      ) : (
        <Actions>
          <Button label="Criar cópia para editar" onPress={onCopy} />
        </Actions>
      )}
    </>
  );
}
