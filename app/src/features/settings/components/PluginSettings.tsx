import { getDb, setPluginEnabled } from '@/core/db';
import type { Plugin } from '@/core/plugin';
import { isEnabled, type PluginStates } from '@/core/registry';
import { Section, SwitchItem, Text } from '@/ui';

type Props = { plugins: Plugin[]; states: PluginStates; onStatesChanged(): void };

/** Turns each plugin on and off; its data stays. */
export function PluginSettings({ plugins, states, onStatesChanged }: Props) {
  const toggle = async (p: Plugin, value: boolean) => {
    await setPluginEnabled(await getDb(), p.id, value);
    onStatesChanged();
  };
  return (
    <Section title="Plugins">
      {plugins.map((p) => (
        <SwitchItem
          key={p.id}
          title={p.name}
          detail={[p.view && 'tela', p.tools?.length && `${p.tools.length} tools`].filter(Boolean).join(' · ')}
          value={isEnabled(p, states)}
          onChange={(v) => toggle(p, v)}
          label={`Ligar ${p.name}`}
        />
      ))}
      <Text variant="caption" color="muted">
        Desligar um plugin esconde a tela e os comandos. Os dados ficam.
      </Text>
    </Section>
  );
}
