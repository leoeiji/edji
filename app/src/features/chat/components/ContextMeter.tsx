import { CONTEXT_WARN, type ContextNow } from '@/core/usageView';
import { formatInt, formatTokensShort } from '@/core/usageFormat';
import { radius, space, useTheme } from '@/theme';
import { Ring, Text, Touchable } from '@/ui';

type Props = { context: ContextNow; onPress(): void };

/**
 * The conversation's context in the header (ADR 0028, Figma 1.8.1–1.8.3): a
 * ring of the model's window, in the warning hue near the end; just the size
 * ("18 mil") when the window is not known. Opens "Esta conversa".
 */
export function ContextMeter({ context, onPress }: Props) {
  const t = useTheme();
  const { used, share, window } = context;
  const label =
    share === null
      ? `Contexto: ${formatInt(used)} tokens. Ver uso da conversa`
      : `Contexto: ${Math.round(share * 100)}% da janela, ${formatInt(used)} de ${formatInt(window!)} tokens. Ver uso da conversa`;
  return (
    <Touchable onPress={onPress} hitSlop={space.md} accessibilityRole="button" accessibilityLabel={label} style={{ paddingHorizontal: space.xs }}>
      {share === null ? (
        <Text variant="caption" color="muted" tabular style={{ backgroundColor: t.surface, borderRadius: radius.corner, paddingHorizontal: space.sm, paddingVertical: 1 }}>
          {formatTokensShort(used)}
        </Text>
      ) : (
        <Ring share={share} size={20} color={share >= CONTEXT_WARN ? t.category.warn : t.accent} />
      )}
    </Touchable>
  );
}
