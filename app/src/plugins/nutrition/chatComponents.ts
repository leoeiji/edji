import type { PluginComponent } from '@/core/plugin';
import { MEAL, MEALS, SUMMARY } from './cards';
import { MealCard } from './components/MealCard';
import { MealList } from './components/MealList';
import { Summary } from './components/Summary';

/** The specs of `cards.ts` with the drawing: the same components as the plugin's screen. */
export const NUTRITION_COMPONENTS: PluginComponent[] = [
  { ...SUMMARY, Component: Summary },
  { ...MEALS, Component: MealList },
  { ...MEAL, Component: MealCard },
];
