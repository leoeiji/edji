import type { Plugin } from '@/core/plugin';
import { calendarPlugin } from './calendar';
import { contextPlugin } from './context';
import { financePlugin } from './finance';
import { memoryPlugin } from './memory';
import { nutritionPlugin } from './nutrition';
import { routinesPlugin } from './routines';
import { screenPlugin } from './screen';
import { timePlugin } from './time';
import { tonePlugin } from './tone';
import { usagePlugin } from './usage';

/** Every plugin compiled into the app, in side-panel order. Add new plugins here. */
export const PLUGINS: Plugin[] = [routinesPlugin, financePlugin, usagePlugin, memoryPlugin, tonePlugin, contextPlugin, screenPlugin, timePlugin, calendarPlugin, nutritionPlugin];
