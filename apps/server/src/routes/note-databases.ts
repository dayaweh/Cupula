import { createRoute } from '@hono/zod-openapi';
import {
  cursorQuerySchema,
  noteDbBlockParamsSchema,
  noteDbFieldListSchema,
  noteDbFieldReplaceInputSchema,
  noteDbRowInputSchema,
  noteDbRowListSchema,
  noteDbRowParamsSchema,
  noteDbRowSchema,
  noteDbRowUpdateInputSchema,
  okSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

/**
 * Banco de dados do bloco (contrato da fase 1, seções 2.3, 4.5, 5.3 e 9.3 C2).
 *
 * Campos e linhas vivem em tabelas próprias, ligados por `(page_id, block_id)`; o documento
 * guarda só a configuração de exibição (2.3) e editar célula não regrava a nota. O
 * `blockId` precisa existir no documento como `databaseBlock`: bloco inexistente dá `404`,
 * bloco de outro tipo dá `400` (decisão da B4, seção 4.5).
 *
 * A escrita passa pelo `NoteDatabasesService`, que usa `core.transaction` — nada desta área
 * entra no `activity_log` (2.8).
 */

const tags = ['pages'];

const fieldListRoute = createRoute({
  method: 'get',
  path: '/api/v1/pages/{id}/databases/{blockId}/fields',
  tags,
  summary: 'Campos do bloco de banco de dados',
  description: 'Lista curta (até 30 campos), devolvida inteira e sem paginação.',
  request: { params: noteDbBlockParamsSchema },
  responses: {
    200: jsonContent(noteDbFieldListSchema, 'Campos do bloco.'),
    default: errorResponse,
  },
});

const fieldReplaceRoute = createRoute({
  method: 'put',
  path: '/api/v1/pages/{id}/databases/{blockId}/fields',
  tags,
  summary: 'Substitui a definição e a ordem dos campos do bloco',
  description: 'Um `mutate` só para o bloco inteiro; campo ausente do corpo é aposentado.',
  request: { params: noteDbBlockParamsSchema, body: jsonBody(noteDbFieldReplaceInputSchema) },
  responses: {
    200: jsonContent(noteDbFieldListSchema, 'Campos do bloco na nova definição.'),
    default: errorResponse,
  },
});

const rowListRoute = createRoute({
  method: 'get',
  path: '/api/v1/pages/{id}/databases/{blockId}/rows',
  tags,
  summary: 'Linhas do bloco, paginadas por cursor',
  request: { params: noteDbBlockParamsSchema, query: cursorQuerySchema },
  responses: {
    200: jsonContent(noteDbRowListSchema, 'Linhas do bloco.'),
    default: errorResponse,
  },
});

const rowCreateRoute = createRoute({
  method: 'post',
  path: '/api/v1/pages/{id}/databases/{blockId}/rows',
  tags,
  summary: 'Cria uma linha no bloco',
  request: { params: noteDbBlockParamsSchema, body: jsonBody(noteDbRowInputSchema) },
  responses: {
    201: jsonContent(noteDbRowSchema, 'Linha criada.'),
    default: errorResponse,
  },
});

const rowUpdateRoute = createRoute({
  method: 'patch',
  path: '/api/v1/pages/{id}/databases/{blockId}/rows/{rowId}',
  tags,
  summary: 'Altera valores e/ou a posição de uma linha',
  request: {
    params: noteDbRowParamsSchema,
    body: jsonBody(noteDbRowUpdateInputSchema),
  },
  responses: {
    200: jsonContent(noteDbRowSchema, 'Linha alterada.'),
    default: errorResponse,
  },
});

const rowDeleteRoute = createRoute({
  method: 'delete',
  path: '/api/v1/pages/{id}/databases/{blockId}/rows/{rowId}',
  tags,
  summary: 'Exclui uma linha do bloco',
  request: { params: noteDbRowParamsSchema },
  responses: {
    200: jsonContent(okSchema, 'Linha excluída.'),
    default: errorResponse,
  },
});

export function registerNoteDatabaseRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(fieldListRoute, (c) => {
    const { id, blockId } = c.req.valid('param');
    return c.json(vault.services.noteDatabases.listFields(ctxOf(c, vault), id, blockId), 200);
  });

  app.openapi(fieldReplaceRoute, (c) => {
    const { id, blockId } = c.req.valid('param');
    return c.json(
      vault.services.noteDatabases.replaceFields(ctxOf(c, vault), id, blockId, c.req.valid('json')),
      200,
    );
  });

  app.openapi(rowListRoute, (c) => {
    const { id, blockId } = c.req.valid('param');
    return c.json(
      vault.services.noteDatabases.listRows(ctxOf(c, vault), id, blockId, c.req.valid('query')),
      200,
    );
  });

  app.openapi(rowCreateRoute, (c) => {
    const { id, blockId } = c.req.valid('param');
    return c.json(
      vault.services.noteDatabases.createRow(ctxOf(c, vault), id, blockId, c.req.valid('json')),
      201,
    );
  });

  app.openapi(rowUpdateRoute, (c) => {
    const { id, blockId, rowId } = c.req.valid('param');
    return c.json(
      vault.services.noteDatabases.updateRow(
        ctxOf(c, vault),
        id,
        blockId,
        rowId,
        c.req.valid('json'),
      ),
      200,
    );
  });

  app.openapi(rowDeleteRoute, (c) => {
    const { id, blockId, rowId } = c.req.valid('param');
    vault.services.noteDatabases.deleteRow(ctxOf(c, vault), id, blockId, rowId);
    return c.json(OK, 200);
  });
}
