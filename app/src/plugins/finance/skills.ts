import type { PluginSkill } from '@/core/skills/types';

/** How-tos the agent loads on demand (ADR 0010). Tool names are as the model sees them (`finance__categorize`). */
export const FINANCE_SKILLS: PluginSkill[] = [
  {
    id: 'categorize',
    name: 'Organizar categorias',
    when: 'Quando a pessoa pedir para categorizar, organizar ou arrumar as categorias dos gastos.',
    instructions: [
      'Como organizar as categorias:',
      '1. finance__uncategorized: descrições sem categoria e as categorias que já existem.',
      '2. Agrupe as descrições. Reaproveite as categorias existentes; crie uma nova só quando nenhuma servir, com nome curto ("Mercado", "Transporte").',
      '3. Deixe de fora o que for ambíguo (nome de pessoa, "PIX", "Pagamento") e pergunte depois.',
      '4. Com mais de 10 descrições ou alguma categoria nova, mostre a proposta (categoria: descrições) e espere o ok antes de aplicar. Na voz, resuma em uma frase e pergunte se pode aplicar.',
      '5. Aplique com finance__categorize por descrição, em lote: vale para os registros passados e os próximos. Por id só quando a pessoa falar de um registro específico.',
      '6. Se ainda sobrar descrição sem categoria, repita a partir do passo 1.',
      '7. Responda quantas descrições foram categorizadas e quais ficaram para a pessoa decidir.',
      'Renomear ou juntar categorias: finance__rename_category. Apagar categoria (finance__delete_category) só quando a pessoa pedir.',
    ].join('\n'),
  },
];
