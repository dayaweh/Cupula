import { createRoute } from '@hono/zod-openapi';
import {
  noteTemplateDetailSchema,
  noteTemplateInputSchema,
  noteTemplateListSchema,
  noteTemplateParamsSchema,
  noteTemplateSummarySchema,
  noteTemplateUpdateInputSchema,
  okSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

/**
 * Modelos de nota (contrato da fase 1, seções 2.12, 4.6, 5.4 e 9.3 C2).
 *
 * Os sete embutidos vêm de código e não estão no banco: `PATCH` e `DELETE` neles dão `403`
 * (para mudar, a pessoa duplica). Próprios seguem o CRUD normal, com nome único por usuário
 * (`409`) e teto de 100. `ref` é `b.<slug>` ou o UUID do modelo próprio.
 */

const tags = ['templates'];

const templateListRoute = createRoute({
  method: 'get',
  path: '/api/v1/templates',
  tags,
  summary: 'Lista os modelos (embutidos + próprios)',
  description: 'Lista curta devolvida inteira: sete embutidos e até 100 próprios.',
  responses: {
    200: jsonContent(noteTemplateListSchema, 'Modelos disponíveis.'),
    default: errorResponse,
  },
});

const templateGetRoute = createRoute({
  method: 'get',
  path: '/api/v1/templates/{ref}',
  tags,
  summary: 'Detalhe de um modelo, com o documento inicial',
  request: { params: noteTemplateParamsSchema },
  responses: {
    200: jsonContent(noteTemplateDetailSchema, 'Modelo.'),
    default: errorResponse,
  },
});

const templateCreateRoute = createRoute({
  method: 'post',
  path: '/api/v1/templates',
  tags,
  summary: 'Cria um modelo próprio',
  request: { body: jsonBody(noteTemplateInputSchema) },
  responses: {
    201: jsonContent(noteTemplateSummarySchema, 'Modelo criado.'),
    default: errorResponse,
  },
});

const templateUpdateRoute = createRoute({
  method: 'patch',
  path: '/api/v1/templates/{ref}',
  tags,
  summary: 'Altera um modelo próprio',
  request: { params: noteTemplateParamsSchema, body: jsonBody(noteTemplateUpdateInputSchema) },
  responses: {
    200: jsonContent(noteTemplateSummarySchema, 'Modelo alterado.'),
    default: errorResponse,
  },
});

const templateDeleteRoute = createRoute({
  method: 'delete',
  path: '/api/v1/templates/{ref}',
  tags,
  summary: 'Exclui um modelo próprio',
  request: { params: noteTemplateParamsSchema },
  responses: {
    200: jsonContent(okSchema, 'Modelo excluído.'),
    default: errorResponse,
  },
});

export function registerTemplateRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(templateListRoute, (c) =>
    c.json(vault.services.noteTemplates.list(ctxOf(c, vault)), 200),
  );

  app.openapi(templateGetRoute, (c) =>
    c.json(vault.services.noteTemplates.get(ctxOf(c, vault), c.req.valid('param').ref), 200),
  );

  app.openapi(templateCreateRoute, (c) =>
    c.json(vault.services.noteTemplates.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );

  app.openapi(templateUpdateRoute, (c) =>
    c.json(
      vault.services.noteTemplates.update(
        ctxOf(c, vault),
        c.req.valid('param').ref,
        c.req.valid('json'),
      ),
      200,
    ),
  );

  app.openapi(templateDeleteRoute, (c) => {
    vault.services.noteTemplates.delete(ctxOf(c, vault), c.req.valid('param').ref);
    return c.json(OK, 200);
  });
}
