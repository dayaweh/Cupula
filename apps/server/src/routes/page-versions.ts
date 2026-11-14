import { createRoute } from '@hono/zod-openapi';
import {
  cursorQuerySchema,
  idParamsSchema,
  pageVersionCreateInputSchema,
  pageVersionDetailSchema,
  pageVersionListSchema,
  pageVersionParamsSchema,
  pageVersionRestoreInputSchema,
  pageVersionRestoreResultSchema,
  pageVersionSessionEndResultSchema,
  pageVersionSummarySchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent } from '../http.ts';

/**
 * Rotas HTTP de versões de página (contrato da fase 1, seções 5.2 e 9.3 C1).
 *
 * Os vínculos (`/pages/{id}/backlinks`) são da C2; aqui só o histórico: lista de resumos,
 * criação manual, detalhe e restauração. A restauração devolve o `PageDetail` mais os dois
 * avisos da seção 4.3 (`restoredData` e `partial`), no schema
 * `pageVersionRestoreResultSchema` de `@cupula/contracts`.
 */

const tags = ['page-versions'];

const versionList = createRoute({
  method: 'get',
  path: '/api/v1/pages/{id}/versions',
  tags,
  summary: 'Lista as versões da página (resumos, sem o documento; cursor)',
  request: { params: idParamsSchema, query: cursorQuerySchema },
  responses: { 200: jsonContent(pageVersionListSchema, 'Versões.'), default: errorResponse },
});

const versionCreate = createRoute({
  method: 'post',
  path: '/api/v1/pages/{id}/versions',
  tags,
  summary: 'Salva uma versão manual, com rótulo opcional',
  request: {
    params: idParamsSchema,
    body: jsonBody(pageVersionCreateInputSchema),
  },
  responses: {
    201: jsonContent(pageVersionSummarySchema, 'Versão criada.'),
    default: errorResponse,
  },
});

const versionGet = createRoute({
  method: 'get',
  path: '/api/v1/pages/{id}/versions/{versionId}',
  tags,
  summary: 'Detalhe da versão: documento e dados do bloco de banco de dados',
  request: { params: pageVersionParamsSchema },
  responses: { 200: jsonContent(pageVersionDetailSchema, 'Versão.'), default: errorResponse },
});

const versionRestore = createRoute({
  method: 'post',
  path: '/api/v1/pages/{id}/versions/{versionId}/restore',
  tags,
  summary: 'Restaura a versão (cria `pre_restore`; 409 com `details.currentRevision`)',
  request: {
    params: pageVersionParamsSchema,
    body: jsonBody(pageVersionRestoreInputSchema),
  },
  responses: {
    200: jsonContent(pageVersionRestoreResultSchema, 'Página restaurada.'),
    default: errorResponse,
  },
});

/**
 * `POST /pages/{id}/versions/session-end`: o retrato automático de "sair da tela" (seção 2.6,
 * REV-1-09). O servidor não sabe quando a pessoa fecha a nota; o cliente pede no `flush` de
 * saída e em `pagehide`/`visibilitychange`. Responde `version: null` quando nada mudou.
 */
const versionSessionEnd = createRoute({
  method: 'post',
  path: '/api/v1/pages/{id}/versions/session-end',
  tags,
  summary: 'Cria a versão automática de fim de sessão (nula quando o documento não mudou)',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(pageVersionSessionEndResultSchema, 'Versão de fim de sessão.'),
    default: errorResponse,
  },
});

/** Registro das rotas de versões. */
export function registerPageVersionRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(versionList, (c) => {
    const { cursor, limit } = c.req.valid('query');
    return c.json(
      vault.services.pageVersions.list(
        ctxOf(c, vault),
        c.req.valid('param').id,
        cursor === undefined ? { limit } : { cursor, limit },
      ),
      200,
    );
  });
  app.openapi(versionCreate, (c) => {
    const { label } = c.req.valid('json');
    return c.json(
      vault.services.pageVersions.create(
        ctxOf(c, vault),
        c.req.valid('param').id,
        label === undefined ? {} : { label },
      ),
      201,
    );
  });
  app.openapi(versionGet, (c) =>
    c.json(
      vault.services.pageVersions.get(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('param').versionId,
      ),
      200,
    ),
  );
  app.openapi(versionRestore, (c) =>
    c.json(
      vault.services.pageVersions.restore(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('param').versionId,
        c.req.valid('json'),
      ),
      200,
    ),
  );
  app.openapi(versionSessionEnd, (c) => {
    const version = vault.services.pageVersions.maybeSnapshot(
      ctxOf(c, vault),
      c.req.valid('param').id,
      { trigger: 'session_end' },
    );
    return c.json({ version }, 200);
  });
}
