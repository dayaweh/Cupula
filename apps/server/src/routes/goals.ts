import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  goalCheckinInputSchema,
  goalCreateInputSchema,
  goalDeleteResultSchema,
  goalDetailSchema,
  goalListQuerySchema,
  goalListSchema,
  goalMilestoneCreateInputSchema,
  goalMilestoneOrderInputSchema,
  goalMilestoneUpdateInputSchema,
  goalOrderInputSchema,
  goalProgressSchema,
  goalUpdateInputSchema,
  idParamsSchema,
  idSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

/**
 * Rotas HTTP de metas (contrato da fase 4, seções 4.3, 5.2 e 6).
 *
 * A ordem de registro é a do contrato: `/goals/order` vem antes de `/goals/{id}`, e
 * `/goals/{id}/milestones/order` antes de `/goals/{id}/milestones/{milestoneId}`, senão
 * `order` seria lida como identificador.
 *
 * Nenhuma rota fala com o banco: leitura e escrita passam pelo `GoalsService`, que filtra
 * por usuário, confere `baseRevision` (409 com `details.currentRevision`) e devolve `404`
 * para meta, marco, check-in, hábito, nota ou área de outro usuário (6.2). O progresso
 * (percentual, status, projeção) é calculado no serviço, nunca aceito na entrada: os
 * schemas de entrada do contrato são estritos e não têm esses campos (6.1 e 6.6).
 *
 * O teto de metas, marcos e check-ins responde `409` pelo serviço, com mensagem fechada
 * (6.3); referência a meta de outro tipo responde `400`.
 */

const tags = ['goals'];

/** Rotas com o id do marco ou do registro no caminho. */
const goalMilestoneParamsSchema = z.strictObject({ id: idSchema, milestoneId: idSchema });
const goalCheckinParamsSchema = z.strictObject({ id: idSchema, checkinId: idSchema });

const goalList = createRoute({
  method: 'get',
  path: '/api/v1/goals',
  tags,
  summary: 'Lista as metas com o progresso resumido (filtro por status e arquivadas)',
  request: { query: goalListQuerySchema },
  responses: { 200: jsonContent(goalListSchema, 'Metas.'), default: errorResponse },
});

const goalCreate = createRoute({
  method: 'post',
  path: '/api/v1/goals',
  tags,
  summary: 'Cria uma meta (numérica, sim/não ou por marcos; manual ou por hábito)',
  request: { body: jsonBody(goalCreateInputSchema) },
  responses: { 201: jsonContent(goalDetailSchema, 'Meta criada.'), default: errorResponse },
});

const goalOrder = createRoute({
  method: 'put',
  path: '/api/v1/goals/order',
  tags,
  summary: 'Reordena as metas (lista completa de ids, na ordem final)',
  request: { body: jsonBody(goalOrderInputSchema) },
  responses: { 200: jsonContent(goalListSchema, 'Metas na nova ordem.'), default: errorResponse },
});

const goalGet = createRoute({
  method: 'get',
  path: '/api/v1/goals/{id}',
  tags,
  summary: 'Detalhe da meta, com marcos e registros de progresso',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(goalDetailSchema, 'Meta.'), default: errorResponse },
});

const goalUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/goals/{id}',
  tags,
  summary: 'Altera a meta com revisão otimista (409 com `details.currentRevision`)',
  request: { params: idParamsSchema, body: jsonBody(goalUpdateInputSchema) },
  responses: { 200: jsonContent(goalDetailSchema, 'Meta alterada.'), default: errorResponse },
});

const goalArchive = createRoute({
  method: 'post',
  path: '/api/v1/goals/{id}/archive',
  tags,
  summary: 'Arquiva a meta sem apagar o histórico',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(goalDetailSchema, 'Meta arquivada.'), default: errorResponse },
});

const goalUnarchive = createRoute({
  method: 'post',
  path: '/api/v1/goals/{id}/unarchive',
  tags,
  summary: 'Desarquiva a meta',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(goalDetailSchema, 'Meta desarquivada.'), default: errorResponse },
});

const goalComplete = createRoute({
  method: 'post',
  path: '/api/v1/goals/{id}/complete',
  tags,
  summary: 'Conclui a meta de sim/não ou por marcos (a numérica conclui ao atingir)',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(goalDetailSchema, 'Meta concluída.'), default: errorResponse },
});

const goalReopen = createRoute({
  method: 'post',
  path: '/api/v1/goals/{id}/reopen',
  tags,
  summary: 'Reabre uma meta concluída',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(goalDetailSchema, 'Meta reaberta.'), default: errorResponse },
});

const goalProgress = createRoute({
  method: 'get',
  path: '/api/v1/goals/{id}/progress',
  tags,
  summary: 'Série real, reta ideal, projeção e status da meta',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(goalProgressSchema, 'Progresso da meta.'), default: errorResponse },
});

const goalCheckinAdd = createRoute({
  method: 'post',
  path: '/api/v1/goals/{id}/checkins',
  tags,
  summary: 'Registra o progresso manual do dia (só meta numérica manual)',
  request: { params: idParamsSchema, body: jsonBody(goalCheckinInputSchema) },
  responses: {
    200: jsonContent(goalDetailSchema, 'Meta com o registro novo.'),
    default: errorResponse,
  },
});

const goalCheckinRemove = createRoute({
  method: 'delete',
  path: '/api/v1/goals/{id}/checkins/{checkinId}',
  tags,
  summary: 'Apaga um registro de progresso da meta',
  request: { params: goalCheckinParamsSchema },
  responses: {
    200: jsonContent(goalDetailSchema, 'Meta sem o registro.'),
    default: errorResponse,
  },
});

const goalMilestoneAdd = createRoute({
  method: 'post',
  path: '/api/v1/goals/{id}/milestones',
  tags,
  summary: 'Cria um marco da meta (título e data opcional)',
  request: { params: idParamsSchema, body: jsonBody(goalMilestoneCreateInputSchema) },
  responses: {
    200: jsonContent(goalDetailSchema, 'Meta com o marco novo.'),
    default: errorResponse,
  },
});

const goalMilestoneOrder = createRoute({
  method: 'put',
  path: '/api/v1/goals/{id}/milestones/order',
  tags,
  summary: 'Reordena os marcos da meta (lista completa de ids, na ordem final)',
  request: { params: idParamsSchema, body: jsonBody(goalMilestoneOrderInputSchema) },
  responses: {
    200: jsonContent(goalDetailSchema, 'Meta com os marcos na nova ordem.'),
    default: errorResponse,
  },
});

const goalMilestoneUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/goals/{id}/milestones/{milestoneId}',
  tags,
  summary: 'Altera o título, a data ou a conclusão do marco',
  request: { params: goalMilestoneParamsSchema, body: jsonBody(goalMilestoneUpdateInputSchema) },
  responses: {
    200: jsonContent(goalDetailSchema, 'Meta com o marco alterado.'),
    default: errorResponse,
  },
});

const goalMilestoneRemove = createRoute({
  method: 'delete',
  path: '/api/v1/goals/{id}/milestones/{milestoneId}',
  tags,
  summary: 'Apaga um marco da meta',
  request: { params: goalMilestoneParamsSchema },
  responses: {
    200: jsonContent(goalDetailSchema, 'Meta sem o marco.'),
    default: errorResponse,
  },
});

const goalDelete = createRoute({
  method: 'delete',
  path: '/api/v1/goals/{id}',
  tags,
  summary: 'Exclui a meta (exclusão lógica, com desfazer)',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(goalDeleteResultSchema, 'Meta excluída.'),
    default: errorResponse,
  },
});

/** Registro das rotas de metas, na ordem do contrato (`/order` antes de `{id}`). */
export function registerGoalRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(goalList, (c) =>
    c.json(vault.services.goals.list(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(goalCreate, (c) =>
    c.json(vault.services.goals.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  // `/goals/order` antes de `/goals/{id}`: `order` não é um id.
  app.openapi(goalOrder, (c) =>
    c.json(vault.services.goals.reorder(ctxOf(c, vault), c.req.valid('json')), 200),
  );

  app.openapi(goalGet, (c) =>
    c.json(vault.services.goals.get(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(goalUpdate, (c) =>
    c.json(
      vault.services.goals.update(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('json')),
      200,
    ),
  );
  app.openapi(goalArchive, (c) =>
    c.json(vault.services.goals.archive(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(goalUnarchive, (c) =>
    c.json(vault.services.goals.unarchive(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(goalComplete, (c) =>
    c.json(vault.services.goals.complete(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(goalReopen, (c) =>
    c.json(vault.services.goals.reopen(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(goalProgress, (c) =>
    c.json(vault.services.goals.progress(ctxOf(c, vault), c.req.valid('param').id), 200),
  );

  app.openapi(goalCheckinAdd, (c) =>
    c.json(
      vault.services.goals.addCheckin(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      200,
    ),
  );
  app.openapi(goalCheckinRemove, (c) =>
    c.json(
      vault.services.goals.removeCheckin(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('param').checkinId,
      ),
      200,
    ),
  );

  app.openapi(goalMilestoneAdd, (c) =>
    c.json(
      vault.services.goals.addMilestone(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      200,
    ),
  );
  // `/milestones/order` antes de `/milestones/{milestoneId}`: `order` não é um id.
  app.openapi(goalMilestoneOrder, (c) =>
    c.json(
      vault.services.goals.reorderMilestones(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      200,
    ),
  );
  app.openapi(goalMilestoneUpdate, (c) =>
    c.json(
      vault.services.goals.updateMilestone(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('param').milestoneId,
        c.req.valid('json'),
      ),
      200,
    ),
  );
  app.openapi(goalMilestoneRemove, (c) =>
    c.json(
      vault.services.goals.removeMilestone(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('param').milestoneId,
      ),
      200,
    ),
  );

  app.openapi(goalDelete, (c) => {
    vault.services.goals.remove(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });
}
