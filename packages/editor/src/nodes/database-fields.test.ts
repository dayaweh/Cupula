import type { NoteDbField, NoteDbRow, NoteDbSelectOption } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';

import {
  cellTextOf,
  defaultTitleField,
  fieldInputOf,
  fieldKeyFromLabel,
  groupRows,
  parseCellText,
  sortFields,
  sortRows,
  withPositions,
} from './database-fields.ts';

/*
 * Regras puras do bloco de banco de dados (contrato 2.3, 3.1 e 4.5): chave de campo, conversão
 * para o `PUT /fields`, valor por tipo, ordenação e agrupamento do quadro.
 */

const NOW = 1_700_000_000_000;

function field(
  key: string,
  fieldType: NoteDbField['fieldType'],
  position = 0,
  options: readonly NoteDbSelectOption[] | null = null,
): NoteDbField {
  return {
    id: `field-${key}`,
    pageId: '00000000-0000-4000-8000-0000000000aa',
    blockId: '00000000-0000-4000-8000-000000000001',
    key,
    label: key,
    fieldType,
    options: options === null ? null : [...options],
    position,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function row(id: string, values: NoteDbRow['values'], position: number): NoteDbRow {
  return {
    id,
    pageId: '00000000-0000-4000-8000-0000000000aa',
    blockId: '00000000-0000-4000-8000-000000000001',
    values,
    position,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe('chave de campo', () => {
  it('vira slug sem acento, minúsculo e com `_`', () => {
    expect(fieldKeyFromLabel('Título', [])).toBe('titulo');
    expect(fieldKeyFromLabel('Horas trabalhadas', [])).toBe('horas_trabalhadas');
    expect(fieldKeyFromLabel('  Status  ', [])).toBe('status');
    expect(fieldKeyFromLabel('Ação/Rápida', [])).toBe('acao_rapida');
  });

  it('prefixa quando começa com número ou símbolo', () => {
    expect(fieldKeyFromLabel('2026', [])).toBe('campo_2026');
    expect(fieldKeyFromLabel('—', [])).toBe('campo');
  });

  it('não repete chave já usada', () => {
    expect(fieldKeyFromLabel('Título', ['titulo'])).toBe('titulo_2');
    expect(fieldKeyFromLabel('Título', ['titulo', 'titulo_2'])).toBe('titulo_3');
  });

  it('respeita o teto de 40 caracteres', () => {
    const key = fieldKeyFromLabel('a'.repeat(60), []);
    expect(key.length).toBe(40);
    expect(key).toMatch(/^[a-z][a-z0-9_]{0,39}$/u);
  });

  it('o campo título nasce com a chave do contrato', () => {
    expect(defaultTitleField('Título')).toMatchObject({
      key: 'titulo',
      label: 'Título',
      fieldType: 'text',
      position: 0,
    });
  });
});

describe('definição de campos para o PUT', () => {
  it('select leva opções; os outros tipos levam `null`', () => {
    const options: NoteDbSelectOption[] = [{ id: 'opt-1', label: 'Feito', color: null }];
    expect(fieldInputOf(field('status', 'select', 2, options))).toMatchObject({
      key: 'status',
      fieldType: 'select',
      options,
      position: 2,
    });
    expect(fieldInputOf(field('titulo', 'text')).options).toBeNull();
  });

  it('ordena por posição e recria posições a partir do índice', () => {
    expect(
      sortFields([field('b', 'text', 1), field('a', 'text', 0)]).map((item) => item.key),
    ).toEqual(['a', 'b']);
    expect(
      withPositions([
        { key: 'a', label: 'A', fieldType: 'text' },
        { key: 'b', label: 'B', fieldType: 'text' },
      ]).map((item) => item.position),
    ).toEqual([0, 1]);
  });
});

describe('valor de célula por tipo', () => {
  it('texto livre e vazio limpa', () => {
    expect(parseCellText(field('titulo', 'text'), 'Pauta')).toEqual({ ok: true, value: 'Pauta' });
    expect(parseCellText(field('titulo', 'text'), '   ')).toEqual({ ok: true, value: null });
  });

  it('número aceita vírgula e recusa infinito', () => {
    expect(parseCellText(field('horas', 'number'), '3,5')).toEqual({ ok: true, value: 3.5 });
    expect(parseCellText(field('horas', 'number'), '')).toEqual({ ok: true, value: null });
    expect(parseCellText(field('horas', 'number'), 'muito')).toEqual({ ok: false });
  });

  it('data precisa existir no calendário', () => {
    expect(parseCellText(field('dia', 'date'), '2026-11-20')).toEqual({
      ok: true,
      value: '2026-11-20',
    });
    expect(parseCellText(field('dia', 'date'), '2026-13-45')).toEqual({ ok: false });
    expect(parseCellText(field('dia', 'date'), '20/11/2026')).toEqual({ ok: false });
  });

  it('link aceita só http, https e mailto', () => {
    expect(parseCellText(field('link', 'url'), 'https://exemplo.test/a')).toEqual({
      ok: true,
      value: 'https://exemplo.test/a',
    });
    expect(parseCellText(field('link', 'url'), 'mailto:a@b.test')).toEqual({
      ok: true,
      value: 'mailto:a@b.test',
    });
    expect(parseCellText(field('link', 'url'), 'javascript:alert(1)')).toEqual({ ok: false });
    expect(parseCellText(field('link', 'url'), '/anotacoes/x')).toEqual({ ok: false });
  });

  it('seleção precisa de opção existente', () => {
    const options: NoteDbSelectOption[] = [{ id: 'opt-a', label: 'Fazer', color: null }];
    const status = field('status', 'select', 0, options);
    expect(parseCellText(status, 'opt-a')).toEqual({ ok: true, value: 'opt-a' });
    expect(parseCellText(status, 'opt-x')).toEqual({ ok: false });
    expect(parseCellText(status, '')).toEqual({ ok: true, value: null });
  });

  it('caixa é booleana', () => {
    expect(parseCellText(field('feito', 'checkbox'), 'true')).toEqual({ ok: true, value: true });
    expect(parseCellText(field('feito', 'checkbox'), 'false')).toEqual({ ok: true, value: false });
  });

  it('arquivo passa o id como texto', () => {
    expect(parseCellText(field('arquivo', 'file'), 'file-1')).toEqual({
      ok: true,
      value: 'file-1',
    });
  });

  it('texto do controle reflete o valor gravado', () => {
    expect(cellTextOf(field('horas', 'number'), 2)).toBe('2');
    expect(cellTextOf(field('feito', 'checkbox'), true)).toBe('true');
    expect(cellTextOf(field('feito', 'checkbox'), false)).toBe('');
    expect(cellTextOf(field('titulo', 'text'), null)).toBe('');
  });
});

describe('ordenação', () => {
  const fields = [field('titulo', 'text'), field('horas', 'number', 1)];
  const rows = [
    row('r1', { titulo: 'Zebra', horas: 2 }, 0),
    row('r2', { titulo: 'Alfa', horas: 10 }, 1),
    row('r3', { titulo: 'Beta' }, 2),
  ];

  it('sem campo de ordenação mantém a posição', () => {
    expect(sortRows(rows, fields, null, 'asc').map((item) => item.id)).toEqual(['r1', 'r2', 'r3']);
  });

  it('texto crescente e decrescente, com nulos no fim', () => {
    expect(sortRows(rows, fields, 'titulo', 'asc').map((item) => item.id)).toEqual([
      'r2',
      'r3',
      'r1',
    ]);
    expect(sortRows(rows, fields, 'titulo', 'desc').map((item) => item.id)).toEqual([
      'r1',
      'r3',
      'r2',
    ]);
  });

  it('número compara como número, não como texto', () => {
    expect(sortRows(rows, fields, 'horas', 'asc').map((item) => item.id)).toEqual([
      'r1',
      'r2',
      'r3',
    ]);
    expect(sortRows(rows, fields, 'horas', 'desc').map((item) => item.id)).toEqual([
      'r2',
      'r1',
      'r3',
    ]);
  });
});

describe('agrupamento do quadro', () => {
  const options: NoteDbSelectOption[] = [
    { id: 'opt-a', label: 'A fazer', color: null },
    { id: 'opt-b', label: 'Feito', color: null },
  ];
  const fields = [field('status', 'select', 0, options), field('titulo', 'text', 1)];
  const rows = [
    row('r1', { status: 'opt-a' }, 0),
    row('r2', { status: 'opt-b' }, 1),
    row('r3', {}, 2),
    row('r4', { status: 'opt-z' }, 3),
  ];

  it('agrupa pelas opções e junta o resto em "sem valor"', () => {
    const groups = groupRows(rows, 'status', fields);
    expect(groups.map((group) => group.option?.id ?? null)).toEqual(['opt-a', 'opt-b', null]);
    expect(groups[0]?.rows.map((item) => item.id)).toEqual(['r1']);
    expect(groups[1]?.rows.map((item) => item.id)).toEqual(['r2']);
    expect(groups[2]?.rows.map((item) => item.id)).toEqual(['r3', 'r4']);
  });

  it('sem campo de seleção cai tudo na coluna sem valor', () => {
    const groups = groupRows(rows, null, fields);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.option).toBeNull();
    expect(groups[0]?.rows).toHaveLength(4);
  });

  it('campo de agrupamento que não é seleção também vira coluna única', () => {
    const groups = groupRows(rows, 'titulo', fields);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.rows).toHaveLength(4);
  });
});
