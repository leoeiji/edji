import type { ReactNode } from 'react';
import { toolLabel } from '@/core/registry';
import { summarize, type UsageStep } from '@/core/usage';
import { formatCost, formatInt, formatMs, formatTpm } from '@/core/usageFormat';
import { PLUGINS } from '@/plugins';
import { KeyValue, Sheet, Stack, Text } from '@/ui';

type Props = {
  steps: UsageStep[];
  /** Tool names by call id, for the per-tool times. */
  toolNames: Record<string, string>;
  onClose(): void;
};

/** Every metric of one reply, summed over its steps, then step by step when there were several. */
export function UsageSheet({ steps, toolNames, onClose }: Props) {
  const u = summarize(steps);
  const toolCount = steps.reduce((n, s) => n + Object.keys(s.toolMs).length, 0);
  const sub = [
    steps.length === 1 ? '1 passo' : `${steps.length} passos`,
    toolCount === 0 ? null : toolCount === 1 ? '1 tool' : `${toolCount} tools`,
    u.finishReason ? `terminou com ${u.finishReason}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const tools = steps.flatMap((s) => Object.entries(s.toolMs));
  const gap = steps.map((s) => s.chunkGapMs).find((g) => g !== null) ?? null;
  const ids = steps.map((s) => s.responseId).filter((id): id is string => Boolean(id));

  return (
    <Sheet title="Esta resposta" onClose={onClose}>
      <Text variant="caption" color="muted">
        {sub}
      </Text>
      <KeyValue label="Modelo" value={u.models.join(', ')} mono />
      <KeyValue
        label="Provedor"
        value={u.upstreamProviders.length ? u.upstreamProviders.join(', ') : (steps[0]?.provider ?? '—')}
        note={u.upstreamProviders.length ? `via ${steps[0]?.provider}` : undefined}
      />

      <Group title="Tokens">
        <KeyValue label="Entrada" value={formatInt(u.inputTokens)} note={u.cacheReadTokens ? `${formatInt(u.cacheReadTokens)} do cache` : undefined} />
        {u.cacheWriteTokens > 0 && <KeyValue label="Gravados no cache" value={formatInt(u.cacheWriteTokens)} />}
        <KeyValue label="Saída" value={formatInt(u.outputTokens)} note={`${formatInt(u.reasoningTokens)} de raciocínio`} />
        <KeyValue label="Total" value={formatInt(u.totalTokens)} />
        {u.cost !== null && <KeyValue label="Custo" value={formatCost(u.cost)} />}
      </Group>

      <Group title="Tempo">
        {u.firstOutputMs !== null && <KeyValue label="Primeiro texto" value={formatMs(u.firstOutputMs)} />}
        <KeyValue label="Resposta completa" value={formatMs(u.totalMs)} />
        {tools.map(([id, ms]) => (
          <KeyValue key={id} label={toolNames[id] ? toolLabel(PLUGINS, toolNames[id]) : 'Tool'} value={formatMs(ms)} />
        ))}
        {u.tokensPerMinute !== null && <KeyValue label="Velocidade" value={formatTpm(u.tokensPerMinute)} note={`${formatInt(u.tokensPerMinute / 60)}/s`} />}
        {gap && <KeyValue label="Entre partes" value={formatMs(gap.median)} note={`mediana · p90 ${formatMs(gap.p90)}`} />}
      </Group>

      {steps.length > 1 && (
        <Group title="Passo a passo">
          {steps.map((s, i) => (
            <KeyValue
              key={s.id}
              label={`${i + 1}. ${s.error ? 'falhou' : (s.finishReason ?? '')}`}
              value={s.error ? s.error : `${formatInt(s.inputTokens ?? 0)} → ${formatInt(s.outputTokens ?? 0)}`}
              note={s.stepMs !== null ? formatMs(s.stepMs) : undefined}
            />
          ))}
        </Group>
      )}

      {ids.length > 0 && (
        <Group title="Identificação">
          {ids.map((id) => (
            <Text key={id} selectable variant="mono" color="muted">
              {id}
            </Text>
          ))}
        </Group>
      )}
    </Sheet>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Stack>
      <Text variant="label" color="muted" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </Stack>
  );
}
