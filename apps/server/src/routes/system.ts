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
  limitQuerySchema,
} from '@cupula/contracts';
import { ValidationError } from '@cupula/domain';
import { API_PREFIX, ctxOf, sessionOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent } from '../http.ts';

const backupList = createRoute({
  method: 'get',
  path: '/api/v1/backups',
  tags: ['backups'],
  summary: 'Lista os backups, mais recentes primeiro',
  request: { query: limitQuerySchema },
  responses: { 200: jsonContent(backupListSchema, 'Backups.'), default: errorResponse },
});

const backupCreate = createRoute({
  method: 'post',
  path: '/api/v1/backups',
  tags: ['backups'],
  summary: 'Faz um backup manual',
  description: 'Corpo opcional: ausente, vazio ou {}. O backup pedido pela API é sempre manual.',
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
  request: { query: limitQuerySchema },
  responses: { 200: jsonContent(jobListSchema, 'Tarefas.'), default: errorResponse },
});

/**
 * Corpo de rota que não recebe campos: ausente, vazio (mesmo com `Content-Type:
 * application/json`) ou `{}`. Qualquer outra coisa é erro de validação (REV-0-33). O limite
 * de tamanho do corpo já foi aplicado pelo middleware.
 */
async function readOptionalEmptyBody(request: Request): Promise<void> {
  const text = (await request.text()).trim();
  if (text === '') {
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ValidationError('O corpo da requisição não é um JSON válido.');
  }
  if (!backupCreateInputSchema.safeParse(parsed).success) {
    throw new ValidationError('Esta rota não recebe campos.');
  }
}

export function registerSystemRoutes(app: App, { vault, version }: RouteDeps): void {
  app.openapi(backupList, (c) =>
    c.json(vault.services.backups.list(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(backupCreate, async (c) => {
    await readOptionalEmptyBody(c.req.raw);
    // Backup pedido pela API é sempre manual; o tipo não vem do cliente.
    return c.json(await vault.services.backups.create(ctxOf(c, vault), 'manual'), 201);
  });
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
  app.openapi(jobsRoute, (c) =>
    c.json(vault.scheduler.list(ctxOf(c, vault), c.req.valid('query')), 200),
  );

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
