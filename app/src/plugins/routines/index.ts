import { EdjiAssistant, assistantLog } from '../../../modules/edji-assistant';
import type { Plugin } from '@/core/plugin';
import { ensureSystemRoutines } from './moments';
import { ROUTINES_COMPONENTS } from './chatComponents';
import { RoutinesView } from './RoutinesView';
import { ROUTINE_SKILLS } from './skills';
import { ROUTINE_COMMANDS } from './commands';
import { ROUTINES_MIGRATIONS } from './store';
import { cronTool, routineTools, wakeTool } from './tools';

/**
 * Routines: a trigger and the actions it runs, created by the agent (ADR 0005).
 * The routines live in the native `edji-routines.db`; the app's own database only keeps what graph routines need
 * (variables, keys seen by `once`, the path of each run), ADR 0044.
 */
export const routinesPlugin: Plugin = {
  id: 'routines',
  name: 'Rotinas',
  version: '1',
  enabledByDefault: true,
  tools: [...routineTools(), wakeTool(), cronTool()],
  skills: ROUTINE_SKILLS,
  commands: ROUTINE_COMMANDS,
  migrations: ROUTINES_MIGRATIONS,
  components: ROUTINES_COMPONENTS,
  view: { title: 'Rotinas', Component: RoutinesView },
  // Off means off: the native engine stops firing, not just the tab and tools.
  onEnabledChange: async (enabled) => {
    await EdjiAssistant?.setRoutinesPaused(!enabled);
    // System routines (ADR 0030) exist only once the Edji may speak on its own; a new version adds the ones it ships.
    if (enabled && EdjiAssistant?.isProactiveAllowed()) {
      await ensureSystemRoutines(EdjiAssistant).catch((e) => assistantLog(`rotinas do sistema: ${String(e)}`));
    }
  },
};
