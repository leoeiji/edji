import { Button, Row, Sheet, Stack, Tag, Text } from '@/ui';
import { scopeKind, type OAuthMetadata } from '@/core/mcp/oauth';
import type { McpServer } from '@/core/mcp/store';

export type LoginPhase =
  | { phase: 'planning'; server: McpServer }
  | { phase: 'consent'; server: McpServer; metadata: OAuthMetadata }
  | { phase: 'waiting'; server: McpServer; metadata: OAuthMetadata }
  | { phase: 'error'; server: McpServer; message: string; metadata?: OAuthMetadata };

type Props = { state: LoginPhase; onConfirm(): void; onClose(): void };

const KIND_LABEL = { read: 'Ler', write: 'Escrever', other: 'Acesso' } as const;

const host = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/**
 * The sheet that takes the person from "this server wants a login" to the
 * browser and back (ADR 0038; Figma 10 · B). Before leaving, it says what the
 * Edji will be able to do, read from the scopes the server asked for, and what
 * stays with the person. It never shows more than the server declared.
 */
export function LoginSheet({ state, onConfirm, onClose }: Props) {
  const { server } = state;
  if (state.phase === 'planning') {
    return (
      <Sheet onClose={onClose} title={`Falando com o ${server.name}`}>
        <Text color="muted">Vendo se o servidor pede login e como.</Text>
      </Sheet>
    );
  }
  if (state.phase === 'waiting') {
    return (
      <Sheet onClose={onClose} title="Termine no navegador" footer={<Button role="secondary" label="Cancelar" onPress={onClose} full />}>
        <Text color="muted">
          Entre no {server.name} e toque em Permitir. Quando acabar, o navegador volta sozinho para o Edji. Vale por 5 minutos.
        </Text>
      </Sheet>
    );
  }
  if (state.phase === 'error') {
    return (
      <Sheet
        onClose={onClose}
        title="Não deu para entrar"
        footer={
          <Stack gap="sm">
            {state.metadata && <Button label="Tentar de novo" onPress={onConfirm} full />}
            <Button role="secondary" label="Fechar" onPress={onClose} full />
          </Stack>
        }
      >
        <Text accessibilityRole="alert" color="danger">
          {state.message}
        </Text>
      </Sheet>
    );
  }
  const scopes = state.metadata.scopes;
  return (
    <Sheet
      onClose={onClose}
      title={`O ${server.name} quer conectar ao Edji`}
      footer={
        <Stack gap="sm">
          <Button label="Continuar no navegador" onPress={onConfirm} full />
          <Button role="secondary" label="Agora não" onPress={onClose} full />
        </Stack>
      }
    >
      <Row gap="sm">
        <Text variant="mono" grow numberOfLines={1}>
          {host(server.url)}
        </Text>
        <Tag label="https" />
      </Row>
      <Text variant="label" color="muted">
        O QUE O EDJI VAI PODER
      </Text>
      {scopes.length === 0 ? (
        <Text color="muted">O servidor não lista permissões: o Edji pede o acesso padrão dele.</Text>
      ) : (
        scopes.map((scope) => (
          <Row key={scope} gap="sm">
            <Tag label={KIND_LABEL[scopeKind(scope)]} tone={scopeKind(scope) === 'write' ? 'outline' : 'quiet'} />
            <Text variant="mono" grow numberOfLines={1}>
              {scope}
            </Text>
          </Row>
        ))
      )}
      <Text variant="label" color="muted">
        O QUE CONTINUA COM VOCÊ
      </Text>
      <Stack gap="xs">
        <Text>Cada ferramenta começa desligada.</Text>
        <Text>Você escolhe o que pede a sua aprovação.</Text>
        <Text>Você desconecta quando quiser.</Text>
      </Stack>
      <Text variant="caption" color="muted">
        Você entra no site do {server.name}, no navegador. O Edji não vê a sua senha.
      </Text>
    </Sheet>
  );
}
