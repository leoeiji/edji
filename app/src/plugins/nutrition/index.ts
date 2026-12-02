import type { Plugin } from '@/core/plugin';
import { NutritionView } from './NutritionView';
import { NUTRITION_SKILLS } from './skills';
import { NUTRITION_MIGRATIONS } from './store';
import { nutritionTools } from './tools';

/**
 * Nutrição, first item of the side panel's "Saúde" group: the person says
 * what they ate and the agent logs it by meal, with numbers the app computes
 * from the TACO table (bundled, local); the nutritionist's PDF becomes a
 * draft plan that only the screen's button saves. Nothing here becomes a
 * memory: every tool keeps its turn out of the memory's extraction.
 */
export const nutritionPlugin: Plugin = {
  id: 'nutrition',
  name: 'Nutrição',
  version: '1',
  enabledByDefault: true,
  tools: nutritionTools(),
  skills: NUTRITION_SKILLS,
  view: { title: 'Nutrição', group: 'health', Component: NutritionView },
  migrations: NUTRITION_MIGRATIONS,
};
