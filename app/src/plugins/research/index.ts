import type { Plugin } from '@/core/plugin';
import { ResearchView } from './ResearchView';
import { RESEARCH_SKILLS } from './skills';
import { RESEARCH_COMMANDS } from './commands';
import { researchTools } from './tools';

/**
 * Pesquisa (ADR 0031): deep search on the web. `research.deep` plans the
 * queries, searches and reads pages on Exa, takes notes with the light model
 * and gives the agent a dossier with numbered sources; `research.search` and
 * `research.read` are the single steps. Off by default; turning it on and
 * putting the Exa key in are the opt-in.
 */
export const researchPlugin: Plugin = {
  id: 'research',
  name: 'Pesquisa',
  version: '1',
  enabledByDefault: false,
  tools: researchTools(),
  skills: RESEARCH_SKILLS,
  commands: RESEARCH_COMMANDS,
  view: { title: 'Pesquisa', group: 'agent', Component: ResearchView },
};
