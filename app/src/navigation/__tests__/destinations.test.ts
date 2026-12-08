import type { Plugin } from '@/core/plugin';
import { destinationsFor, isFixed } from '../destinations';

const plugin = (id: string, title: string, group?: 'agent' | 'health') =>
  ({ id, name: id, version: 1, view: { title, group, Component: () => null } }) as unknown as Plugin;

describe('destinationsFor', () => {
  it('lists home, skills, mcp, the other plugin views, then settings, permissions and log', () => {
    expect(destinationsFor([plugin('notes', 'Notas')]).map((d) => d.key)).toEqual(['home', 'skills', 'mcp', 'commands', 'notes', 'settings', 'permissions']);
  });

  it('puts plugin views that ask for the agent group right after Skills and MCP', () => {
    const keys = destinationsFor([plugin('routines', 'Rotinas'), plugin('usage', 'Uso', 'agent')]).map((d) => [d.key, d.group]);
    expect(keys.slice(0, 6)).toEqual([['home', undefined], ['skills', 'agent'], ['mcp', 'agent'], ['commands', 'agent'], ['usage', 'agent'], ['routines', undefined]]);
  });

  it('puts the Saúde group after the Agente group and before the other plugins', () => {
    const keys = destinationsFor([plugin('routines', 'Rotinas'), plugin('nutrition', 'Nutrição', 'health'), plugin('usage', 'Uso', 'agent')]).map((d) => d.key);
    expect(keys).toEqual(['home', 'skills', 'mcp', 'commands', 'usage', 'nutrition', 'routines', 'settings', 'permissions']);
  });

  it('has only home, skills, mcp and the fixed screens when no plugin has a view', () => {
    expect(destinationsFor([]).map((d) => d.title)).toEqual(['Conversa', 'Skills', 'MCP', 'Comandos', 'Configurações', 'Permissões']);
  });

  it('tells the fixed screens apart', () => {
    expect(destinationsFor([plugin('notes', 'Notas')]).filter(isFixed).map((d) => d.key)).toEqual(['settings', 'permissions']);
  });
});
