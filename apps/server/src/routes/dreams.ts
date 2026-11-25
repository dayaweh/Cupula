import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  dreamCreateInputSchema,
  dreamCopyInputSchema,
  dreamDetailSchema,
  dreamImageInputSchema,
  dreamImpactSchema,
  dreamLinkInputSchema,
  dreamLinkParamsSchema,
  dreamLinkSchema,
  dreamLinksSchema,
  dreamTransformInputSchema,
  dreamListQuerySchema,
  dreamListSchema,
  dreamOrderInputSchema,
  dreamRealizeInputSchema,
  dreamRealizedQuerySchema,
  dreamRealizedTimelineSchema,
  dreamTodaySchema,
  dreamUpdateInputSchema,
  okSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

const tags = ['dreams'];

const dreamParams = z.strictObject({ id: z.uuid() });

const dreamList = createRoute({
  method: 'get',
  path: '/api/v1/dreams',
  tags,
  summary: 'Biblioteca "Todos os sonhos" com filtros, ordem e paginação por cursor',
  request: { query: dreamListQuerySchema },
  responses: { 200: jsonContent(dreamListSchema, 'Sonhos.'), default: errorResponse },
});

const dreamCreate = createRoute({
  method: 'post',
  path: '/api/v1/dreams',
  tags,
  summary: 'Cria o sonho, com tags e, quando `boardId` vem, o item no quadro',
  request: { body: jsonBody(dreamCreateInputSchema) },
  responses: { 201: jsonContent(dreamDetailSchema, 'Sonho criado.'), default: errorResponse },
});

const dreamToday = createRoute({
  method: 'get',
  path: '/api/v1/dreams/today',
  tags,
  summary: 'Sonho do dia do quadro principal pessoal (cartão da Início)',
  responses: { 200: jsonContent(dreamTodaySchema, 'Sonho do dia.'), default: errorResponse },
});

const dreamRealized = createRoute({
  method: 'get',
  path: '/api/v1/dreams/realized',
  tags,
  summary: 'Mural "Realizados" com linha do tempo por ano',
  request: { query: dreamRealizedQuerySchema },
  responses: {
    200: jsonContent(dreamRealizedTimelineSchema, 'Realizados.'),
    default: errorResponse,
  },
});

const dreamOrder = createRoute({
  method: 'put',
  path: '/api/v1/dreams/order',
  tags,
  summary: 'Grava a ordem da biblioteca numa transação',
  request: { body: jsonBody(dreamOrderInputSchema) },
  responses: { 200: jsonContent(okSchema, 'Ordem gravada.'), default: errorResponse },
});

const dreamVisit = createRoute({
  method: 'post',
  path: '/api/v1/dreams/visit',
  tags,
  summary: 'Marca a visita ao quadro (uma vez por dia) e limpa o lembrete de revisitar',
  responses: { 200: jsonContent(okSchema, 'Visita gravada.'), default: errorResponse },
});

const dreamGet = createRoute({
  method: 'get',
  path: '/api/v1/dreams/{id}',
  tags,
  summary: 'Detalhe do sonho com quadros, ligações, progresso e sugestão',
  request: { params: dreamParams },
  responses: { 200: jsonContent(dreamDetailSchema, 'Sonho.'), default: errorResponse },
});

const dreamUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/dreams/{id}',
  tags,
  summary: 'Edita o sonho com revisão otimista; tags substituem o conjunto',
  request: { params: dreamParams, body: jsonBody(dreamUpdateInputSchema) },
  responses: { 200: jsonContent(dreamDetailSchema, 'Sonho alterado.'), default: errorResponse },
});

const dreamDelete = createRoute({
  method: 'delete',
  path: '/api/v1/dreams/{id}',
  tags,
  summary: 'Exclusão lógica do sonho, dos itens e das ligações, com desfazer',
  request: { params: dreamParams },
  responses: { 200: jsonContent(okSchema, 'Sonho excluído.'), default: errorResponse },
});

const dreamRealize = createRoute({
  method: 'post',
  path: '/api/v1/dreams/{id}/realize',
  tags,
  summary: 'Marca como realizado com data, "como foi" e foto opcional',
  request: { params: dreamParams, body: jsonBody(dreamRealizeInputSchema) },
  responses: { 200: jsonContent(dreamDetailSchema, 'Sonho realizado.'), default: errorResponse },
});

const dreamUnrealize = createRoute({
  method: 'post',
  path: '/api/v1/dreams/{id}/unrealize',
  tags,
  summary: 'Leva o sonho de volta para o quadro ativo',
  request: { params: dreamParams },
  responses: {
    200: jsonContent(dreamDetailSchema, 'Sonho levado de volta.'),
    default: errorResponse,
  },
});

const dreamImpact = createRoute({
  method: 'get',
  path: '/api/v1/dreams/{id}/impact',
  tags,
  summary: 'Quantos quadros, ligações e menções o sonho tem',
  request: { params: dreamParams },
  responses: { 200: jsonContent(dreamImpactSchema, 'Impacto.'), default: errorResponse },
});

const dreamImage = createRoute({
  method: 'put',
  path: '/api/v1/dreams/{id}/image',
  tags,
  summary: 'Grava o par de arquivos já enviados ou desliga a imagem',
  request: { params: dreamParams, body: jsonBody(dreamImageInputSchema) },
  responses: { 200: jsonContent(dreamDetailSchema, 'Imagem alterada.'), default: errorResponse },
});

const dreamLinksRoute = createRoute({
  method: 'get',
  path: '/api/v1/dreams/{id}/links',
  tags,
  summary: 'Ligações visíveis com progresso e "cumprido"',
  request: { params: dreamParams },
  responses: { 200: jsonContent(dreamLinksSchema, 'Ligações.'), default: errorResponse },
});

const dreamTransform = createRoute({
  method: 'post',
  path: '/api/v1/dreams/{id}/transform',
  tags,
  summary: 'Transforma o sonho em meta, projeto, viagem sonho ou lugar',
  request: { params: dreamParams, body: jsonBody(dreamTransformInputSchema) },
  responses: { 200: jsonContent(dreamDetailSchema, 'Sonho transformado.'), default: errorResponse },
});

const dreamLink = createRoute({
  method: 'post',
  path: '/api/v1/dreams/{id}/links',
  tags,
  summary: 'Liga o sonho a uma meta, projeto, viagem ou lugar que já existe',
  request: { params: dreamParams, body: jsonBody(dreamLinkInputSchema) },
  responses: { 200: jsonContent(dreamDetailSchema, 'Sonho ligado.'), default: errorResponse },
});

const dreamUnlink = createRoute({
  method: 'delete',
  path: '/api/v1/dreams/{id}/links/{linkId}',
  tags,
  summary: 'Desliga o alvo com desfazer',
  request: { params: dreamLinkParamsSchema },
  responses: { 200: jsonContent(dreamDetailSchema, 'Ligação desfeita.'), default: errorResponse },
});

const dreamDismiss = createRoute({
  method: 'post',
  path: '/api/v1/dreams/{id}/links/{linkId}/dismiss',
  tags,
  summary: 'Dispensa a sugestão de realizado daquela ligação',
  request: { params: dreamLinkParamsSchema },
  responses: { 200: jsonContent(dreamLinkSchema, 'Sugestão dispensada.'), default: errorResponse },
});

const dreamCopy = createRoute({
  method: 'post',
  path: '/api/v1/dreams/{id}/copy',
  tags,
  summary: 'Copia o sonho para outro escopo, recifrando a imagem',
  request: { params: dreamParams, body: jsonBody(dreamCopyInputSchema) },
  responses: { 201: jsonContent(dreamDetailSchema, 'Sonho copiado.'), default: errorResponse },
});

export function registerDreamRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(dreamList, (c) =>
    c.json(vault.services.dreams.list(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(dreamCreate, (c) =>
    c.json(vault.services.dreams.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  app.openapi(dreamToday, (c) => c.json(vault.services.dreams.today(ctxOf(c, vault)), 200));
  app.openapi(dreamRealized, (c) =>
    c.json(vault.services.dreams.realizedTimeline(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(dreamOrder, (c) => {
    vault.services.dreams.reorder(ctxOf(c, vault), c.req.valid('json').ids);
    return c.json(OK, 200);
  });
  app.openapi(dreamVisit, (c) => {
    vault.services.dreamBoards.visit(ctxOf(c, vault));
    return c.json(OK, 200);
  });
  app.openapi(dreamGet, (c) =>
    c.json(vault.services.dreams.get(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(dreamUpdate, (c) => {
    const { baseRevision, ...patch } = c.req.valid('json');
    return c.json(
      vault.services.dreams.update(ctxOf(c, vault), c.req.valid('param').id, baseRevision, patch),
      200,
    );
  });
  app.openapi(dreamDelete, (c) => {
    vault.services.dreams.remove(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });
  app.openapi(dreamRealize, (c) =>
    c.json(
      vault.services.dreams.realize(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('json')),
      200,
    ),
  );
  app.openapi(dreamUnrealize, (c) =>
    c.json(vault.services.dreams.unrealize(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(dreamImpact, (c) =>
    c.json(vault.services.dreams.impact(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(dreamImage, (c) =>
    c.json(
      vault.services.dreams.setImage(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json').upload,
      ),
      200,
    ),
  );
  app.openapi(dreamLinksRoute, (c) =>
    c.json(vault.services.dreamLinks.list(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(dreamTransform, (c) =>
    c.json(
      vault.services.dreamLinks.transform(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      200,
    ),
  );
  app.openapi(dreamLink, (c) =>
    c.json(
      vault.services.dreamLinks.link(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('json')),
      200,
    ),
  );
  app.openapi(dreamUnlink, (c) => {
    const { id, linkId } = c.req.valid('param');
    return c.json(vault.services.dreamLinks.unlink(ctxOf(c, vault), id, linkId), 200);
  });
  app.openapi(dreamDismiss, (c) => {
    const { id, linkId } = c.req.valid('param');
    return c.json(vault.services.dreamLinks.dismissSuggestion(ctxOf(c, vault), id, linkId), 200);
  });
  app.openapi(dreamCopy, async (c) =>
    c.json(
      await vault.services.dreams.copyTo(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json').cupolaId,
      ),
      201,
    ),
  );
}
