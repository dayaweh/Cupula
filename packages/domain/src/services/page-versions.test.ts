import path from 'node:path';
import { and, eq, isNull } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EditorBlock, EditorDoc } from '@cupula/contracts';
import { newId, noteDbFields, noteDbRows, pageVersions, users } from '@cupula/db';
import type { DatabaseHandle, JsonObject } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, DomainError, IntegrityError, NotFoundError } from '../errors.ts';
import { cleanup, openVault, rawHandle, START } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import {
  createPageVersionsService,
  MAX_AUTO_VERSIONS,
  MAX_MANUAL_VERSIONS,
  MAX_TOTAL_VERSIONS,
} from './page-versions.ts';
import type { PageVersionsService } from './page-versions.ts';
import { createPagesService, storedPageContent } from './pages.ts';
import type { PagesService } from './pages.ts';

/**
 * Testes de `PageVersionsService` (contrato da fase 1, seções 2.6, 4.3, 5.2 e tarefa B3):
 * janela de 10 minutos com 200 caracteres de diferença, poda 50/100/150 sem apagar manual,
 * versão manual com rótulo, `pre_restore` antes de restaurar, `partial` acima de 64 KiB,
 * `baseRevision` velho como 409, paginação por cursor e isolamento por usuário.
 *
 * O relógio é injetado (`env.clock`): nenhum teste espera de verdade.
 */

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let pagesService: PagesService;
let versions: PageVersionsService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-versoes-teste')),
    filesKey: Buffer.alloc(32, 7),
    dbKey: Buffer.alloc(32, 8),
    logger: silentLogger,
    now: env.clock.now,
  });
  pagesService = createPagesService(core);
  versions = createPageVersionsService(core, {
    saveContent: (servicoCtx, id, input) => pagesService.saveContent(servicoCtx, id, input),
    pageDetail: (servicoCtx, id) => pagesService.get(servicoCtx, id),
  });
});

afterEach(() => {
  handle.close();
  cleanup();
});

/**
 * O par `pages` + `pageVersions` ligado como em `createServices` (sem estado global): o
 * `saveContent` desta instância chama `maybeSnapshot` desta instância.
 */
function createWiredPages(): PagesService {
  let service: PageVersionsService | null = null;
  const wired = createPagesService(core, {
    autoVersion: (servicoCtx, event) =>
      service?.maybeSnapshot(servicoCtx, event.pageId, { trigger: 'interval' })?.id ?? null,
  });
  service = createPageVersionsService(core, {
    saveContent: (servicoCtx, id, input) => wired.saveContent(servicoCtx, id, input),
    pageDetail: (servicoCtx, id) => wired.get(servicoCtx, id),
  });
  return wired;
}

/* ------------------------------------------------------------------------------------------------
 * Construtores de documento e utilidades de teste
 * ---------------------------------------------------------------------------------------------- */

function paragraph(text?: string): EditorBlock {
  return {
    type: 'paragraph',
    attrs: { blockId: newId() },
    ...(text === undefined ? {} : { content: [{ type: 'text', text }] }),
  };
}

function docWith(...blocks: readonly EditorBlock[]): EditorDoc {
  return { type: 'doc', attrs: { version: 1 }, content: blocks };
}

function docWithText(text: string): EditorDoc {
  return docWith(paragraph(text));
}

function docWithDatabase(blockId: string): EditorDoc {
  return docWith({ type: 'databaseBlock', attrs: { blockId, view: 'table' } });
}

function save(pageId: string, baseRevision: number, doc: EditorDoc) {
  return pagesService.saveContent(ctx, pageId, { baseRevision, doc });
}

function expectError(run: () => unknown): DomainError {
  try {
    run();
  } catch (error) {
    if (error instanceof DomainError) {
      return error;
    }
    throw error;
  }
  throw new Error('A operação deveria ter falhado.');
}

function listAll(pageId: string) {
  return versions.list(ctx, pageId, { limit: 500 }).items;
}

type VersionKind = 'auto' | 'manual' | 'pre_restore';

/** Semeia uma versão direto na tabela, para os testes de poda não pagarem 150 gravações. */
function seedVersion(
  pageId: string,
  kind: VersionKind,
  createdAt: number,
  options: {
    readonly textLength?: number;
    readonly label?: string;
    readonly dataJson?: JsonObject | null;
    readonly partial?: boolean;
  } = {},
): string {
  const id = newId();
  const stored = storedPageContent(docWithText('x'.repeat(options.textLength ?? 20)));
  handle.db
    .insert(pageVersions)
    .values({
      id,
      userId: ctx.userId,
      createdAt,
      updatedAt: createdAt,
      pageId,
      title: 'Versão semeada',
      contentJson: stored.json,
      dataJson: options.dataJson ?? null,
      kind,
      label: options.label ?? null,
      actorType: 'user',
      revision: 1,
      size: stored.bytes,
      partial: options.partial ?? false,
    })
    .run();
  return id;
}

/** Um campo de texto e as linhas indicadas em `note_db_rows`. */
function seedDatabase(pageId: string, blockId: string, values: readonly string[]): void {
  const now = env.clock.now();
  handle.db
    .insert(noteDbFields)
    .values({
      id: newId(),
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      pageId,
      blockId,
      key: 'texto',
      label: 'Texto',
      fieldType: 'text',
      position: 0,
    })
    .run();
  values.forEach((value, index) => {
    handle.db
      .insert(noteDbRows)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        pageId,
        blockId,
        valuesJson: { texto: value },
        position: index,
      })
      .run();
  });
}

function liveDbRows(pageId: string) {
  return handle.db
    .select()
    .from(noteDbRows)
    .where(and(eq(noteDbRows.pageId, pageId), isNull(noteDbRows.deletedAt)))
    .all();
}

/** Contexto de outro usuário, para os testes de isolamento. */
function otherCtx(): Ctx {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(users)
    .values({ id, displayName: 'Outra pessoa', createdAt: now, updatedAt: now })
    .run();
  return { userId: id, actor: { type: 'user', id }, requestId: 'req-outra', now: env.clock.now };
}

/* ------------------------------------------------------------------------------------------------
 * Versão automática (seção 2.6)
 * ---------------------------------------------------------------------------------------------- */

describe('versão automática', () => {
  it('cria no máximo uma a cada 10 minutos e exige 200 caracteres de diferença', () => {
    const pages = createWiredPages();
    const page = pages.create(ctx, { title: 'Automática' });

    env.clock.advance(1_000);
    expect(
      pages.saveContent(ctx, page.id, { baseRevision: 1, doc: docWithText('a'.repeat(500)) })
        .versionId,
    ).not.toBeNull();

    // Dentro da janela, mesmo com muita diferença: nada.
    env.clock.advance(60_000);
    expect(
      pages.saveContent(ctx, page.id, { baseRevision: 2, doc: docWithText('a'.repeat(900)) })
        .versionId,
    ).toBeNull();

    // Passada a janela, mas só 100 caracteres de diferença em relação à última versão: nada.
    env.clock.advance(10 * 60_000);
    expect(
      pages.saveContent(ctx, page.id, { baseRevision: 3, doc: docWithText('a'.repeat(600)) })
        .versionId,
    ).toBeNull();

    // Janela vencida e 400 caracteres de diferença: cria a segunda automática.
    env.clock.advance(10 * 60_000);
    expect(
      pages.saveContent(ctx, page.id, { baseRevision: 4, doc: docWithText('a'.repeat(900)) })
        .versionId,
    ).not.toBeNull();

    const autos = listAll(page.id).filter((version) => version.kind === 'auto');
    expect(autos).toHaveLength(2);
  });

  it('fim de sessão grava quando o documento mudou desde a última versão', () => {
    const page = pagesService.create(ctx, { title: 'Fim de sessão' });

    const first = versions.maybeSnapshot(ctx, page.id, { trigger: 'session_end' });
    expect(first?.kind).toBe('auto');
    // Nada mudou desde a primeira: o fim de sessão não duplica.
    env.clock.advance(1_000);
    expect(versions.maybeSnapshot(ctx, page.id, { trigger: 'session_end' })).toBeNull();

    save(page.id, 1, docWithText('mudou de verdade'));
    const second = versions.maybeSnapshot(ctx, page.id, { trigger: 'session_end' });
    expect(second?.kind).toBe('auto');
    expect(second?.id).not.toBe(first?.id);
    expect(listAll(page.id)).toHaveLength(2);
  });

  it('não cria automática para página na lixeira', () => {
    const pages = createWiredPages();
    const page = pages.create(ctx, { title: 'Na lixeira' });
    pages.trash(ctx, page.id);

    expect(
      expectError(() =>
        pages.saveContent(ctx, page.id, { baseRevision: 1, doc: docWithText('tarde demais') }),
      ),
    ).toBeInstanceOf(NotFoundError);
    expect(versions.maybeSnapshot(ctx, page.id, { trigger: 'interval' })).toBeNull();
  });
});

/* ------------------------------------------------------------------------------------------------
 * Poda (seção 2.6)
 * ---------------------------------------------------------------------------------------------- */

describe('poda', () => {
  it('mantém 50 automáticas e 100 manuais, com 150 no total, sem apagar manual', () => {
    const page = pagesService.create(ctx, { title: 'Poda' });
    const manuals: string[] = [];
    for (let index = 0; index < MAX_MANUAL_VERSIONS; index += 1) {
      manuals.push(seedVersion(page.id, 'manual', START + index, { label: `m${index}` }));
    }
    const autos: string[] = [];
    for (let index = 0; index < 60; index += 1) {
      autos.push(seedVersion(page.id, 'auto', START + 10_000 + index));
    }

    versions.prune(ctx, page.id);

    const items = listAll(page.id);
    expect(items.filter((version) => version.kind === 'manual')).toHaveLength(MAX_MANUAL_VERSIONS);
    expect(items.filter((version) => version.kind === 'auto')).toHaveLength(MAX_AUTO_VERSIONS);
    expect(items).toHaveLength(MAX_TOTAL_VERSIONS);
    const ids = new Set(items.map((version) => version.id));
    expect(manuals.every((id) => ids.has(id))).toBe(true);
    // Saíram as 10 automáticas mais antigas, não as mais novas.
    expect(ids.has(autos[9] ?? '')).toBe(false);
    expect(ids.has(autos[10] ?? '')).toBe(true);
  });

  it('a automática nova poda automática antiga, nunca a manual', () => {
    const page = pagesService.create(ctx, { title: 'Teto cheio' });
    const manuals: string[] = [];
    for (let index = 0; index < MAX_MANUAL_VERSIONS; index += 1) {
      manuals.push(seedVersion(page.id, 'manual', START - 3_600_000 + index));
    }
    // A última versão é uma automática de uma hora atrás, com texto curto.
    for (let index = 0; index < MAX_AUTO_VERSIONS; index += 1) {
      seedVersion(page.id, 'auto', START - 1_800_000 + index, { textLength: 20 });
    }
    env.clock.advance(11 * 60_000);
    save(page.id, 1, docWithText('b'.repeat(500)));

    const created = versions.maybeSnapshot(ctx, page.id, { trigger: 'interval' });
    expect(created?.kind).toBe('auto');

    const items = listAll(page.id);
    expect(items.filter((version) => version.kind === 'manual')).toHaveLength(MAX_MANUAL_VERSIONS);
    expect(items.filter((version) => version.kind === 'auto')).toHaveLength(MAX_AUTO_VERSIONS);
    expect(items).toHaveLength(MAX_TOTAL_VERSIONS);
    const ids = new Set(items.map((version) => version.id));
    expect(manuals.every((id) => ids.has(id))).toBe(true);
  });

  it('recusa a 101ª versão manual', () => {
    const page = pagesService.create(ctx, { title: 'Sem espaço' });
    for (let index = 0; index < MAX_MANUAL_VERSIONS; index += 1) {
      seedVersion(page.id, 'manual', START + index);
    }
    const error = expectError(() => versions.create(ctx, page.id, { label: 'excedente' }));
    expect(error).toBeInstanceOf(ConflictError);
  });
});

/* ------------------------------------------------------------------------------------------------
 * Versão manual (seção 2.6)
 * ---------------------------------------------------------------------------------------------- */

describe('versão manual', () => {
  it('guarda o rótulo, o ator e a revisão de origem', () => {
    const page = pagesService.create(ctx, { title: 'Manual' });
    save(page.id, 1, docWithText('conteúdo da versão'));

    const created = versions.create(ctx, page.id, { label: '  Antes da reunião  ' });
    expect(created).toMatchObject({
      pageId: page.id,
      kind: 'manual',
      label: 'Antes da reunião',
      actorType: 'user',
      revision: 2,
      partial: false,
    });

    // Rótulo em branco vira nulo: a coluna só aceita rótulo de verdade.
    const semRotulo = versions.create(ctx, page.id, { label: '   ' });
    expect(semRotulo.label).toBeNull();
    expect(listAll(page.id)).toHaveLength(2);
  });
});

/* ------------------------------------------------------------------------------------------------
 * Restauração (seções 2.6, 4.3 e 5.2)
 * ---------------------------------------------------------------------------------------------- */

describe('restore', () => {
  it('grava pre_restore antes de aplicar e devolve o detalhe atualizado', () => {
    const page = pagesService.create(ctx, { title: 'Restaurável' });
    save(page.id, 1, docWithText('conteúdo da nota'));
    const manual = versions.create(ctx, page.id, { label: 'Original' });
    save(page.id, 2, docWithText('versão alterada'));
    expect(pagesService.get(ctx, page.id).revision).toBe(3);

    const restored = versions.restore(ctx, page.id, manual.id, { baseRevision: 3 });
    expect(restored.revision).toBe(4);
    expect(JSON.stringify(restored.doc)).toContain('conteúdo da nota');
    expect(restored.restoredData).toBe(false);
    expect(restored.partial).toBe(false);

    const preRestores = listAll(page.id).filter((version) => version.kind === 'pre_restore');
    expect(preRestores).toHaveLength(1);
    const preRestore = preRestores[0];
    if (preRestore === undefined) {
      throw new Error('faltou a versão de segurança');
    }
    const detail = versions.get(ctx, page.id, preRestore.id);
    expect(detail.revision).toBe(3);
    expect(JSON.stringify(detail.doc)).toContain('versão alterada');
  });

  it('falha ao aplicar os dados do bloco desfaz documento e pre_restore juntos (REV-1-19)', () => {
    const page = pagesService.create(ctx, { title: 'Restauração atômica' });
    const blockId = newId();
    save(page.id, 1, docWithDatabase(blockId));
    const before = pagesService.get(ctx, page.id);
    // `data_json` fora do formato: `parseVersionData` estoura no meio da restauração.
    const bad = seedVersion(page.id, 'manual', env.clock.now(), {
      dataJson: { blocks: { [blockId]: { fields: 'nao-e-vetor' } } },
    });

    const error = expectError(() =>
      versions.restore(ctx, page.id, bad, { baseRevision: before.revision }),
    );
    expect(error).toBeInstanceOf(IntegrityError);

    // A transação inteira voltou: documento, revisão e a `pre_restore` que seria órfã.
    const after = pagesService.get(ctx, page.id);
    expect(after.revision).toBe(before.revision);
    expect(after.doc).toEqual(before.doc);
    expect(listAll(page.id).filter((version) => version.kind === 'pre_restore')).toEqual([]);
  });

  it('baseRevision velho dá 409 e não grava pre_restore', () => {
    const page = pagesService.create(ctx, { title: 'Conflito' });
    const manual = versions.create(ctx, page.id, {});
    save(page.id, 1, docWithText('texto da outra aba'));

    const error = expectError(() => versions.restore(ctx, page.id, manual.id, { baseRevision: 1 }));
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.details).toMatchObject({ currentRevision: 2 });
    expect(listAll(page.id).filter((version) => version.kind === 'pre_restore')).toEqual([]);
    expect(JSON.stringify(pagesService.get(ctx, page.id).doc)).toContain('texto da outra aba');
  });

  it('recusa restaurar versão de página na lixeira', () => {
    const page = pagesService.create(ctx, { title: 'Lixeira' });
    const manual = versions.create(ctx, page.id, {});
    pagesService.trash(ctx, page.id);

    const error = expectError(() => versions.restore(ctx, page.id, manual.id, { baseRevision: 1 }));
    expect(error).toBeInstanceOf(ConflictError);
  });
});

/* ------------------------------------------------------------------------------------------------
 * data_json e partial (seção 2.6)
 * ---------------------------------------------------------------------------------------------- */

describe('dados do banco de dados na versão', () => {
  it('guarda campos e linhas quando cabem e restaura junto com o documento', () => {
    const page = pagesService.create(ctx, { title: 'Com banco' });
    const blockId = newId();
    const doc = docWithDatabase(blockId);
    save(page.id, 1, doc);
    seedDatabase(page.id, blockId, ['linha da versão']);

    const manual = versions.create(ctx, page.id, { label: 'Com dados' });
    expect(manual.partial).toBe(false);
    const detail = versions.get(ctx, page.id, manual.id);
    expect(detail.data).not.toBeNull();

    // A gravação que tira o bloco do documento aposenta os dados.
    save(page.id, 2, docWithText('sem banco'));
    expect(liveDbRows(page.id)).toHaveLength(0);

    const restored = versions.restore(ctx, page.id, manual.id, { baseRevision: 3 });
    expect(restored.restoredData).toBe(true);
    expect(restored.partial).toBe(false);
    expect(restored.doc).toEqual(doc);
    const rows = liveDbRows(page.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.valuesJson).toEqual({ texto: 'linha da versão' });
    expect(
      handle.db
        .select()
        .from(noteDbFields)
        .where(
          and(
            eq(noteDbFields.pageId, page.id),
            eq(noteDbFields.blockId, blockId),
            isNull(noteDbFields.deletedAt),
          ),
        )
        .all(),
    ).toHaveLength(1);
  });

  it('marca partial quando data_json passa de 64 KiB e não restaura os dados', () => {
    const page = pagesService.create(ctx, { title: 'Grande demais' });
    const blockId = newId();
    save(page.id, 1, docWithDatabase(blockId));
    seedDatabase(
      page.id,
      blockId,
      Array.from({ length: 5 }, () => 'x'.repeat(20_000)),
    );

    const manual = versions.create(ctx, page.id, { label: 'Grande' });
    expect(manual.partial).toBe(true);
    const detail = versions.get(ctx, page.id, manual.id);
    expect(detail.data).toBeNull();

    const restored = versions.restore(ctx, page.id, manual.id, { baseRevision: 2 });
    expect(restored.restoredData).toBe(false);
    expect(restored.partial).toBe(true);
  });
});

/* ------------------------------------------------------------------------------------------------
 * Listagem (seção 5.2) e isolamento
 * ---------------------------------------------------------------------------------------------- */

describe('list', () => {
  it('pagina por cursor e não devolve o documento nos resumos', () => {
    const page = pagesService.create(ctx, { title: 'Paginada' });
    for (let index = 0; index < 3; index += 1) {
      env.clock.advance(1_000);
      versions.create(ctx, page.id, { label: `v${index}` });
    }

    const first = versions.list(ctx, page.id, { limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.items[0]?.label).toBe('v2');
    expect(first.nextCursor).not.toBeNull();
    expect(Object.keys(first.items[0] ?? {})).not.toContain('doc');
    expect(Object.keys(first.items[0] ?? {})).not.toContain('data');

    const second = versions.list(ctx, page.id, {
      limit: 2,
      ...(first.nextCursor === null ? {} : { cursor: first.nextCursor }),
    });
    expect(second.items).toHaveLength(1);
    expect(second.items[0]?.label).toBe('v0');
    expect(second.nextCursor).toBeNull();
  });

  it('isola versões por usuário', () => {
    const page = pagesService.create(ctx, { title: 'Minha nota' });
    const manual = versions.create(ctx, page.id, {});
    const outro = otherCtx();

    expect(expectError(() => versions.list(outro, page.id, { limit: 50 }))).toBeInstanceOf(
      NotFoundError,
    );
    expect(expectError(() => versions.get(outro, page.id, manual.id))).toBeInstanceOf(
      NotFoundError,
    );
    expect(expectError(() => versions.create(outro, page.id, {}))).toBeInstanceOf(NotFoundError);
    expect(
      expectError(() => versions.restore(outro, page.id, manual.id, { baseRevision: 1 })),
    ).toBeInstanceOf(NotFoundError);

    // Versão de uma página não aparece na outra, mesmo sendo do mesmo usuário.
    const outraPagina = pagesService.create(ctx, { title: 'Outra nota' });
    expect(expectError(() => versions.get(ctx, outraPagina.id, manual.id))).toBeInstanceOf(
      NotFoundError,
    );
  });
});

/* ------------------------------------------------------------------------------------------------
 * Documento de vers�o corrompido: erro controlado, sem exce��o bruta (R5)
 * ---------------------------------------------------------------------------------------------- */

/** Troca o `content_json` cru de uma vers�o, simulando corrup��o no banco. */
function corruptVersionDoc(versionId: string, value: string): void {
  handle.sqlite
    .prepare('UPDATE page_versions SET content_json = ? WHERE id = ?')
    .run(value, versionId);
}

describe('vers�o com documento corrompido (R5)', () => {
  it('tolera a �ltima vers�o corrompida na regra dos 200 caracteres', () => {
    const pages = createWiredPages();
    const page = pages.create(ctx, { title: 'Autom�tica' });
    const first = pages.saveContent(ctx, page.id, {
      baseRevision: 1,
      doc: docWithText('a'.repeat(500)),
    });
    expect(first.versionId).not.toBeNull();
    if (first.versionId === null) {
      throw new Error('A primeira vers�o autom�tica n�o foi criada.');
    }
    corruptVersionDoc(first.versionId, '{"type":"nope","attrs":{"version":1},"content":[]}');

    env.clock.advance(10 * 60_000 + 1);
    const second = pages.saveContent(ctx, page.id, {
      baseRevision: first.revision,
      doc: docWithText('b'.repeat(900)),
    });
    expect(second.versionId).not.toBeNull();
  });

  it('get e restore recusam vers�o com topo de documento inv�lido', () => {
    const page = pagesService.create(ctx, { title: 'Nota' });
    const manual = versions.create(ctx, page.id, {});
    corruptVersionDoc(manual.id, '{"type":"nope","attrs":{"version":1},"content":[]}');

    expect(expectError(() => versions.get(ctx, page.id, manual.id))).toBeInstanceOf(IntegrityError);
    expect(
      expectError(() => versions.restore(ctx, page.id, manual.id, { baseRevision: 1 })),
    ).toBeInstanceOf(IntegrityError);
  });

  it('get recusa vers�o com JSON ileg�vel', () => {
    const page = pagesService.create(ctx, { title: 'Nota' });
    const manual = versions.create(ctx, page.id, {});
    corruptVersionDoc(manual.id, '{isto n�o � json');

    expect(expectError(() => versions.get(ctx, page.id, manual.id))).toBeInstanceOf(IntegrityError);
  });
});
