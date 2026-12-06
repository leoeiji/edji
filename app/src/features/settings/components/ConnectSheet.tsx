import { useState } from 'react';
import { BackLink, ListItem, Sheet, Stack, Tag, Text } from '@/ui';
import type { Providers } from '../useProviders';
import { LocalServerForm, OpenRouterForm } from './ProviderForms';

type Props = { providers: Providers; onClose(): void };

/** Connect one more provider: ChatGPT by the plan, or one paid per use (ADR 0022). */
export function ConnectSheet({ providers, onClose }: Props) {
  const [step, setStep] = useState<'menu' | 'openrouter' | 'local'>('menu');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const { connections } = providers.state;

  const chatgpt = async () => {
    setBusy(true);
    setMessage(null);
    const failed = await providers.connectChatGpt();
    setBusy(false);
    if (failed) setMessage(failed);
    else onClose();
  };

  if (step !== 'menu') {
    return (
      <Sheet title={step === 'openrouter' ? 'OpenRouter' : 'Servidor local'} onClose={onClose}>
        <BackLink label="Provedores" onPress={() => setStep('menu')} />
        {step === 'openrouter' ? (
          <OpenRouterForm
            onSave={async (k) => {
              await providers.setOpenRouterKey(k);
              onClose();
            }}
          />
        ) : (
          <LocalServerForm
            onSave={async (u, k) => {
              await providers.setLocalServer(u, k);
              onClose();
            }}
          />
        )}
      </Sheet>
    );
  }

  return (
    <Sheet title="Conectar provedor" onClose={onClose}>
      <Text variant="caption" color="muted">
        A assinatura usa o que você já paga. O OpenRouter cobra por uso.
      </Text>
      <Stack gap="xs">
        <Text variant="label" color="muted">
          Com sua assinatura
        </Text>
        <ListItem
          title={busy ? 'Esperando o login…' : 'Entrar com ChatGPT'}
          detail={connections.chatgpt ? 'Já conectado. Entrar de novo troca a conta.' : 'Plus ou Pro. Abre o login da OpenAI.'}
          trailing={<Tag label="Sem custo extra" tone="strong" />}
          onPress={busy ? undefined : chatgpt}
        />
        {message && (
          <Text variant="body" color="danger" accessibilityLiveRegion="polite">
            {message}
          </Text>
        )}
      </Stack>
      <Stack gap="xs">
        <Text variant="label" color="muted">
          Outros
        </Text>
        <ListItem title="OpenRouter" detail="Centenas de modelos, uma chave" onPress={() => setStep('openrouter')} />
        <ListItem title="Servidor local" detail="Ollama ou LM Studio na sua rede" onPress={() => setStep('local')} />
      </Stack>
    </Sheet>
  );
}
