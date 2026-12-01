import type { McpAccess } from '@/core/mcp/store';
import { Segmented } from '@/ui';

type Props = { value: McpAccess; onChange(access: McpAccess): void; toolName: string };

const OPTIONS: { key: McpAccess; label: string; a11y: string }[] = [
  { key: 'off', label: 'Desligado', a11y: 'o agente não vê' },
  { key: 'ask', label: 'Perguntar', a11y: 'pede sua aprovação a cada uso' },
  { key: 'allow', label: 'Permitir', a11y: 'roda sem perguntar' },
];

/** The three access states of an MCP tool (ADR 0013). */
export function AccessPicker({ value, onChange, toolName }: Props) {
  return (
    <Segmented
      kind="choice"
      onCard
      value={value}
      onChange={onChange}
      options={OPTIONS.map((o) => ({ key: o.key, label: o.label, accessibilityLabel: `${toolName}: ${o.label}, ${o.a11y}` }))}
    />
  );
}
