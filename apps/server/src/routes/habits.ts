import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  daySchema,
  habitCreateInputSchema,
  habitDeleteResultSchema,
  habitDetailSchema,
  habitIncrementInputSchema,
  habitListQuerySchema,
  habitListSchema,
  habitLogInputSchema,
  habitLogResultSchema,
  habitOrderInputSchema,
  habitStatsQuerySchema,
  habitStatsSchema,
  habitTodayQuerySchema,
  habitTodaySchema,
  habitUpdateInputSchema,
  idParamsSchema,
  idSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

/**
 * Rotas HTTP de hábitos (contrato da fase 4, seções 4.2, 5.1 e 6).
 *
 * A ordem de registro é a do contrato: as rotas fixas (`/habits/today` e `/habits/order`)
 * vêm antes de `/habits/{id}`, senão `today` e `order` seriam lidas como identificador de
 * hábito.
 *
 * Nenhuma rota fala com o banco: leitura e escrita passam pelo `HabitsService`, que filtra
 * por usuário, confere `baseRevision` (409 com `details.currentRevision`), recusa dia
 * futuro e estado incoerente (400) e devolve `404` para id de outro usuário (6.2). O teto
 * de hábitos (100 ativos e 300 no total) responde `409` pelo serviço, com mensagem fechada
 * (6.3).
 *
 * O registro rápido é incremento no banco (`incrementLog`), nunca leitura seguida de
 * escrita na rota: dois toques em duas abas somam os dois (2.3).
 */

const tags = ['habits'];

/** `PUT` e `DELETE` de registro do dia: o dia vem no caminho, não em campo calculado. */
const habitLogParamsSchema = z.strictObject({ id: idSchema, day: daySchema });

const habitList = createRoute({
  method: 'get',
  path: '/api/v1/habits',
  tags,
  summary: 'Lista os hábitos na ordem da tela (arquivados só quando pedidos)',
  request: { query: habitListQuerySchema },
  responses: { 200: jsonContent(habitListSchema, 'Hábitos.'), default: errorResponse },
});

const habitCreate = createRoute({
  method: 'post',
  path: '/api/v1/habits',
  tags,
  summary: 'Cria um hábito (caixa ou quantidade, frequência, área da vida e lembrete)',
  request: { body: jsonBody(habitCreateInputSchema) },
  responses: { 201: jsonContent(habitDetailSchema, 'Hábito criado.'), default: errorResponse },
});

const habitToday = createRoute({
  method: 'get',
  path: '/api/v1/habits/today',
  tags,
  summary: 'Hábitos agendados no dia, com valor, meta, cumprido e a semana',
  request: { query: habitTodayQuerySchema },
  responses: { 200: jsonContent(habitTodaySchema, 'Hábitos do dia.'), default: errorResponse },
});

const habitOrder = createRoute({
  method: 'put',
  path: '/api/v1/habits/order',
  tags,
  summary: 'Reordena os hábitos (lista completa de ids, na ordem final)',
  request: { body: jsonBody(habitOrderInputSchema) },
  responses: {
    200: jsonContent(habitListSchema, 'Hábitos na nova ordem.'),
    default: errorResponse,
  },
});

const habitGet = createRoute({
  method: 'get',
  path: '/api/v1/habits/{id}',
  tags,
  summary: 'Detalhe do hábito',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(habitDetailSchema, 'Hábito.'), default: errorResponse },
});

const habitUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/habits/{id}',
  tags,
  summary: 'Altera o hábito com revisão otimista (409 com `details.currentRevision`)',
  request: { params: idParamsSchema, body: jsonBody(habitUpdateInputSchema) },
  responses: { 200: jsonContent(habitDetailSchema, 'Hábito alterado.'), default: errorResponse },
});

const habitArchive = createRoute({
  method: 'post',
  path: '/api/v1/habits/{id}/archive',
  tags,
  summary: 'Arquiva o hábito sem apagar o histórico',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(habitDetailSchema, 'Hábito arquivado.'), default: errorResponse },
});

const habitUnarchive = createRoute({
  method: 'post',
  path: '/api/v1/habits/{id}/unarchive',
  tags,
  summary: 'Desarquiva o hábito',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(habitDetailSchema, 'Hábito desarquivado.'),
    default: errorResponse,
  },
});

const habitSetLog = createRoute({
  method: 'put',
  path: '/api/v1/habits/{id}/logs/{day}',
  tags,
  summary: 'Define o valor absoluto do dia (0 apaga o registro)',
  request: { params: habitLogParamsSchema, body: jsonBody(habitLogInputSchema) },
  responses: { 200: jsonContent(habitLogResultSchema, 'Estado do dia.'), default: errorResponse },
});

const habitIncrementLog = createRoute({
  method: 'post',
  path: '/api/v1/habits/{id}/logs/{day}/increment',
  tags,
  summary: 'Soma o incremento no valor do dia (dois toques em duas abas somam)',
  request: { params: habitLogParamsSchema, body: jsonBody(habitIncrementInputSchema) },
  responses: {
    200: jsonContent(habitLogResultSchema, 'Estado do dia depois do incremento.'),
    default: errorResponse,
  },
});

const habitClearLog = createRoute({
  method: 'delete',
  path: '/api/v1/habits/{id}/logs/{day}',
  tags,
  summary: 'Zera o dia do hábito',
  request: { params: habitLogParamsSchema },
  responses: {
    200: jsonContent(habitLogResultSchema, 'Estado do dia zerado.'),
    default: errorResponse,
  },
});

const habitStats = createRoute({
  method: 'get',
  path: '/api/v1/habits/{id}/stats',
  tags,
  summary: 'Calor de 12 meses, sequências, taxa, série e comparação do hábito',
  request: { params: idParamsSchema, query: habitStatsQuerySchema },
  responses: {
    200: jsonContent(habitStatsSchema, 'Estatísticas do hábito.'),
    default: errorResponse,
  },
});

const habitDelete = createRoute({
  method: 'delete',
  path: '/api/v1/habits/{id}',
  tags,
  summary: 'Exclui o hábito (exclusão lógica, com desfazer)',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(habitDeleteResultSchema, 'Hábito excluído.'),
    default: errorResponse,
  },
});

/** Registro das rotas de hábitos, na ordem do contrato (`/today` e `/order` antes de `{id}`). */
export function registerHabitRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(habitList, (c) =>
    c.json(vault.services.habits.list(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(habitCreate, (c) =>
    c.json(vault.services.habits.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  // `/habits/today` antes de `/habits/{id}`: `today` não é um id.
  app.openapi(habitToday, (c) =>
    c.json(vault.services.habits.today(ctxOf(c, vault), c.req.valid('query').day), 200),
  );
  // `/habits/order` antes de `/habits/{id}` pelo mesmo motivo.
  app.openapi(habitOrder, (c) =>
    c.json(vault.services.habits.reorder(ctxOf(c, vault), c.req.valid('json').ids), 200),
  );

  app.openapi(habitGet, (c) =>
    c.json(vault.services.habits.get(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(habitUpdate, (c) =>
    c.json(
      vault.services.habits.update(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('json')),
      200,
    ),
  );
  app.openapi(habitArchive, (c) =>
    c.json(vault.services.habits.archive(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(habitUnarchive, (c) =>
    c.json(vault.services.habits.unarchive(ctxOf(c, vault), c.req.valid('param').id), 200),
  );

  app.openapi(habitSetLog, (c) =>
    c.json(
      vault.services.habits.setLog(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('param').day,
        c.req.valid('json').value,
      ),
      200,
    ),
  );
  app.openapi(habitIncrementLog, (c) =>
    c.json(
      vault.services.habits.incrementLog(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('param').day,
        c.req.valid('json').delta,
      ),
      200,
    ),
  );
  app.openapi(habitClearLog, (c) =>
    c.json(
      vault.services.habits.clearLog(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('param').day,
      ),
      200,
    ),
  );
  app.openapi(habitStats, (c) =>
    c.json(
      vault.services.habits.stats(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('query')),
      200,
    ),
  );

  app.openapi(habitDelete, (c) => {
    vault.services.habits.remove(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });
}
