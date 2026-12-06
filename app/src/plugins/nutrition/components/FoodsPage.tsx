import { emitChanged, OPEN_CHAT } from '@/core/events';
import { BackLink, Button, Text } from '@/ui';
import type { Food } from '../types';
import { FoodsTab } from './FoodsTab';

/** Meus alimentos, inside the plan (Figma 5i · A3): the person's foods, and how to add one. */
export function FoodsPage({ foods, onBack, onOpen }: { foods: Food[]; onBack(): void; onOpen(food: Food): void }) {
  return (
    <>
      <BackLink label="Plano" onPress={onBack} />
      <Text variant="title">Meus alimentos</Text>
      <FoodsTab foods={foods} onOpen={onOpen} />
      <Button full role="secondary" label="Cadastrar alimento" onPress={() => emitChanged(OPEN_CHAT)} accessibilityHint="Abre uma conversa nova com o Edji" />
    </>
  );
}
