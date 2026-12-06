import { EdjiAssistant } from '../../../modules/edji-assistant';
import type { PluginContext } from '@/core/plugin';
import { Card, ListItem, Screen, Section, Text } from '@/ui';

/**
 * "Tela" (ADR 0025): what turning the plugin on means, and the Android switch
 * it depends on. No data of its own: the screen lives only in the open voice session.
 */
export function ScreenView(_props: { ctx: PluginContext }) {
  return (
    <Screen>
      <Section title="Como funciona">
        <Text>
          Segure o botão em cima de qualquer app e peça algo sobre o que está na tela: &quot;resume isso&quot;, &quot;salva esse endereço&quot;,
          &quot;quanto dá isso em reais&quot;.
        </Text>
        <Text color="muted">
          O Edji guarda o texto da tela só enquanto a sessão de voz está aberta, na memória do celular. O texto vai ao provedor do modelo
          apenas quando o pedido fala da tela; em cada pedido de voz vão só o nome do app e o endereço da página. Campos de senha e apps
          protegidos ficam de fora.
        </Text>
      </Section>
      <Card>
        <ListItem
          title="Usar texto da tela"
          detail="O Android só entrega a tela se esse interruptor estiver ligado nas configurações do assistente digital. Toque para abrir."
          detailLines={4}
          onPress={() => EdjiAssistant?.openAssistantSettings?.()}
        />
      </Card>
    </Screen>
  );
}
