import { createRoute } from '@hono/zod-openapi';
import {
  backupCreateInputSchema,
  backupListSchema,
  backupSchema,
  backupVerifyResultSchema,
  exportInputSchema,
  exportResultSchema,
  idParamsSchema,
  jobListSchema,
} from '@cupula/contracts';
import { API_PREFIX, ctxOf, sessionOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, optionalJsonBody } from '../http.ts';

const backupList = createRoute({
  method: 'get',
  path: '/api/v1/backups',
  tags: ['backups'],
  summary: 'Lista os backups',
  responses: { 200: jsonContent(backupListSchema, 'Backups.'), default: errorResponse },
});

const backupCreate = createRoute({
  method: 'post',
  path: '/api/v1/backups',
  tags: ['backups'],
  summary: 'Faz um backup manual',
  request: { body: optionalJsonBody(backupCreateInputSchema) },
  responses: { 201: jsonContent(backupSchema, 'Backup criado.'), default: errorResponse },
});

const backupVerify = createRoute({
  method: 'post',
  path: '/api/v1/backups/{id}/verify',
  tags: ['backups'],
  summary: 'Verifica a integridade de um backup',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(backupVerifyResultSchema, 'Resultado da verificação.'),
    default: errorResponse,
  },
});

const exportRoute = createRoute({
  method: 'post',
  path: '/api/v1/export',
  tags: ['backups'],
  summary: 'Exportação completa em claro para a pasta de dados',
  request: { body: jsonBody(exportInputSchema) },
  responses: { 201: jsonContent(exportResultSchema, 'Exportação feita.'), default: errorResponse },
});

const jobsRoute = createRoute({
  method: 'get',
  path: '/api/v1/system/jobs',
  tags: ['system'],
  summary: 'Estado do agendador',
  responses: { 200: jsonContent(jobListSchema, 'Tarefas.'), default: errorResponse },
});

export function registerSystemRoutes(app: App, { vault, version }: RouteDeps): void {
  app.openapi(backupList, (c) => c.json(vault.services.backups.list(ctxOf(c, vault)), 200));
  app.openapi(backupCreate, async (c) =>
    // Backup pedido pela API é sempre manual; o tipo não vem do cliente.
    c.json(await vault.services.backups.create(ctxOf(c, vault), 'manual'), 201),
  );
  app.openapi(backupVerify, async (c) =>
    c.json(await vault.services.backups.verify(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  // A exportação grava tudo em claro: a senha vem no corpo e o cofre confere.
  app.openapi(exportRoute, async (c) =>
    c.json(
      await vault.exportPlain(
        ctxOf(c, vault),
        sessionOf(c).sessionId,
        c.req.valid('json').password,
      ),
      201,
    ),
  );
  app.openapi(jobsRoute, (c) => c.json(vault.scheduler.list(ctxOf(c, vault)), 200));

  // Registrada por último e fora do registro: o documento descreve as rotas acima e a de
  // autenticação. O middleware de sessão cobre este caminho como qualquer outro da API.
  let cached: string | undefined;
  app.get(`${API_PREFIX}/openapi.json`, (c) => {
    cached ??= JSON.stringify(
      app.getOpenAPIDocument({
        openapi: '3.0.3',
        info: {
          title: 'Cúpula',
          version,
          description:
            'API local da Cúpula (fase 0). Escuta só em 127.0.0.1 e atende pelo nome cupula.localhost.',
        },
      }),
    );
    return c.body(cached, 200, { 'Content-Type': 'application/json; charset=utf-8' });
  });
}
