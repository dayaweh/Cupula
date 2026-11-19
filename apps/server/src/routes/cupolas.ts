import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  cupolaCreateInputSchema,
  cupolaDeleteResultSchema,
  cupolaListSchema,
  cupolaMemberListSchema,
  cupolaMemberRoleInputSchema,
  cupolaMemberSchema,
  cupolaRenameInputSchema,
  cupolaSummarySchema,
  idParamsSchema,
  idSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

/**
 * Rotas HTTP de cúpulas (contrato da fase 6, seções 2.1, 5.1 e 6.7).
 *
 * A ordem é a do contrato: `/cupolas/{id}/members` vem antes de `/cupolas/{id}`, senão
 * `members` seria lida como identificador. Nenhuma rota fala com o banco: leitura e escrita
 * passam pelo `CupolasService`, que resolve o papel em `cupola_members` e devolve `404` para
 * cúpula de quem não é membro (nunca `403`, para não confirmar a existência).
 *
 * Sem `POST /cupolas/{id}/members`: convite real não entra nesta fase (5.1). As rotas de
 * papel existem para o dia em que houver membro (importação/teste) e para a fase de
 * multiusuário; o dono nunca é rebaixado nem removido.
 */

const tags = ['cupolas'];

/** Rotas com o id do membro no caminho: `userId` é o membro, não o dono dos dados. */
const cupolaMemberParamsSchema = z.strictObject({ id: idSchema, userId: idSchema });

const cupolaList = createRoute({
  method: 'get',
  path: '/api/v1/cupolas',
  tags,
  summary: 'Lista as cúpulas da pessoa, a pessoal primeiro, com papel e contadores',
  responses: { 200: jsonContent(cupolaListSchema, 'Cúpulas.'), default: errorResponse },
});

const cupolaCreate = createRoute({
  method: 'post',
  path: '/api/v1/cupolas',
  tags,
  summary: 'Cria uma cúpula com o dono e os seis status padrão',
  request: { body: jsonBody(cupolaCreateInputSchema) },
  responses: {
    201: jsonContent(cupolaSummarySchema, 'Cúpula criada.'),
    default: errorResponse,
  },
});

const cupolaGet = createRoute({
  method: 'get',
  path: '/api/v1/cupolas/{id}',
  tags,
  summary: 'Detalhe da cúpula, com papel e contadores',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(cupolaSummarySchema, 'Cúpula.'), default: errorResponse },
});

const cupolaRename = createRoute({
  method: 'patch',
  path: '/api/v1/cupolas/{id}',
  tags,
  summary: 'Renomeia a cúpula com revisão otimista (409 com `details.currentRevision`)',
  request: { params: idParamsSchema, body: jsonBody(cupolaRenameInputSchema) },
  responses: {
    200: jsonContent(cupolaSummarySchema, 'Cúpula renomeada.'),
    default: errorResponse,
  },
});

const cupolaDelete = createRoute({
  method: 'delete',
  path: '/api/v1/cupolas/{id}',
  tags,
  summary: 'Exclui a cúpula (não a pessoal; recusa cúpula com projeto vivo)',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(cupolaDeleteResultSchema, 'Cúpula excluída.'),
    default: errorResponse,
  },
});

const cupolaMembers = createRoute({
  method: 'get',
  path: '/api/v1/cupolas/{id}/members',
  tags,
  summary: 'Lista os membros com papel, inclusive o dono',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(cupolaMemberListSchema, 'Membros da cúpula.'),
    default: errorResponse,
  },
});

const cupolaMemberRole = createRoute({
  method: 'patch',
  path: '/api/v1/cupolas/{id}/members/{userId}',
  tags,
  summary: 'Muda o papel do membro (dono; o dono nunca é rebaixado)',
  request: { params: cupolaMemberParamsSchema, body: jsonBody(cupolaMemberRoleInputSchema) },
  responses: {
    200: jsonContent(cupolaMemberSchema, 'Membro com o papel novo.'),
    default: errorResponse,
  },
});

const cupolaMemberRemove = createRoute({
  method: 'delete',
  path: '/api/v1/cupolas/{id}/members/{userId}',
  tags,
  summary: 'Remove o membro (dono; nunca o dono da cúpula)',
  request: { params: cupolaMemberParamsSchema },
  responses: {
    200: jsonContent(cupolaDeleteResultSchema, 'Membro removido.'),
    default: errorResponse,
  },
});

/** Registro das rotas de cúpulas, na ordem do contrato (`members` antes de `{id}`). */
export function registerCupolaRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(cupolaList, (c) => c.json(vault.services.cupolas.list(ctxOf(c, vault)), 200));
  app.openapi(cupolaCreate, (c) =>
    c.json(vault.services.cupolas.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );

  app.openapi(cupolaMembers, (c) =>
    c.json(vault.services.cupolas.members(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(cupolaMemberRole, (c) => {
    const { id, userId } = c.req.valid('param');
    const { baseRevision, role } = c.req.valid('json');
    return c.json(
      vault.services.cupolas.setRole(ctxOf(c, vault), id, userId, role, baseRevision),
      200,
    );
  });
  app.openapi(cupolaMemberRemove, (c) => {
    const { id, userId } = c.req.valid('param');
    vault.services.cupolas.removeMember(ctxOf(c, vault), id, userId);
    return c.json(OK, 200);
  });

  app.openapi(cupolaGet, (c) =>
    c.json(vault.services.cupolas.get(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(cupolaRename, (c) => {
    const { id } = c.req.valid('param');
    const { baseRevision, name } = c.req.valid('json');
    return c.json(vault.services.cupolas.rename(ctxOf(c, vault), id, baseRevision, name), 200);
  });
  app.openapi(cupolaDelete, (c) => {
    vault.services.cupolas.remove(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });
}
