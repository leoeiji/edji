import type { Plugin } from '@/core/plugin';
import { memoryHooks } from './hooks';
import { MemoryView } from './MemoryView';
import { MEMORY_SKILLS } from './skills';
import { MEMORY_COMMANDS } from './commands';
import { MEMORY_MIGRATIONS } from './store';
import { memoryTools } from './tools';

/**
 * Memory (ADR 0012): facts about the person and events, only ever added,
 * in `edji.db` with a full-text index and OpenRouter vectors. The newest
 * facts go into every chat and voice turn; the rest is searched by tools.
 * The light model reads each saved turn for new memories, unless turned off.
 */
export const memoryPlugin: Plugin = {
  id: 'memory',
  name: 'Memória',
  version: '1',
  enabledByDefault: true,
  tools: memoryTools(),
  skills: MEMORY_SKILLS,
  commands: MEMORY_COMMANDS,
  hooks: memoryHooks(),
  view: { title: 'Memória', group: 'agent', Component: MemoryView },
  migrations: MEMORY_MIGRATIONS,
};
