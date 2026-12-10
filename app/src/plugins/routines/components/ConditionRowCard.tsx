import { View } from 'react-native';
import { speakerCorners, useTheme } from '@/theme';
import { Dropdown, Icon, Row, Text, TextField, Touchable } from '@/ui';
import { FIELD_TYPE_LABELS, OPERATORS, operatorInfo } from '../graph/conditions';

import type { ConditionRow, FieldType } from '../types';

const TYPE_TAG: Record<FieldType, string> = { text: 'abc', number: '123', bool: 'sim/não', date: 'data' };

/** One row of a condition (Figma 5m.5): [field] [operator] [value], the operators following the field's type. */
export function ConditionRowCard({ row, fields, onChange, onRemove }: { row: ConditionRow; fields: { ref: string; label: string; type: FieldType }[]; onChange(row: ConditionRow): void; onRemove?(): void }) {
  const t = useTheme();
  const type = fields.find((f) => f.ref === row.field.ref)?.type ?? row.type;
  const ops = OPERATORS[type];
  const info = operatorInfo(type, row.op) ?? ops[0];
  return (
    <View style={[{ borderWidth: 1.5, borderColor: t.surface, padding: 12, gap: 8 }, speakerCorners('edji', 16, 3)]}>
      <Row gap="sm">
        <View style={{ flex: 1 }}>
          <Dropdown
            label="Campo"
            options={fields.map((f) => ({ key: f.ref, label: `${TYPE_TAG[f.type]}  ${f.label}` }))}
            value={row.field.ref}
            onChange={(ref) => {
              const nextType = fields.find((f) => f.ref === ref)?.type ?? type;
              const op = operatorInfo(nextType, row.op) ? row.op : OPERATORS[nextType][0].op;
              onChange({ field: { ref }, type: nextType, op, ...(row.value !== undefined && operatorInfo(nextType, op)?.needsValue ? { value: row.value } : {}) });
            }}
          />
        </View>
        {onRemove && (
          <Touchable onPress={onRemove} accessibilityLabel="Tirar esta condição" hitSlop={12}>
            <Icon name="close" size={16} color="muted" />
          </Touchable>
        )}
      </Row>
      <Text variant="graphTag" color="muted">
        {TYPE_TAG[type]} · {FIELD_TYPE_LABELS[type]}
      </Text>
      <Dropdown label="Operador" options={ops.map((o) => ({ key: o.op, label: o.label }))} value={row.op} onChange={(op) => onChange({ ...row, type, op })} />
      {info.needsValue && (
        <TextField label="Valor" value={valueText(row.value)} keyboardType={type === 'number' ? 'numeric' : 'default'} onChangeText={(text) => onChange({ ...row, type, value: toValue(type, text) })} />
      )}
      {row.op === 'between' && <TextField label="E até" value={valueText(row.value2)} keyboardType="numeric" onChangeText={(text) => onChange({ ...row, type, value2: toValue('number', text) })} />}
    </View>
  );
}

function valueText(v: ConditionRow['value']): string {
  if (v === undefined) return '';
  if (typeof v === 'object') return `{${v.ref}}`;
  return String(v);
}

function toValue(type: FieldType, text: string): string | number {
  const n = Number(text.replace(',', '.'));
  return type === 'number' && text.trim() !== '' && !Number.isNaN(n) ? n : text;
}

