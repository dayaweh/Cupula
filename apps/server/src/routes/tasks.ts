import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  daySchema,
  eventDetailSchema,
  idParamsSchema,
  taskCompleteInputSchema,
  taskCompleteResultSchema,
  taskCreateInputSchema,
  taskDeleteResultSchema,
  taskDetailSchema,
  taskFromChecklistInputSchema,
  taskLinkPageInputSchema,
  taskListQuerySchema,
  taskListSchema,
  taskMoveInputSchema,
  taskSummarySchema,
  taskTimeBlockInputSchema,
  taskTodaySchema,
  taskUpdateInputSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

/**
 * Rotas HTTP de tarefas (contrato da fase 2, seções 4.4, 5.3, 6.4 e 9.3 C2).
 *
 * A ordem de registro é a do contrato: as rotas estáticas (`/tasks/today` e
 * `/tasks/from-checklist`) vêm antes de `/tasks/{id}`, senão `today` seria lida como
 * identificador de tarefa.
 *
 * Nenhuma rota fala com o banco: leitura e escrita passam pelo `TasksService`, que já filtra
 * por usuário e confere `baseRevision`. Os erros tipados (`NotFoundError`, `ConflictError`,
 * `ValidationError`) viram o envelope HTTP no tratador único de `errors.ts` — inclusive o
 * `409` com `details.currentRevision` (2.8) e o `404` de item de outro usuário (6.6).
 *
 * `GET /tasks/today` resolve os dois blocos da tela em uma chamada (`TasksService.today`), e
 * `GET /tasks` pagina por cursor na chave `(prazo, prioridade, position, id)` (5.3).
 */

const tags = ['tasks'];

/** `GET /tasks/today` só aceita o dia; ausente, o serviço usa hoje no fuso do usuário. */
const taskTodayQuerySchema = z.strictObject({ date: daySchema.optional() });

const taskList = createRoute({
  method: 'get',
  path: '/api/v1/tasks',
  tags,
  summary: 'Lista as tarefas de uma visão (Hoje, Próximos, Atrasadas, Sem data ou todas)',
  description: 'Paginação por cursor na ordem `(prazo, prioridade, posição, id)`.',
  request: { query: taskListQuerySchema },
  responses: { 200: jsonContent(taskListSchema, 'Tarefas.'), default: errorResponse },
});

const taskToday = createRoute({
  method: 'get',
  path: '/api/v1/tasks/today',
  tags,
  summary: 'Tarefas do dia e atrasadas, em uma consulta (até 50 de cada)',
  request: { query: taskTodayQuerySchema },
  responses: {
    200: jsonContent(taskTodaySchema, 'Tarefas de hoje e atrasadas.'),
    default: errorResponse,
  },
});

const taskCreate = createRoute({
  method: 'post',
  path: '/api/v1/tasks',
  tags,
  summary: 'Cria uma tarefa (com prazo, prioridade, recorrência, subtarefa e nota)',
  request: { body: jsonBody(taskCreateInputSchema) },
  responses: { 201: jsonContent(taskDetailSchema, 'Tarefa criada.'), default: errorResponse },
});

const taskFromChecklist = createRoute({
  method: 'post',
  path: '/api/v1/tasks/from-checklist',
  tags,
  summary: 'Cria uma tarefa a partir de um item de checklist da nota, ligada a ela',
  request: { body: jsonBody(taskFromChecklistInputSchema) },
  responses: {
    201: jsonContent(taskDetailSchema, 'Tarefa criada a partir do item.'),
    default: errorResponse,
  },
});

const taskGet = createRoute({
  method: 'get',
  path: '/api/v1/tasks/{id}',
  tags,
  summary: 'Detalhe da tarefa, com notas, tags e subtarefas',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(taskDetailSchema, 'Tarefa.'), default: errorResponse },
});

const taskUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/tasks/{id}',
  tags,
  summary: 'Altera a tarefa com revisão otimista (409 com `details.currentRevision`)',
  request: { params: idParamsSchema, body: jsonBody(taskUpdateInputSchema) },
  responses: { 200: jsonContent(taskDetailSchema, 'Tarefa alterada.'), default: errorResponse },
});

const taskComplete = createRoute({
  method: 'post',
  path: '/api/v1/tasks/{id}/complete',
  tags,
  summary: 'Conclui a tarefa; com recorrência, ela volta aberta na próxima ocorrência',
  request: { params: idParamsSchema, body: jsonBody(taskCompleteInputSchema) },
  responses: {
    200: jsonContent(taskCompleteResultSchema, 'Tarefa concluída e próxima ocorrência.'),
    default: errorResponse,
  },
});

const taskReopen = createRoute({
  method: 'post',
  path: '/api/v1/tasks/{id}/reopen',
  tags,
  summary: 'Reabre uma tarefa concluída',
  request: { params: idParamsSchema, body: jsonBody(taskCompleteInputSchema) },
  responses: { 200: jsonContent(taskDetailSchema, 'Tarefa reaberta.'), default: errorResponse },
});

const taskMove = createRoute({
  method: 'post',
  path: '/api/v1/tasks/{id}/move',
  tags,
  summary: 'Reordena a tarefa antes de outra (ou no fim, com `beforeId` nulo)',
  request: { params: idParamsSchema, body: jsonBody(taskMoveInputSchema) },
  responses: { 200: jsonContent(taskSummarySchema, 'Tarefa reordenada.'), default: errorResponse },
});

const taskLinkPage = createRoute({
  method: 'put',
  path: '/api/v1/tasks/{id}/page',
  tags,
  summary: 'Liga ou desliga a nota da tarefa',
  request: { params: idParamsSchema, body: jsonBody(taskLinkPageInputSchema) },
  responses: {
    200: jsonContent(taskDetailSchema, 'Tarefa com a nota atualizada.'),
    default: errorResponse,
  },
});

const taskDelete = createRoute({
  method: 'delete',
  path: '/api/v1/tasks/{id}',
  tags,
  summary: 'Exclui a tarefa e as subtarefas dela',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(taskDeleteResultSchema, 'Tarefa excluída.'),
    default: errorResponse,
  },
});

/**
 * `POST /tasks/:id/time-blocks` (2.7 e 5.4): o único caminho que cria o vínculo
 * `events.task_id`. O bloco é sempre de um calendário **local**; o serviço recusa calendário
 * de origem Google, dia inteiro, `rrule` e duração fora de 5–480 minutos (6.4).
 */
const taskTimeBlock = createRoute({
  method: 'post',
  path: '/api/v1/tasks/{id}/time-blocks',
  tags,
  summary: 'Cria um bloco de tempo local ligado à tarefa (5 a 480 minutos, mesmo dia local)',
  request: { params: idParamsSchema, body: jsonBody(taskTimeBlockInputSchema) },
  responses: {
    201: jsonContent(eventDetailSchema, 'Bloco de tempo criado.'),
    default: errorResponse,
  },
});

/** Registro das rotas de tarefas, na ordem do contrato (estáticas antes de `{id}`). */
export function registerTaskRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(taskList, (c) =>
    c.json(vault.services.tasks.list(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  // `/tasks/today` antes de `/tasks/{id}`: uma chamada resolve os dois blocos da tela.
  app.openapi(taskToday, (c) => {
    const { date } = c.req.valid('query');
    // `exactOptionalPropertyTypes`: dia ausente é "sem campo", não campo indefinido.
    return c.json(
      vault.services.tasks.today(ctxOf(c, vault), date === undefined ? {} : { date }),
      200,
    );
  });
  app.openapi(taskCreate, (c) =>
    c.json(vault.services.tasks.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  // `/tasks/from-checklist` antes de `/tasks/{id}` pelo mesmo motivo.
  app.openapi(taskFromChecklist, (c) =>
    c.json(vault.services.tasks.createFromChecklist(ctxOf(c, vault), c.req.valid('json')), 201),
  );

  app.openapi(taskGet, (c) =>
    c.json(vault.services.tasks.get(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(taskUpdate, (c) =>
    c.json(
      vault.services.tasks.update(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('json')),
      200,
    ),
  );
  app.openapi(taskComplete, (c) =>
    c.json(
      vault.services.tasks.complete(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('json')),
      200,
    ),
  );
  app.openapi(taskReopen, (c) =>
    c.json(
      vault.services.tasks.reopen(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('json')),
      200,
    ),
  );
  app.openapi(taskMove, (c) =>
    c.json(
      vault.services.tasks.move(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('json')),
      200,
    ),
  );
  app.openapi(taskLinkPage, (c) =>
    c.json(
      vault.services.tasks.linkPage(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('json')),
      200,
    ),
  );
  // O bloco de tempo nasce por aqui e nunca pelo `POST /events` genérico (5.4).
  app.openapi(taskTimeBlock, (c) =>
    c.json(
      vault.services.tasks.createTimeBlock(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      201,
    ),
  );
  app.openapi(taskDelete, (c) => {
    vault.services.tasks.remove(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });
}
