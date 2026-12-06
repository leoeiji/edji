import { Icon, IconTile, ListItem } from '@/ui';
import { planLine } from '../stats';
import type { Plan } from '../types';

/**
 * The way to the plan, fixed on Hoje above the ask bar (Figma 5i · A1 and
 * A1b): the plan in one line, a draft waiting to be checked, or, without
 * either, how to start.
 */
export function PlanRow({ plan, draft, onPress }: { plan: Plan | null; draft: Plan | null; onPress(): void }) {
  const [title, detail] = draft
    ? ['Plano novo para conferir', 'Lido do PDF. Só vale depois de salvar.']
    : plan
      ? ['Plano da nutri', planLine(plan)]
      : ['Mandar o plano da nutri', 'PDF ou foto. Vira metas e refeições.'];
  return (
    <ListItem
      title={title}
      detail={detail}
      detailLines={1}
      leading={<IconTile name="note" />}
      trailing={<Icon name="right" size={18} color="muted" />}
      onPress={onPress}
      accessibilityHint="Abre o plano"
    />
  );
}
