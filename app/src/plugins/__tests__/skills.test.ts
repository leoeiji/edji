import { modelToolName } from '@/agent/agent';
import { validatePlugins } from '@/core/registry';
import { UI_TOOL_LABELS } from '@/core/a2ui/tools';
import { SKILL_TOOL_LABELS } from '@/core/skills/types';
import { PLUGINS } from '../index';
import { routineTools } from '../routines/tools';

const skills = PLUGINS.flatMap((p) => (p.skills ?? []).map((s) => ({ ...s, id: `${p.id}.${s.id}` })));
const modelNames = new Set([...PLUGINS.flatMap((p) => p.tools ?? []), ...[...Object.keys(SKILL_TOOL_LABELS), ...Object.keys(UI_TOOL_LABELS)].map((name) => ({ name }))].map((t) => modelToolName(t.name)));

describe('plugin skills', () => {
  it('pass the plugin checks, limits included', () => {
    expect(() => validatePlugins(PLUGINS)).not.toThrow();
  });

  it('ship the feed, routine, finance, memory, research and nutrition how-tos', () => {
    expect(skills.map((s) => s.id)).toEqual(['feed.write_post', 'routines.create_routine', 'routines.build_graph', 'routines.fix_failure', 'finance.categorize', 'memory.use', 'research.explain', 'nutrition.log_meal', 'nutrition.read_label', 'nutrition.read_plan', 'devices.explore', 'devices.control', 'devices.learn']);
  });

  it('cite only tools that exist, by the name the model sees', () => {
    for (const skill of skills) {
      for (const cited of skill.instructions.match(/\b[a-z]+__[a-z_]+\b/g) ?? []) {
        expect([skill.id, cited, modelNames.has(cited)]).toEqual([skill.id, cited, true]);
      }
    }
  });

  it('point routines.create at a skill that exists', () => {
    const create = routineTools().find((t) => t.name === 'routines.create')!;
    const pointed = create.description.match(/skill (\S+?)\.?$/)?.[1];
    expect(skills.map((s) => s.id)).toContain(pointed);
  });
});
