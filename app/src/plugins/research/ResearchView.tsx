import { useState } from 'react';
import type { PluginContext } from '@/core/plugin';
import { Actions, Button, Card, Screen, Section, Stack, Text, TextField } from '@/ui';
import { useExaKey } from './useExaKey';

/**
 * "Pesquisa" (ADR 0031): what the plugin does and the Exa key. The searches
 * themselves happen in the chat; this screen only connects the provider.
 */
export function ResearchView(_props: { ctx: PluginContext }) {
  const { hasKey, save } = useExaKey();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (value: string) => {
    setBusy(true);
    await save(value);
    setKey('');
    setBusy(false);
  };
  return (
    <Screen>
      <Section title="Como funciona">
        <Text>
          Peça no chat &quot;pesquisa a fundo&quot; ou &quot;me explica&quot; um assunto. O Edji busca em várias fontes, lê as páginas, anota os fatos de
          cada uma e responde explicando, com as fontes numeradas.
        </Text>
        <Text color="muted">
          Vão à Exa só a pesquisa e os links a ler, com a sua chave. As páginas são lidas pelo modelo leve; sem ele, o Edji usa só os trechos
          que a Exa devolve. Cada pesquisa aparece no Uso como &quot;Pesquisa&quot;.
        </Text>
      </Section>
      <Section title="Chave da Exa">
        <Card>
          {hasKey ? (
            <Stack gap="sm">
              <Text>Chave guardada neste celular.</Text>
              <Actions>
                <Button role="danger" label="Remover chave" loading={busy} onPress={() => run('')} onCard />
              </Actions>
            </Stack>
          ) : (
            <Stack gap="sm">
              <TextField
                label="Chave de API"
                value={key}
                onChangeText={setKey}
                secret
                onCard
                autoCapitalize="none"
                autoCorrect={false}
                hint="Crie em dashboard.exa.ai. O plano gratuito dá US$ 10 por mês, o bastante para algumas pesquisas por dia."
              />
              <Actions>
                <Button label="Salvar" loading={busy} disabled={!key.trim() || hasKey === null} onPress={() => run(key)} />
              </Actions>
            </Stack>
          )}
        </Card>
      </Section>
    </Screen>
  );
}
