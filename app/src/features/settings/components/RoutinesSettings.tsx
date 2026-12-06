import { useState } from 'react';
import { EdjiAssistant, assistantLog } from '../../../../modules/edji-assistant';
import { ensureSystemRoutines } from '@/plugins/routines/moments';
import { Section, SwitchItem, Text } from '@/ui';

/**
 * Opt-ins of the routines (ADR 0005) and of the Edji speaking on its own (ADR
 * 0019). Both off by default: with them off, nothing a routine reads (like a
 * bank notification) leaves the device, and the Edji never starts a turn.
 */
export function RoutinesSettings() {
  const [allowed, setAllowed] = useState(() => EdjiAssistant?.isRoutinesAgentAllowed() ?? false);
  const [proactive, setProactive] = useState(() => EdjiAssistant?.isProactiveAllowed() ?? false);
  if (!EdjiAssistant) return null;

  const toggle = (value: boolean) => {
    EdjiAssistant?.setRoutinesAgentAllowed(value);
    setAllowed(value);
  };

  const toggleProactive = (value: boolean) => {
    EdjiAssistant?.setProactiveAllowed(value);
    setProactive(value);
    // The system routines are created only now, never before the opt-in (ADR 0030).
    if (value && EdjiAssistant) ensureSystemRoutines(EdjiAssistant).catch((e) => assistantLog(`rotinas do sistema não criadas: ${String(e)}`));
  };

  return (
    <Section title="Rotinas">
      <SwitchItem title="Rotinas podem enviar texto ao agente" value={allowed} onChange={toggle} />
      <Text variant="caption" color="muted">
        Desligado, nada sai do aparelho. Ligado, rotinas com “Perguntar ao agente” mandam ao provedor do modelo só o texto que a rotina indicar (ex.:
        uma notificação do banco), mesmo com você longe do celular.
      </Text>
      <SwitchItem title="O Edji pode falar sozinho" value={proactive} onChange={toggleProactive} />
      <Text variant="caption" color="muted">
        Ligado, o Edji roda as rotinas do sistema (Resumo da manhã às 8h e Fim do dia às 21h, que vão para o Feed; dá para desligar cada uma
        em Rotinas) e os lembretes que você pedir. Para isso, manda ao provedor do modelo a agenda do dia, o que a memória sabe e o contexto,
        com você longe do celular. No máximo 5 vezes por dia, e nunca entre 22h e 8h, a não ser num horário que você escolheu.
      </Text>
    </Section>
  );
}
