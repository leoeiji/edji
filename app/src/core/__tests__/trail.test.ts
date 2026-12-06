import type { ToolPart } from '@/agent/agent';
import { joinNames, trailSummary } from '../trail';

const step = (name: string, extra: Partial<ToolPart> = {}): ToolPart => ({ type: 'tool', id: name, name, input: {}, state: 'done', ...extra });
const pluginOf = (name: string) => ({ calendar: 'Agenda', finance: 'Gastos', skills: 'Skills', memory: 'Memória' })[name.split('.')[0]] ?? name;

describe('trailSummary', () => {
  it('names the plugins once, counts the steps and adds the time', () => {
    const steps = [step('calendar.events', { durationMs: 400 }), step('calendar.free', { durationMs: 300 }), step('finance.recent', { durationMs: 3100 })];
    expect(trailSummary(steps, pluginOf)).toEqual({ title: 'Agenda e Gastos', detail: '3 passos · 3,8 s', failed: 0 });
  });

  it('leaves skills read out of the name unless they are all there is', () => {
    expect(trailSummary([step('skills.load'), step('finance.recent')], pluginOf).title).toBe('Gastos');
    expect(trailSummary([step('skills.load')], pluginOf)).toMatchObject({ title: 'Skills', detail: '1 passo' });
  });

  it('says how many failed instead of the time', () => {
    const steps = [step('calendar.events', { durationMs: 400 }), step('finance.recent', { state: 'failed' })];
    expect(trailSummary(steps, pluginOf)).toMatchObject({ detail: '1 de 2 falhou', failed: 1 });
  });
});

describe('joinNames', () => {
  it('joins like people do', () => {
    expect(joinNames(['A'])).toBe('A');
    expect(joinNames(['A', 'B', 'C'])).toBe('A, B e C');
    expect(joinNames(['A', 'B', 'C', 'D', 'E'])).toBe('A, B e mais 3');
  });
});
