import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import {
  activityLog,
  attachments,
  files,
  links,
  newId,
  noteDbFields,
  noteDbRows,
  notifications,
  pageContents,
  pageVersions,
  pages,
  reminders,
  tagNameKey,
  taggings,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { NOTE_LIMITS } from '@cupula/contracts';
import type { EditorBlock, EditorDoc, EditorInlineNode } from '@cupula/contracts';
import type { Ctx } from '../ctx.ts';
import {
  ConflictError,
  DomainError,
  IntegrityError,
  NotFoundError,
  ValidationError,
} from '../errors.ts';
import { blobRelativePath } from '../paths.ts';
import { toJsonObject } from '../registry.ts';
import { cleanup, LIST, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { automaticVersionDue, CONTENT_ACTIVITY_SUMMARY } from './pages-content.ts';
import type { Services } from './index.ts';

/**
 * Testes da parte 2 de `PagesService` (contrato da fase 1, tarefa B2): conteúdo com revisão
 * otimista, vínculos `[[ ]]`, anexos, aposentadoria de blocos, atividade agrupada, purga,
 * lixeira cheia e exportação Markdown (S3, S4, S9, S10 e S12).
 */

let env: OpenVault;
let ctx: Ctx;
let services: Services;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  services = env.vault.services;
});

afterEach(() => {
  cleanup();
});

/* ------------------------------------------------------------------------------------------------
 * Construtores de documento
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

function wikilink(target: string, pageId?: string): EditorInlineNode {
  return {
    type: 'wikilink',
    attrs: pageId === undefined ? { target } : { target, pageId },
  };
}

function docWithWikilink(target: string, pageId?: string): EditorDoc {
  return docWith({
    type: 'paragraph',
    attrs: { blockId: newId() },
    content: [wikilink(target, pageId)],
  });
}

function docWithImage(fileId: string): EditorDoc {
  return docWith({ type: 'imageBlock', attrs: { blockId: newId(), fileId } });
}

function docWithDatabase(blockId: string): EditorDoc {
  return docWith({ type: 'databaseBlock', attrs: { blockId, view: 'table' } });
}

/** Blocos aninhados: o nível 9 falha na validação estrutural (seção 6.1). */
function nestedBlockquotes(levels: number): EditorBlock {
  let block: EditorBlock = paragraph('fundo');
  for (let level = 0; level < levels; level += 1) {
    block = { type: 'blockquote', attrs: { blockId: newId() }, content: [block] };
  }
  return block;
}

function save(pageId: string, baseRevision: number, doc: unknown) {
  return services.pages.saveContent(ctx, pageId, { baseRevision, doc });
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

/** Segunda conexão, para semear linhas que o serviço não cria (arquivo, versão, banco). */
async function raw<T>(run: (handle: DatabaseHandle) => T): Promise<T> {
  const handle = await rawHandle(env.dataDir);
  try {
    return run(handle);
  } finally {
    handle.close();
  }
}

/** Arquivo do usuário com blob no disco, no mesmo layout do `DiskFileStore`. */
async function seedFile(originalName: string, ownerId = ctx.userId): Promise<string> {
  const id = newId();
  await raw((handle) => {
    const now = env.clock.now();
    if (ownerId !== ctx.userId) {
      handle.db
        .insert(users)
        .values({ id: ownerId, displayName: 'Outra pessoa', createdAt: now, updatedAt: now })
        .run();
    }
    handle.db
      .insert(files)
      .values({
        id,
        userId: ownerId,
        createdAt: now,
        updatedAt: now,
        storageKey: id,
        sha256: 'a'.repeat(64),
        mime: 'image/png',
        size: 1,
        originalName,
      })
      .run();
  });
  const target = path.join(env.dataDir, blobRelativePath(id));
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, 'blob de teste');
  return id;
}

function revisionOf(pageId: string): number {
  return services.pages.get(ctx, pageId).revision;
}

/** `updated_at` do documento da página no mapa do índice de busca. */
async function searchUpdatedAt(pageId: string): Promise<unknown> {
  return raw((handle) => {
    const value: unknown = handle.sqlite
      .prepare(
        'SELECT updated_at FROM search_docs WHERE user_id = ? AND entity_type = ? AND entity_id = ?',
      )
      .pluck()
      .get(ctx.userId, 'page', pageId);
    return value;
  });
}

/* ------------------------------------------------------------------------------------------------
 * S3 e S4 — validação do documento
 * ---------------------------------------------------------------------------------------------- */

describe('saveContent: documento inválido (S3)', () => {
  it('recusa nó fora da lista, style no nó e href data:', () => {
    const page = services.pages.create(ctx, { title: 'Inválida' });
    const unknownNode = {
      type: 'doc',
      attrs: { version: 1 },
      content: [{ type: 'script', attrs: { blockId: newId() } }],
    };
    const withStyle = {
      type: 'doc',
      attrs: { version: 1 },
      content: [{ type: 'paragraph', attrs: { blockId: newId(), style: 'color:red' } }],
    };
    const dataHref = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: newId() },
          content: [
            {
              type: 'text',
              text: 'clique',
              marks: [
                { type: 'link', attrs: { href: 'data:text/html,<script>alert(1)</script>' } },
              ],
            },
          ],
        },
      ],
    };

    for (const doc of [unknownNode, withStyle, dataHref]) {
      expect(expectError(() => save(page.id, 1, doc))).toBeInstanceOf(ValidationError);
      expect(revisionOf(page.id)).toBe(1);
    }
  });

  it('recusa fileId inexistente, excluído e de outro usuário', async () => {
    const page = services.pages.create(ctx, { title: 'Com anexo' });
    const foreign = await seedFile('alheia.png', newId());
    const deleted = await seedFile('apagada.png');
    services.files.delete(ctx, deleted);

    expect(expectError(() => save(page.id, 1, docWithImage(newId())))).toBeInstanceOf(
      NotFoundError,
    );
    expect(expectError(() => save(page.id, 1, docWithImage(foreign)))).toBeInstanceOf(
      NotFoundError,
    );
    expect(expectError(() => save(page.id, 1, docWithImage(deleted)))).toBeInstanceOf(
      NotFoundError,
    );
    expect(revisionOf(page.id)).toBe(1);
  });
});

describe('saveContent: limites do documento (S4)', () => {
  it('recusa mais de 512 KiB, mais de 5 000 nós e profundidade 9', () => {
    const page = services.pages.create(ctx, { title: 'Grande' });

    const huge = docWith(...Array.from({ length: 4_000 }, () => paragraph('x'.repeat(75))));
    expect(expectError(() => save(page.id, 1, huge)).code).toBe('payload_too_large');

    const tooManyNodes = docWith(
      ...Array.from({ length: NOTE_LIMITS.nodes + 1 }, () => paragraph()),
    );
    expect(expectError(() => save(page.id, 1, tooManyNodes))).toBeInstanceOf(ValidationError);

    const tooDeep = docWith(nestedBlockquotes(9));
    expect(expectError(() => save(page.id, 1, tooDeep))).toBeInstanceOf(ValidationError);

    expect(revisionOf(page.id)).toBe(1);
  });

  it('continua validando o vocabulário por inteiro dentro de uma tabela', () => {
    const page = services.pages.create(ctx, { title: 'Tabela' });
    const tableWithStyle = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'table',
          attrs: { blockId: newId() },
          content: [
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableCell',
                  content: [{ type: 'paragraph', attrs: { blockId: newId(), style: 'color:red' } }],
                },
              ],
            },
          ],
        },
      ],
    };

    expect(expectError(() => save(page.id, 1, tableWithStyle))).toBeInstanceOf(ValidationError);

    // O mesmo documento sem o atributo proibido passa (união discriminada aceita célula e
    // cabeçalho como antes).
    const validTable = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'table',
          attrs: { blockId: newId() },
          content: [
            {
              type: 'tableRow',
              content: [
                { type: 'tableHeader', content: [paragraph('Etapa')] },
                { type: 'tableCell', content: [paragraph('Captura')] },
              ],
            },
          ],
        },
      ],
    };
    expect(save(page.id, 1, validTable).revision).toBe(2);
  });
});

/* ------------------------------------------------------------------------------------------------
 * Registro gravado corrompido: erro controlado, sem exceção bruta (R5)
 * ---------------------------------------------------------------------------------------------- */

/** Escreve o `content_json` cru da página, simulando um registro corrompido no banco. */
async function corruptContentJson(pageId: string, value: string): Promise<void> {
  await raw((handle) => {
    handle.sqlite
      .prepare('UPDATE page_contents SET content_json = ? WHERE page_id = ?')
      .run(value, pageId);
  });
}

function storedRevision(pageId: string): Promise<unknown> {
  return raw((handle) =>
    handle.sqlite
      .prepare('SELECT revision FROM page_contents WHERE page_id = ?')
      .pluck()
      .get(pageId),
  );
}

describe('documento gravado corrompido (R5)', () => {
  it('saveContent vira IntegrityError com topo de documento inválido', async () => {
    const page = services.pages.create(ctx, { title: 'Corrompida' });
    await corruptContentJson(page.id, '{"type":"nope","attrs":{"version":1},"content":[]}');

    expect(expectError(() => save(page.id, 1, docWithText('novo')))).toBeInstanceOf(IntegrityError);
    expect(await storedRevision(page.id)).toBe(1);
  });

  it('saveContent vira IntegrityError com JSON ilegível', async () => {
    const page = services.pages.create(ctx, { title: 'Ilegível' });
    await corruptContentJson(page.id, '{isto não é json');

    expect(expectError(() => save(page.id, 1, docWithText('novo')))).toBeInstanceOf(IntegrityError);
    expect(await storedRevision(page.id)).toBe(1);
  });

  it('exportMarkdown vira IntegrityError com conteúdo corrompido', async () => {
    const page = services.pages.create(ctx, { title: 'Exportar' });
    await corruptContentJson(page.id, '[]');

    expect(expectError(() => services.pages.exportMarkdown(ctx, page.id))).toBeInstanceOf(
      IntegrityError,
    );
  });
});

/* ------------------------------------------------------------------------------------------------
 * S10 — revisão otimista e hash
 * ---------------------------------------------------------------------------------------------- */

describe('saveContent: revisão e hash', () => {
  it('grava, sobe a revisão e atualiza content_updated_at sem tocar em updated_at', () => {
    const page = services.pages.create(ctx, { title: 'Nota' });
    env.clock.advance(5_000);

    const result = save(page.id, 1, docWithText('primeira versão'));
    expect(result.revision).toBe(2);
    expect(result.updatedAt).toBe(env.clock.now());
    // B3 ligada em `createServices`: a primeira gravação efetiva já cria a automática.
    expect(result.versionId).not.toBeNull();

    const detail = services.pages.get(ctx, page.id);
    expect(detail.revision).toBe(2);
    expect(detail.contentUpdatedAt).toBe(env.clock.now());
    expect(detail.updatedAt).toBe(page.updatedAt);
    expect(JSON.stringify(detail.doc)).toContain('primeira versão');
    // A busca acompanha a gravação (seção 2.13).
    expect(
      services.search.query(ctx, { q: 'primeira', limit: 5 }).items.map((hit) => hit.entityId),
    ).toContain(page.id);
  });

  it('duas gravações com a mesma baseRevision: a segunda é conflito e nada é sobrescrito (S10)', () => {
    const page = services.pages.create(ctx, { title: 'Concorrida' });
    save(page.id, 1, docWithText('texto da primeira aba'));

    const error = expectError(() => save(page.id, 1, docWithText('texto da segunda aba')));
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.details).toMatchObject({ currentRevision: 2 });

    const detail = services.pages.get(ctx, page.id);
    expect(detail.revision).toBe(2);
    expect(JSON.stringify(detail.doc)).toContain('texto da primeira aba');
    expect(JSON.stringify(detail.doc)).not.toContain('texto da segunda aba');
    // A busca continua com o texto que ficou gravado.
    expect(
      services.search.query(ctx, { q: 'primeira', limit: 5 }).items.map((hit) => hit.entityId),
    ).toContain(page.id);
    expect(services.search.query(ctx, { q: 'segunda', limit: 5 }).items).toEqual([]);
  });

  it('content_hash igual não mexe em revisão, em conteúdo nem na busca', async () => {
    const page = services.pages.create(ctx, { title: 'Idempotente' });
    const doc = docWithText('mesmo texto');
    const first = save(page.id, 1, doc);
    const before = await searchUpdatedAt(page.id);

    env.clock.advance(60_000);
    const again = save(page.id, 2, doc);
    expect(again).toMatchObject({
      revision: first.revision,
      updatedAt: first.updatedAt,
      versionId: null,
    });
    expect(await searchUpdatedAt(page.id)).toBe(before);
    expect(revisionOf(page.id)).toBe(2);

    // Reenvio com revisão velha é conflito mesmo com o documento igual (2.7): nada é gravado.
    expect(expectError(() => save(page.id, 1, doc))).toBeInstanceOf(ConflictError);
    expect(revisionOf(page.id)).toBe(2);
  });

  it('o índice FTS recebe no máximo NOTE_LIMITS.indexedTextLength (REV-1-05)', async () => {
    const page = services.pages.create(ctx, { title: 'Nota grande' });
    const body = 'a'.repeat(NOTE_LIMITS.indexedTextLength + 5_000);
    save(page.id, 1, docWithText(body));

    const indexed = await raw((handle) => {
      const value: unknown = handle.sqlite
        .prepare('SELECT body FROM search_fts WHERE entity_type = ? AND entity_id = ?')
        .pluck()
        .get('page', page.id);
      return typeof value === 'string' ? value : '';
    });
    expect(indexed.length).toBe(NOTE_LIMITS.indexedTextLength);

    // `content_text` continua guardando o texto até o teto de 100 000 (contrato 2.1).
    const stored = await raw((handle) => {
      const row = handle.db
        .select({ contentText: pageContents.contentText })
        .from(pageContents)
        .where(eq(pageContents.pageId, page.id))
        .get();
      return row?.contentText ?? '';
    });
    expect(stored.length).toBe(body.length);
  });
});

/* ------------------------------------------------------------------------------------------------
 * Atividade agrupada (seção 2.8)
 * ---------------------------------------------------------------------------------------------- */

describe('saveContent: atividade agrupada', () => {
  it('100 gravações em 10 minutos geram uma linha de atividade, sem conteúdo', () => {
    const page = services.pages.create(ctx, { title: 'Editada' });
    for (let index = 0; index < 100; index += 1) {
      env.clock.advance(1_000);
      save(page.id, index + 1, docWithText(`texto ${index}`));
    }

    const entries = services.activity
      .list(ctx, { ...LIST })
      .items.filter((entry) => entry.summary === CONTENT_ACTIVITY_SUMMARY);
    expect(entries).toHaveLength(1);
    const entry = entries[0];
    if (entry === undefined) {
      throw new Error('faltou a entrada de edição');
    }
    expect(entry).toMatchObject({
      action: 'update',
      entityType: 'page',
      entityId: page.id,
      undoable: false,
    });
    expect(entry.before).toBeNull();
    expect(entry.after).toBeNull();
    expect(JSON.stringify(entry)).not.toContain('texto 99');

    // Passada a janela, a próxima gravação abre outra linha.
    env.clock.advance(10 * 60_000);
    save(page.id, 101, docWithText('depois da janela'));
    expect(
      services.activity
        .list(ctx, { ...LIST })
        .items.filter((entry) => entry.summary === CONTENT_ACTIVITY_SUMMARY),
    ).toHaveLength(2);
  });
});

/* ------------------------------------------------------------------------------------------------
 * Vínculos [[ ]] (seção 2.5)
 * ---------------------------------------------------------------------------------------------- */

describe('saveContent: vínculos [[ ]]', () => {
  it('resolve por título exato e deixa pendente o que não existe', () => {
    const target = services.pages.create(ctx, { title: 'Ação da semana' });
    const source = services.pages.create(ctx, { title: 'Fonte' });

    save(source.id, 1, docWithWikilink('acao da semana'));
    const resolved = services.links.list(ctx, {
      entityType: 'page',
      entityId: source.id,
      limit: 100,
    });
    expect(resolved.items).toHaveLength(1);
    expect(resolved.items[0]).toMatchObject({
      sourceId: source.id,
      targetType: 'page',
      targetId: target.id,
      targetTitleKey: tagNameKey('Ação da semana'),
      relation: 'mentions',
    });

    save(source.id, 2, docWithWikilink('Nota que ainda não existe'));
    const pending = services.links
      .list(ctx, { entityType: 'page', entityId: source.id, limit: 100 })
      .items.find((item) => item.targetTitleKey === tagNameKey('Nota que ainda não existe'));
    expect(pending).toMatchObject({ targetId: null, targetTitleKey: 'nota que ainda nao existe' });
  });

  it('título ambíguo e menção à própria nota ficam pendentes', () => {
    services.pages.create(ctx, { title: 'Duplicada' });
    services.pages.create(ctx, { title: 'Duplicada' });
    const source = services.pages.create(ctx, { title: 'Espelho' });

    save(source.id, 1, docWithWikilink('Duplicada'));
    const ambiguous = services.links.list(ctx, {
      entityType: 'page',
      entityId: source.id,
      limit: 100,
    }).items;
    expect(ambiguous).toHaveLength(1);
    expect(ambiguous[0]).toMatchObject({ targetId: null });

    save(source.id, 2, docWithWikilink('Espelho'));
    const self = services.links.list(ctx, { entityType: 'page', entityId: source.id, limit: 100 });
    expect(self.items.every((item) => item.targetId !== source.id)).toBe(true);
  });

  it('pageId mantém o vínculo quando a página de destino é renomeada', () => {
    const target = services.pages.create(ctx, { title: 'Nome antigo' });
    const source = services.pages.create(ctx, { title: 'Fonte' });
    save(source.id, 1, docWithWikilink('Nome antigo', target.id));

    services.pages.update(ctx, target.id, { title: 'Nome novo' });
    save(source.id, 2, docWithWikilink('Nome antigo', target.id));

    const items = services.links.list(ctx, {
      entityType: 'page',
      entityId: source.id,
      limit: 100,
    }).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ targetId: target.id });
  });

  it('mantém o vínculo por id quando a página é renomeada sem pageId no documento', () => {
    const target = services.pages.create(ctx, { title: 'Antigo' });
    const source = services.pages.create(ctx, { title: 'Fonte' });
    save(source.id, 1, docWithWikilink('Antigo'));

    services.pages.update(ctx, target.id, { title: 'Novo' });
    save(
      source.id,
      2,
      docWith(
        {
          type: 'paragraph',
          attrs: { blockId: newId() },
          content: [wikilink('Antigo')],
        },
        paragraph('edição depois do rename'),
      ),
    );

    const items = services.links.list(ctx, {
      entityType: 'page',
      entityId: source.id,
      limit: 100,
    }).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ targetId: target.id });
  });

  it('remove o vínculo quando a referência sai do documento', () => {
    const target = services.pages.create(ctx, { title: 'Alvo' });
    const source = services.pages.create(ctx, { title: 'Fonte' });
    save(source.id, 1, docWithWikilink('Alvo'));
    expect(
      services.links.list(ctx, { entityType: 'page', entityId: source.id, limit: 100 }).items,
    ).toHaveLength(1);

    save(source.id, 2, docWithText('sem links'));
    expect(
      services.links.list(ctx, { entityType: 'page', entityId: source.id, limit: 100 }).items,
    ).toEqual([]);
    expect(target.id).toBeTruthy();
  });
});

/* ------------------------------------------------------------------------------------------------
 * Anexos e blocos que sumiram
 * ---------------------------------------------------------------------------------------------- */

describe('saveContent: anexos referenciados', () => {
  it('reconcilia attachments com a ordem do documento e revive o que volta', async () => {
    const page = services.pages.create(ctx, { title: 'Com fotos' });
    const first = await seedFile('primeira.png');
    const second = await seedFile('segunda.png');

    save(
      page.id,
      1,
      docWith(
        {
          type: 'imageBlock',
          attrs: { blockId: newId(), fileId: first },
        },
        { type: 'fileBlock', attrs: { blockId: newId(), fileId: second } },
      ),
    );
    const liveRows = await raw((handle) =>
      handle.db
        .select()
        .from(attachments)
        .where(and(eq(attachments.entityId, page.id), eq(attachments.entityType, 'page')))
        .all(),
    );
    expect(liveRows.filter((row) => row.deletedAt === null).map((row) => row.fileId)).toEqual([
      first,
      second,
    ]);
    expect(liveRows.filter((row) => row.deletedAt === null).map((row) => row.position)).toEqual([
      0, 1,
    ]);

    save(page.id, 2, docWithImage(second));
    const afterRemoval = await raw((handle) =>
      handle.db
        .select()
        .from(attachments)
        .where(and(eq(attachments.entityId, page.id), eq(attachments.entityType, 'page')))
        .all(),
    );
    expect(afterRemoval.filter((row) => row.deletedAt === null)).toHaveLength(1);
    expect(afterRemoval.find((row) => row.fileId === first)?.deletedAt).not.toBeNull();

    save(page.id, 3, docWithImage(first));
    const afterReturn = await raw((handle) =>
      handle.db
        .select()
        .from(attachments)
        .where(and(eq(attachments.entityId, page.id), eq(attachments.entityType, 'page')))
        .all(),
    );
    expect(afterReturn.filter((row) => row.deletedAt === null).map((row) => row.fileId)).toEqual([
      first,
    ]);
  });
});

describe('saveContent: blocos que sumiram do documento', () => {
  it('marca campos e linhas do banco de dados como excluídos quando o bloco sai', async () => {
    const page = services.pages.create(ctx, { title: 'Com base' });
    const blockId = newId();
    save(page.id, 1, docWithDatabase(blockId));

    await raw((handle) => {
      const now = env.clock.now();
      handle.db
        .insert(noteDbFields)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          pageId: page.id,
          blockId,
          key: 'nome',
          label: 'Nome',
          fieldType: 'text',
          position: 0,
        })
        .run();
      handle.db
        .insert(noteDbRows)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          pageId: page.id,
          blockId,
          valuesJson: { nome: 'Ana' },
          position: 0,
        })
        .run();
    });

    save(
      page.id,
      2,
      docWith({ type: 'databaseBlock', attrs: { blockId, view: 'table' } }, paragraph('texto')),
    );
    const kept = await raw((handle) => ({
      fields: handle.db
        .select()
        .from(noteDbFields)
        .where(eq(noteDbFields.pageId, page.id))
        .all()
        .filter((row) => row.deletedAt === null),
      rows: handle.db
        .select()
        .from(noteDbRows)
        .where(eq(noteDbRows.pageId, page.id))
        .all()
        .filter((row) => row.deletedAt === null),
    }));
    expect(kept.fields).toHaveLength(1);
    expect(kept.rows).toHaveLength(1);

    save(page.id, 3, docWithText('o bloco saiu'));
    const retired = await raw((handle) => ({
      fields: handle.db.select().from(noteDbFields).where(eq(noteDbFields.pageId, page.id)).all(),
      rows: handle.db.select().from(noteDbRows).where(eq(noteDbRows.pageId, page.id)).all(),
    }));
    expect(retired.fields.every((row) => row.deletedAt !== null)).toBe(true);
    expect(retired.rows.every((row) => row.deletedAt !== null)).toBe(true);
  });
});

/* ------------------------------------------------------------------------------------------------
 * Gatilho de versão automática (seção 2.6)
 * ---------------------------------------------------------------------------------------------- */

describe('saveContent: gatilho de versão automática', () => {
  it('a instância de versões do cofre cria a automática e devolve o id', () => {
    const page = services.pages.create(ctx, { title: 'Versionada' });
    const doc = docWithText('conteúdo versionado');
    const result = save(page.id, 1, doc);

    expect(result.versionId).not.toBeNull();
    const created = services.pageVersions.list(ctx, page.id, { limit: 10 }).items;
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      id: result.versionId,
      kind: 'auto',
      pageId: page.id,
      revision: 2,
      createdAt: env.clock.now(),
    });
    expect(services.pageVersions.get(ctx, page.id, created[0]?.id ?? '').doc).toEqual(doc);
  });

  it('a regra pura respeita a janela de 10 minutos e os 200 caracteres', () => {
    expect(
      automaticVersionDue({
        now: 1_000,
        lastVersionAt: null,
        lastVersionTextLength: null,
        textLength: 0,
      }),
    ).toBe(true);
    expect(
      automaticVersionDue({
        now: 9 * 60_000,
        lastVersionAt: 0,
        lastVersionTextLength: 0,
        textLength: 5_000,
      }),
    ).toBe(false);
    expect(
      automaticVersionDue({
        now: 10 * 60_000,
        lastVersionAt: 0,
        lastVersionTextLength: 0,
        textLength: 199,
      }),
    ).toBe(false);
    expect(
      automaticVersionDue({
        now: 10 * 60_000,
        lastVersionAt: 0,
        lastVersionTextLength: 0,
        textLength: 200,
      }),
    ).toBe(true);
  });
});

/* ------------------------------------------------------------------------------------------------
 * S9 — exportação Markdown
 * ---------------------------------------------------------------------------------------------- */

describe('exportMarkdown (S9)', () => {
  it('título, nome de anexo e link hostis não geram HTML nem quebram o front matter', async () => {
    const page = services.pages.create(ctx, { title: '---\n"x"' });
    const fileId = await seedFile('</script>.png');
    const tag = services.tags.create(ctx, { name: 'Viagem' });
    services.tags.setTaggings(ctx, {
      entityType: 'page',
      entityId: page.id,
      tagIds: [tag.id],
    });

    const doc: EditorDoc = docWith(
      {
        type: 'paragraph',
        attrs: { blockId: newId() },
        content: [
          {
            type: 'text',
            text: 'veja isto',
            marks: [
              {
                type: 'link',
                attrs: { href: 'https://exemplo.test/<script>alert(1)</script>' },
              },
            ],
          },
        ],
      },
      { type: 'imageBlock', attrs: { blockId: newId(), fileId, alt: 'figura' } },
    );
    save(page.id, 1, doc);

    const exported = services.pages.exportMarkdown(ctx, page.id);
    expect(exported.fileName).toMatch(/\.md$/);
    expect(exported.fileName).not.toMatch(/[<>"\\/\p{Cc}]/u);
    expect(exported.markdown.startsWith('---\n')).toBe(true);

    const parts = exported.markdown.split('\n---\n');
    expect(parts).toHaveLength(2);
    expect(parts[0]).toContain('title:');
    expect(exported.markdown).not.toContain('<script');
    expect(exported.markdown).not.toContain('</script>');
    expect(exported.markdown).toContain('tags:');
    expect(exported.markdown).toContain('- "Viagem"');
    expect(exported.markdown).toContain('anexos/script_.png');
    expect(exported.markdown).toContain('# ');
  });

  it('exporta bloco de banco de dados como tabela Markdown', async () => {
    const page = services.pages.create(ctx, { title: 'Base exportada' });
    const blockId = newId();
    save(page.id, 1, docWithDatabase(blockId));
    await raw((handle) => {
      const now = env.clock.now();
      handle.db
        .insert(noteDbFields)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          pageId: page.id,
          blockId,
          key: 'nome',
          label: 'Nome',
          fieldType: 'text',
          position: 0,
        })
        .run();
      handle.db
        .insert(noteDbRows)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          pageId: page.id,
          blockId,
          valuesJson: { nome: 'Ana' },
          position: 0,
        })
        .run();
    });

    const markdown = services.pages.exportMarkdown(ctx, page.id).markdown;
    expect(markdown).toContain('| Nome |');
    expect(markdown).toContain('| Ana |');
  });
});

/* ------------------------------------------------------------------------------------------------
 * S12 — purga
 * ---------------------------------------------------------------------------------------------- */

describe('purge (S12)', () => {
  it('apaga conteúdo, versões, banco, vínculos, tags, anexos e histórico; sobra o backup', async () => {
    const page = services.pages.create(ctx, { title: 'Purgável' });
    const child = services.pages.create(ctx, { title: 'Filha', parentId: page.id });
    const other = services.pages.create(ctx, { title: 'Vizinha' });
    const fileId = await seedFile('foto.png');
    const blockId = newId();

    // Documento da página: imagem + `[[Vizinha]]` (vínculo como origem).
    save(
      page.id,
      1,
      docWith(
        { type: 'imageBlock', attrs: { blockId: newId(), fileId } },
        {
          type: 'paragraph',
          attrs: { blockId: newId() },
          content: [wikilink('Vizinha')],
        },
        { type: 'databaseBlock', attrs: { blockId, view: 'table' } },
      ),
    );
    // A vizinha menciona a página purgada (vínculo como destino).
    save(other.id, 1, docWithWikilink('Purgável'));

    const tag = services.tags.create(ctx, { name: 'Viagem' });
    services.tags.setTaggings(ctx, {
      entityType: 'page',
      entityId: page.id,
      tagIds: [tag.id],
    });

    const versionId = newId();
    await raw((handle) => {
      const now = env.clock.now();
      handle.db
        .insert(pageVersions)
        .values({
          id: versionId,
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          pageId: page.id,
          title: 'Purgável',
          contentJson: toJsonObject(docWithText('retrato antigo')),
          dataJson: null,
          kind: 'manual',
          label: 'antes da purga',
          actorType: 'user',
          revision: 2,
          size: 42,
          partial: false,
        })
        .run();
      handle.db
        .insert(noteDbFields)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          pageId: page.id,
          blockId,
          key: 'nome',
          label: 'Nome',
          fieldType: 'text',
          position: 0,
        })
        .run();
      handle.db
        .insert(noteDbRows)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          pageId: page.id,
          blockId,
          valuesJson: { nome: 'Ana' },
          position: 0,
        })
        .run();
    });

    // Backup antigo: é o único resquício que o contrato admite (seção 2.9 / R10).
    const backup = await services.backups.create(ctx, 'manual');
    expect(existsSync(backup.path)).toBe(true);

    services.pages.trash(ctx, page.id);
    const result = await services.pages.purge(ctx, page.id);

    expect(result.pages).toBe(2);
    expect(result.files).toBe(1);
    expect(result.blobs).toBe(1);
    expect(result.links).toBe(2);

    const remaining = await raw((handle) => ({
      pages: handle.db
        .select()
        .from(pages)
        .all()
        .filter((row) => row.id === page.id || row.id === child.id),
      contents: handle.db
        .select()
        .from(pageContents)
        .all()
        .filter((row) => row.pageId === page.id || row.pageId === child.id),
      versions: handle.db
        .select()
        .from(pageVersions)
        .all()
        .filter((row) => row.pageId === page.id),
      fields: handle.db
        .select()
        .from(noteDbFields)
        .all()
        .filter((row) => row.pageId === page.id),
      rows: handle.db
        .select()
        .from(noteDbRows)
        .all()
        .filter((row) => row.pageId === page.id),
      taggings: handle.db
        .select()
        .from(taggings)
        .all()
        .filter((row) => row.entityId === page.id),
      attachments: handle.db
        .select()
        .from(attachments)
        .all()
        .filter((row) => row.entityId === page.id),
      links: handle.db
        .select()
        .from(links)
        .all()
        .filter((row) => row.sourceId === page.id || row.targetId === page.id),
      files: handle.db
        .select()
        .from(files)
        .all()
        .filter((row) => row.id === fileId),
      activity: handle.db
        .select()
        .from(activityLog)
        .all()
        .filter(
          (row) =>
            row.entityId === page.id ||
            row.entityId === child.id ||
            row.entityId === versionId ||
            JSON.stringify(row.beforeJson).includes('retrato antigo'),
        ),
    }));
    expect(remaining.pages).toEqual([]);
    expect(remaining.contents).toEqual([]);
    expect(remaining.versions).toEqual([]);
    expect(remaining.fields).toEqual([]);
    expect(remaining.rows).toEqual([]);
    expect(remaining.taggings).toEqual([]);
    expect(remaining.attachments).toEqual([]);
    expect(remaining.links).toEqual([]);
    expect(remaining.files).toEqual([]);
    expect(remaining.activity).toEqual([]);

    // Blob apagado do disco; o backup antigo continua lá.
    expect(existsSync(path.join(env.dataDir, blobRelativePath(fileId)))).toBe(false);
    expect(existsSync(backup.path)).toBe(true);
    // A página viva que mencionava a purgada continua inteira.
    expect(services.pages.get(ctx, other.id).title).toBe('Vizinha');
  });

  it('purga não deixa arquivo vivo por anexo excluído de outra página (REV-1-06)', async () => {
    const fileId = await seedFile('imagem.png');
    const other = services.pages.create(ctx, { title: 'Outra nota' });

    // A outra nota já teve este anexo e o retirou: a linha de `attachments` é excluída, e o
    // documento atual não cita mais o arquivo. É exatamente a armadilha do REV-1-06.
    await raw((handle) => {
      const now = env.clock.now();
      handle.db
        .insert(attachments)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          deletedAt: now,
          fileId,
          entityType: 'page',
          entityId: other.id,
          position: 0,
        })
        .run();
    });

    // Outra página usa o mesmo arquivo e é purgada.
    const holder = services.pages.create(ctx, { title: 'Dona do arquivo' });
    save(holder.id, 1, docWithImage(fileId));
    services.pages.trash(ctx, holder.id);
    const result = await services.pages.purge(ctx, holder.id);

    expect(result).toMatchObject({ pages: 1, files: 1, blobs: 1 });
    expect(existsSync(path.join(env.dataDir, blobRelativePath(fileId)))).toBe(false);
    expect(() => services.files.getMeta(ctx, fileId)).toThrow(NotFoundError);

    // A página viva que só tem a referência excluída continua intacta.
    expect(services.pages.get(ctx, other.id).title).toBe('Outra nota');
  });

  it('purga o histórico das entidades file que ela apaga (SEG-1-02)', async () => {
    const page = services.pages.create(ctx, { title: 'Com diário' });
    const marker = 'DIARIO-QUE-NAO-PODE-SOBREVIVER-A-PURGA';
    const meta = await services.files.upload(ctx, {
      bytes: Buffer.from(marker),
      originalName: 'diario.txt',
      pageId: page.id,
    });
    // Exclusão lógica do arquivo antes da purga: o histórico dele fica para trás hoje.
    services.files.delete(ctx, meta.id);

    services.pages.trash(ctx, page.id);
    const result = await services.pages.purge(ctx, page.id);
    expect(result.files).toBe(1);

    const remaining = await raw((handle) => ({
      file: handle.db
        .select()
        .from(files)
        .all()
        .filter((row) => row.id === meta.id),
      activity: handle.db
        .select()
        .from(activityLog)
        .all()
        .filter((row) => row.entityType === 'file' && row.entityId === meta.id),
    }));
    expect(remaining.file).toEqual([]);
    expect(remaining.activity).toEqual([]);
    expect(JSON.stringify(remaining.activity)).not.toContain(marker);
  });

  it('purga os lembretes da página e dos blocos dela e as notificações deles', async () => {
    const page = services.pages.create(ctx, { title: 'Com lembretes' });
    const blockId = newId();
    const dueAt = env.clock.now() - 1;
    const blockReminder = services.reminders.create(ctx, {
      title: 'Rever este bloco',
      dueAt,
      entityType: 'page',
      entityId: page.id,
      blockId,
    });
    const pageReminder = services.reminders.create(ctx, {
      title: 'Rever a nota inteira',
      dueAt,
      entityType: 'page',
      entityId: page.id,
    });
    expect(services.reminders.fireDue(ctx).fired).toBe(2);
    const pending = await raw((handle) =>
      handle.db.select().from(notifications).where(eq(notifications.userId, ctx.userId)).all(),
    );
    expect(pending.map((row) => row.reminderId).sort()).toEqual(
      [blockReminder.id, pageReminder.id].sort(),
    );

    services.pages.trash(ctx, page.id);
    await services.pages.purge(ctx, page.id);

    const remaining = await raw((handle) => ({
      reminders: handle.db
        .select()
        .from(reminders)
        .all()
        .filter((row) => row.entityId === page.id),
      notifications: handle.db
        .select()
        .from(notifications)
        .all()
        .filter((row) => row.reminderId === blockReminder.id || row.reminderId === pageReminder.id),
      activity: handle.db
        .select()
        .from(activityLog)
        .all()
        .filter(
          (row) =>
            row.entityId === blockReminder.id ||
            row.entityId === pageReminder.id ||
            row.entityId === page.id,
        ),
    }));
    expect(remaining.reminders).toEqual([]);
    expect(remaining.notifications).toEqual([]);
    expect(remaining.activity).toEqual([]);
  });

  it('só aceita página na lixeira e não toca em página de outro usuário', async () => {
    const page = services.pages.create(ctx, { title: 'Viva' });
    await expect(services.pages.purge(ctx, page.id)).rejects.toBeInstanceOf(ConflictError);
    await expect(services.pages.purge(ctx, newId())).rejects.toBeInstanceOf(NotFoundError);
  });

  it('não toca em página de outro usuário no conteúdo, na exportação nem na purga', async () => {
    const otherUser = newId();
    const otherPage = newId();
    await raw((handle) => {
      const now = env.clock.now();
      handle.db
        .insert(users)
        .values({ id: otherUser, displayName: 'Outra pessoa', createdAt: now, updatedAt: now })
        .run();
      handle.db
        .insert(pages)
        .values({
          id: otherPage,
          userId: otherUser,
          createdAt: now,
          updatedAt: now,
          title: 'Alheia',
          titleKey: tagNameKey('Alheia'),
        })
        .run();
      handle.db
        .insert(pageContents)
        .values({
          id: newId(),
          userId: otherUser,
          createdAt: now,
          updatedAt: now,
          pageId: otherPage,
          contentJson: toJsonObject(docWithText('segredo alheio')),
          contentText: 'segredo alheio',
          contentBytes: 10,
          contentHash: 'b'.repeat(64),
          revision: 1,
        })
        .run();
    });

    expect(expectError(() => save(otherPage, 1, docWithText('minha')))).toBeInstanceOf(
      NotFoundError,
    );
    expect(expectError(() => services.pages.exportMarkdown(ctx, otherPage))).toBeInstanceOf(
      NotFoundError,
    );
    await expect(services.pages.purge(ctx, otherPage)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('esvazia a lixeira inteira e preserva as páginas vivas', async () => {
    const a = services.pages.create(ctx, { title: 'A' });
    services.pages.create(ctx, { title: 'Filha de A', parentId: a.id });
    const b = services.pages.create(ctx, { title: 'B' });
    const alive = services.pages.create(ctx, { title: 'Viva' });

    services.pages.trash(ctx, a.id);
    services.pages.trash(ctx, b.id);
    const result = await services.pages.emptyTrash(ctx);

    expect(result.pages).toBe(3);
    expect(services.pages.listTrash(ctx, LIST).items).toEqual([]);
    expect(services.pages.get(ctx, alive.id).id).toBe(alive.id);
    expect(services.pages.list(ctx, LIST).items.map((item) => item.id)).toEqual([alive.id]);
  });
});
