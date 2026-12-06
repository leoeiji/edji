import type { AppUpdate } from '@/hooks/useAppUpdate';
import type { Plugin } from '@/core/plugin';
import type { PluginStates } from '@/core/registry';
import { Screen } from '@/ui';
import { AppearanceSettings } from './components/AppearanceSettings';
import { ConversationSettings } from './components/ConversationSettings';
import { ModelSettings } from './components/ModelSettings';
import { PluginSettings } from './components/PluginSettings';
import { ProviderSettings } from './components/ProviderSettings';
import { RoutinesSettings } from './components/RoutinesSettings';
import { UpdateSettings } from './components/UpdateSettings';
import { VoiceSettings } from './components/VoiceSettings';
import { useProviders } from './useProviders';
import { useStt } from './useStt';
import { useVoice } from './useVoice';

type Props = { plugins: Plugin[]; states: PluginStates; onStatesChanged(): void; update: AppUpdate };

/** Providers and models (ADR 0022), light or dark, conversations, the routines opt-in, the voice: speaking (ADR 0024) and listening (ADR 0027), plugin switches and updates. Device permissions live in `PermissionsScreen`. */
export function SettingsScreen({ plugins, states, onStatesChanged, update }: Props) {
  const providers = useProviders();
  const voice = useVoice();
  const stt = useStt();
  return (
    <Screen>
      <ProviderSettings providers={providers} />
      <ModelSettings providers={providers} />
      <AppearanceSettings />
      <ConversationSettings />
      <RoutinesSettings />
      <VoiceSettings voice={voice} stt={stt} openRouter={!!providers.state.connections.openrouterKey} />
      {plugins.length > 0 && <PluginSettings plugins={plugins} states={states} onStatesChanged={onStatesChanged} />}
      <UpdateSettings update={update} />
    </Screen>
  );
}
