import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { emitChanged, OPEN_CHAT } from '@/core/events';
import { useTheme } from '@/theme';
import { BackLink, Button, Confirm, Dot, Icon, KeyValue, ListItem, Row, Stack, Text } from '@/ui';
import type { PlanInput } from '../store';
import { NUTRIENT_UNIT, NUTRIENTS, type Plan } from '../types';
import { formatAmount } from './format';
import { GoalsForm } from './GoalsForm';

type Props = {
  plan: Plan | null;
  draft: Plan | null;
  foods: number;
  onBack(): void;
  onFoods(): void;
  onReport(): void;
  onSaveDraft(id: number): void;
  onDiscardDraft(): void;
  onSaveGoals(input: PlanInput): void;
  onDeletePlan(): void;
};

const GOAL_LABEL = { kcal: 'Energia', protein: 'Proteína', carbs: 'Carbo', fat: 'Gordura', fiber: 'Fibra' } as const;

/**
 * The plan as a property sheet (Figma 5i · A3), reached from the plan row on
 * Hoje: the goals, the meals and their times, the nutritionist's notes, then
 * Meus alimentos, the report and a new plan. A draft read from a PDF waits
 * here for "Salvar plano", the only way it counts (never by voice or chat).
 */
export function PlanPage(p: Props) {
  const t = useTheme();
  const [editing, setEditing] = useState(false);
  if (editing) {
    return <GoalsForm current={p.plan} onCancel={() => setEditing(false)} onSave={(input) => (p.onSaveGoals(input), setEditing(false))} />;
  }
  const shown = p.draft ?? p.plan;
  const more = (
    <Group title="Mais">
      <Link title="Meus alimentos" note={p.foods ? String(p.foods) : undefined} onPress={p.onFoods} />
      <Link title="Relatório para a nutri" note="PDF ou CSV" onPress={p.onReport} />
      <Link title={p.plan ? 'Trocar plano' : 'Mandar o plano'} note="PDF no chat" onPress={() => emitChanged(OPEN_CHAT)} />
      <Link title={p.plan ? 'Mudar metas à mão' : 'Escrever metas à mão'} onPress={() => setEditing(true)} />
    </Group>
  );
  return (
    <>
      <BackLink label="Hoje" onPress={p.onBack} />
      <Stack gap="xs">
        <Text variant="title">{p.draft ? 'Confira o plano novo' : 'Plano da nutri'}</Text>
        <Row gap="sm">
          {shown && <Dot color={p.draft ? t.muted : t.accent} size={7} hollow={!!p.draft} />}
          <Text variant="caption" color="muted">
            {p.draft
              ? 'Lido do PDF. Só vale depois de salvar; peça ao Edji para corrigir o que estiver errado.'
              : p.plan
                ? `Em uso${p.plan.startsOn ? ` desde ${p.plan.startsOn.split('-').reverse().slice(0, 2).join('/')}` : ''} · ${p.plan.label}`
                : 'Nenhum plano ainda. Sem plano, o Edji anota e soma, sem metas.'}
          </Text>
        </Row>
      </Stack>
      {shown && (
        <Group>
          {NUTRIENTS.map((k) => (
            <KeyValue
              key={k}
              label={GOAL_LABEL[k]}
              value={shown.goals[k] === null ? 'sem meta' : `${formatAmount(shown.goals[k]!)} ${NUTRIENT_UNIT[k]}`}
              note={k === 'fiber' && shown.goals[k] !== null ? 'no mínimo' : undefined}
            />
          ))}
        </Group>
      )}
      {shown && shown.meals.length > 0 && (
        <Group title={`Refeições · ${shown.meals.length}`}>
          {shown.meals.map((m) => (
            <ListItem key={m.name} title={m.name} detail={m.description ?? undefined} detailLines={2} trailing={m.time ? <Text variant="caption" color="muted" tabular>{m.time}</Text> : undefined} />
          ))}
        </Group>
      )}
      {shown && shown.notes.length > 0 && (
        <Group title="Recados da nutri">
          {shown.notes.map((n) => (
            <Text key={n}>{n}</Text>
          ))}
        </Group>
      )}
      {p.draft ? (
        <Stack gap="sm">
          <Button full label="Salvar plano" onPress={() => p.onSaveDraft(p.draft!.id)} />
          <Button full role="secondary" label="Descartar" onPress={p.onDiscardDraft} />
        </Stack>
      ) : (
        more
      )}
      {p.plan && !p.draft && <Confirm label="Apagar plano" question="Apagar o plano? O que você anotou fica, sem metas a partir de hoje." onConfirm={p.onDeletePlan} />}
      <Text variant="caption" color="muted">
        Valores dos alimentos: TACO, 4ª edição (NEPA/Unicamp). O que a tabela não tem é estimado.
      </Text>
    </>
  );
}

/** Rows divided by thin lines, under a small label: the property sheet of Rotinas (5h · B2). */
function Group({ title, children }: { title?: string; children: ReactNode }) {
  const t = useTheme();
  const rows = (Array.isArray(children) ? children.flat() : [children]).filter(Boolean);
  return (
    <Stack gap="xs">
      {title && (
        <Text variant="caption" color="muted" accessibilityRole="header">
          {title}
        </Text>
      )}
      <View style={{ height: 1, backgroundColor: t.surface }} />
      {rows.map((row, i) => (
        <View key={i}>
          {i > 0 && <View style={{ height: 1, backgroundColor: t.surface }} />}
          <View style={{ paddingVertical: 10 }}>{row}</View>
        </View>
      ))}
      <View style={{ height: 1, backgroundColor: t.surface }} />
    </Stack>
  );
}

function Link({ title, note, onPress }: { title: string; note?: string; onPress(): void }) {
  return (
    <ListItem
      title={title}
      onPress={onPress}
      trailing={
        <Row gap="sm">
          {note && (
            <Text variant="caption" color="muted">
              {note}
            </Text>
          )}
          <Icon name="right" size={18} color="muted" />
        </Row>
      }
    />
  );
}
