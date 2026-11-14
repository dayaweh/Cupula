import { randomUUID } from 'node:crypto';
import { OpenAPIHono } from '@hono/zod-openapi';
import type { Logger } from '@cupula/domain';
import { afterEach, describe, expect, it } from 'vitest';
import { isApiPath } from '../env.ts';
import type { App, AppEnv, RouteDeps } from '../env.ts';
import { createErrorHandler, notFoundResponse, RequestValidationError } from '../errors.ts';
import {
  bodyLimits,
  contentTypeGuard,
  csrfGuard,
  hostAllowlist,
  originCheck,
  requestLog,
  securityHeaders,
} from '../security.ts';
import { sessionGuard } from '../session.ts';
import {
  API,
  PASSWORD,
  PORT,
  call,
  cleanup,
  createHarness,
  readError,
  readItems,
  readJson,
  sessionCookie,
  text,
} from '../test-helpers.ts';
import type { Harness, LogLine } from '../test-helpers.ts';
import { registerAuthRoutes } from './auth.ts';
import { registerNoteDatabaseRoutes } from './note-databases.ts';
import { registerPageExportRoutes } from './page-export.ts';
import { registerPageLinkRoutes } from './page-links.ts';
import { registerPageRoutes } from './pages.ts';
import { registerPageVersionRoutes } from './page-versions.ts';
import { registerSystemRoutes } from './system.ts';
import { registerTemplateRoutes } from './templates.ts';

/**
 * Testes HTTP das rotas de páginas e versões (contrato da fase 1, tarefas C1 e seção 5).
 *
 * `createApp` não aceita rotas extras e `app.ts` ainda não registra estas duas (o coordenador
 * acrescenta depois), então o teste monta a mesma pilha de middleware de `createApp` — Host,
 * Origin, CSRF, limite de corpo, tipo de conteúdo e sessão — e registra só as rotas que
 * existem antes do acréscimo. Assim as proteções da fase 0 são exercitadas de verdade.
 */

afterEach(cleanup);

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';

interface TestSession {
  readonly app: App;
  readonly cookie: string;
  readonly logs: LogLine[];
}

function captureLogger(): { logger: Logger; logs: LogLine[] } {
  const logs: LogLine[] = [];
  const capture =
    (level: string): Logger['info'] =>
    (message, fields) => {
      logs.push({ level, message, fields: fields ?? {} });
    };
  return {
    logger: { info: capture('info'), warn: capture('warn'), error: capture('error') },
    logs,
  };
}

interface BuildOptions {
  /**
   * Registra também as rotas da C2, que já estão no disco: a prova de que `/openapi.json`
   * gera com TODAS as rotas da fase 1 registradas. A ordem replicada é a de `app.ts`: as
   * estáticas de `page-links` (`/pages/graph`) vêm antes de `/pages/{id}`.
   */
  readonly includeOtherRoutes?: boolean;
}

function buildNotesApp(vault: Harness['vault'], logger: Logger, options: BuildOptions = {}): App {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: (result) => {
      if (!result.success) {
        throw new RequestValidationError(result.target, result.error.issues);
      }
    },
  });

  app.onError(createErrorHandler(logger));
  app.notFound((c) =>
    isApiPath(c.req.path)
      ? notFoundResponse()
      : new Response('Não encontrado.\n', {
          status: 404,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }),
  );

  app.use('*', requestLog(logger));
  app.use('*', securityHeaders());
  app.use('*', hostAllowlist(PORT));
  app.use('*', originCheck(PORT));
  app.use('*', csrfGuard());
  app.use('*', bodyLimits());
  app.use('*', contentTypeGuard());
  app.use('*', sessionGuard(vault));

  const deps: RouteDeps = { vault, now: Date.now, version: '9.9.9' };
  registerAuthRoutes(app, deps);
  if (options.includeOtherRoutes === true) {
    registerPageLinkRoutes(app, deps);
  }
  registerPageRoutes(app, deps);
  registerPageVersionRoutes(app, deps);
  if (options.includeOtherRoutes === true) {
    registerPageExportRoutes(app, deps);
    registerNoteDatabaseRoutes(app, deps);
    registerTemplateRoutes(app, deps);
  }
  // Registra `/openapi.json` por último, como em `createApp`.
  registerSystemRoutes(app, deps);
  return app;
}

/** Cofre temporário real, sessão aberta e app com as rotas desta tarefa. */
async function signedInNotes(options: BuildOptions = {}): Promise<TestSession> {
  const harness = createHarness();
  const { logger, logs } = captureLogger();
  const app = buildNotesApp(harness.vault, logger, options);
  const response = await call(app, `${API}/auth/setup`, { json: { password: PASSWORD } });
  if (response.status !== 200) {
    throw new Error(`O setup de teste falhou com status ${String(response.status)}.`);
  }
  return { app, cookie: sessionCookie(response), logs };
}

/* ------------------------------------------------------------------------------------------------
 * Construtores de documento
 * ---------------------------------------------------------------------------------------------- */

function paragraph(value: string): Record<string, unknown> {
  return {
    type: 'paragraph',
    attrs: { blockId: randomUUID() },
    content: [{ type: 'text', text: value }],
  };
}

function docWithText(value: string): Record<string, unknown> {
  return { type: 'doc', attrs: { version: 1 }, content: [paragraph(value)] };
}

/** Blocos aninhados em `blockquote`: cada nível conta na profundidade (seção 6.1). */
function nestedDoc(levels: number): Record<string, unknown> {
  let node: Record<string, unknown> = paragraph('fundo');
  for (let index = 0; index < levels; index += 1) {
    node = { type: 'blockquote', attrs: { blockId: randomUUID() }, content: [node] };
  }
  return { type: 'doc', attrs: { version: 1 }, content: [node] };
}

/* ------------------------------------------------------------------------------------------------
 * Apoio das chamadas
 * ---------------------------------------------------------------------------------------------- */

async function createPage(
  app: App,
  cookie: string,
  body: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const response = await call(app, `${API}/pages`, { cookie, json: body });
  expect(response.status).toBe(201);
  return readJson(response);
}

function idOf(page: Record<string, unknown>): string {
  return text(page.id);
}

async function saveContent(
  app: App,
  cookie: string,
  pageId: string,
  baseRevision: number,
  doc: Record<string, unknown>,
): Promise<Response> {
  return call(app, `${API}/pages/${pageId}/content`, {
    method: 'PATCH',
    cookie,
    json: { baseRevision, doc },
  });
}

describe('páginas: criação, leitura e listas', () => {
  it('cria, lê pelo id e lista por nível com a contagem de filhas', async () => {
    const { app, cookie } = await signedInNotes();
    const root = await createPage(app, cookie, { title: 'Raiz' });
    const rootId = idOf(root);
    expect(root).toMatchObject({
      id: rootId,
      parentId: null,
      title: 'Raiz',
      revision: 1,
      ancestors: [],
    });
    expect(root.doc).toMatchObject({ type: 'doc' });

    const child = await createPage(app, cookie, { title: 'Filha', parentId: rootId });
    const childId = idOf(child);
    expect(child.ancestors).toMatchObject([{ id: rootId, title: 'Raiz' }]);

    const roots = await readItems(await call(app, `${API}/pages`, { cookie }));
    expect(roots.map(idOf)).toEqual([rootId]);
    expect(roots[0]).toMatchObject({ hasChildren: true, childCount: 1 });

    const children = await readItems(
      await call(app, `${API}/pages?parentId=${rootId}`, { cookie }),
    );
    expect(children.map(idOf)).toEqual([childId]);

    const detail = await readJson(await call(app, `${API}/pages/${childId}`, { cookie }));
    expect(detail).toMatchObject({ id: childId, revision: 1, parentId: rootId });

    expect((await call(app, `${API}/pages/${MISSING_ID}`, { cookie })).status).toBe(404);
    expect((await call(app, `${API}/pages?parentId=${MISSING_ID}`, { cookie })).status).toBe(404);
  });

  it('criação com documento valida fileId e o teto de 200 anexos (SEG-1-03)', async () => {
    const { app, cookie } = await signedInNotes();
    const imageDoc = (fileIds: readonly string[]) => ({
      type: 'doc',
      attrs: { version: 1 },
      content: fileIds.map((fileId) => ({
        type: 'imageBlock',
        attrs: { blockId: randomUUID(), fileId },
      })),
    });

    const missingFile = await call(app, `${API}/pages`, {
      cookie,
      json: { title: 'Fantasma', doc: imageDoc([randomUUID()]) },
    });
    expect(missingFile.status).toBe(404);
    expect((await readError(missingFile)).code).toBe('not_found');

    const tooMany = await call(app, `${API}/pages`, {
      cookie,
      json: {
        title: 'Anexos demais',
        doc: imageDoc(Array.from({ length: 201 }, () => randomUUID())),
      },
    });
    expect(tooMany.status).toBe(409);
    expect((await readError(tooMany)).code).toBe('conflict');
    // Nada foi criado.
    expect(await readItems(await call(app, `${API}/pages`, { cookie }))).toHaveLength(0);
  });

  it('pagina por cursor sem repetir e recusa limite fora da faixa', async () => {
    const { app, cookie } = await signedInNotes();
    const created: string[] = [];
    for (const title of ['um', 'dois', 'três']) {
      created.push(idOf(await createPage(app, cookie, { title })));
    }

    const first = await readJson(await call(app, `${API}/pages?limit=2`, { cookie }));
    const firstItems = itemsOf(first.items);
    expect(firstItems).toHaveLength(2);
    const cursor = text(first.nextCursor);

    const second = await readJson(
      await call(app, `${API}/pages?limit=2&cursor=${encodeURIComponent(cursor)}`, { cookie }),
    );
    const secondItems = itemsOf(second.items);
    expect(secondItems).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect([...firstItems, ...secondItems].map((item) => idOf(record(item)))).toEqual(created);

    expect((await call(app, `${API}/pages?limit=999`, { cookie })).status).toBe(400);
    expect((await call(app, `${API}/pages?limit=0`, { cookie })).status).toBe(400);
  });

  it('favoritos, recentes, Caixa de Entrada e lixeira', async () => {
    const { app, cookie } = await signedInNotes();
    const page = await createPage(app, cookie, { title: 'Favorita' });
    const pageId = idOf(page);

    expect(await readItems(await call(app, `${API}/pages/favorites`, { cookie }))).toHaveLength(0);
    const favorited = await call(app, `${API}/pages/${pageId}`, {
      method: 'PATCH',
      cookie,
      json: { isFavorite: true, icon: '📌' },
    });
    expect(favorited.status).toBe(200);
    expect(await readJson(favorited)).toMatchObject({ isFavorite: true, icon: '📌' });
    expect(
      (await readItems(await call(app, `${API}/pages/favorites`, { cookie }))).map(idOf),
    ).toEqual([pageId]);

    // Recém-criada já tem `content_updated_at`; recentes não pagina por cursor.
    const recent = await readJson(await call(app, `${API}/pages/recent?limit=5`, { cookie }));
    expect(recent.items).toHaveLength(1);
    expect(recent.nextCursor).toBeNull();

    // `inbox: true` ignora `parentId`, marca a captura e tira a página da árvore.
    const quick = await createPage(app, cookie, { title: 'Ideia', inbox: true, parentId: pageId });
    const quickId = idOf(quick);
    expect(quick).toMatchObject({ parentId: null });
    expect(quick.inboxedAt).toBeTypeOf('number');
    expect((await readItems(await call(app, `${API}/pages/inbox`, { cookie }))).map(idOf)).toEqual([
      quickId,
    ]);
    expect((await readItems(await call(app, `${API}/pages`, { cookie }))).map(idOf)).toEqual([
      pageId,
    ]);

    const trashed = await call(app, `${API}/pages/${pageId}`, { method: 'DELETE', cookie });
    expect(trashed.status).toBe(200);
    expect(await readJson(trashed)).toEqual({ ok: true, trashed: 1 });
    const trash = await readItems(await call(app, `${API}/pages/trash`, { cookie }));
    expect(trash.map(idOf)).toEqual([pageId]);
    expect(trash[0]).toMatchObject({ parentId: null });
    expect(trash[0]?.deletedAt).toBeTypeOf('number');
    // Página na lixeira não é lida pela rota de detalhe.
    expect((await call(app, `${API}/pages/${pageId}`, { cookie })).status).toBe(404);
  });

  it('metadados, movimento com anti-ciclo e erros de validação', async () => {
    const { app, cookie } = await signedInNotes();
    const root = await createPage(app, cookie, { title: 'Raiz' });
    const rootId = idOf(root);
    const child = await createPage(app, cookie, { title: 'Filha', parentId: rootId });
    const childId = idOf(child);

    const updated = await call(app, `${API}/pages/${childId}`, {
      method: 'PATCH',
      cookie,
      json: { title: 'Renomeada', coverColor: '#112233', isPinned: true },
    });
    expect(updated.status).toBe(200);
    expect(await readJson(updated)).toMatchObject({
      title: 'Renomeada',
      coverColor: '#112233',
      isPinned: true,
    });

    // Patch vazio, campo fora do contrato e id inexistente.
    expect(
      (await call(app, `${API}/pages/${childId}`, { method: 'PATCH', cookie, json: {} })).status,
    ).toBe(400);
    expect(
      (
        await call(app, `${API}/pages/${childId}`, {
          method: 'PATCH',
          cookie,
          json: { parentId: rootId },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(app, `${API}/pages/${MISSING_ID}`, {
          method: 'PATCH',
          cookie,
          json: { title: 'x' },
        })
      ).status,
    ).toBe(404);

    // Mover a raiz para dentro da própria filha é ciclo (409).
    const cycle = await call(app, `${API}/pages/${rootId}/move`, {
      method: 'PUT',
      cookie,
      json: { parentId: childId, position: 0 },
    });
    expect(cycle.status).toBe(409);
    expect((await readError(cycle)).code).toBe('conflict');

    const moved = await call(app, `${API}/pages/${rootId}/move`, {
      method: 'PUT',
      cookie,
      json: { parentId: null, position: 5 },
    });
    expect(moved.status).toBe(200);
    expect(await readJson(moved)).toMatchObject({ parentId: null });

    // Pai inexistente no movimento é 404.
    expect(
      (
        await call(app, `${API}/pages/${childId}/move`, {
          method: 'PUT',
          cookie,
          json: { parentId: MISSING_ID, position: 0 },
        })
      ).status,
    ).toBe(404);
  });
});

describe('lixeira: restauração, purga e esvaziamento', () => {
  it('move a subárvore, restaura pela raiz e recusa restaurar com o pai na lixeira', async () => {
    const { app, cookie } = await signedInNotes();
    const root = await createPage(app, cookie, { title: 'Raiz' });
    const rootId = idOf(root);
    const child = await createPage(app, cookie, { title: 'Filha', parentId: rootId });
    const childId = idOf(child);

    const trashed = await call(app, `${API}/pages/${rootId}`, { method: 'DELETE', cookie });
    expect(await readJson(trashed)).toEqual({ ok: true, trashed: 2 });
    expect(await readItems(await call(app, `${API}/pages/trash`, { cookie }))).toHaveLength(2);

    // A filha não volta sozinha enquanto a mãe está na lixeira.
    const orphan = await call(app, `${API}/pages/${childId}/restore`, { method: 'POST', cookie });
    expect(orphan.status).toBe(409);
    expect((await readError(orphan)).code).toBe('conflict');

    const restored = await call(app, `${API}/pages/${rootId}/restore`, { method: 'POST', cookie });
    expect(restored.status).toBe(200);
    expect(await readJson(restored)).toMatchObject({ id: rootId });
    // A restauração traz a subárvore inteira.
    expect((await call(app, `${API}/pages/${childId}`, { cookie })).status).toBe(200);

    // Apagar de novo e apagar duas vezes: o segundo DELETE é 409.
    await call(app, `${API}/pages/${rootId}`, { method: 'DELETE', cookie });
    const twice = await call(app, `${API}/pages/${rootId}`, { method: 'DELETE', cookie });
    expect(twice.status).toBe(409);
    expect((await readError(twice)).code).toBe('conflict');
  });

  it('purga de vez e esvazia a lixeira aguardando a Promise do domínio', async () => {
    const { app, cookie } = await signedInNotes();
    const root = await createPage(app, cookie, { title: 'Raiz' });
    const rootId = idOf(root);
    await createPage(app, cookie, { title: 'Filha', parentId: rootId });

    // Purga só vale para página na lixeira.
    const notTrashed = await call(app, `${API}/pages/${rootId}/purge`, {
      method: 'DELETE',
      cookie,
    });
    expect(notTrashed.status).toBe(409);
    expect((await readError(notTrashed)).code).toBe('conflict');
    expect(
      (await call(app, `${API}/pages/${MISSING_ID}/purge`, { method: 'DELETE', cookie })).status,
    ).toBe(404);

    await call(app, `${API}/pages/${rootId}`, { method: 'DELETE', cookie });
    const purged = await call(app, `${API}/pages/${rootId}/purge`, { method: 'DELETE', cookie });
    expect(purged.status).toBe(200);
    expect(await readJson(purged)).toMatchObject({ pages: 2, files: 0, links: 0 });
    expect((await call(app, `${API}/pages/${rootId}`, { cookie })).status).toBe(404);
    expect(await readItems(await call(app, `${API}/pages/trash`, { cookie }))).toHaveLength(0);

    // Esvaziar: duas páginas na lixeira saem de vez, e a segunda chamada devolve zero.
    const second = await createPage(app, cookie, { title: 'Outra' });
    const secondId = idOf(second);
    await call(app, `${API}/pages/${secondId}`, { method: 'DELETE', cookie });
    const emptied = await call(app, `${API}/pages/trash`, { method: 'DELETE', cookie });
    expect(emptied.status).toBe(200);
    expect(await readJson(emptied)).toMatchObject({ pages: 1 });
    expect(await readItems(await call(app, `${API}/pages/trash`, { cookie }))).toHaveLength(0);
    expect(
      await readJson(await call(app, `${API}/pages/trash`, { method: 'DELETE', cookie })),
    ).toMatchObject({ pages: 0, files: 0, blobs: 0, links: 0 });
  });
});

describe('conteúdo: revisão otimista, S3 e S4', () => {
  it('salva, sobe a revisão e a segunda gravação imediata não cria versão', async () => {
    const { app, cookie } = await signedInNotes();
    const page = await createPage(app, cookie, { title: 'Nota' });
    const pageId = idOf(page);

    const first = await saveContent(app, cookie, pageId, 1, docWithText('primeira versão'));
    expect(first.status).toBe(200);
    const firstBody = await readJson(first);
    expect(firstBody.revision).toBe(2);
    expect(firstBody.versionId).toBeTypeOf('string');

    const second = await saveContent(app, cookie, pageId, 2, docWithText('segunda versão'));
    expect(second.status).toBe(200);
    // Janela de 10 minutos: nada de versão automática a cada gravação.
    expect(await readJson(second)).toMatchObject({ revision: 3, versionId: null });

    const detail = await readJson(await call(app, `${API}/pages/${pageId}`, { cookie }));
    expect(detail.revision).toBe(3);
    expect(detail.contentUpdatedAt).toBeTypeOf('number');
    expect(JSON.stringify(detail.doc)).toContain('segunda versão');
  });

  it('409 de revisão traz details.currentRevision e não sobrescreve nada (S10)', async () => {
    const { app, cookie } = await signedInNotes();
    const page = await createPage(app, cookie, { title: 'Concorrida' });
    const pageId = idOf(page);
    expect((await saveContent(app, cookie, pageId, 1, docWithText('da aba A'))).status).toBe(200);

    // Duas abas com a mesma `baseRevision`: a segunda recebe 409 (seção 2.7).
    const stale = await saveContent(app, cookie, pageId, 1, docWithText('da aba B'));
    expect(stale.status).toBe(409);
    const error = await readError(stale);
    expect(error.code).toBe('conflict');
    expect(error.details?.currentRevision).toBe(2);
    expect(error.details?.updatedAt).toBeTypeOf('number');

    const detail = await readJson(await call(app, `${API}/pages/${pageId}`, { cookie }));
    expect(detail.revision).toBe(2);
    expect(JSON.stringify(detail.doc)).toContain('da aba A');
  });

  it('recusa documento inválido e fileId que não existe ou não é do usuário (S3)', async () => {
    const { app, cookie } = await signedInNotes();
    const page = await createPage(app, cookie, { title: 'Alvo' });
    const pageId = idOf(page);

    const unknownNode = {
      type: 'doc',
      attrs: { version: 1 },
      content: [{ type: 'script', attrs: { blockId: randomUUID() } }],
    };
    expect((await saveContent(app, cookie, pageId, 1, unknownNode)).status).toBe(400);

    const withStyle = {
      type: 'doc',
      attrs: { version: 1 },
      content: [{ type: 'paragraph', attrs: { blockId: randomUUID(), style: 'color: red' } }],
    };
    expect((await saveContent(app, cookie, pageId, 1, withStyle)).status).toBe(400);

    const withHostileLink = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: randomUUID() },
          content: [
            {
              type: 'text',
              text: 'clique',
              marks: [{ type: 'link', attrs: { href: 'data:text/html,<script>x</script>' } }],
            },
          ],
        },
      ],
    };
    expect((await saveContent(app, cookie, pageId, 1, withHostileLink)).status).toBe(400);

    // Arquivo de outro usuário é indistinguível de arquivo inexistente nesta API de um
    // usuário: o serviço responde 404 para os dois (S3; a cobertura do dono está no domínio).
    const foreignFile = {
      type: 'doc',
      attrs: { version: 1 },
      content: [{ type: 'imageBlock', attrs: { blockId: randomUUID(), fileId: randomUUID() } }],
    };
    const missingFile = await saveContent(app, cookie, pageId, 1, foreignFile);
    expect(missingFile.status).toBe(404);
    expect((await readError(missingFile)).code).toBe('not_found');
    // Nada foi gravado: a revisão continua 1.
    const detail = await readJson(await call(app, `${API}/pages/${pageId}`, { cookie }));
    expect(detail.revision).toBe(1);
  });

  it('recusa documento profundo demais, com nós demais ou grande demais (S4)', async () => {
    const { app, cookie } = await signedInNotes();
    const page = await createPage(app, cookie, { title: 'Limites' });
    const pageId = idOf(page);

    // Profundidade 8 é o teto: sete aninhamentos mais o bloco de dentro passam.
    expect((await saveContent(app, cookie, pageId, 1, nestedDoc(7))).status).toBe(200);
    // Um nível a mais falha na estrutura do contrato, antes de qualquer percurso.
    const tooDeep = await saveContent(app, cookie, pageId, 2, nestedDoc(8));
    expect(tooDeep.status).toBe(400);
    expect((await readError(tooDeep)).code).toBe('validation_error');

    // Só o bloco, sem texto, para o corpo ficar abaixo de 512 KiB: aqui o limite é o de nós.
    const tooManyNodes = {
      type: 'doc',
      attrs: { version: 1 },
      content: Array.from({ length: 5_001 }, () => ({
        type: 'paragraph',
        attrs: { blockId: randomUUID() },
      })),
    };
    expect((await saveContent(app, cookie, pageId, 2, tooManyNodes)).status).toBe(400);

    // Acima de 512 KiB (e abaixo do corpo de 1 MiB): o contrato recusa por tamanho.
    const huge = {
      type: 'doc',
      attrs: { version: 1 },
      content: Array.from({ length: 800 }, () => ({
        type: 'imageBlock',
        attrs: {
          blockId: randomUUID(),
          fileId: randomUUID(),
          alt: 'a'.repeat(300),
          caption: 'c'.repeat(300),
        },
      })),
    };
    const tooBig = await saveContent(app, cookie, pageId, 2, huge);
    // A rota mede o documento antes do Zod e responde o `413` da tabela 5.1 (SEG-1-10).
    expect(tooBig.status).toBe(413);
    expect((await readError(tooBig)).code).toBe('payload_too_large');
    // Nada foi gravado pelas recusas: a revisão segue a da gravação válida.
    const detail = await readJson(await call(app, `${API}/pages/${pageId}`, { cookie }));
    expect(detail.revision).toBe(2);
  });
});

describe('proteções de alteração da fase 0', () => {
  it('exige Origin, X-Cupula-Request, JSON e sessão', async () => {
    const { app, cookie } = await signedInNotes();
    const page = await createPage(app, cookie, { title: 'Protegida' });
    const pageId = idOf(page);

    const withoutHeader = await call(app, `${API}/pages/${pageId}`, {
      method: 'PATCH',
      cookie,
      json: { title: 'x' },
      headers: { 'X-Cupula-Request': null },
    });
    expect(withoutHeader.status).toBe(403);

    const withoutOrigin = await call(app, `${API}/pages/${pageId}`, {
      method: 'PATCH',
      cookie,
      json: { title: 'x' },
      headers: { Origin: null },
    });
    expect(withoutOrigin.status).toBe(403);

    const wrongType = await call(app, `${API}/pages/${pageId}`, {
      method: 'PATCH',
      cookie,
      json: { title: 'x' },
      headers: { 'Content-Type': 'text/plain' },
    });
    expect(wrongType.status).toBe(415);

    expect((await call(app, `${API}/pages/${pageId}`, { method: 'DELETE' })).status).toBe(401);
    expect((await call(app, `${API}/pages`, { cookie })).status).toBe(200);

    // Sessão bloqueada responde 423 antes de chegar ao serviço.
    await call(app, `${API}/auth/lock`, { method: 'POST', cookie });
    expect((await call(app, `${API}/pages`, { cookie })).status).toBe(423);
  });
});

describe('versões', () => {
  it('cria, lista, detalha e restaura, gravando o `pre_restore`', async () => {
    const { app, cookie } = await signedInNotes();
    const page = await createPage(app, cookie, { title: 'Histórico' });
    const pageId = idOf(page);
    expect((await saveContent(app, cookie, pageId, 1, docWithText('primeira'))).status).toBe(200);
    expect((await saveContent(app, cookie, pageId, 2, docWithText('segunda'))).status).toBe(200);

    const created = await call(app, `${API}/pages/${pageId}/versions`, {
      cookie,
      json: { label: 'marco' },
    });
    expect(created.status).toBe(201);
    const version = await readJson(created);
    expect(version).toMatchObject({ kind: 'manual', label: 'marco', revision: 3, partial: false });
    const versionId = text(version.id);

    const listed = await readItems(await call(app, `${API}/pages/${pageId}/versions`, { cookie }));
    expect(listed.map((item) => item.kind).sort()).toEqual(['auto', 'manual']);
    // Resumos não carregam o documento.
    expect(listed[0]?.doc).toBeUndefined();

    const detail = await readJson(
      await call(app, `${API}/pages/${pageId}/versions/${versionId}`, { cookie }),
    );
    expect(detail).toMatchObject({ id: versionId, kind: 'manual' });
    expect(JSON.stringify(detail.doc)).toContain('segunda');

    // Revisão velha na restauração: 409 com a revisão atual e nada é gravado.
    const stale = await call(app, `${API}/pages/${pageId}/versions/${versionId}/restore`, {
      method: 'POST',
      cookie,
      json: { baseRevision: 1 },
    });
    expect(stale.status).toBe(409);
    expect((await readError(stale)).details).toMatchObject({ currentRevision: 3 });
    expect(
      await readItems(await call(app, `${API}/pages/${pageId}/versions`, { cookie })),
    ).toHaveLength(2);

    expect((await saveContent(app, cookie, pageId, 3, docWithText('terceira'))).status).toBe(200);
    const restored = await call(app, `${API}/pages/${pageId}/versions/${versionId}/restore`, {
      method: 'POST',
      cookie,
      json: { baseRevision: 4 },
    });
    expect(restored.status).toBe(200);
    const restoredBody = await readJson(restored);
    expect(restoredBody).toMatchObject({
      id: pageId,
      revision: 5,
      restoredData: false,
      partial: false,
    });
    expect(JSON.stringify(restoredBody.doc)).toContain('segunda');

    // O estado anterior vira `pre_restore`: restaurar é reversível.
    const afterRestore = await readItems(
      await call(app, `${API}/pages/${pageId}/versions`, { cookie }),
    );
    expect(afterRestore.map((item) => item.kind)).toContain('pre_restore');
  });

  it('fim de sessão cria versão automática só quando o documento mudou (REV-1-09)', async () => {
    const { app, cookie } = await signedInNotes();
    const page = await createPage(app, cookie, { title: 'Saída da tela' });
    const pageId = idOf(page);
    expect((await saveContent(app, cookie, pageId, 1, docWithText('primeira'))).status).toBe(200);

    const unchanged = await call(app, `${API}/pages/${pageId}/versions/session-end`, {
      method: 'POST',
      cookie,
    });
    expect(unchanged.status).toBe(200);
    expect(await readJson(unchanged)).toMatchObject({ version: null });

    // Gravação dentro da janela de 10 min não cria automática; o fim de sessão cria.
    expect((await saveContent(app, cookie, pageId, 2, docWithText('segunda'))).status).toBe(200);
    const created = await call(app, `${API}/pages/${pageId}/versions/session-end`, {
      method: 'POST',
      cookie,
    });
    expect(created.status).toBe(200);
    const body = await readJson(created);
    const version = record(body.version);
    expect(version).toMatchObject({ kind: 'auto', pageId });
    const detail = await readJson(
      await call(app, `${API}/pages/${pageId}/versions/${text(version.id)}`, { cookie }),
    );
    expect(JSON.stringify(detail.doc)).toContain('segunda');

    const again = await call(app, `${API}/pages/${pageId}/versions/session-end`, {
      method: 'POST',
      cookie,
    });
    expect(await readJson(again)).toMatchObject({ version: null });
  });

  it('pagina a lista por cursor e recusa versão de página na lixeira', async () => {
    const { app, cookie } = await signedInNotes();
    const page = await createPage(app, cookie, { title: 'Várias versões' });
    const pageId = idOf(page);
    for (const label of ['um', 'dois', 'três']) {
      expect(
        (
          await call(app, `${API}/pages/${pageId}/versions`, {
            cookie,
            json: { label },
          })
        ).status,
      ).toBe(201);
    }

    const first = await readJson(
      await call(app, `${API}/pages/${pageId}/versions?limit=2`, { cookie }),
    );
    expect(itemsOf(first.items)).toHaveLength(2);
    const cursor = text(first.nextCursor);
    const second = await readJson(
      await call(
        app,
        `${API}/pages/${pageId}/versions?limit=2&cursor=${encodeURIComponent(cursor)}`,
        { cookie },
      ),
    );
    expect(itemsOf(second.items)).toHaveLength(1);
    expect(second.nextCursor).toBeNull();

    const [newest] = itemsOf(first.items);
    const firstId = text(record(newest).id);
    await call(app, `${API}/pages/${pageId}`, { method: 'DELETE', cookie });
    // Listar a versão de uma página na lixeira ainda funciona (é o histórico dela).
    expect((await call(app, `${API}/pages/${pageId}/versions`, { cookie })).status).toBe(200);
    const blockedCreate = await call(app, `${API}/pages/${pageId}/versions`, {
      cookie,
      json: {},
    });
    expect(blockedCreate.status).toBe(409);
    const blockedRestore = await call(app, `${API}/pages/${pageId}/versions/${firstId}/restore`, {
      method: 'POST',
      cookie,
      json: { baseRevision: 1 },
    });
    expect(blockedRestore.status).toBe(409);
  });

  it('404 para página e versão inexistentes', async () => {
    const { app, cookie } = await signedInNotes();
    const page = await createPage(app, cookie, { title: 'Só uma' });
    const pageId = idOf(page);

    expect((await call(app, `${API}/pages/${MISSING_ID}/versions`, { cookie })).status).toBe(404);
    expect(
      (
        await call(app, `${API}/pages/${MISSING_ID}/versions`, {
          cookie,
          json: {},
        })
      ).status,
    ).toBe(404);
    expect(
      (await call(app, `${API}/pages/${pageId}/versions/${MISSING_ID}`, { cookie })).status,
    ).toBe(404);
    expect(
      (
        await call(app, `${API}/pages/${pageId}/versions/${MISSING_ID}/restore`, {
          method: 'POST',
          cookie,
          json: { baseRevision: 1 },
        })
      ).status,
    ).toBe(404);
    // Versão de outra página não é encontrada por este caminho.
    expect(
      (
        await call(app, `${API}/pages/${MISSING_ID}/versions/${MISSING_ID}/restore`, {
          method: 'POST',
          cookie,
          json: { baseRevision: 1 },
        })
      ).status,
    ).toBe(404);
  });
});

describe('OpenAPI e erros', () => {
  const PAGE_ROUTES: readonly (readonly [string, string])[] = [
    ['get', '/pages'],
    ['get', '/pages/favorites'],
    ['get', '/pages/recent'],
    ['get', '/pages/inbox'],
    ['get', '/pages/trash'],
    ['post', '/pages'],
    ['delete', '/pages/trash'],
    ['get', '/pages/{id}'],
    ['patch', '/pages/{id}'],
    ['put', '/pages/{id}/move'],
    ['patch', '/pages/{id}/content'],
    ['delete', '/pages/{id}'],
    ['post', '/pages/{id}/restore'],
    ['delete', '/pages/{id}/purge'],
    ['get', '/pages/{id}/versions'],
    ['post', '/pages/{id}/versions'],
    ['post', '/pages/{id}/versions/session-end'],
    ['get', '/pages/{id}/versions/{versionId}'],
    ['post', '/pages/{id}/versions/{versionId}/restore'],
  ];

  it('documenta todas as rotas de páginas e versões, com os parâmetros certos', async () => {
    const { app, cookie } = await signedInNotes({ includeOtherRoutes: true });
    const response = await call(app, `${API}/openapi.json`, { cookie });
    // Com as rotas da C2 também registradas: o documento inteiro gera (o `editorDocSchema`
    // não é percorrido pelo gerador; ver o comentário em `notes-doc.ts`).
    expect(response.status).toBe(200);
    const document = await readJson(response);
    const paths = record(document.paths);

    const documented = Object.entries(paths)
      .filter(([route]) => route.startsWith(`${API}/pages`))
      .flatMap(([route, operations]) =>
        Object.keys(record(operations)).map((method) => `${method} ${route}`),
      );
    // Todas as rotas desta tarefa estão no documento (as da C2 entram por cima).
    for (const [method, route] of PAGE_ROUTES) {
      expect(documented).toContain(`${method} ${API}${route}`);
    }
    // As estáticas de `page-links` vêm antes de `/pages/{id}` em `app.ts`.
    expect(documented).toContain(`get ${API}/pages/graph`);

    for (const [method, route] of PAGE_ROUTES) {
      const operation = record(record(paths[`${API}${route}`])[method]);
      expect(Object.keys(record(operation.responses)).length).toBeGreaterThan(1);
    }

    const versionGet = record(record(paths[`${API}/pages/{id}/versions/{versionId}`]).get);
    const versionParams = itemsOf(versionGet.parameters).map(record);
    expect(versionParams).toMatchObject([
      { name: 'id', in: 'path', required: true },
      { name: 'versionId', in: 'path', required: true },
    ]);

    // Corpo estrito do salvamento e resposta da restauração com os dois avisos.
    const contentPath = record(paths[`${API}/pages/{id}/content`]);
    const contentMedia = record(record(record(contentPath.patch).requestBody).content);
    const contentSchema = record(record(contentMedia['application/json']).schema);
    expect(contentSchema).toMatchObject({ type: 'object', additionalProperties: false });

    const restorePath = record(paths[`${API}/pages/{id}/versions/{versionId}/restore`]);
    const restoreResponses = record(record(restorePath.post).responses);
    const restoreMedia = record(
      record(record(restoreResponses['200']).content)['application/json'],
    );
    const restoreSchema = record(restoreMedia.schema);
    expect(restoreSchema.required).toEqual(expect.arrayContaining(['restoredData', 'partial']));
  });

  it('erros saem no envelope, sem pilha nem caminho de arquivo', async () => {
    const { app, cookie, logs } = await signedInNotes();
    const invalid = await call(app, `${API}/pages`, { cookie, json: { title: 123 } });
    expect(invalid.status).toBe(400);
    const raw = await invalid.text();
    expect(raw).not.toContain('stack');
    expect(raw).not.toMatch(/at .+\.ts:\d+/);
    expect(raw).not.toContain(process.cwd());

    // Nenhuma linha de log carrega pilha: o tratador só registra nome e código do erro.
    for (const line of logs) {
      expect(Object.keys(line.fields)).not.toContain('stack');
    }
  });
});

/** Objeto JSON para leitura dos testes, sem `as` (o mesmo padrão de `routes.test.ts`). */
function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

/** Lista JSON para leitura dos testes: `Array.isArray` sozinho alargaria para `any[]`. */
function itemsOf(value: unknown): unknown[] {
  const items: unknown[] = [];
  if (Array.isArray(value)) {
    for (const item of value) {
      items.push(item);
    }
  }
  return items;
}
