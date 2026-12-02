import { useState } from 'react';
import { Button, Card, Confirm, Row, Stack, Text } from '@/ui';
import type { PlanInput } from '../store';
import type { Plan } from '../types';
import { GoalsForm } from './GoalsForm';
import { PlanGoals, PlanMeals, PlanNotes } from './PlanMeals';

type Props = {
  plan: Plan | null;
  draft: Plan | null;
  onSaveDraft(id: number): void;
  onDiscardDraft(): void;
  onSaveGoals(input: PlanInput): void;
  onDeletePlan(): void;
};

const STEPS: [string, string][] = [
  ['Mande o plano da nutri', 'Em PDF, no chat. O Edji monta as metas e as refeições.'],
  ['Confira', 'Nada vale antes de você salvar aqui.'],
  ['Conte o que comeu', 'Segure o botão lateral e fale: “almocei arroz e feijão”.'],
];

/**
 * Plano. A draft read from the PDF waits here for "Salvar plano", the only
 * way it counts (never by voice or chat). Then the plan in use: goals, meals,
 * the nutritionist's notes. Without a plan: how to start, or goals by hand.
 */
export function PlanTab({ plan, draft, onSaveDraft, onDiscardDraft, onSaveGoals, onDeletePlan }: Props) {
  const [editing, setEditing] = useState(false);
  if (editing) return <GoalsForm current={plan} onCancel={() => setEditing(false)} onSave={(input) => (onSaveGoals(input), setEditing(false))} />;
  if (draft) {
    return (
      <Stack gap="lg">
        <Text variant="title">Confira antes de usar</Text>
        <Text variant="caption" color="muted">
          Rascunho lido do PDF. Se algo estiver errado, peça ao Edji para corrigir. Nada vale antes de salvar.
        </Text>
        <PlanGoals plan={draft} />
        <PlanMeals plan={draft} />
        <PlanNotes notes={draft.notes} />
        <Text variant="caption" color="muted">
          As kcal de cada refeição são estimadas pelos alimentos; o PDF não traz. Os dias anteriores ficam com a meta antiga.
        </Text>
        <Button full role="secondary" label="Descartar rascunho" onPress={onDiscardDraft} />
        <Button full label="Salvar plano" onPress={() => onSaveDraft(draft.id)} />
      </Stack>
    );
  }
  if (!plan) {
    return (
      <Stack gap="lg">
        <Stack gap="xs">
          <Text variant="title">Nenhum plano ainda</Text>
          <Text variant="caption" color="muted">
            Sem plano, o Edji anota e soma, sem metas.
          </Text>
        </Stack>
        <Card gap="lg">
          {STEPS.map(([title, detail], i) => (
            <Row key={title} gap="md" align="flex-start">
              <Text variant="title">{i + 1}</Text>
              <Stack gap="xs" grow>
                <Text variant="label">{title}</Text>
                <Text variant="caption" color="muted">
                  {detail}
                </Text>
              </Stack>
            </Row>
          ))}
        </Card>
        <Button full role="secondary" label="Escrever metas à mão" onPress={() => setEditing(true)} />
        <Attribution />
      </Stack>
    );
  }
  return (
    <Stack gap="lg">
      <PlanGoals plan={plan} />
      <PlanMeals plan={plan} />
      <PlanNotes notes={plan.notes} />
      <Button full role="secondary" label="Mudar metas" onPress={() => setEditing(true)} />
      <Confirm label="Apagar plano" question="Apagar o plano? O que você anotou fica, sem metas a partir de hoje." onConfirm={onDeletePlan} />
      <Attribution />
    </Stack>
  );
}

/** The table's license asks for the source to be cited. */
function Attribution() {
  return (
    <Text variant="caption" color="muted">
      Valores de alimentos: Tabela Brasileira de Composição de Alimentos (TACO), 4ª edição, NEPA/Unicamp. O que a tabela não tem é estimado e marcado.
    </Text>
  );
}
