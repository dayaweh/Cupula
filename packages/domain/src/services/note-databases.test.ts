import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { files, newId, noteDbFields, noteDbRows, pageContents, pages, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import type {
  DatabaseBlockNode,
  EditorDoc,
  NoteDbFieldInput,
  NoteDbFieldType,
} from '@cupula/contracts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { toJsonObject } from '../registry.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createNoteDatabasesService, softDeleteMissingBlocks } from './note-databases.ts';
import type { NoteDatabasesService } from './note-databases.ts';
import type { Services } from './index.ts';

/**
 * Testes de `NoteDatabasesService` (contrato da fase 1, tarefas B4 e 9.2): bloco
 * `databaseBlock`, campos, linhas, limites, exclusão lógica e isolamento por usuário.
 */

let env: OpenVault;
let handle: DatabaseHandle;
let ctx: Ctx;
let services: Services;
let databases: NoteDatabasesService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  services = env.vault.services;
  // Conexão própria para o serviço e para conferir as linhas gravadas por fora.
  handle = await rawHandle(env.dataDir);
  databases = createNoteDatabasesService({
    db: handle.db,
    transaction: <T>(run: () => T): T => handle.sqlite.transaction(run)(),
  });
});

afterEach(() => {
  handle.close();
  cleanup();
});

/* ------------------------------------------------------------------------------------------------
 * Apoio
 * ---------------------------------------------------------------------------------------------- */

function databaseNode(blockId: string, title = 'Base'): DatabaseBlockNode {
  return {
    type: 'databaseBlock',
    attrs: { blockId, view: 'table', title },
  };
}

function docWithBlocks(blockIds: readonly string[]): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      { type: 'paragraph', attrs: { blockId: newId() } },
      ...blockIds.map((blockId) => databaseNode(blockId)),
    ],
  };
}

function createPage(blockIds: readonly string[] = [newId()]) {
  return services.pages.create(ctx, {
    title: 'Base de teste',
    doc: docWithBlocks(blockIds),
  });
}

function createPageWithBlock(): { pageId: string; blockId: string } {
  const blockId = newId();
  const page = createPage([blockId]);
  return { pageId: page.id, blockId };
}

function fieldInput(
  key: string,
  fieldType: NoteDbFieldType,
  options?: NoteDbFieldInput['options'],
): NoteDbFieldInput {
  const base = { key, label: key, fieldType };
  return options === undefined ? base : { ...base, options };
}

function seedFile(ownerId: string, mime = 'application/pdf'): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(files)
    .values({
      id,
      userId: ownerId,
      createdAt: now,
      updatedAt: now,
      storageKey: id,
      sha256: 'a'.repeat(64),
      mime,
      size: 1,
      originalName: 'arquivo.pdf',
    })
    .run();
  return id;
}

function seedUser(displayName: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return id;
}

function fieldRowCount(pageId: string, blockId: string) {
  return handle.db
    .select()
    .from(noteDbFields)
    .all()
    .filter((row) => row.pageId === pageId && row.blockId === blockId);
}

function rowRowCount(pageId: string, blockId: string) {
  return handle.db
    .select()
    .from(noteDbRows)
    .all()
    .filter((row) => row.pageId === pageId && row.blockId === blockId);
}

function activityCount(): number {
  return services.activity.list(ctx, { limit: 100 }).items.length;
}

function titlesOf(pageId: string, blockId: string): string[] {
  return databases
    .listRows(ctx, pageId, blockId, { limit: 100 })
    .items.map((row) => String(row.values['titulo']));
}

function positionsOf(pageId: string, blockId: string): number[] {
  return databases.listRows(ctx, pageId, blockId, { limit: 100 }).items.map((row) => row.position);
}

/* ------------------------------------------------------------------------------------------------
 * Bloco no documento
 * ---------------------------------------------------------------------------------------------- */

describe('bloco de banco de dados', () => {
  it('exige que o blockId exista no documento atual como databaseBlock', () => {
    const blockId = newId();
    const page = createPage([blockId]);
    expect(databases.listFields(ctx, page.id, blockId).items).toEqual([]);

    // Bloco que não está no documento é 404 (tabela 5.3).
    const otherBlock = newId();
    expect(() => databases.listFields(ctx, page.id, otherBlock)).toThrow(NotFoundError);
    expect(() => databases.createRow(ctx, page.id, otherBlock, { values: {} })).toThrow(
      NotFoundError,
    );
    expect(() => databases.replaceFields(ctx, page.id, otherBlock, { fields: [] })).toThrow(
      NotFoundError,
    );

    // Nó que existe, mas é um parágrafo, não um `databaseBlock`: erro de validação.
    const paragraph = page.doc.content[0];
    if (paragraph?.type !== 'paragraph') {
      throw new Error('o documento deveria começar com um parágrafo');
    }
    expect(() => databases.listFields(ctx, page.id, paragraph.attrs.blockId)).toThrow(
      ValidationError,
    );

    // Bloco de outra página também não existe no documento desta: 404.
    const another = createPage([newId()]);
    expect(() => databases.listFields(ctx, another.id, blockId)).toThrow(NotFoundError);

    // Página inexistente e id de bloco malformado.
    expect(() => databases.listFields(ctx, newId(), blockId)).toThrow(NotFoundError);
    expect(() => databases.listFields(ctx, page.id, 'bloco-1')).toThrow(ValidationError);
  });
});

/* ------------------------------------------------------------------------------------------------
 * Campos
 * ---------------------------------------------------------------------------------------------- */

describe('campos do bloco', () => {
  it('cria, renomeia, reordena e apaga campos, mantendo a ordem', () => {
    const { pageId, blockId } = createPageWithBlock();
    const created = databases.replaceFields(ctx, pageId, blockId, {
      fields: [
        fieldInput('titulo', 'text'),
        fieldInput('horas', 'number'),
        fieldInput('feito', 'checkbox'),
      ],
    });
    expect(created.items.map((field) => field.key)).toEqual(['titulo', 'horas', 'feito']);
    expect(created.items.map((field) => field.position)).toEqual([0, 1, 2]);
    expect(created.items.map((field) => field.options)).toEqual([null, null, null]);

    // Renomear não muda a chave nem a ordem.
    const renamed = databases.renameField(ctx, pageId, blockId, 'horas', 'Horas trabalhadas');
    expect(renamed.items.map((field) => [field.key, field.label])).toEqual([
      ['titulo', 'titulo'],
      ['horas', 'Horas trabalhadas'],
      ['feito', 'feito'],
    ]);

    // Reordenar lista todos os campos, na ordem desejada.
    const reordered = databases.reorderFields(ctx, pageId, blockId, ['feito', 'titulo', 'horas']);
    expect(reordered.items.map((field) => field.key)).toEqual(['feito', 'titulo', 'horas']);
    expect(reordered.items.map((field) => field.position)).toEqual([0, 1, 2]);
    expect(() => databases.reorderFields(ctx, pageId, blockId, ['titulo'])).toThrow(
      ValidationError,
    );

    // Apagar um campo não toca nos outros.
    const remaining = databases.deleteField(ctx, pageId, blockId, 'titulo');
    expect(remaining.items.map((field) => field.key)).toEqual(['feito', 'horas']);
    expect(remaining.items.map((field) => field.position)).toEqual([0, 1]);
    expect(() => databases.deleteField(ctx, pageId, blockId, 'titulo')).toThrow(NotFoundError);
    // A linha apagada continua no banco para o job de 30 dias (exclusão lógica).
    const deleted = fieldRowCount(pageId, blockId).find((row) => row.key === 'titulo');
    expect(deleted?.deletedAt).toBe(env.clock.now());
  });

  it('cria campo no fim, troca o tipo e recusa chave repetida', () => {
    const { pageId, blockId } = createPageWithBlock();
    databases.replaceFields(ctx, pageId, blockId, { fields: [fieldInput('titulo', 'text')] });

    const withNew = databases.createField(ctx, pageId, blockId, fieldInput('status', 'select'));
    expect(withNew.items.map((field) => field.key)).toEqual(['titulo', 'status']);

    const withOptions = databases.updateField(ctx, pageId, blockId, 'status', {
      options: [
        { id: 'todo', label: 'A fazer' },
        { id: 'done', label: 'Feito', color: '#00aa00' },
      ],
    });
    expect(withOptions.items.find((field) => field.key === 'status')?.options).toEqual([
      { id: 'todo', label: 'A fazer' },
      { id: 'done', label: 'Feito', color: '#00aa00' },
    ]);

    expect(() =>
      databases.replaceFields(ctx, pageId, blockId, {
        fields: [fieldInput('titulo', 'text'), fieldInput('titulo', 'text')],
      }),
    ).toThrow(ValidationError);
    expect(fieldRowCount(pageId, blockId).filter((row) => row.deletedAt === null)).toHaveLength(2);
  });

  it('grava options_json no formato do contrato, { options: [...] } (REV-1-21)', () => {
    const { pageId, blockId } = createPageWithBlock();
    databases.replaceFields(ctx, pageId, blockId, {
      fields: [
        fieldInput('status', 'select', [
          { id: 'todo', label: 'A fazer' },
          { id: 'done', label: 'Feito', color: '#00aa00' },
        ]),
      ],
    });

    const row = fieldRowCount(pageId, blockId).find((field) => field.key === 'status');
    expect(row?.optionsJson).toEqual({
      options: [
        { id: 'todo', label: 'A fazer', color: null },
        { id: 'done', label: 'Feito', color: '#00aa00' },
      ],
    });
    // Ida e volta pelo serviço devolve o vetor do contrato, sem o invólucro.
    expect(
      databases.listFields(ctx, pageId, blockId).items.find((field) => field.key === 'status')
        ?.options,
    ).toEqual([
      { id: 'todo', label: 'A fazer' },
      { id: 'done', label: 'Feito', color: '#00aa00' },
    ]);
  });

  it('valida as opções de seleção', () => {
    const { pageId, blockId } = createPageWithBlock();
    expect(() =>
      databases.replaceFields(ctx, pageId, blockId, {
        fields: [fieldInput('titulo', 'text', [{ id: 'a', label: 'A' }])],
      }),
    ).toThrow(ValidationError);
    expect(() =>
      databases.replaceFields(ctx, pageId, blockId, {
        fields: [
          fieldInput('status', 'select', [
            { id: 'a', label: 'A' },
            { id: 'a', label: 'B' },
          ]),
        ],
      }),
    ).toThrow(ValidationError);
    expect(() =>
      databases.replaceFields(ctx, pageId, blockId, {
        fields: [
          fieldInput('status', 'select', [
            { id: 'a', label: 'Alta' },
            { id: 'b', label: 'alta' },
          ]),
        ],
      }),
    ).toThrow(ValidationError);
    expect(
      databases.replaceFields(ctx, pageId, blockId, {
        fields: [fieldInput('status', 'select')],
      }).items[0]?.options,
    ).toBeNull();
  });

  it('limita o bloco a 30 campos', () => {
    const { pageId, blockId } = createPageWithBlock();
    const thirty = Array.from({ length: 30 }, (_unused, index) =>
      fieldInput(`campo_${index}`, 'text'),
    );
    expect(databases.replaceFields(ctx, pageId, blockId, { fields: thirty }).items).toHaveLength(
      30,
    );

    expect(() =>
      databases.replaceFields(ctx, pageId, blockId, {
        fields: [...thirty, fieldInput('campo_30', 'text')],
      }),
    ).toThrow(ConflictError);
    // A tentativa recusada não mexe no bloco.
    expect(databases.listFields(ctx, pageId, blockId).items).toHaveLength(30);
  });
});

/* ------------------------------------------------------------------------------------------------
 * Linhas
 * ---------------------------------------------------------------------------------------------- */

describe('linhas do bloco', () => {
  it('cria com os sete tipos, lista e edita em partes', () => {
    const { pageId, blockId } = createPageWithBlock();
    const fileId = seedFile(ctx.userId);
    databases.replaceFields(ctx, pageId, blockId, {
      fields: [
        fieldInput('titulo', 'text'),
        fieldInput('horas', 'number'),
        fieldInput('prazo', 'date'),
        fieldInput('feito', 'checkbox'),
        fieldInput('status', 'select', [
          { id: 'todo', label: 'A fazer' },
          { id: 'done', label: 'Feito' },
        ]),
        fieldInput('link', 'url'),
        fieldInput('anexo', 'file'),
      ],
    });

    const created = databases.createRow(ctx, pageId, blockId, {
      values: {
        titulo: 'Tarefa',
        horas: 2,
        prazo: '2026-11-14',
        feito: false,
        status: 'todo',
        link: 'https://exemplo.com/nota',
        anexo: fileId,
      },
    });
    expect(created).toMatchObject({ pageId, blockId, position: 0 });
    expect(created.values).toEqual({
      titulo: 'Tarefa',
      horas: 2,
      prazo: '2026-11-14',
      feito: false,
      status: 'todo',
      link: 'https://exemplo.com/nota',
      anexo: fileId,
    });

    const listed = databases.listRows(ctx, pageId, blockId, { limit: 50 });
    expect(listed.items.map((row) => row.id)).toEqual([created.id]);
    expect(listed.nextCursor).toBeNull();

    env.clock.advance(1_000);
    const edited = databases.updateRow(ctx, pageId, blockId, created.id, {
      values: { horas: 3.5, feito: true },
    });
    expect(edited.values).toMatchObject({ titulo: 'Tarefa', horas: 3.5, feito: true });
    expect(edited.updatedAt).toBe(created.updatedAt + 1_000);

    const cleared = databases.updateRow(ctx, pageId, blockId, created.id, {
      values: { titulo: null },
    });
    expect(cleared.values['titulo']).toBeNull();
    expect(cleared.values['horas']).toBe(3.5);
  });

  it('pagina por cursor de position sem repetir nem perder linha', () => {
    const { pageId, blockId } = createPageWithBlock();
    databases.replaceFields(ctx, pageId, blockId, { fields: [fieldInput('titulo', 'text')] });
    const created = Array.from({ length: 5 }, (_unused, index) =>
      databases.createRow(ctx, pageId, blockId, { values: { titulo: `Linha ${index}` } }),
    );

    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page += 1) {
      const result = databases.listRows(
        ctx,
        pageId,
        blockId,
        cursor === undefined ? { limit: 2 } : { limit: 2, cursor },
      );
      seen.push(...result.items.map((row) => row.id));
      if (result.nextCursor === null) {
        break;
      }
      cursor = result.nextCursor;
    }
    expect(seen).toEqual(created.map((row) => row.id));
  });

  it('reordena ao criar e editar e apaga com exclusão lógica', () => {
    const { pageId, blockId } = createPageWithBlock();
    databases.replaceFields(ctx, pageId, blockId, { fields: [fieldInput('titulo', 'text')] });
    const a = databases.createRow(ctx, pageId, blockId, { values: { titulo: 'A' } });
    const b = databases.createRow(ctx, pageId, blockId, { values: { titulo: 'B' } });
    const c = databases.createRow(ctx, pageId, blockId, { values: { titulo: 'C' } });

    const d = databases.createRow(ctx, pageId, blockId, {
      values: { titulo: 'D' },
      position: 1,
    });
    expect(titlesOf(pageId, blockId)).toEqual(['A', 'D', 'B', 'C']);
    expect(positionsOf(pageId, blockId)).toEqual([0, 1, 2, 3]);

    databases.updateRow(ctx, pageId, blockId, c.id, { position: 0 });
    expect(titlesOf(pageId, blockId)).toEqual(['C', 'A', 'D', 'B']);
    expect(positionsOf(pageId, blockId)).toEqual([0, 1, 2, 3]);

    databases.deleteRow(ctx, pageId, blockId, d.id);
    expect(titlesOf(pageId, blockId)).toEqual(['C', 'A', 'B']);
    expect(positionsOf(pageId, blockId)).toEqual([0, 1, 2]);
    const deleted = rowRowCount(pageId, blockId).find((row) => row.id === d.id);
    expect(deleted?.deletedAt).toBe(env.clock.now());
    expect(() => {
      databases.deleteRow(ctx, pageId, blockId, d.id);
    }).toThrow(NotFoundError);

    // A lista continua paginando só as vivas.
    expect(
      databases.listRows(ctx, pageId, blockId, { limit: 50 }).items.map((row) => row.id),
    ).toEqual([c.id, a.id, b.id]);
  });

  it('recusa valores incompatíveis com o tipo do campo', () => {
    const { pageId, blockId } = createPageWithBlock();
    const fileId = seedFile(ctx.userId);
    const foreignUser = seedUser('Outra pessoa');
    const foreignFile = seedFile(foreignUser);
    databases.replaceFields(ctx, pageId, blockId, {
      fields: [
        fieldInput('titulo', 'text'),
        fieldInput('horas', 'number'),
        fieldInput('prazo', 'date'),
        fieldInput('feito', 'checkbox'),
        fieldInput('status', 'select', [{ id: 'todo', label: 'A fazer' }]),
        fieldInput('link', 'url'),
        fieldInput('anexo', 'file'),
      ],
    });

    const invalid = [
      { desconhecido: 'x' },
      { titulo: 1 },
      { horas: 'duas' },
      { horas: Number.POSITIVE_INFINITY },
      { prazo: '14/11/2026' },
      { prazo: '2026-02-30' },
      { feito: 'sim' },
      { status: 'inexistente' },
      { link: 'javascript:alert(1)' },
      { link: '/anotacoes/abc' },
      { anexo: 'nao-e-uuid' },
    ];
    for (const values of invalid) {
      expect(() => databases.createRow(ctx, pageId, blockId, { values })).toThrow(ValidationError);
    }

    expect(() => databases.createRow(ctx, pageId, blockId, { values: { anexo: newId() } })).toThrow(
      NotFoundError,
    );
    expect(() =>
      databases.createRow(ctx, pageId, blockId, { values: { anexo: foreignFile } }),
    ).toThrow(NotFoundError);

    // Nulo limpa e é aceito em qualquer campo; os valores válidos continuam valendo.
    const valid = databases.createRow(ctx, pageId, blockId, {
      values: {
        titulo: null,
        horas: 0,
        prazo: '2026-11-14',
        feito: true,
        status: 'todo',
        link: 'mailto:alguem@exemplo.com',
        anexo: fileId,
      },
    });
    expect(valid.values['titulo']).toBeNull();
    expect(valid.values['horas']).toBe(0);

    // A mesma checagem vale na edição.
    expect(() =>
      databases.updateRow(ctx, pageId, blockId, valid.id, { values: { horas: 'x' } }),
    ).toThrow(ValidationError);
  });

  it('limita o bloco a 2 000 linhas', () => {
    const { pageId, blockId } = createPageWithBlock();
    const now = env.clock.now();
    const rows = Array.from({ length: 2_000 }, (_unused, index) => ({
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      pageId,
      blockId,
      valuesJson: {},
      position: index,
    }));
    handle.db.insert(noteDbRows).values(rows).run();

    expect(() => databases.createRow(ctx, pageId, blockId, { values: {} })).toThrow(ConflictError);
    expect(rowRowCount(pageId, blockId).filter((row) => row.deletedAt === null)).toHaveLength(
      2_000,
    );
  });
});

/* ------------------------------------------------------------------------------------------------
 * Exclusão lógica quando o bloco some do documento (B2)
 * ---------------------------------------------------------------------------------------------- */

describe('blocos que somem do documento', () => {
  it('marca campos e linhas dos blocos ausentes e preserva os presentes', () => {
    const keptBlock = newId();
    const goneBlock = newId();
    const page = createPage([keptBlock, goneBlock]);
    for (const blockId of [keptBlock, goneBlock]) {
      databases.replaceFields(ctx, page.id, blockId, {
        fields: [fieldInput('titulo', 'text')],
      });
      databases.createRow(ctx, page.id, blockId, { values: { titulo: 'Linha' } });
    }

    const first = softDeleteMissingBlocks(ctx, page.id, [keptBlock], handle.db);
    expect(first).toEqual({ fields: 1, rows: 1 });

    // O bloco que ficou no documento continua com seus dados.
    expect(databases.listFields(ctx, page.id, keptBlock).items).toHaveLength(1);
    expect(databases.listRows(ctx, page.id, keptBlock, { limit: 10 }).items).toHaveLength(1);

    // O bloco que sumiu perde campos e linhas (exclusão lógica, recuperável por 30 dias).
    expect(databases.listFields(ctx, page.id, goneBlock).items).toEqual([]);
    expect(databases.listRows(ctx, page.id, goneBlock, { limit: 10 }).items).toEqual([]);
    expect(fieldRowCount(page.id, goneBlock).every((row) => row.deletedAt !== null)).toBe(true);
    expect(rowRowCount(page.id, goneBlock).every((row) => row.deletedAt !== null)).toBe(true);

    // Idempotente.
    expect(softDeleteMissingBlocks(ctx, page.id, [keptBlock], handle.db)).toEqual({
      fields: 0,
      rows: 0,
    });

    // Documento sem nenhum bloco: a página inteira é limpa.
    expect(softDeleteMissingBlocks(ctx, page.id, [], handle.db)).toEqual({
      fields: 1,
      rows: 1,
    });
    expect(databases.listRows(ctx, page.id, keptBlock, { limit: 10 }).items).toEqual([]);
  });

  it('o método do serviço chama a mesma função', () => {
    const { pageId, blockId } = createPageWithBlock();
    databases.createRow(ctx, pageId, blockId, { values: {} });
    expect(databases.softDeleteMissingBlocks(ctx, pageId, [])).toEqual({ fields: 0, rows: 1 });
  });
});

/* ------------------------------------------------------------------------------------------------
 * activity_log e isolamento
 * ---------------------------------------------------------------------------------------------- */

describe('atividade e isolamento', () => {
  it('nenhuma operação de banco de dados passa pelo activity_log', () => {
    const { pageId, blockId } = createPageWithBlock();
    const before = activityCount();

    databases.replaceFields(ctx, pageId, blockId, { fields: [fieldInput('titulo', 'text')] });
    const row = databases.createRow(ctx, pageId, blockId, { values: { titulo: 'A' } });
    databases.updateRow(ctx, pageId, blockId, row.id, { values: { titulo: 'B' }, position: 0 });
    databases.renameField(ctx, pageId, blockId, 'titulo', 'Título');
    databases.reorderFields(ctx, pageId, blockId, ['titulo']);
    databases.deleteField(ctx, pageId, blockId, 'titulo');
    databases.deleteRow(ctx, pageId, blockId, row.id);
    databases.softDeleteMissingBlocks(ctx, pageId, []);

    expect(activityCount()).toBe(before);
  });

  it('isola campos e linhas por usuário, inclusive arquivos', () => {
    const otherUser = seedUser('Outra pessoa');
    const otherBlock = newId();
    const otherPage = newId();
    const now = env.clock.now();
    handle.db
      .insert(pages)
      .values({
        id: otherPage,
        userId: otherUser,
        createdAt: now,
        updatedAt: now,
        title: 'Alheia',
        titleKey: 'alheia',
        contentUpdatedAt: now,
      })
      .run();
    handle.db
      .insert(pageContents)
      .values({
        userId: otherUser,
        createdAt: now,
        updatedAt: now,
        pageId: otherPage,
        contentJson: toJsonObject(docWithBlocks([otherBlock])),
        contentText: '',
        contentBytes: 1,
        contentHash: 'a'.repeat(64),
      })
      .run();
    handle.db
      .insert(noteDbFields)
      .values({
        userId: otherUser,
        createdAt: now,
        updatedAt: now,
        pageId: otherPage,
        blockId: otherBlock,
        key: 'titulo',
        label: 'Título',
        fieldType: 'text',
        position: 0,
      })
      .run();
    handle.db
      .insert(noteDbRows)
      .values({
        userId: otherUser,
        createdAt: now,
        updatedAt: now,
        pageId: otherPage,
        blockId: otherBlock,
        valuesJson: { titulo: 'Deles' },
        position: 0,
      })
      .run();
    const foreignFile = seedFile(otherUser);

    // O usuário do contexto não enxerga nem toca na página alheia.
    expect(() => databases.listFields(ctx, otherPage, otherBlock)).toThrow(NotFoundError);
    expect(() => databases.createRow(ctx, otherPage, otherBlock, { values: {} })).toThrow(
      NotFoundError,
    );
    expect(() => {
      databases.deleteRow(ctx, otherPage, otherBlock, newId());
    }).toThrow(NotFoundError);

    // O dono enxerga os próprios dados, pelo mesmo serviço e outro contexto.
    const otherCtx: Ctx = {
      userId: otherUser,
      actor: { type: 'user', id: otherUser },
      requestId: 'req-outro',
      now: env.clock.now,
    };
    expect(
      databases.listFields(otherCtx, otherPage, otherBlock).items.map((field) => field.key),
    ).toEqual(['titulo']);
    expect(databases.listRows(otherCtx, otherPage, otherBlock, { limit: 10 }).items).toHaveLength(
      1,
    );

    // Uma célula de arquivo só aceita arquivo do próprio usuário.
    const mine = createPageWithBlock();
    databases.replaceFields(ctx, mine.pageId, mine.blockId, {
      fields: [fieldInput('anexo', 'file')],
    });
    expect(() =>
      databases.createRow(ctx, mine.pageId, mine.blockId, { values: { anexo: foreignFile } }),
    ).toThrow(NotFoundError);

    // E os dados de um usuário não aparecem para o outro.
    expect(() => databases.listRows(otherCtx, mine.pageId, mine.blockId, { limit: 10 })).toThrow(
      NotFoundError,
    );
  });
});
