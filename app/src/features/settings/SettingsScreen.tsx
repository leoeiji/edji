import type { AppUpdate } from '@/hooks/useAppUpdate';
import type { Plugin } from '@/core/plugin';
import type { PluginStates } from '@/core/registry';
import { Screen } from '@/ui';
import { ConversationSettings } from './components/ConversationSettings';
import { ModelSettings } from './components/ModelSettings';
import { PluginSettings } from './components/PluginSettings';
import { ProviderSettings } from './components/ProviderSettings';
import { RoutinesSettings } from './components/RoutinesSettings';
import { UpdateSettings } from './components/UpdateSettings';
import { useProviders } from './useProviders';

type Props = { plugins: Plugin[]; states: PluginStates; onStatesChanged(): void; update: AppUpdate };

/** Providers and models (ADR 0022), conversations, the routines opt-in, plugin switches and updates. Device permissions live in `PermissionsScreen`. */
export function SettingsScreen({ plugins, states, onStatesChanged, update }: Props) {
  const providers = useProviders();
  return (
    <Screen>
      <ProviderSettings providers={providers} />
      <ModelSettings providers={providers} />
      <ConversationSettings />
      <RoutinesSettings />
      {plugins.length > 0 && <PluginSettings plugins={plugins} states={states} onStatesChanged={onStatesChanged} />}
      <UpdateSettings update={update} />
    </Screen>
  );
}
