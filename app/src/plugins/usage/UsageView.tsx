import type { PluginContext } from '@/core/plugin';
import { formatCost, formatInt, formatMs, formatTokensShort, formatTpm } from '@/core/usageFormat';
import { ListItem, MonthSpeech, Row, Screen, Section, ShareBar, Text } from '@/ui';
import { DailyChart } from './components/DailyChart';
import { StatTile } from './components/StatTile';
import { monthName } from './insights';
import { useUsage } from './useUsage';

/**
 * A month of the model's token use, computed on the device from the core's
 * `usage_steps` (ADR 0008): totals and cost, each day, input against output,
 * where the tokens go, which models and providers served them, speed, and
 * the conversations that used the most.
 */
export function UsageView({ ctx }: { ctx: PluginContext }) {
  const u = useUsage(ctx);
  const { data, story } = u;
  if (!data || !story) return null;
  const { totals, speed } = story;
  const has = totals.totalTokens > 0;

  return (
    <Screen onRefresh={u.reload}>
      <MonthSpeech
        month={monthName(data.year, data.month)}
        headline={story.headline}
        sub={story.sub}
        stats={[
          { label: 'Entrada', value: formatTokensShort(totals.inputTokens) },
          { label: 'Saída', value: formatTokensShort(totals.outputTokens) },
          { label: 'Custo', value: totals.cost === null ? '—' : formatCost(totals.cost), strong: true },
        ]}
        canGoBack={u.canGoBack}
        canGoNext={!u.isCurrent}
        onPrevious={u.previousMonth}
        onNext={u.nextMonth}
      />

      {!has && (
        <Text color="muted">
          Nada contado neste mês. Cada pergunta ao modelo, no chat, na voz, numa rotina ou no título de uma conversa, aparece aqui.
        </Text>
      )}

      {has && (
        <Section title="Por dia" headline={story.peak && `O dia ${story.peak.day} foi o maior: ${formatTokensShort(story.peak.tokens)} tokens.`}>
          <DailyChart days={story.days} />
        </Section>
      )}

      {has && (
        <Section
          title="Entrada e saída"
          headline={`${Math.round(story.inputShare * 100)}% dos tokens são de entrada.`}
          lead={`Cada pedido leva o histórico da conversa e os tools dos plugins ligados. Média de ${formatInt(story.avgInputPerStep)} tokens de entrada por pedido${
            story.cacheShare > 0 ? `; ${Math.round(story.cacheShare * 100)}% da entrada veio do cache` : ''
          }.`}
        >
          <ShareBar label="Entrada" value={formatTokensShort(totals.inputTokens)} share={story.inputShare} />
          <ShareBar label="Saída" value={formatTokensShort(totals.outputTokens)} share={1 - story.inputShare} />
        </Section>
      )}

      {story.sources.length > 0 && (
        <Section title="Origem" headline={`${story.sources[0].label.split(' · ')[0]} leva ${Math.round(story.sources[0].share * 100)}%.`}>
          {story.sources.map((s) => (
            <ShareBar key={s.source} label={s.label} value={formatTokensShort(s.tokens)} share={s.share} />
          ))}
        </Section>
      )}

      {story.models.length > 0 && (
        <Section title="Modelos e provedores">
          {story.models.map((m) => (
            <ListItem
              key={m.model}
              title={m.model}
              titleLines={1}
              detail={[`${formatTokensShort(m.tokens)} tokens`, m.providers.map((p) => `${p.name} ${Math.round(p.share * 100)}%`).join(', ')]
                .filter(Boolean)
                .join(' · ')}
              trailing={<Value text={m.cost === null ? formatTokensShort(m.tokens) : formatCost(m.cost)} />}
            />
          ))}
        </Section>
      )}

      {has && (
        <Section title="Velocidade">
          <Row wrap align="flex-start">
            <StatTile
              label="Primeiro texto"
              value={speed.firstOutputMedianMs === null ? '—' : formatMs(speed.firstOutputMedianMs)}
              note={speed.firstOutputP90Ms === null ? 'mediana' : `mediana · p90 ${formatMs(speed.firstOutputP90Ms)}`}
            />
            <StatTile
              label="Saída"
              value={speed.tpmMedian === null ? '—' : formatTpm(speed.tpmMedian)}
              note={speed.tpmP10 === null ? 'mediana' : `mediana · p10 ${formatInt(speed.tpmP10)}`}
            />
            <StatTile label="Cache" value={`${Math.round(story.cacheShare * 100)}%`} note="da entrada" />
            <StatTile label="Falhas" value={formatInt(totals.failed)} note={`de ${formatInt(totals.steps)} pedidos`} />
          </Row>
        </Section>
      )}

      {story.conversations.length > 0 && (
        <Section title="Conversas que mais gastaram">
          {story.conversations.map((c) => (
            <ListItem
              key={c.conversationId}
              title={c.title}
              titleLines={1}
              detail={[dayLabel(c.lastAt), c.steps === 1 ? '1 pedido' : `${c.steps} pedidos`, c.cost === null ? null : formatCost(c.cost)]
                .filter(Boolean)
                .join(' · ')}
              trailing={<Value text={formatTokensShort(c.tokens)} />}
            />
          ))}
        </Section>
      )}
    </Screen>
  );
}

function Value({ text }: { text: string }) {
  return (
    <Text variant="label" tabular>
      {text}
    </Text>
  );
}

const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function dayLabel(at: number): string {
  const d = new Date(at);
  return `${d.getDate()} de ${MONTHS_SHORT[d.getMonth()]}`;
}
