import type { PluginContext, Plugin } from '@/core/plugin';
import type { PluginStates } from '@/core/registry';
import type { AppUpdate } from '@/hooks/useAppUpdate';
import { CommandsScreen } from '@/features/commands/CommandsScreen';
import { McpScreen } from '@/features/mcp/McpScreen';
import { PermissionsScreen } from '@/features/permissions/PermissionsScreen';
import { SettingsScreen } from '@/features/settings/SettingsScreen';
import { SkillsScreen } from '@/features/skills/SkillsScreen';

type Props = {
  screen: string;
  plugins: Plugin[];
  states: PluginStates;
  /** The enabled plugins that have a view, and their contexts. */
  views: Plugin[];
  contexts: Record<string, PluginContext>;
  onStatesChanged(): void | Promise<void>;
  update: AppUpdate;
  skillId: string | null;
  onSkill(id: string | null): void;
};

/** Every screen of the shell but the chat: fixed ones, the Agente group and the plugins' views. */
export function OtherScreen({ screen, plugins, states, views, contexts, onStatesChanged, update, skillId, onSkill }: Props) {
  if (screen === 'settings') return <SettingsScreen plugins={plugins} states={states} onStatesChanged={onStatesChanged} update={update} />;
  if (screen === 'permissions') return <PermissionsScreen />;
  if (screen === 'skills') return <SkillsScreen selectedId={skillId} onSelect={onSkill} />;
  if (screen === 'commands') return <CommandsScreen />;
  if (screen === 'mcp') return <McpScreen />;
  const plugin = views.find((p) => p.id === screen);
  const ctx = contexts[screen];
  if (!plugin?.view || !ctx) return null;
  const PluginView = plugin.view.Component;
  return <PluginView ctx={ctx} />;
}
