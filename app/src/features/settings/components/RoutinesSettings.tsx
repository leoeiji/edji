import { useState } from 'react';
import { EdjiAssistant } from '../../../../modules/edji-assistant';
import { Section, SwitchItem, Text } from '@/ui';

/**
 * Opt-in for routines that ask the agent (ADR 0005). Off by default: with it
 * off, nothing a routine reads (like a bank notification) leaves the device.
 */
export function RoutinesSettings() {
  const [allowed, setAllowed] = useState(() => EdjiAssistant?.isRoutinesAgentAllowed() ?? false);
  if (!EdjiAssistant) return null;

  const toggle = (value: boolean) => {
    EdjiAssistant?.setRoutinesAgentAllowed(value);
    setAllowed(value);
  };

  return (
    <Section title="Rotinas">
      <SwitchItem title="Rotinas podem enviar texto ao agente" value={allowed} onChange={toggle} />
      <Text variant="caption" color="muted">
        Desligado, nada sai do aparelho. Ligado, rotinas com “Perguntar ao agente” mandam ao OpenRouter só o texto que a rotina indicar (ex.:
        uma notificação do banco), mesmo com você longe do celular.
      </Text>
    </Section>
  );
}
