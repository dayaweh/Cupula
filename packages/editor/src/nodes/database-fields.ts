import { NOTE_DB_FIELD_TYPES, safeHref } from '@cupula/contracts';
import type {
  NoteDbField,
  NoteDbFieldInput,
  NoteDbFieldType,
  NoteDbRow,
  NoteDbSelectOption,
  NoteDbValue,
} from '@cupula/contracts';

export const FIELD_KEY_MAX = 40;

const KEY_SEPARATORS = /[^a-z0-9]+/gu;
const KEY_EDGES = /^_+|_+$/gu;

function keySlug(label: string): string {
  const slug = label
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('pt-BR')
    .replace(KEY_SEPARATORS, '_')
    .replace(KEY_EDGES, '');
  const withLetter = /^[a-z]/u.test(slug) ? slug : `campo${slug.length === 0 ? '' : `_${slug}`}`;
  const trimmed = withLetter.slice(0, FIELD_KEY_MAX).replace(KEY_EDGES, '');
  return trimmed.length === 0 ? 'campo' : trimmed;
}

export function fieldKeyFromLabel(label: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base = keySlug(label);
  if (!used.has(base)) return base;

  for (let index = 2; index < 10_000; index += 1) {
    const suffix = `_${String(index)}`;
    const candidate = `${base.slice(0, FIELD_KEY_MAX - suffix.length)}${suffix}`;
    if (!used.has(candidate)) return candidate;
  }

  return `campo_${globalThis.crypto.randomUUID().slice(0, 8)}`;
}

export function defaultTitleField(label: string): NoteDbFieldInput {
  return { key: 'titulo', label, fieldType: 'text', options: null, position: 0 };
}

export function fieldInputOf(field: NoteDbField): NoteDbFieldInput {
  return {
    key: field.key,
    label: field.label,
    fieldType: field.fieldType,
    options: field.fieldType === 'select' ? (field.options ?? []).map(cloneOption) : null,
    position: field.position,
  };
}

function cloneOption(option: NoteDbSelectOption): NoteDbSelectOption {
  return option.color === undefined
    ? { id: option.id, label: option.label }
    : { id: option.id, label: option.label, color: option.color };
}

export function sortFields(fields: readonly NoteDbField[]): NoteDbField[] {
  return [...fields].sort((left, right) => left.position - right.position);
}

export function withPositions(fields: readonly NoteDbFieldInput[]): NoteDbFieldInput[] {
  return fields.map((field, index) => ({ ...field, position: index }));
}

export function cellTextOf(field: NoteDbField, value: NoteDbValue | undefined): string {
  if (value === undefined || value === null) return '';
  if (field.fieldType === 'checkbox') return value === true ? 'true' : '';
  return String(value);
}

export type ParsedCell =
  { readonly ok: true; readonly value: NoteDbValue } | { readonly ok: false };

const DATE_VALUE = /^\d{4}-\d{2}-\d{2}$/u;
const DB_URL = /^(?:https?:\/\/|mailto:)/iu;

function isRealDay(value: string): boolean {
  if (!DATE_VALUE.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function parseCellText(field: NoteDbField, raw: string): ParsedCell {
  const value = raw.trim();

  switch (field.fieldType) {
    case 'number': {
      if (value.length === 0) return { ok: true, value: null };
      const number = Number(value.replace(',', '.'));
      if (!Number.isFinite(number)) return { ok: false };
      return { ok: true, value: number };
    }
    case 'date': {
      if (value.length === 0) return { ok: true, value: null };
      return isRealDay(value) ? { ok: true, value } : { ok: false };
    }
    case 'url': {
      if (value.length === 0) return { ok: true, value: null };
      return safeHref(value) && DB_URL.test(value) ? { ok: true, value } : { ok: false };
    }
    case 'select': {
      if (value.length === 0) return { ok: true, value: null };
      const exists = (field.options ?? []).some((option) => option.id === value);
      return exists ? { ok: true, value } : { ok: false };
    }
    case 'checkbox':
      return { ok: true, value: value === 'true' };
    case 'file':
    case 'text':
    default:
      return { ok: true, value: value.length === 0 ? null : raw };
  }
}

function compareValues(
  field: NoteDbField,
  left: NoteDbValue | undefined,
  right: NoteDbValue | undefined,
): number {
  if (left === undefined || left === null) return right === undefined || right === null ? 0 : 1;
  if (right === undefined || right === null) return -1;

  if (field.fieldType === 'number') {
    return Number(left) - Number(right);
  }
  if (field.fieldType === 'checkbox') {
    return Number(left === true) - Number(right === true);
  }
  if (field.fieldType === 'select') {
    const label = (value: NoteDbValue | undefined): string =>
      (field.options ?? []).find((option) => option.id === value)?.label ?? String(value);
    return label(left).localeCompare(label(right), 'pt-BR', {
      numeric: true,
      sensitivity: 'base',
    });
  }
  return String(left).localeCompare(String(right), 'pt-BR', { numeric: true, sensitivity: 'base' });
}

export function sortRows(
  rows: readonly NoteDbRow[],
  fields: readonly NoteDbField[],
  sortField: string | null,
  sortDir: 'asc' | 'desc',
): NoteDbRow[] {
  const field = sortField === null ? undefined : fields.find((item) => item.key === sortField);
  const byPosition = (left: NoteDbRow, right: NoteDbRow): number =>
    left.position - right.position || left.id.localeCompare(right.id);

  if (field === undefined) return [...rows].sort(byPosition);

  const direction = sortDir === 'desc' ? -1 : 1;
  return [...rows].sort((left, right) => {
    const compared = compareValues(field, left.values[field.key], right.values[field.key]);
    if (compared === 0) return byPosition(left, right);
    const leftEmpty = left.values[field.key] === undefined || left.values[field.key] === null;
    const rightEmpty = right.values[field.key] === undefined || right.values[field.key] === null;
    if (leftEmpty !== rightEmpty) return compared;
    return compared * direction;
  });
}

export interface RowGroup {
  readonly option: NoteDbSelectOption | null;
  readonly rows: NoteDbRow[];
}

export function groupRows(
  rows: readonly NoteDbRow[],
  groupField: string | null,
  fields: readonly NoteDbField[],
): RowGroup[] {
  const field = groupField === null ? undefined : fields.find((item) => item.key === groupField);
  if (field === undefined || field.fieldType !== 'select') {
    return [{ option: null, rows: [...rows] }];
  }

  const options = field.options ?? [];
  const groups: RowGroup[] = options.map((option) => ({
    option,
    rows: rows.filter((row) => row.values[field.key] === option.id),
  }));
  const rest = rows.filter((row) => !options.some((option) => option.id === row.values[field.key]));
  if (rest.length > 0) groups.push({ option: null, rows: rest });
  return groups;
}

export const FIELD_TYPE_ORDER: readonly NoteDbFieldType[] = NOTE_DB_FIELD_TYPES;
