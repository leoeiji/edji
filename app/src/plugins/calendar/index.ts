import type { Plugin } from '@/core/plugin';
import { calendarTools } from './tools';

/**
 * Agenda (ADR 0019): the phone's calendar for the agent, read only and on the
 * device, with the "Agenda" permission. Routines can fire before each event
 * (the `calendar` trigger lives in the native engine). No tables, no screen.
 */
export const calendarPlugin: Plugin = {
  id: 'calendar',
  name: 'Agenda',
  version: '1',
  enabledByDefault: true,
  tools: calendarTools(),
};
