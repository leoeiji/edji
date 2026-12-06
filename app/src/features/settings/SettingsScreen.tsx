import type { AppUpdate } from '@/hooks/useAppUpdate';
import type { Plugin } from '@/core/plugin';
import type { PluginStates } from '@/core/registry';
import { Screen } from '@/ui';
import { ChatGptSettings } from './components/ChatGptSettings';
import { ConversationSettings } from './components/ConversationSettings';
import { ModelSettings } from './components/ModelSettings';
import { PluginSettings } from './components/PluginSettings';
import { RoutinesSettings } from './components/RoutinesSettings';
import { UpdateSettings } from './components/UpdateSettings';

type Props = { plugins: Plugin[]; states: PluginStates; onStatesChanged(): void; update: AppUpdate };

/** Model provider (key, model, light model), conversations, the routines opt-in, plugin switches and updates. Device permissions live in `PermissionsScreen`. */
export function SettingsScreen({ plugins, states, onStatesChanged, update }: Props) {
  return (
    <Screen>
      <ModelSettings />
      <ChatGptSettings />
      <ConversationSettings />
      <RoutinesSettings />
      {plugins.length > 0 && <PluginSettings plugins={plugins} states={states} onStatesChanged={onStatesChanged} />}
      <UpdateSettings update={update} />
    </Screen>
  );
}
