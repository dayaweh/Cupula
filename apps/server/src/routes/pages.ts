import { createRoute } from '@hono/zod-openapi';
import type { Context, Next } from 'hono';
import {
  cursorQuerySchema,
  idParamsSchema,
  limitQuerySchema,
  NOTE_LIMITS,
  pageAttachedSchema,
  pageContentRequestSchema,
  pageContentResultSchema,
  pageCreateRequestSchema,
  pageDetailSchema,
  pageListQuerySchema,
  pageListSchema,
  pageMoveInputSchema,
  pagePurgeResultSchema,
  pageSummarySchema,
  pageTrashQuerySchema,
  pageTrashResultSchema,
  pageUpdateInputSchema,
  personMentionListSchema,
} from '@cupula/contracts';
import type { PageTrashResult } from '@cupula/contracts';
import { pageDocumentBytes, PayloadTooLargeError } from '@cupula/domain';
import { ctxOf } from '../env.ts';
import type { App, AppEnv, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent } from '../http.ts';

const tags = ['pages'];

const pageList = createRoute({
  method: 'get',
  path: '/api/v1/pages',
  tags,
  summary: 'Lista as páginas de um nível da árvore (cursor; sem `parentId` são as raízes)',
  request: { query: pageListQuerySchema },
  responses: { 200: jsonContent(pageListSchema, 'Páginas.'), default: errorResponse },
});

const pageFavorites = createRoute({
  method: 'get',
  path: '/api/v1/pages/favorites',
  tags,
  summary: 'Lista as páginas favoritas',
  request: { query: cursorQuerySchema },
  responses: { 200: jsonContent(pageListSchema, 'Páginas favoritas.'), default: errorResponse },
});

const pageRecent = createRoute({
  method: 'get',
  path: '/api/v1/pages/recent',
  tags,
  summary: 'Lista as páginas editadas recentemente (por `content_updated_at`)',
  request: { query: limitQuerySchema },
  responses: { 200: jsonContent(pageListSchema, 'Páginas recentes.'), default: errorResponse },
});

const pageInbox = createRoute({
  method: 'get',
  path: '/api/v1/pages/inbox',
  tags,
  summary: 'Lista a Caixa de Entrada (capturas rápidas ainda não organizadas)',
  request: { query: cursorQuerySchema },
  responses: {
    200: jsonContent(pageListSchema, 'Capturas da Caixa de Entrada.'),
    default: errorResponse,
  },
});

const pageTrashList = createRoute({
  method: 'get',
  path: '/api/v1/pages/trash',
  tags,
  summary: 'Lista a lixeira (com `deletedAt` e `parentId`)',
  request: { query: pageTrashQuerySchema },
  responses: { 200: jsonContent(pageListSchema, 'Páginas na lixeira.'), default: errorResponse },
});

const pageCreate = createRoute({
  method: 'post',
  path: '/api/v1/pages',
  tags,
  summary: 'Cria uma página (com documento vazio, modelo ou documento enviado)',
  request: { body: jsonBody(pageCreateRequestSchema) },
  responses: { 201: jsonContent(pageDetailSchema, 'Página criada.'), default: errorResponse },
});

const pageEmptyTrash = createRoute({
  method: 'delete',
  path: '/api/v1/pages/trash',
  tags,
  summary: 'Esvazia a lixeira de vez',
  responses: {
    200: jsonContent(pagePurgeResultSchema, 'Contagens do que foi apagado.'),
    default: errorResponse,
  },
});

const pageGet = createRoute({
  method: 'get',
  path: '/api/v1/pages/{id}',
  tags,
  summary: 'Detalhe da página: metadados, documento, revisão e ancestrais',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(pageDetailSchema, 'Página.'), default: errorResponse },
});

const pageUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/pages/{id}',
  tags,
  summary: 'Altera os metadados da página (título, ícone, capa, favorito, fixado)',
  request: { params: idParamsSchema, body: jsonBody(pageUpdateInputSchema) },
  responses: { 200: jsonContent(pageSummarySchema, 'Página alterada.'), default: errorResponse },
});

const pageMove = createRoute({
  method: 'put',
  path: '/api/v1/pages/{id}/move',
  tags,
  summary: 'Move a página para outro pai e/ou posição (anti-ciclo)',
  request: { params: idParamsSchema, body: jsonBody(pageMoveInputSchema) },
  responses: { 200: jsonContent(pageSummarySchema, 'Página movida.'), default: errorResponse },
});

const pageContent = createRoute({
  method: 'patch',
  path: '/api/v1/pages/{id}/content',
  tags,
  summary: 'Salva o documento com revisão otimista (409 com `details.currentRevision`)',
  request: { params: idParamsSchema, body: jsonBody(pageContentRequestSchema) },
  responses: {
    200: jsonContent(pageContentResultSchema, 'Conteúdo salvo.'),
    default: errorResponse,
  },
});

const pageDelete = createRoute({
  method: 'delete',
  path: '/api/v1/pages/{id}',
  tags,
  summary: 'Move a página e a subárvore para a lixeira',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(pageTrashResultSchema, 'Páginas movidas para a lixeira.'),
    default: errorResponse,
  },
});

const pageRestore = createRoute({
  method: 'post',
  path: '/api/v1/pages/{id}/restore',
  tags,
  summary: 'Restaura a página e a subárvore da lixeira',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(pageDetailSchema, 'Página restaurada.'), default: errorResponse },
});

const pagePurge = createRoute({
  method: 'delete',
  path: '/api/v1/pages/{id}/purge',
  tags,
  summary: 'Exclui de vez uma página da lixeira e a subárvore',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(pagePurgeResultSchema, 'Contagens do que foi apagado.'),
    default: errorResponse,
  },
});

const pageAttached = createRoute({
  method: 'get',
  path: '/api/v1/pages/{id}/attached',
  tags,
  summary: 'Tarefas, eventos, lembretes, hábitos e metas presos à nota (até 50 de cada)',
  description:
    'Painel "itens desta nota" (fase 2, 2.13; fase 4, I5): lê `tasks.page_id`, `events.page_id` e, desde a fase 4, `habits.page_id` e `goals.page_id` — hábito e meta trazem `id`, `title`, `pageId` e `archived`, e o arquivado aparece marcado como a tarefa concluída. Os lembretes vêm de `entity_type` `page`. Item excluído logicamente não aparece. Nota de outro usuário responde 404 (6.6).',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(pageAttachedSchema, 'Itens presos à nota.'),
    default: errorResponse,
  },
});

const pageMentions = createRoute({
  method: 'get',
  path: '/api/v1/pages/{id}/mentions',
  tags,
  summary: 'Resolve os ids de pessoa do documento da nota (nome, foto e se foi apagada)',
  description:
    'Até 500 ids presentes no documento, só pessoa viva ou apagada do dono da nota. Nota de cúpula devolve lista vazia (2.7 e 6.4).',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(personMentionListSchema, 'Menções resolvidas.'),
    default: errorResponse,
  },
});

function documentOf(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  return Object.entries(value).find(([key]) => key === 'doc')?.[1];
}

function documentSizeGuard() {
  return async (c: Context<AppEnv>, next: Next) => {
    if (c.req.method === 'PATCH') {
      const bodyText = await c.req.text();
      if (Buffer.byteLength(bodyText, 'utf8') > NOTE_LIMITS.contentBytes) {
        let body: unknown;
        try {
          body = JSON.parse(bodyText);
        } catch {
          await next();
          return;
        }
        const doc = documentOf(body);
        if (doc !== undefined && pageDocumentBytes(doc) > NOTE_LIMITS.contentBytes) {
          throw new PayloadTooLargeError(`O documento passa de ${NOTE_LIMITS.contentBytes} bytes.`);
        }
      }
    }
    await next();
  };
}

export function registerPageRoutes(app: App, { vault }: RouteDeps): void {
  app.use('/api/v1/pages/:id/content', documentSizeGuard());

  app.openapi(pageList, (c) =>
    c.json(vault.services.pages.list(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(pageFavorites, (c) =>
    c.json(vault.services.pages.listFavorites(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(pageRecent, (c) =>
    c.json(vault.services.pages.listRecent(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(pageInbox, (c) =>
    c.json(vault.services.pages.listInbox(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(pageTrashList, (c) =>
    c.json(vault.services.pages.listTrash(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(pageCreate, (c) =>
    c.json(vault.services.pages.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  app.openapi(pageEmptyTrash, async (c) =>
    c.json(await vault.services.pages.emptyTrash(ctxOf(c, vault)), 200),
  );
  app.openapi(pageAttached, (c) =>
    c.json(vault.services.pages.attached(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(pageMentions, (c) =>
    c.json(vault.services.personMentions.mentions(ctxOf(c, vault), c.req.valid('param').id), 200),
  );

  app.openapi(pageGet, (c) =>
    c.json(vault.services.pages.get(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(pageUpdate, (c) =>
    c.json(
      vault.services.pages.update(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('json')),
      200,
    ),
  );
  app.openapi(pageMove, (c) =>
    c.json(
      vault.services.pages.move(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('json')),
      200,
    ),
  );
  app.openapi(pageContent, (c) =>
    c.json(
      vault.services.pages.saveContent(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      200,
    ),
  );
  app.openapi(pageDelete, (c) => {
    const { trashed } = vault.services.pages.trash(ctxOf(c, vault), c.req.valid('param').id);
    const result: PageTrashResult = { ok: true, trashed };
    return c.json(result, 200);
  });
  app.openapi(pageRestore, (c) =>
    c.json(vault.services.pages.restore(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(pagePurge, async (c) =>
    c.json(await vault.services.pages.purge(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
}
