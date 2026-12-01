import type { UsageSummary } from '@/core/usage';
import { formatInt, formatTpm } from '@/core/usageFormat';
import { Text, Touchable } from '@/ui';

type Props = { usage: UsageSummary; onPress(): void };

/** The small line under a reply: input and output tokens and output speed. Tapping it opens every metric. */
export function UsageLine({ usage, onPress }: Props) {
  const tpm = usage.tokensPerMinute;
  return (
    <Touchable
      onPress={onPress}
      hitSlop={14}
      accessibilityLabel={`${formatInt(usage.inputTokens)} tokens de entrada, ${formatInt(usage.outputTokens)} de saída. Ver detalhes`}
      style={{ alignSelf: 'flex-start' }}
    >
      <Text variant="caption" color="muted" tabular>
        {[`entrada ${formatInt(usage.inputTokens)}`, `saída ${formatInt(usage.outputTokens)}`, tpm === null ? null : formatTpm(tpm)].filter(Boolean).join(' · ')}
      </Text>
    </Touchable>
  );
}
