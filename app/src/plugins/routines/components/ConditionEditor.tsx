import { Dropdown, Row, Segmented, Stack, Text, TextField, Button } from '@/ui';
import { operatorInfo, OPERATORS } from '../graph/conditions';
import type { ConditionRow, FieldType } from '../types';

export type FieldChoice = { ref: string; label: string; type: FieldType };

const MAX_ROWS = 5;

/**
 * The editor of a `condition` node (ADR 0044, Figma 5m.5): rows of [field] [operator] [value], joined by E or OU,
 * with "Adicionar condição". The operators change with the field's type. The two exits are "Verdadeiro" and "Falso".
 */
export function ConditionEditor({
  mode,
  rows,
  fields,
  onChange,
}: {
  mode: 'all' | 'any';
  rows: ConditionRow[];
  fields: FieldChoice[];
  onChange(next: { mode: 'all' | 'any'; rows: ConditionRow[] }): void;
}) {
  const set = (i: number, row: ConditionRow) => onChange({ mode, rows: rows.map((r, j) => (j === i ? row : r)) });
  return (
    <Stack gap="md">
      {rows.length > 1 && (
        <Segmented
          kind="choice"
          options={[
            { key: 'all', label: 'E (todas)' },
            { key: 'any', label: 'OU (alguma)' },
          ]}
          value={mode}
          onChange={(m) => onChange({ mode: m, rows })}
        />
      )}
      {rows.map((row, i) => {
        const type = fields.find((f) => f.ref === row.field.ref)?.type ?? row.type;
        const ops = OPERATORS[type];
        const info = operatorInfo(type, row.op) ?? ops[0];
        return (
          <Stack key={i} gap="sm">
            <Dropdown
              label="Campo"
              options={fields.map((f) => ({ key: f.ref, label: f.label }))}
              value={row.field.ref}
              onChange={(ref) => {
                const next = fields.find((f) => f.ref === ref);
                const nextType = next?.type ?? type;
                // A new type has other operators: keep the operator when it still exists, else the first one.
                const op = operatorInfo(nextType, row.op) ? row.op : OPERATORS[nextType][0].op;
                set(i, { field: { ref }, type: nextType, op, ...(row.value !== undefined && operatorInfo(nextType, op)?.needsValue ? { value: row.value } : {}) });
              }}
            />
            <Dropdown label="Operador" options={ops.map((o) => ({ key: o.op, label: o.label }))} value={row.op} onChange={(op) => set(i, { ...row, type, op })} />
            {info.needsValue && (
              <TextField
                label="Valor"
                value={valueText(row.value)}
                keyboardType={type === 'number' ? 'numeric' : 'default'}
                onChangeText={(text) => set(i, { ...row, type, value: type === 'number' && text.trim() !== '' && !Number.isNaN(Number(text.replace(',', '.'))) ? Number(text.replace(',', '.')) : text })}
              />
            )}
            {row.op === 'between' && (
              <TextField
                label="E até"
                value={valueText(row.value2)}
                keyboardType="numeric"
                onChangeText={(text) => set(i, { ...row, type, value2: Number.isNaN(Number(text.replace(',', '.'))) || text.trim() === '' ? text : Number(text.replace(',', '.')) })}
              />
            )}
            {rows.length > 1 && <Button label="Tirar esta condição" role="text" size="sm" onPress={() => onChange({ mode, rows: rows.filter((_, j) => j !== i) })} />}
          </Stack>
        );
      })}
      {rows.length < MAX_ROWS && fields.length > 0 && (
        <Button
          label="Adicionar condição"
          role="secondary"
          size="sm"
          icon="plus"
          onPress={() => onChange({ mode, rows: [...rows, { field: { ref: fields[0].ref }, type: fields[0].type, op: OPERATORS[fields[0].type][0].op, value: '' }] })}
        />
      )}
      <Row gap="md">
        <Text variant="caption" color="muted">
          Saídas: Verdadeiro · Falso
        </Text>
      </Row>
    </Stack>
  );
}

function valueText(v: ConditionRow['value']): string {
  if (v === undefined) return '';
  if (typeof v === 'object') return `{${v.ref}}`;
  return String(v);
}
