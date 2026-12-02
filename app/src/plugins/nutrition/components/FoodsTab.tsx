import { View } from 'react-native';
import { space, useTheme } from '@/theme';
import { Card, Row, Stack, Text, Touchable } from '@/ui';
import type { Food } from '../types';
import { foodLine } from './format';

type Props = { foods: Food[]; onOpen(food: Food): void };

/**
 * Alimentos: the person's own foods, by name, in one card that keeps its
 * place; empty, the card says how to add one. They are searched with the TACO.
 */
export function FoodsTab({ foods, onOpen }: Props) {
  const t = useTheme();
  return (
    <Stack gap="md">
      <Card gap="xs" style={{ paddingVertical: space.xs }}>
        {foods.length === 0 ? (
          <Stack gap="xs" style={{ minHeight: 72, justifyContent: 'center' }}>
            <Text variant="label">Nenhum alimento seu ainda</Text>
            <Text variant="caption">Mande no chat a foto do rótulo e da tabela nutricional, ou conte os valores de uma receita.</Text>
          </Stack>
        ) : (
          foods.map((f, i) => {
            const line = foodLine(f);
            return (
              <View key={f.ref}>
                {i > 0 && <View style={{ height: 1, backgroundColor: t.bg }} />}
                <Touchable
                  onPress={() => onOpen(f)}
                  accessibilityRole="button"
                  accessibilityLabel={`${f.name}, ${line.detail}, ${line.kcal} kcal ${line.per}`}
                  style={{ minHeight: 72, justifyContent: 'center' }}
                >
                  <Row gap="md">
                    <Stack gap="xs" grow>
                      <Text variant="label" numberOfLines={1}>
                        {f.name}
                      </Text>
                      <Text variant="caption" numberOfLines={1}>
                        {line.detail}
                      </Text>
                    </Stack>
                    <Stack gap="xs" style={{ width: 96, alignItems: 'flex-end' }}>
                      <Text variant="label" tabular>
                        {line.kcal}
                      </Text>
                      <Text variant="caption" color="muted" numberOfLines={1}>
                        {line.per}
                      </Text>
                    </Stack>
                  </Row>
                </Touchable>
              </View>
            );
          })
        )}
      </Card>
      <Text variant="caption" color="muted">
        {foods.length ? 'Entram na busca junto com a TACO. Toque num alimento para corrigir a porção ou apagar.' : 'Entram na busca junto com a TACO.'}
      </Text>
    </Stack>
  );
}
