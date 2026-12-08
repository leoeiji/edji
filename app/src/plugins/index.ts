import type { Plugin } from '@/core/plugin';
import { calendarPlugin } from './calendar';
import { contextPlugin } from './context';
import { devicesPlugin } from './devices';
import { feedPlugin } from './feed';
import { financePlugin } from './finance';
import { memoryPlugin } from './memory';
import { nutritionPlugin } from './nutrition';
import { openPlugin } from './open';
import { researchPlugin } from './research';
import { routinesPlugin } from './routines';
import { screenPlugin } from './screen';
import { timePlugin } from './time';
import { tonePlugin } from './tone';
import { usagePlugin } from './usage';

/** Every plugin compiled into the app, in side-panel order. Add new plugins here. */
export const PLUGINS: Plugin[] = [feedPlugin, routinesPlugin, financePlugin, usagePlugin, memoryPlugin, tonePlugin, contextPlugin, screenPlugin, researchPlugin, timePlugin, calendarPlugin, nutritionPlugin, openPlugin, devicesPlugin];
