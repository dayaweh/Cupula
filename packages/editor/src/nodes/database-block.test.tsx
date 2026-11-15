import type {
  EditorDoc,
  FileMeta,
  NoteDbField,
  NoteDbFieldInput,
  NoteDbFieldList,
  NoteDbRow,
  NoteDbRowList,
  NoteDbSelectOption,
} from '@cupula/contracts';
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { NoteDatabaseApi } from './live-options.ts';
import { NoteEditor } from '../note-editor.tsx';

/*
 * Bloco "Banco de dados" (D8/QA-1-05): a configuração mora no documento; campos e linhas vêm da
 * API injetada pela tela. Os testes montam o `NoteEditor` de verdade com uma API de mentira e
 * cobrem o aceite: campo título desde a criação, os 7 tipos de campo, as 4 visões, quadro
 * agrupado, ordenação, estados de carga/erro/vazio e edição de célula que não regrava o documento.
 */

const NOW = 1_700_000_000_000;
const PAGE_ID = '00000000-0000-4000-8000-0000000000aa';

function blockId(index = 1): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

const BLOCK = blockId(1);

function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

Range.prototype.getClientRects = emptyRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
Element.prototype.getClientRects = emptyRectList;
Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
document.elementFromPoint = () => null;

function dbField(partial: {
  readonly key: string;
  readonly label: string;
  readonly fieldType: NoteDbField['fieldType'];
  readonly position: number;
  readonly options?: readonly NoteDbSelectOption[] | null;
}): NoteDbField {
  return {
    id: `field-${partial.key}`,
    pageId: PAGE_ID,
    blockId: BLOCK,
    key: partial.key,
    label: partial.label,
    fieldType: partial.fieldType,
    options:
      partial.options === undefined || partial.options === null ? null : [...partial.options],
    position: partial.position,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function dbRow(index: number, values: NoteDbRow['values'], position = index): NoteDbRow {
  return {
    id: `row-${String(index)}`,
    pageId: PAGE_ID,
    blockId: BLOCK,
    values,
    position,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

interface FakeDatabase {
  readonly api: NoteDatabaseApi;
  readonly store: {
    fields: NoteDbField[];
    rows: NoteDbRow[];
    calls: string[];
    fail: 'load' | 'save' | 'row' | null;
    seed: boolean;
  };
}

/** Banco de mentira com as mesmas trocas do serviço: `PUT` substitui a lista de campos. */
function fakeDatabase(
  initial: {
    readonly fields?: readonly NoteDbField[];
    readonly rows?: readonly NoteDbRow[];
  } = {},
): FakeDatabase {
  const store: FakeDatabase['store'] = {
    fields: [...(initial.fields ?? [])],
    rows: [...(initial.rows ?? [])],
    calls: [],
    fail: null,
    seed: true,
  };
  let sequence = 1;

  const requireOk = (kind: 'load' | 'save' | 'row'): void => {
    if (store.fail === kind) throw new Error(`falha de ${kind}`);
  };

  /** Resposta assíncrona como a API de verdade (erro vira rejeição, não throw síncrono). */
  function reply<T>(work: () => T): Promise<T> {
    return Promise.resolve().then(work);
  }

  const api: NoteDatabaseApi = {
    listFields: (blockIdValue: string): Promise<NoteDbFieldList> =>
      reply(() => {
        store.calls.push('listFields');
        requireOk('load');
        return { items: store.fields.filter((field) => field.blockId === blockIdValue) };
      }),
    saveFields: (
      blockIdValue: string,
      input: { readonly fields: readonly NoteDbFieldInput[] },
    ): Promise<NoteDbFieldList> =>
      reply(() => {
        store.calls.push('saveFields');
        requireOk('save');
        const byKey = new Map(store.fields.map((field) => [field.key, field]));
        store.fields = input.fields.map((entry, index) => {
          const existing = byKey.get(entry.key);
          return {
            id: existing?.id ?? `field-new-${String(sequence++)}`,
            pageId: PAGE_ID,
            blockId: blockIdValue,
            key: entry.key,
            label: entry.label,
            fieldType: entry.fieldType,
            options: entry.fieldType === 'select' ? (entry.options ?? []) : null,
            position: entry.position ?? index,
            createdAt: existing?.createdAt ?? NOW,
            updatedAt: NOW,
          };
        });
        return { items: store.fields };
      }),
    listRows: (): Promise<NoteDbRowList> =>
      reply(() => {
        store.calls.push('listRows');
        requireOk('load');
        return { items: [...store.rows], nextCursor: null };
      }),
    createRow: (_blockId, input): Promise<NoteDbRow> =>
      reply(() => {
        store.calls.push('createRow');
        requireOk('row');
        const row: NoteDbRow = {
          id: `row-new-${String(sequence++)}`,
          pageId: PAGE_ID,
          blockId: BLOCK,
          values: { ...input.values },
          position: input.position ?? store.rows.length,
          createdAt: NOW,
          updatedAt: NOW,
        };
        store.rows = [...store.rows, row];
        return row;
      }),
    updateRow: (_blockId, rowId, input): Promise<NoteDbRow> =>
      reply(() => {
        store.calls.push('updateRow');
        requireOk('row');
        const current = store.rows.find((row) => row.id === rowId);
        if (current === undefined) throw new Error('linha sumiu');
        const updated: NoteDbRow = {
          ...current,
          values: { ...current.values, ...(input.values ?? {}) },
          updatedAt: NOW,
        };
        store.rows = store.rows.map((row) => (row.id === rowId ? updated : row));
        return updated;
      }),
    deleteRow: (_blockId, rowId): Promise<unknown> =>
      reply(() => {
        store.calls.push('deleteRow');
        requireOk('row');
        store.rows = store.rows.filter((row) => row.id !== rowId);
        return { ok: true };
      }),
  };

  return { api, store };
}

function databaseDoc(attrs: {
  readonly view?: 'table' | 'list' | 'gallery' | 'board';
  readonly title?: string;
  readonly groupField?: string | null;
  readonly sortField?: string | null;
  readonly sortDir?: 'asc' | 'desc';
}): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'databaseBlock',
        attrs: {
          blockId: BLOCK,
          view: attrs.view ?? 'table',
          title: attrs.title ?? 'Tarefas',
          groupField: attrs.groupField ?? null,
          sortField: attrs.sortField ?? null,
          sortDir: attrs.sortDir ?? 'asc',
        },
      },
      { type: 'paragraph', attrs: { blockId: blockId(2) } },
    ],
  };
}

function renderEditor(doc: EditorDoc, databaseApi: NoteDatabaseApi | undefined) {
  const onSave = vi.fn<(next: EditorDoc) => void>();
  const view = render(
    <NoteEditor
      doc={doc}
      revision={1}
      onSave={onSave}
      onUpload={() => undefined}
      labelledBy="titulo-da-nota"
      {...(databaseApi === undefined ? {} : { databaseApi })}
    />,
  );
  return { onSave, ...view };
}

/** Valor do último documento salvo no bloco. */
function lastBlockAttrs(onSave: ReturnType<typeof vi.fn<(next: EditorDoc) => void>>) {
  const last = onSave.mock.calls.at(-1)?.[0];
  const block = last?.content.find((node) => node.type === 'databaseBlock');
  return block?.attrs;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('databaseBlock: estados e configuração (D8)', () => {
  it('sem databaseApi mostra a configuração e avisa que os dados estão na nota', async () => {
    renderEditor(databaseDoc({ title: 'Projetos', view: 'board' }), undefined);

    const group = await screen.findByRole('group', { name: 'Banco de dados' });
    expect(group).toHaveAttribute('data-view', 'board');
    expect(group).toHaveTextContent('Projetos');
    expect(group).toHaveTextContent('Quadro');
    expect(group).toHaveTextContent(
      'Este bloco guarda só a configuração. Abra a nota para ver e editar as linhas.',
    );
  });

  it('sem título usa rótulo neutro, nunca vazio', async () => {
    renderEditor(databaseDoc({ view: 'gallery', title: '' }), undefined);

    const group = await screen.findByRole('group', { name: 'Banco de dados' });
    expect(group).toHaveTextContent('Banco de dados sem título');
    expect(group).toHaveTextContent('Galeria');
  });

  it('mostra carregando enquanto a API não responde', async () => {
    const { api } = fakeDatabase({
      fields: [dbField({ key: 'titulo', label: 'Título', fieldType: 'text', position: 0 })],
    });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const blocked: NoteDatabaseApi = {
      ...api,
      listFields: async () => {
        await gate;
        return {
          items: [dbField({ key: 'titulo', label: 'Título', fieldType: 'text', position: 0 })],
        };
      },
    };

    renderEditor(databaseDoc({}), blocked);

    expect(await screen.findByRole('status')).toHaveTextContent('Carregando os dados do banco…');
    release();
    await screen.findByRole('grid');
  });

  it('erro de carga mostra alerta e o botão tentar de novo recupera', async () => {
    const { api, store } = fakeDatabase();
    store.fail = 'load';

    renderEditor(databaseDoc({}), api);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Não deu para carregar o banco de dados.');

    store.fail = null;
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await screen.findByRole('grid')).toBeInTheDocument();
  });

  it('somente leitura mostra os dados sem controles de edição', async () => {
    const { api } = fakeDatabase({
      fields: [dbField({ key: 'titulo', label: 'Título', fieldType: 'text', position: 0 })],
      rows: [dbRow(1, { titulo: 'Pauta' })],
    });

    render(
      <NoteEditor
        doc={databaseDoc({})}
        revision={1}
        readOnly
        onSave={() => undefined}
        onUpload={() => undefined}
        labelledBy="titulo-da-nota"
        databaseApi={api}
      />,
    );

    const grid = await screen.findByRole('grid');
    expect(within(grid).getByRole('textbox', { name: 'Título, linha 1' })).toBeDisabled();
    expect(within(grid).getByRole('button', { name: 'Excluir a linha 1' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Adicionar linha' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Campos' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Tabela' })).toBeDisabled();
  });
});

describe('databaseBlock: campos e linhas (D8)', () => {
  it('cria o campo título quando o bloco ainda não tem campos', async () => {
    const { api, store } = fakeDatabase();
    renderEditor(databaseDoc({}), api);

    const grid = await screen.findByRole('grid', { name: 'Linhas do banco de dados' });
    await waitFor(() => {
      expect(store.fields).toHaveLength(1);
    });

    expect(store.fields[0]).toMatchObject({ key: 'titulo', label: 'Título', fieldType: 'text' });
    expect(within(grid).getByRole('columnheader', { name: 'Título' })).toBeInTheDocument();
    expect(screen.getByText('Nenhuma linha ainda. Adicione a primeira.')).toBeInTheDocument();
  });

  it('a tabela é uma grade com contagens e cabeçalhos reais', async () => {
    const { api } = fakeDatabase({
      fields: [
        dbField({ key: 'titulo', label: 'Título', fieldType: 'text', position: 0 }),
        dbField({ key: 'horas', label: 'Horas', fieldType: 'number', position: 1 }),
      ],
      rows: [dbRow(1, { titulo: 'Pauta' })],
    });
    renderEditor(databaseDoc({}), api);

    const grid = await screen.findByRole('grid', { name: 'Linhas do banco de dados' });
    expect(grid).toHaveAttribute('aria-rowcount', '2');
    expect(grid).toHaveAttribute('aria-colcount', '3');
    expect(within(grid).getAllByRole('columnheader')).toHaveLength(3);
    expect(within(grid).getByRole('columnheader', { name: 'Título' })).toBeInTheDocument();
  });

  it('adiciona linha, edita célula de texto e apaga a linha', async () => {
    const user = userEvent.setup();
    const { api, store } = fakeDatabase({
      fields: [dbField({ key: 'titulo', label: 'Título', fieldType: 'text', position: 0 })],
    });
    const { onSave } = renderEditor(databaseDoc({}), api);

    await screen.findByRole('grid');
    await user.click(screen.getByRole('button', { name: 'Adicionar linha' }));

    const cell = await screen.findByRole('textbox', { name: 'Título, linha 1' });
    await user.type(cell, 'Comprar pão');
    await user.tab();

    await waitFor(() => {
      expect(store.rows[0]?.values['titulo']).toBe('Comprar pão');
    });
    // Célula não regrava o documento (2.3): só a configuração de visão vai no nó.
    expect(onSave).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Excluir a linha 1' }));

    await waitFor(() => {
      expect(store.rows).toHaveLength(0);
    });
    expect(screen.getByText('Nenhuma linha ainda. Adicione a primeira.')).toBeInTheDocument();
  });

  it('cada tipo de campo tem o editor certo e grava o valor convertido', async () => {
    const user = userEvent.setup();
    const [a, b] = [
      { id: 'opt-a', label: 'Fazer', color: null },
      { id: 'opt-b', label: 'Feito', color: null },
    ];
    const { api, store } = fakeDatabase({
      fields: [
        dbField({ key: 'titulo', label: 'Título', fieldType: 'text', position: 0 }),
        dbField({ key: 'horas', label: 'Horas', fieldType: 'number', position: 1 }),
        dbField({ key: 'dia', label: 'Dia', fieldType: 'date', position: 2 }),
        dbField({ key: 'feito', label: 'Feito', fieldType: 'checkbox', position: 3 }),
        dbField({
          key: 'status',
          label: 'Status',
          fieldType: 'select',
          position: 4,
          options: [a, b],
        }),
        dbField({ key: 'link', label: 'Link', fieldType: 'url', position: 5 }),
        dbField({ key: 'arquivo', label: 'Arquivo', fieldType: 'file', position: 6 }),
      ],
      rows: [dbRow(1, {})],
    });
    renderEditor(databaseDoc({}), api);
    await screen.findByRole('grid');

    expect(screen.getByRole('textbox', { name: 'Título, linha 1' })).toHaveAttribute(
      'type',
      'text',
    );
    const number = screen.getByRole('spinbutton', { name: 'Horas, linha 1' });
    expect(number).toHaveAttribute('type', 'number');
    const date = screen.getByLabelText('Dia, linha 1');
    expect(date).toHaveAttribute('type', 'date');
    const checkbox = screen.getByRole('checkbox', { name: 'Feito, linha 1' });
    const select = screen.getByRole('combobox', { name: 'Status, linha 1' });
    const url = screen.getByRole('textbox', { name: 'Link, linha 1' });
    expect(url).toHaveAttribute('type', 'url');
    expect(screen.getByRole('textbox', { name: 'Arquivo, linha 1' })).toHaveAttribute(
      'type',
      'text',
    );

    fireEvent.change(number, { target: { value: '3.5' } });
    fireEvent.blur(number);
    fireEvent.change(date, { target: { value: '2026-11-20' } });
    fireEvent.blur(date);
    await user.click(checkbox);
    await user.selectOptions(select, 'opt-b');

    await waitFor(() => {
      expect(store.rows[0]?.values).toMatchObject({
        horas: 3.5,
        dia: '2026-11-20',
        feito: true,
        status: 'opt-b',
      });
    });
  });

  it('valor inválido no link fica marcado e não é enviado', async () => {
    const user = userEvent.setup();
    const { api, store } = fakeDatabase({
      fields: [dbField({ key: 'link', label: 'Link', fieldType: 'url', position: 0 })],
      rows: [dbRow(1, {})],
    });
    renderEditor(databaseDoc({}), api);
    await screen.findByRole('grid');

    const url = screen.getByRole('textbox', { name: 'Link, linha 1' });
    await user.type(url, 'javascript:alert(1)');
    await user.tab();

    expect(url).toHaveAttribute('aria-invalid', 'true');
    expect(store.rows[0]?.values['link']).toBeUndefined();

    await user.clear(url);
    await user.type(url, 'https://exemplo.test/pauta');
    await user.tab();

    await waitFor(() => {
      expect(store.rows[0]?.values['link']).toBe('https://exemplo.test/pauta');
    });
  });

  it('troca de visão grava só a configuração no documento', async () => {
    const user = userEvent.setup();
    const { api } = fakeDatabase({
      fields: [dbField({ key: 'titulo', label: 'Título', fieldType: 'text', position: 0 })],
      rows: [dbRow(1, { titulo: 'Pauta' })],
    });
    const { onSave } = renderEditor(databaseDoc({}), api);
    await screen.findByRole('grid');

    await user.click(screen.getByRole('button', { name: 'Lista' }));

    await waitFor(() => {
      expect(lastBlockAttrs(onSave)).toMatchObject({ view: 'list' });
    });
    expect(screen.getByRole('group', { name: 'Banco de dados' })).toHaveAttribute(
      'data-view',
      'list',
    );
    expect(screen.getByRole('list', { name: 'Linhas em lista' })).toBeInTheDocument();
  });

  it('galeria mostra cartões com os campos', async () => {
    const user = userEvent.setup();
    const { api } = fakeDatabase({
      fields: [dbField({ key: 'titulo', label: 'Título', fieldType: 'text', position: 0 })],
      rows: [dbRow(1, { titulo: 'Pauta' })],
    });
    renderEditor(databaseDoc({ view: 'gallery' }), api);

    expect(await screen.findByRole('list', { name: 'Linhas em galeria' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Título, linha 1' })).toHaveValue('Pauta');

    await user.click(screen.getByRole('button', { name: 'Tabela' }));
    expect(await screen.findByRole('grid')).toBeInTheDocument();
  });

  it('campos: adiciona, renomeia, reordena, troca o tipo e remove', async () => {
    const user = userEvent.setup();
    const { api, store } = fakeDatabase({
      fields: [dbField({ key: 'titulo', label: 'Título', fieldType: 'text', position: 0 })],
    });
    const { onSave } = renderEditor(databaseDoc({}), api);
    await screen.findByRole('grid');

    await user.click(screen.getByRole('button', { name: 'Campos' }));
    await user.type(screen.getByRole('textbox', { name: 'Nome do campo novo' }), 'Horas');
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Tipo do campo novo' }),
      'number',
    );
    await user.click(screen.getByRole('button', { name: 'Adicionar campo' }));

    await waitFor(() => {
      expect(store.fields.map((field) => field.key)).toEqual(['titulo', 'horas']);
    });
    expect(store.fields[1]).toMatchObject({ label: 'Horas', fieldType: 'number' });
    // Nada disso mexe no documento: campo e linha são dados da base, não do nó.
    expect(onSave).not.toHaveBeenCalled();

    const rename = screen.getByRole('textbox', { name: 'Rótulo do campo Horas' });
    await user.clear(rename);
    await user.type(rename, 'Horas trabalhadas');
    await user.tab();
    await waitFor(() => {
      expect(store.fields[1]?.label).toBe('Horas trabalhadas');
    });

    await user.click(
      screen.getByRole('button', { name: 'Mover o campo Horas trabalhadas para cima' }),
    );
    await waitFor(() => {
      expect(store.fields.map((field) => field.key)).toEqual(['horas', 'titulo']);
    });

    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Tipo do campo Título' }),
      'select',
    );
    await waitFor(() => {
      expect(store.fields.find((field) => field.key === 'titulo')?.fieldType).toBe('select');
    });

    await user.click(screen.getByRole('button', { name: 'Remover o campo Horas trabalhadas' }));
    await waitFor(() => {
      expect(store.fields.map((field) => field.key)).toEqual(['titulo']);
    });
  });

  it('opções de seleção são editáveis: adicionar, renomear e remover', async () => {
    const user = userEvent.setup();
    const { api, store } = fakeDatabase({
      fields: [
        dbField({
          key: 'status',
          label: 'Status',
          fieldType: 'select',
          position: 0,
          options: [{ id: 'opt-a', label: 'Fazer', color: null }],
        }),
      ],
    });
    renderEditor(databaseDoc({}), api);
    await screen.findByRole('grid');

    await user.click(screen.getByRole('button', { name: 'Campos' }));
    await user.click(screen.getByRole('button', { name: 'Adicionar opção em Status' }));

    await waitFor(() => {
      expect(store.fields[0]?.options).toHaveLength(2);
    });

    const optionInput = screen.getByRole('textbox', { name: 'Rótulo da opção Opção 2' });
    await user.clear(optionInput);
    await user.type(optionInput, 'Em revisão');
    await user.tab();
    await waitFor(() => {
      expect(store.fields[0]?.options?.[1]?.label).toBe('Em revisão');
    });

    await user.click(screen.getByRole('button', { name: 'Remover a opção Fazer' }));
    await waitFor(() => {
      expect(store.fields[0]?.options?.map((option) => option.label)).toEqual(['Em revisão']);
    });
  });
});

describe('databaseBlock: quadro e ordenação (D8)', () => {
  const statusOptions: readonly NoteDbSelectOption[] = [
    { id: 'opt-a', label: 'A fazer', color: null },
    { id: 'opt-b', label: 'Feito', color: null },
  ];

  function boardDatabase() {
    return fakeDatabase({
      fields: [
        dbField({ key: 'titulo', label: 'Título', fieldType: 'text', position: 0 }),
        dbField({
          key: 'status',
          label: 'Status',
          fieldType: 'select',
          position: 1,
          options: statusOptions,
        }),
      ],
      rows: [
        dbRow(1, { titulo: 'Zebra', status: 'opt-a' }, 0),
        dbRow(2, { titulo: 'Alfa', status: 'opt-b' }, 1),
        dbRow(3, { titulo: 'Beta' }, 2),
      ],
    });
  }

  it('quadro agrupa pelas opções do campo de seleção e pela coluna sem valor', async () => {
    const { api } = boardDatabase();
    renderEditor(databaseDoc({ view: 'board', groupField: 'status' }), api);

    const board = await screen.findByRole('group', { name: 'Quadro por campo de seleção' });
    expect(within(board).getByRole('region', { name: 'A fazer' })).toBeInTheDocument();
    expect(within(board).getByRole('region', { name: 'Feito' })).toBeInTheDocument();
    expect(within(board).getByRole('region', { name: 'Sem valor' })).toBeInTheDocument();

    const todo = within(board).getByRole('region', { name: 'A fazer' });
    expect(within(todo).getByRole('textbox', { name: 'Título, linha 1' })).toHaveValue('Zebra');
    const done = within(board).getByRole('region', { name: 'Feito' });
    expect(within(done).getByRole('textbox', { name: 'Título, linha 1' })).toHaveValue('Alfa');
  });

  it('adicionar linha pelo quadro já preenche o campo de agrupamento', async () => {
    const user = userEvent.setup();
    const { api, store } = boardDatabase();
    renderEditor(databaseDoc({ view: 'board', groupField: 'status' }), api);
    const board = await screen.findByRole('group', { name: 'Quadro por campo de seleção' });
    const todo = within(board).getByRole('region', { name: 'A fazer' });

    await user.click(within(todo).getByRole('button', { name: 'Adicionar linha em A fazer' }));

    await waitFor(() => {
      expect(store.rows).toHaveLength(4);
    });
    expect(store.rows.at(-1)?.values['status']).toBe('opt-a');
  });

  it('ordenação pelo campo escolhido muda a ordem na tabela', async () => {
    const user = userEvent.setup();
    const { api } = boardDatabase();
    const { onSave } = renderEditor(databaseDoc({}), api);
    await screen.findByRole('grid');

    await user.selectOptions(screen.getByRole('combobox', { name: 'Ordenar por' }), 'titulo');
    await waitFor(() => {
      expect(lastBlockAttrs(onSave)).toMatchObject({ sortField: 'titulo' });
    });

    const cells = screen.getAllByRole('textbox', { name: /Título, linha/u });
    expect(cells).toHaveLength(3);
    expect(cells[0]).toHaveValue('Alfa');
    expect(cells[1]).toHaveValue('Beta');
    expect(cells[2]).toHaveValue('Zebra');

    await user.click(screen.getByRole('button', { name: 'Direção da ordenação: Crescente' }));
    await waitFor(() => {
      expect(lastBlockAttrs(onSave)).toMatchObject({ sortDir: 'desc' });
    });

    const descending = screen.getAllByRole('textbox', { name: /Título, linha/u });
    expect(descending[0]).toHaveValue('Zebra');
    expect(descending[1]).toHaveValue('Beta');
    expect(descending[2]).toHaveValue('Alfa');
  });
});

describe('databaseBlock: tabela larga e campo Arquivo (QA-1-14/15)', () => {
  function fileMeta(id: string, name: string): FileMeta {
    return {
      id,
      mime: 'application/pdf',
      size: 12,
      sha256: 'a'.repeat(64),
      originalName: name,
      safeName: name,
      disposition: 'attachment',
      width: null,
      height: null,
      createdAt: NOW,
      updatedAt: NOW,
    };
  }

  function fileDatabase() {
    return fakeDatabase({
      fields: [
        dbField({ key: 'titulo', label: 'Título', fieldType: 'text', position: 0 }),
        dbField({ key: 'numero', label: 'Número', fieldType: 'number', position: 1 }),
        dbField({ key: 'arquivo', label: 'Arquivo', fieldType: 'file', position: 2 }),
      ],
      rows: [dbRow(1, { titulo: 'Primeira linha', numero: 42 })],
    });
  }

  it('a tabela marca o tipo de cada coluna e guarda o valor inteiro no title', async () => {
    const { api } = fileDatabase();
    renderEditor(databaseDoc({}), api);
    const grid = await screen.findByRole('grid');

    const titulo = within(grid).getByRole('columnheader', { name: 'Título' });
    expect(titulo).toHaveAttribute('data-field-type', 'text');
    const colunas = [...grid.querySelectorAll('col')].map((col) => col.className);
    expect(colunas).toEqual([
      'note-database__col note-database__col--text',
      'note-database__col note-database__col--number',
      'note-database__col note-database__col--file',
      'note-database__col note-database__col--actions',
    ]);

    const celula = within(grid).getByRole('textbox', { name: 'Título, linha 1' });
    expect(celula).toHaveAttribute('title', 'Primeira linha');
    expect(within(grid).getByRole('spinbutton', { name: 'Número, linha 1' })).toHaveAttribute(
      'title',
      '42',
    );
  });

  it('campo Arquivo escolhe um arquivo, sobe e grava o id mostrando o nome (QA-1-15)', async () => {
    const meta = fileMeta('00000000-0000-4000-8000-0000000000bb', 'doc.pdf');
    const uploadFile = vi.fn((): Promise<FileMeta> => Promise.resolve(meta));
    const { api, store } = fileDatabase();
    renderEditor(databaseDoc({}), { ...api, uploadFile });
    const group = await screen.findByRole('group', { name: 'Banco de dados' });

    const botao = await within(group).findByRole('button', {
      name: 'Escolher arquivo para Arquivo, linha 1',
    });
    const input = group.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input).not.toBeNull();
    expect(input?.getAttribute('aria-hidden')).toBe('true');

    const arquivo = new File(['conteudo'], 'doc.pdf', { type: 'application/pdf' });
    fireEvent.change(input as HTMLInputElement, { target: { files: [arquivo] } });

    await waitFor(() => {
      expect(store.rows[0]?.values['arquivo']).toBe(meta.id);
    });
    expect(uploadFile).toHaveBeenCalledWith(arquivo);
    expect(await within(group).findByText('doc.pdf')).toBeInTheDocument();
    expect(botao).toHaveTextContent('Trocar arquivo');
    expect(store.rows[0]?.values['titulo']).toBe('Primeira linha');
  });

  it('sem uploadFile o campo Arquivo continua aceitando o id em texto', async () => {
    const { api } = fileDatabase();
    renderEditor(databaseDoc({}), api);
    const group = await screen.findByRole('group', { name: 'Banco de dados' });

    const campo = within(group).getByRole('textbox', { name: 'Arquivo, linha 1' });
    expect(campo).toHaveAttribute('type', 'text');
    expect(
      within(group).queryByRole('button', { name: 'Escolher arquivo para Arquivo, linha 1' }),
    ).toBeNull();
  });
});
