import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  idParamsSchema,
  idSchema,
  projectAgendaQueryInputSchema,
  projectAgendaSchema,
  projectAreaInputSchema,
  projectBoardSchema,
  projectCreateInputSchema,
  projectDeleteResultSchema,
  projectDetailSchema,
  projectListQuerySchema,
  projectListSchema,
  projectMilestoneCreateInputSchema,
  projectMilestoneUpdateInputSchema,
  projectOverviewSchema,
  projectStatusCreateInputSchema,
  projectStatusDeleteQuerySchema,
  projectStatusListQuerySchema,
  projectStatusListSchema,
  projectStatusOrderInputSchema,
  projectStatusSchema,
  projectStatusUpdateInputSchema,
  projectTaskPageSchema,
  projectTasksQuerySchema,
  projectTasksSchema,
  projectUpdateInputSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

/**
 * Rotas HTTP de projetos, status e marcos (contrato da fase 6, seções 2.2 a 2.6, 5.2 e 5.3).
 *
 * A ordem de registro é a do contrato: as rotas estáticas (`/projects/statuses`,
 * `/projects/statuses/order` e `/projects/overview`) vêm antes de `/projects/{id}`, como
 * `/tasks/today` na fase 2 (5.3).
 *
 * Nenhuma rota fala com o banco: leitura e escrita passam pelo `ProjectsService`, pelo
 * `ProjectStatusesService` e pelo `CupolasService`, que conferem a **cúpula** em
 * `resolveAccess` e devolvem `404` para id de quem não é membro (nunca `403`). Progresso,
 * contadores, atraso, `closedAt` e o objeto de status são calculados no serviço: nenhum
 * deles entra pela escrita (5.7).
 */

const tags = ['projects'];

/** `GET /projects` devolve o quadro (`view=board`) ou a lista achatada (5.3). */
const projectViewSchema = z.union([projectBoardSchema, projectListSchema]);

const projectList = createRoute({
  method: 'get',
  path: '/api/v1/projects',
  tags,
  summary: 'Quadro, lista ou arquivo de projetos de uma cúpula (ausente = pessoal)',
  request: { query: projectListQuerySchema },
  responses: {
    200: jsonContent(projectViewSchema, 'Quadro, lista ou arquivo de projetos.'),
    default: errorResponse,
  },
});

const projectCreate = createRoute({
  method: 'post',
  path: '/api/v1/projects',
  tags,
  summary: 'Cria um projeto; `pageId` liga a nota e `lifeAreaId` grava a área do criador',
  request: { body: jsonBody(projectCreateInputSchema) },
  responses: {
    201: jsonContent(projectDetailSchema, 'Projeto criado.'),
    default: errorResponse,
  },
});

const projectGet = createRoute({
  method: 'get',
  path: '/api/v1/projects/{id}',
  tags,
  summary: 'Detalhe do projeto, com progresso, contadores, marcos, nota e área de quem vê',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(projectDetailSchema, 'Projeto.'), default: errorResponse },
});

const statusList = createRoute({
  method: 'get',
  path: '/api/v1/projects/statuses',
  tags,
  summary: 'Lista os status da cúpula na ordem das colunas (ausente = pessoal)',
  request: { query: projectStatusListQuerySchema },
  responses: {
    200: jsonContent(projectStatusListSchema, 'Status da cúpula.'),
    default: errorResponse,
  },
});

const statusCreate = createRoute({
  method: 'post',
  path: '/api/v1/projects/statuses',
  tags,
  summary: 'Cria um status (nome, tipo fixo e paleta); a posição é o fim da lista',
  request: { body: jsonBody(projectStatusCreateInputSchema) },
  responses: { 201: jsonContent(projectStatusSchema, 'Status criado.'), default: errorResponse },
});

const statusOrder = createRoute({
  method: 'put',
  path: '/api/v1/projects/statuses/order',
  tags,
  summary: 'Reordena os status da cúpula (lista completa de ids, numa escrita só)',
  request: { body: jsonBody(projectStatusOrderInputSchema) },
  responses: {
    200: jsonContent(projectStatusListSchema, 'Status na nova ordem.'),
    default: errorResponse,
  },
});

const statusUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/projects/statuses/{id}',
  tags,
  summary: 'Altera nome e paleta do status com revisão otimista (o tipo nunca muda)',
  request: { params: idParamsSchema, body: jsonBody(projectStatusUpdateInputSchema) },
  responses: { 200: jsonContent(projectStatusSchema, 'Status alterado.'), default: errorResponse },
});

const statusDelete = createRoute({
  method: 'delete',
  path: '/api/v1/projects/statuses/{id}',
  tags,
  summary: 'Exclui o status, movendo os projetos para `moveTo` quando houver',
  request: { params: idParamsSchema, query: projectStatusDeleteQuerySchema },
  responses: {
    200: jsonContent(projectStatusListSchema, 'Status restantes da cúpula.'),
    default: errorResponse,
  },
});

const projectUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/projects/{id}',
  tags,
  summary: 'Edita o projeto com revisão otimista; status e `pageId` mudam aqui',
  request: { params: idParamsSchema, body: jsonBody(projectUpdateInputSchema) },
  responses: { 200: jsonContent(projectDetailSchema, 'Projeto alterado.'), default: errorResponse },
});

const projectArea = createRoute({
  method: 'put',
  path: '/api/v1/projects/{id}/area',
  tags,
  summary: 'Grava a área da vida do **próprio** membro (qualquer papel)',
  request: { params: idParamsSchema, body: jsonBody(projectAreaInputSchema) },
  responses: {
    200: jsonContent(projectDetailSchema, 'Projeto com a área de quem pediu.'),
    default: errorResponse,
  },
});

const projectDelete = createRoute({
  method: 'delete',
  path: '/api/v1/projects/{id}',
  tags,
  summary: 'Apaga o projeto (dono): tarefas para Avulsas e nota de volta a pessoal',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(projectDeleteResultSchema, 'Projeto excluído.'),
    default: errorResponse,
  },
});

const projectMilestoneParamsSchema = z.strictObject({ id: idSchema, milestoneId: idSchema });

const projectOverview = createRoute({
  method: 'get',
  path: '/api/v1/projects/overview',
  tags,
  summary: 'Até três projetos ativos e os próximos prazos/marcos de 30 dias',
  responses: {
    200: jsonContent(projectOverviewSchema, 'Cartão da Início.'),
    default: errorResponse,
  },
});

const projectTaskList = createRoute({
  method: 'get',
  path: '/api/v1/projects/tasks',
  tags,
  summary: 'Visão "Tarefas": todas as tarefas visíveis, por projeto e com "Avulsas" no fim',
  description:
    'Sem `cupolaId`, vale todas as cúpulas acessíveis (o workspace). Paginada por cursor, com ' +
    'a ordem do grupo (projeto) e a posição da tarefa; "Avulsas" fecha a lista (2.10 e 5.3).',
  request: { query: projectTasksQuerySchema },
  responses: {
    200: jsonContent(projectTaskPageSchema, 'Página de tarefas da visão.'),
    default: errorResponse,
  },
});

const projectTasks = createRoute({
  method: 'get',
  path: '/api/v1/projects/{id}/tasks',
  tags,
  summary: 'Tarefas de primeiro nível agrupadas por marco e "Sem marco" no fim',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(projectTasksSchema, 'Tarefas do projeto por marco.'),
    default: errorResponse,
  },
});

const projectAgenda = createRoute({
  method: 'get',
  path: '/api/v1/projects/{id}/agenda',
  tags,
  summary: 'Marcadores, tarefas com data e blocos do projeto (janela de 62 dias)',
  request: { params: idParamsSchema, query: projectAgendaQueryInputSchema },
  responses: {
    200: jsonContent(projectAgendaSchema, 'Agenda do projeto.'),
    default: errorResponse,
  },
});

const projectMilestoneAdd = createRoute({
  method: 'post',
  path: '/api/v1/projects/{id}/milestones',
  tags,
  summary: 'Cria um marco do projeto (nome e data obrigatórios)',
  request: { params: idParamsSchema, body: jsonBody(projectMilestoneCreateInputSchema) },
  responses: {
    200: jsonContent(projectDetailSchema, 'Projeto com o marco novo.'),
    default: errorResponse,
  },
});

const projectMilestoneUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/projects/{id}/milestones/{milestoneId}',
  tags,
  summary: 'Edita o marco com revisão otimista',
  request: {
    params: projectMilestoneParamsSchema,
    body: jsonBody(projectMilestoneUpdateInputSchema),
  },
  responses: {
    200: jsonContent(projectDetailSchema, 'Projeto com o marco alterado.'),
    default: errorResponse,
  },
});

const projectMilestoneRemove = createRoute({
  method: 'delete',
  path: '/api/v1/projects/{id}/milestones/{milestoneId}',
  tags,
  summary: 'Apaga o marco; as tarefas voltam para "Sem marco"',
  request: { params: projectMilestoneParamsSchema },
  responses: {
    200: jsonContent(projectDetailSchema, 'Projeto sem o marco.'),
    default: errorResponse,
  },
});

/** Registro das rotas de projetos, na ordem do contrato (estáticas antes de `{id}`). */
export function registerProjectRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(projectList, (c) => {
    const query = c.req.valid('query');
    const filters = {
      ...(query.statusKind === undefined ? {} : { statusKind: query.statusKind }),
      ...(query.areaId === undefined ? {} : { areaId: query.areaId }),
      ...(query.due === undefined ? {} : { due: query.due }),
      ...(query.q === undefined ? {} : { q: query.q }),
    };
    const ctx = ctxOf(c, vault);
    if (query.view === 'board') {
      return c.json(vault.services.projects.board(ctx, query.cupolaId, filters), 200);
    }
    if (query.view === 'archive') {
      return c.json(vault.services.projects.archive(ctx, query.cupolaId, filters), 200);
    }
    return c.json(vault.services.projects.list(ctx, query.cupolaId, filters), 200);
  });

  app.openapi(projectCreate, (c) =>
    c.json(vault.services.projects.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );

  app.openapi(statusList, (c) =>
    c.json(
      vault.services.projectStatuses.list(ctxOf(c, vault), c.req.valid('query').cupolaId),
      200,
    ),
  );
  app.openapi(statusCreate, (c) =>
    c.json(vault.services.projectStatuses.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  // `/projects/statuses/order` antes de `/projects/statuses/{id}`: `order` não é um id.
  app.openapi(statusOrder, (c) => {
    const { cupolaId, ids } = c.req.valid('json');
    return c.json(vault.services.projectStatuses.reorder(ctxOf(c, vault), cupolaId, ids), 200);
  });
  app.openapi(statusUpdate, (c) => {
    const { id } = c.req.valid('param');
    const { baseRevision, name, palette } = c.req.valid('json');
    return c.json(
      vault.services.projectStatuses.update(ctxOf(c, vault), id, baseRevision, {
        ...(name === undefined ? {} : { name }),
        ...(palette === undefined ? {} : { palette }),
      }),
      200,
    );
  });
  app.openapi(statusDelete, (c) => {
    const ctx = ctxOf(c, vault);
    const statusId = c.req.valid('param').id;
    // O status diz a própria cúpula (5.2); não há mais varredura de `cupolas.list` aqui.
    const status = vault.services.projectStatuses.get(ctx, statusId);
    vault.services.projectStatuses.remove(ctx, statusId, c.req.valid('query').moveTo ?? null);
    return c.json(vault.services.projectStatuses.list(ctx, status.cupolaId), 200);
  });

  // `/projects/overview` antes de `/projects/{id}`: `overview` não é um id.
  app.openapi(projectOverview, (c) =>
    c.json(vault.services.projects.overview(ctxOf(c, vault)), 200),
  );

  // `/projects/tasks` também é estática e vem antes de `/projects/{id}` (5.3).
  app.openapi(projectTaskList, (c) =>
    c.json(vault.services.projects.allTasks(ctxOf(c, vault), c.req.valid('query')), 200),
  );

  app.openapi(projectGet, (c) =>
    c.json(vault.services.projects.get(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(projectUpdate, (c) => {
    const { id } = c.req.valid('param');
    const { baseRevision, ...patch } = c.req.valid('json');
    return c.json(vault.services.projects.update(ctxOf(c, vault), id, baseRevision, patch), 200);
  });
  app.openapi(projectArea, (c) =>
    c.json(
      vault.services.projects.setArea(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json').lifeAreaId,
      ),
      200,
    ),
  );
  app.openapi(projectDelete, (c) => {
    vault.services.projects.remove(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });

  app.openapi(projectTasks, (c) =>
    c.json(vault.services.projects.tasks(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(projectAgenda, (c) => {
    const { from, to } = c.req.valid('query');
    return c.json(
      vault.services.projects.agenda(ctxOf(c, vault), c.req.valid('param').id, { from, to }),
      200,
    );
  });

  app.openapi(projectMilestoneAdd, (c) => {
    const { id } = c.req.valid('param');
    const ctx = ctxOf(c, vault);
    vault.services.projects.addMilestone(ctx, id, c.req.valid('json'));
    return c.json(vault.services.projects.get(ctx, id), 200);
  });
  app.openapi(projectMilestoneUpdate, (c) => {
    const { id, milestoneId } = c.req.valid('param');
    const { baseRevision, title, day } = c.req.valid('json');
    const ctx = ctxOf(c, vault);
    vault.services.projects.updateMilestone(ctx, id, milestoneId, baseRevision, {
      ...(title === undefined ? {} : { title }),
      ...(day === undefined ? {} : { day }),
    });
    return c.json(vault.services.projects.get(ctx, id), 200);
  });
  app.openapi(projectMilestoneRemove, (c) => {
    const { id, milestoneId } = c.req.valid('param');
    const ctx = ctxOf(c, vault);
    vault.services.projects.removeMilestone(ctx, id, milestoneId);
    return c.json(vault.services.projects.get(ctx, id), 200);
  });
}
