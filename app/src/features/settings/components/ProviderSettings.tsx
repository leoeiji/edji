import { useState } from 'react';
import { connectedProviders, PROVIDER_NAMES, type ProviderId } from '@/agent/providers';
import { Actions, Button, ListItem, Section, Tag, Text } from '@/ui';
import type { Providers } from '../useProviders';
import { ConnectSheet } from './ConnectSheet';
import { ProviderSheet } from './ProviderSheet';

/**
 * The connected providers (ADR 0022). Connecting one is the opt-in to the
 * network: with none, nothing leaves the phone.
 */
export function ProviderSettings({ providers }: { providers: Providers }) {
  const { state } = providers;
  const [connecting, setConnecting] = useState(false);
  const [open, setOpen] = useState<ProviderId | null>(null);
  const connected = connectedProviders(state.connections);

  const detail = (p: ProviderId): string => {
    if (p === 'chatgpt') return `Assinatura${state.chatgpt?.plan ? ` ${state.chatgpt.plan}` : ''} · ${state.chatgpt?.email ?? 'conta ChatGPT'}`;
    if (p === 'openrouter') return `Chave de API · …${(state.connections.openrouterKey ?? '').slice(-4)}`;
    return state.connections.localUrl ?? '';
  };

  return (
    <Section title="Provedores">
      {connected.length === 0 && (
        <Text variant="body">Nenhum provedor conectado. Sem provedor, nada sai do celular.</Text>
      )}
      {connected.map((p) => (
        <ListItem key={p} title={PROVIDER_NAMES[p]} detail={detail(p)} trailing={<Tag label="Conectado" tone="strong" />} onPress={() => setOpen(p)} />
      ))}
      <Actions>
        <Button label="Conectar provedor" onPress={() => setConnecting(true)} />
      </Actions>
      <Text variant="caption" color="muted">
        O que você fala é transcrito no aparelho. Só o texto da conversa vai ao provedor do modelo escolhido. Chaves e tokens ficam neste
        celular.
      </Text>
      {connecting && <ConnectSheet providers={providers} onClose={() => setConnecting(false)} />}
      {open && <ProviderSheet provider={open} providers={providers} onClose={() => setOpen(null)} />}
    </Section>
  );
}
