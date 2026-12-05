import type { Plugin } from '@/core/plugin';
import { CALENDAR_MIGRATIONS } from './store';
import { calendarTools } from './tools';

/**
 * Agenda (ADR 0019 and 0020): the phone's calendar for the agent, on the
 * device, with the "Agenda" permission. Tools only, no screen: the calendar
 * app and its widget already show the day. Reads, search and free time are
 * read only; adding, moving and cancelling write through Android's calendar
 * provider and can be undone for 24 h. Routines can fire before each event
 * (the `calendar` trigger lives in the native engine).
 */
export const calendarPlugin: Plugin = {
  id: 'calendar',
  name: 'Agenda',
  version: '2',
  enabledByDefault: true,
  tools: calendarTools(),
  migrations: CALENDAR_MIGRATIONS,
};
