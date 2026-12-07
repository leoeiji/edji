import type { ReactNode } from 'react';
import type { UsageSource } from '@/core/usage';
import { formatCost, formatInt, formatMs, formatTpm } from '@/core/usageFormat';
import type { ContextNow, ConversationUsage } from '@/core/usageView';
import { useTheme } from '@/theme';
import { KeyValue, Legend, Sheet, Stack, StackBar, Text, Touchable } from '@/ui';

type Props = {
  context: ContextNow | null;
  usage: ConversationUsage;
  /** Opens one reply's own sheet. */
  onReply(messageId: number): void;
  onClose(): void;
};

const BACKGROUND_LABEL: Record<string, string> = {
  title: 'Título · modelo leve',
  memory: 'Memória',
  attachment: 'Notas dos anexos',
  research: 'Pesquisa · modelo leve',
};

const PROVIDER_LABEL: Record<string, string> = { openrouter: 'OpenRouter', chatgpt: 'ChatGPT', local: 'Local' };

/** "openrouter.chat" → "OpenRouter"; the SDK id names the provider first. */
function providerName(sdkId: string): string {
  const head = sdkId.split('.')[0];
  return PROVIDER_LABEL[head] ?? head;
}

function pct(share: number): string {
  return `${Math.round(share * 100)}%`;
}

function time(at: number): string {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * Everything about the conversation's tokens (ADR 0028, Figma 1.8.4): the
 * context now and what fills it, what the conversation used, the cache, each
 * provider, the calls in the background and the time. Each category has its
 * own hue (ADR 0014); the chat itself shows none of this.
 */
export function ConversationSheet({ context, usage, onReply, onClose }: Props) {
  const t = useTheme();
  const c = t.category;
  const u = usage.usage;
  const sub = [
    usage.replies.length === 1 ? '1 resposta' : `${usage.replies.length} respostas`,
    u.steps === 1 ? '1 passo' : `${u.steps} passos`,
    u.models.length === 1 ? '1 modelo' : `${u.models.length} modelos`,
    usage.startedAt ? `começou às ${time(usage.startedAt)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const split = context?.split;
  const splitTotal = split ? split.system + split.tools + split.history + split.files : 0;
  const unpriced = usage.providers.some((p) => p.cost === null) && usage.providers.some((p) => p.cost !== null);

  return (
    <Sheet title="Esta conversa" onClose={onClose}>
      <Text variant="caption" color="muted">
        {sub}
      </Text>

      {context && (
        <Group title="Contexto agora" note="Último passo">
          <KeyValue
            label="Tamanho"
            value={context.window ? `${formatInt(context.used)} de ${formatInt(context.window)} · ${pct(context.share ?? 0)}` : formatInt(context.used)}
            note={context.window ? undefined : 'janela do modelo desconhecida'}
          />
          {split && splitTotal > 0 && (
            <>
              <StackBar
                parts={[
                  { key: 'tools', value: split.tools, color: c.tools },
                  { key: 'system', value: split.system, color: c.instructions },
                  { key: 'files', value: split.files, color: c.files },
                  { key: 'history', value: split.history, color: c.history },
                ]}
              />
              <Text variant="caption" color="muted">
                {`Do que o modelo recebe a cada passo: ${pct(split.tools / splitTotal)} são definições de tools. Divisão estimada pelo tamanho de cada parte.`}
              </Text>
              <Legend
                color={c.tools}
                label={context.toolsTotal ? `Tools (${context.toolsActive} de ${context.toolsTotal} ativas)` : 'Tools'}
                value={formatInt(split.tools)}
              />
              <Legend color={c.instructions} label="Instruções, skills e memória" value={formatInt(split.system)} />
              {split.files > 0 && <Legend color={c.files} label="Anexos" value={formatInt(split.files)} />}
              <Legend color={c.history} label={context.turns === 1 ? 'Histórico (1 turno)' : `Histórico (${context.turns} turnos)`} value={formatInt(split.history)} />
            </>
          )}
        </Group>
      )}

      <Group title="Consumo da conversa">
        <KeyValue label="Entrada" value={formatInt(u.inputTokens)} />
        <KeyValue label="Saída" value={formatInt(u.outputTokens)} />
        {u.reasoningTokens > 0 && <KeyValue label="Raciocínio (dentro da saída)" value={formatInt(u.reasoningTokens)} />}
        <KeyValue label="Total" value={formatInt(u.totalTokens)} />
        {u.cost !== null && <KeyValue label="Custo" value={formatCost(u.cost)} note={unpriced ? 'parcial' : undefined} />}
      </Group>

      {usage.cacheShare !== null && (
        <Group title="Cache">
          <StackBar
            parts={[
              { key: 'hit', value: u.cacheReadTokens, color: c.cache },
              { key: 'miss', value: u.inputTokens - u.cacheReadTokens, color: t.surface },
            ]}
          />
          <KeyValue label="Lido do cache" value={`${formatInt(u.cacheReadTokens)} · ${pct(usage.cacheShare)}`} />
          {u.cacheWriteTokens > 0 && <KeyValue label="Gravado no cache" value={formatInt(u.cacheWriteTokens)} />}
        </Group>
      )}

      {usage.providers.length > 0 && (
        <Group title="Por provedor">
          {usage.providers.length > 1 && (
            <StackBar parts={usage.providers.map((p, i) => ({ key: p.key, value: p.tokens, color: c.series[i % c.series.length] }))} />
          )}
          {usage.providers.map((p, i) => (
            <Legend
              key={p.key}
              color={c.series[i % c.series.length]}
              label={`${providerName(p.provider)} · ${p.model}`}
              value={`${p.steps} ${p.steps === 1 ? 'passo' : 'passos'} · ${p.cost === null ? (p.provider.startsWith('chatgpt') ? 'assinatura' : 'sem preço') : formatCost(p.cost)}`}
            />
          ))}
          {unpriced && (
            <Text variant="caption" color="muted">
              Custo parcial: alguns passos não têm preço por token (assinatura ou servidor local).
            </Text>
          )}
        </Group>
      )}

      {usage.background.length > 0 && (
        <Group title="Em segundo plano" note="Fora do total acima">
          {usage.background.map((b) => (
            <KeyValue
              key={b.source}
              label={BACKGROUND_LABEL[b.source as UsageSource] ?? b.source}
              value={formatInt(b.tokens)}
              note={[b.steps === 1 ? '1 passo' : `${b.steps} passos`, b.cost === null ? null : formatCost(b.cost)].filter(Boolean).join(' · ')}
            />
          ))}
        </Group>
      )}

      <Group title="Tempo">
        {usage.firstOutputMedianMs !== null && <KeyValue label="Primeiro texto (mediana)" value={formatMs(usage.firstOutputMedianMs)} />}
        {u.tokensPerMinute !== null && <KeyValue label="Velocidade média" value={formatTpm(u.tokensPerMinute)} />}
        {usage.longest && (
          <KeyValue
            label="Maior resposta"
            value={`${usage.longest.usage.steps} ${usage.longest.usage.steps === 1 ? 'passo' : 'passos'} · ${formatMs(usage.longest.usage.totalMs)}`}
          />
        )}
      </Group>

      {usage.replies.length > 0 && (
        <Group title="Por resposta">
          {usage.replies.map((r, i) => (
            <Touchable key={r.messageId} onPress={() => onReply(r.messageId)} accessibilityRole="button" accessibilityLabel={`Resposta ${i + 1}: ver detalhes`}>
              <KeyValue label={`${i + 1}.`} value={`${formatInt(r.usage.inputTokens)} → ${formatInt(r.usage.outputTokens)}`} note={formatMs(r.usage.totalMs)} />
            </Touchable>
          ))}
        </Group>
      )}
    </Sheet>
  );
}

function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <Stack gap="sm">
      <Text variant="label">
        {title}
        {note ? <Text variant="caption" color="muted">{`  ·  ${note}`}</Text> : null}
      </Text>
      {children}
    </Stack>
  );
}
