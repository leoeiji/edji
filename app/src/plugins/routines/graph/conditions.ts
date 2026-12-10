import type { ConditionRow, FieldType, Operator, Ref } from '../types';
import type { Json } from './values';
import { toBool, toNumber, toText, toTime } from './values';

/** The operators of each field type, in the order the editor lists them (ADR 0044). */
export const OPERATORS: Record<FieldType, { op: Operator; label: string; needsValue: boolean }[]> = {
  text: [
    { op: 'equals', label: 'é igual a', needsValue: true },
    { op: 'not_equals', label: 'é diferente de', needsValue: true },
    { op: 'contains', label: 'contém', needsValue: true },
    { op: 'not_contains', label: 'não contém', needsValue: true },
    { op: 'starts_with', label: 'começa com', needsValue: true },
    { op: 'ends_with', label: 'termina com', needsValue: true },
    { op: 'in_list', label: 'está na lista', needsValue: true },
    { op: 'not_in_list', label: 'não está na lista', needsValue: true },
    { op: 'is_empty', label: 'está vazio', needsValue: false },
    { op: 'not_empty', label: 'não está vazio', needsValue: false },
  ],
  number: [
    { op: 'equals', label: 'é igual a', needsValue: true },
    { op: 'not_equals', label: 'é diferente de', needsValue: true },
    { op: 'gt', label: 'maior que', needsValue: true },
    { op: 'gte', label: 'maior ou igual a', needsValue: true },
    { op: 'lt', label: 'menor que', needsValue: true },
    { op: 'lte', label: 'menor ou igual a', needsValue: true },
    { op: 'between', label: 'entre', needsValue: true },
    { op: 'is_empty', label: 'está vazio', needsValue: false },
  ],
  bool: [
    { op: 'is_true', label: 'é verdadeiro', needsValue: false },
    { op: 'is_false', label: 'é falso', needsValue: false },
  ],
  date: [
    { op: 'before', label: 'antes de', needsValue: true },
    { op: 'after', label: 'depois de', needsValue: true },
    { op: 'is_today', label: 'é hoje', needsValue: false },
    { op: 'is_empty', label: 'está vazio', needsValue: false },
  ],
};

export const FIELD_TYPE_LABELS: Record<FieldType, string> = { text: 'texto', number: 'número', bool: 'sim/não', date: 'data' };

/** Whether [op] exists for [type] and whether it needs a value. Null when the pair is invalid. */
export function operatorInfo(type: FieldType, op: string): { needsValue: boolean; label: string } | null {
  const found = OPERATORS[type]?.find((o) => o.op === op);
  return found ? { needsValue: found.needsValue, label: found.label } : null;
}

/** Lower case without accents, so "Promoção" finds "promocao". */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

type Operand = string | number | Ref | undefined;

function operand(v: Operand, values: Record<string, Json>): Json {
  if (v !== null && typeof v === 'object' && 'ref' in v) return values[v.ref] ?? null;
  return v ?? null;
}

/**
 * Evaluates one row on [values]. `null` means "can't tell": the field has no
 * value yet (a dry run) or the value doesn't fit the type; a real run treats
 * it as false.
 */
export function evalRow(row: ConditionRow, values: Record<string, Json>, now: number): boolean | null {
  const field = values[row.field.ref];
  if (field === undefined) return null;
  const v = operand(row.value, values);
  const v2 = operand(row.value2, values);
  switch (row.type) {
    case 'text': {
      const a = fold(toText(field));
      const b = fold(toText(v));
      switch (row.op) {
        case 'equals': return a === b;
        case 'not_equals': return a !== b;
        case 'contains': return a.includes(b);
        case 'not_contains': return !a.includes(b);
        case 'starts_with': return a.startsWith(b);
        case 'ends_with': return a.endsWith(b);
        case 'in_list': return listOf(b).includes(a);
        case 'not_in_list': return !listOf(b).includes(a);
        case 'is_empty': return a === '';
        case 'not_empty': return a !== '';
      }
      return null;
    }
    case 'number': {
      const a = toNumber(field);
      if (row.op === 'is_empty') return a === null;
      const b = toNumber(v);
      if (a === null || b === null) return null;
      switch (row.op) {
        case 'equals': return a === b;
        case 'not_equals': return a !== b;
        case 'gt': return a > b;
        case 'gte': return a >= b;
        case 'lt': return a < b;
        case 'lte': return a <= b;
        case 'between': {
          const c = toNumber(v2);
          return c === null ? null : a >= Math.min(b, c) && a <= Math.max(b, c);
        }
      }
      return null;
    }
    case 'bool': {
      const a = toBool(field);
      if (a === null) return null;
      return row.op === 'is_true' ? a : row.op === 'is_false' ? !a : null;
    }
    case 'date': {
      if (row.op === 'is_empty') return toTime(field) === null;
      const a = toTime(field);
      if (a === null) return null;
      if (row.op === 'is_today') return new Date(a).toDateString() === new Date(now).toDateString();
      const b = toTime(v);
      if (b === null) return null;
      return row.op === 'before' ? a < b : row.op === 'after' ? a > b : null;
    }
  }
}

function listOf(text: string): string[] {
  return text
    .split(',')
    .map((x) => fold(x))
    .filter(Boolean);
}

/** The rows combined: `all` (E) needs every row, `any` (OU) at least one. `null` when an unknown row decides it. */
export function evalCondition(mode: 'all' | 'any', rows: ConditionRow[], values: Record<string, Json>, now: number): boolean | null {
  const results = rows.map((r) => evalRow(r, values, now));
  if (mode === 'all') {
    if (results.includes(false)) return false;
    return results.includes(null) ? null : true;
  }
  if (results.includes(true)) return true;
  return results.includes(null) ? null : false;
}
