import { StyleSheet, View } from 'react-native';
import type { UsageSummary } from '@/core/usage';
import { formatCost, formatInt } from '@/core/usageFormat';
import { radius, space, speakerCorners, useTheme } from '@/theme';
import { Row, Text } from '@/ui';

/** Tokens used by the open conversation so far, split between input and output, with the cost when the provider gives it. */
export function SessionUsage({ usage }: { usage: UsageSummary }) {
  const t = useTheme();
  const total = usage.inputTokens + usage.outputTokens;
  const inShare = total > 0 ? usage.inputTokens / total : 0;
  return (
    <Row
      gap="md"
      style={[styles.root, { backgroundColor: t.surface }, speakerCorners('edji', radius.control)]}
      accessible
      accessibilityLabel={`Sessão: ${formatInt(total)} tokens, ${formatInt(usage.inputTokens)} de entrada e ${formatInt(usage.outputTokens)} de saída`}
    >
      <Text variant="caption" color="muted">
        Sessão
      </Text>
      <Text variant="label" tabular>
        {formatInt(total)} tokens
      </Text>
      <View style={[styles.split, { backgroundColor: t.bg }]}>
        <View style={{ flex: inShare, backgroundColor: t.accent }} />
        <View style={{ flex: 1 - inShare, backgroundColor: t.dataSecond }} />
      </View>
      {usage.cost !== null && (
        <Text variant="caption" color="muted" tabular>
          {formatCost(usage.cost)}
        </Text>
      )}
    </Row>
  );
}

const styles = StyleSheet.create({
  root: { marginHorizontal: space.xl, marginBottom: space.xs, paddingHorizontal: space.lg, paddingVertical: space.sm },
  split: { flex: 1, minWidth: 40, height: space.sm, borderRadius: radius.corner, overflow: 'hidden', flexDirection: 'row' },
});
