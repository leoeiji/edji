import { useState } from 'react';
import { probeChatGpt } from '@/agent/chatgptProbe';
import { chatGptDeps } from '@/agent/chatgptDeps';
import { parseModelRef, PROVIDER_NAMES, type ProviderId } from '@/agent/providers';
import { Actions, Button, KeyValue, Sheet, Text } from '@/ui';
import type { Providers } from '../useProviders';
import { LocalServerForm, OpenRouterForm } from './ProviderForms';

type Props = { provider: ProviderId; providers: Providers; onClose(): void };

/** One connected provider: what it is, change it, test it, disconnect it. */
export function ProviderSheet({ provider, providers, onClose }: Props) {
  const { state } = providers;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const disconnect = async () => {
    if (provider === 'chatgpt') await providers.disconnectChatGpt();
    else if (provider === 'openrouter') await providers.setOpenRouterKey('');
    else await providers.setLocalServer('', '');
    onClose();
  };

  // A quick check on the plan: one fixed question and a clock tool, with the conversation model if it is a ChatGPT one.
  const test = async () => {
    const ref = [state.model, state.lightModel].map((m) => (m ? parseModelRef(m) : null)).find((r) => r?.provider === 'chatgpt');
    if (!ref) return setMessage('Escolha um modelo do ChatGPT em Modelos para testar.');
    setBusy(true);
    const r = await probeChatGpt(chatGptDeps, ref.id);
    setBusy(false);
    setMessage(r.ok ? `${r.text} (${r.toolCalled ? 'usou o tool' : 'sem tool'}, ${r.ms} ms)` : `Falhou: ${r.text}`);
  };

  return (
    <Sheet title={PROVIDER_NAMES[provider]} onClose={onClose}>
      {provider === 'chatgpt' && (
        <>
          <KeyValue label="Conta" value={state.chatgpt?.email ?? 'sem e-mail'} />
          <KeyValue label="Plano" value={state.chatgpt?.plan ?? 'não informado'} />
          <Text variant="caption" color="muted">
            Usa a cota do seu plano. O limite semanal para o Edji e a revogação ficam nas configurações do ChatGPT.
          </Text>
          <Actions>
            <Button label="Testar" role="secondary" loading={busy} onPress={test} />
          </Actions>
        </>
      )}
      {provider === 'openrouter' && <OpenRouterForm initial={state.connections.openrouterKey ?? ''} onSave={providers.setOpenRouterKey} />}
      {provider === 'local' && (
        <LocalServerForm initialUrl={state.connections.localUrl ?? ''} initialKey={state.connections.localKey ?? ''} onSave={providers.setLocalServer} />
      )}
      {message && (
        <Text variant="body" accessibilityLiveRegion="polite">
          {message}
        </Text>
      )}
      <Actions>
        <Button label="Desconectar" role="danger" onPress={disconnect} />
      </Actions>
    </Sheet>
  );
}
