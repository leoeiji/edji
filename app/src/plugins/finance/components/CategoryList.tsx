import { BackLink, ListItem, Text } from '@/ui';
import type { CategoryWithCount } from '../transaction';

/** The user's categories with how many entries each has; tapping one renames, merges or deletes it. */
export function CategoryList({ categories, onBack, onEdit }: { categories: CategoryWithCount[]; onBack(): void; onEdit(c: CategoryWithCount): void }) {
  return (
    <>
      <BackLink label="Gastos" onPress={onBack} />
      <Text variant="title">Categorias</Text>
      <Text variant="caption" color="muted">
        {categories.length ? 'Toque numa categoria para renomear, juntar com outra ou apagar.' : 'Nenhuma ainda. Crie tocando num registro.'}
      </Text>
      {categories.map((c) => (
        <ListItem
          key={c.id}
          title={c.name}
          titleLines={1}
          onPress={() => onEdit(c)}
          trailing={
            <Text variant="caption" color="muted">
              {c.count === 1 ? '1 registro' : `${c.count} registros`}
            </Text>
          }
        />
      ))}
    </>
  );
}
