import type { Plugin } from '@/core/plugin';
import { financePlugin } from './finance';
import { memoryPlugin } from './memory';
import { nutritionPlugin } from './nutrition';
import { routinesPlugin } from './routines';
import { timePlugin } from './time';
import { usagePlugin } from './usage';

/** Every plugin compiled into the app, in side-panel order. Add new plugins here. */
export const PLUGINS: Plugin[] = [routinesPlugin, financePlugin, usagePlugin, memoryPlugin, timePlugin, nutritionPlugin];
