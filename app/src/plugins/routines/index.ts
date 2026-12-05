import { EdjiAssistant } from '../../../modules/edji-assistant';
import type { Plugin } from '@/core/plugin';
import { RoutinesView } from './RoutinesView';
import { ROUTINE_SKILLS } from './skills';
import { routineTools, wakeTool } from './tools';

/**
 * Routines: a trigger and the actions it runs, created by the agent (ADR 0005).
 * The routines live in the native `edji-routines.db`, so there are no migrations here.
 */
export const routinesPlugin: Plugin = {
  id: 'routines',
  name: 'Rotinas',
  version: '1',
  enabledByDefault: true,
  tools: [...routineTools(), wakeTool()],
  skills: ROUTINE_SKILLS,
  view: { title: 'Rotinas', Component: RoutinesView },
  // Off means off: the native engine stops firing, not just the tab and tools.
  onEnabledChange: (enabled) => EdjiAssistant?.setRoutinesPaused(!enabled),
};
