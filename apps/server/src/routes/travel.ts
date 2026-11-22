import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  okSchema,
  travelTripAccountInputSchema,
  travelTripAreaInputSchema,
  travelTripCoverInputSchema,
  travelTripCreateInputSchema,
  travelTripDetailSchema,
  travelTripGoalInputSchema,
  travelTripImpactSchema,
  travelTripListQuerySchema,
  travelTripListSchema,
  travelTripOrderInputSchema,
  travelTripUpdateInputSchema,
  travelOverviewSchema,
  travelMapDataSchema,
  travelItineraryItemCreateInputSchema,
  travelItineraryItemParamsSchema,
  travelItineraryItemSchema,
  travelItineraryItemUpdateInputSchema,
  travelItineraryMoveInputSchema,
  travelItinerarySchema,
  travelCompanionInputSchema,
  travelCompanionListSchema,
  travelCompanionSchema,
  travelChecklistApplyInputSchema,
  travelChecklistCreateInputSchema,
  travelChecklistItemCreateInputSchema,
  travelChecklistItemParamsSchema,
  travelChecklistItemSchema,
  travelChecklistItemUpdateInputSchema,
  travelChecklistListSchema,
  travelChecklistParamsSchema,
  travelChecklistSchema,
  travelChecklistTemplateCreateInputSchema,
  travelChecklistTemplateListSchema,
  travelChecklistTemplateSchema,
  travelChecklistTemplateUpdateInputSchema,
  travelChecklistUpdateInputSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

const tags = ['travel'];

const travelTripParams = z.strictObject({ id: z.uuid() });

const travelTripListQuery = travelTripListQuerySchema.extend({
  year: z.coerce.number().int().min(2_000).max(2_100).optional(),
});

const travelTripList = createRoute({
  method: 'get',
  path: '/api/v1/travel/trips',
  tags,
  summary: 'Lista viagens com filtros de status, cúpula, área, tag, ano e busca',
  request: { query: travelTripListQuery },
  responses: { 200: jsonContent(travelTripListSchema, 'Viagens.'), default: errorResponse },
});

const travelTripCreate = createRoute({
  method: 'post',
  path: '/api/v1/travel/trips',
  tags,
  summary: 'Cria a viagem com paradas, tags, cúpula, conta, orçamento e nota',
  request: { body: jsonBody(travelTripCreateInputSchema) },
  responses: {
    201: jsonContent(travelTripDetailSchema, 'Viagem criada.'),
    default: errorResponse,
  },
});

const travelTripOverview = createRoute({
  method: 'get',
  path: '/api/v1/travel/trips/overview',
  tags,
  summary: 'Cartão da Início: próxima viagem, viagem em andamento e lugar sorteado',
  responses: {
    200: jsonContent(travelOverviewSchema, 'Resumo das viagens.'),
    default: errorResponse,
  },
});

const travelTripOrder = createRoute({
  method: 'put',
  path: '/api/v1/travel/trips/order',
  tags,
  summary: 'Grava a ordem inteira das viagens numa transação',
  request: { body: jsonBody(travelTripOrderInputSchema) },
  responses: { 200: jsonContent(okSchema, 'Ordem gravada.'), default: errorResponse },
});

const travelTripGet = createRoute({
  method: 'get',
  path: '/api/v1/travel/trips/{id}',
  tags,
  summary: 'Detalhe da viagem com datas efetivas, orçamento, checklists e companheiros',
  request: { params: travelTripParams },
  responses: {
    200: jsonContent(travelTripDetailSchema, 'Viagem.'),
    default: errorResponse,
  },
});

const travelTripImpact = createRoute({
  method: 'get',
  path: '/api/v1/travel/trips/{id}/impact',
  tags,
  summary: 'Contadores do diálogo de exclusão',
  request: { params: travelTripParams },
  responses: { 200: jsonContent(travelTripImpactSchema, 'Impacto.'), default: errorResponse },
});

const travelTripUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/travel/trips/{id}',
  tags,
  summary: 'Edita a viagem com revisão otimista; paradas e tags substituem o conjunto',
  request: { params: travelTripParams, body: jsonBody(travelTripUpdateInputSchema) },
  responses: {
    200: jsonContent(travelTripDetailSchema, 'Viagem alterada.'),
    default: errorResponse,
  },
});

const travelTripDelete = createRoute({
  method: 'delete',
  path: '/api/v1/travel/trips/{id}',
  tags,
  summary: 'Exclusão lógica da viagem com desfazer',
  request: { params: travelTripParams },
  responses: { 200: jsonContent(okSchema, 'Viagem excluída.'), default: errorResponse },
});

const travelTripCover = createRoute({
  method: 'put',
  path: '/api/v1/travel/trips/{id}/cover',
  tags,
  summary: 'Escolhe a capa da galeria',
  request: { params: travelTripParams, body: jsonBody(travelTripCoverInputSchema) },
  responses: {
    200: jsonContent(travelTripDetailSchema, 'Capa alterada.'),
    default: errorResponse,
  },
});

const travelTripArea = createRoute({
  method: 'put',
  path: '/api/v1/travel/trips/{id}/area',
  tags,
  summary: 'Liga ou desliga a área da vida',
  request: { params: travelTripParams, body: jsonBody(travelTripAreaInputSchema) },
  responses: {
    200: jsonContent(travelTripDetailSchema, 'Área alterada.'),
    default: errorResponse,
  },
});

const travelTripGoal = createRoute({
  method: 'put',
  path: '/api/v1/travel/trips/{id}/goal',
  tags,
  summary: 'Liga ou desliga a meta financeira',
  request: { params: travelTripParams, body: jsonBody(travelTripGoalInputSchema) },
  responses: {
    200: jsonContent(travelTripDetailSchema, 'Meta alterada.'),
    default: errorResponse,
  },
});

const travelTripAccount = createRoute({
  method: 'put',
  path: '/api/v1/travel/trips/{id}/account',
  tags,
  summary: 'Troca a conta padrão dos gastos',
  request: { params: travelTripParams, body: jsonBody(travelTripAccountInputSchema) },
  responses: {
    200: jsonContent(travelTripDetailSchema, 'Conta alterada.'),
    default: errorResponse,
  },
});

const travelTripMap = createRoute({
  method: 'get',
  path: '/api/v1/travel/trips/{id}/map',
  tags,
  summary: 'Paradas, reservas e lugares para o globo',
  request: { params: travelTripParams },
  responses: { 200: jsonContent(travelMapDataSchema, 'Dados do globo.'), default: errorResponse },
});

const itineraryGet = createRoute({
  method: 'get',
  path: '/api/v1/travel/trips/{id}/itinerary',
  tags,
  summary: 'Dias do roteiro com itens, reservas derivadas e a caixa "Sem dia"',
  request: { params: travelTripParams },
  responses: { 200: jsonContent(travelItinerarySchema, 'Roteiro.'), default: errorResponse },
});

const itineraryCreate = createRoute({
  method: 'post',
  path: '/api/v1/travel/trips/{id}/itinerary',
  tags,
  summary: 'Cria um item do roteiro (`day` nulo fica em "Sem dia")',
  request: { params: travelTripParams, body: jsonBody(travelItineraryItemCreateInputSchema) },
  responses: {
    201: jsonContent(travelItineraryItemSchema, 'Item criado.'),
    default: errorResponse,
  },
});

const itineraryUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/travel/trips/{id}/itinerary/{itemId}',
  tags,
  summary: 'Edita o item do roteiro com revisão otimista',
  request: {
    params: travelItineraryItemParamsSchema,
    body: jsonBody(travelItineraryItemUpdateInputSchema),
  },
  responses: {
    200: jsonContent(travelItineraryItemSchema, 'Item alterado.'),
    default: errorResponse,
  },
});

const itineraryDelete = createRoute({
  method: 'delete',
  path: '/api/v1/travel/trips/{id}/itinerary/{itemId}',
  tags,
  summary: 'Apaga o item do roteiro com desfazer',
  request: { params: travelItineraryItemParamsSchema },
  responses: { 200: jsonContent(okSchema, 'Item apagado.'), default: errorResponse },
});

const itineraryMove = createRoute({
  method: 'post',
  path: '/api/v1/travel/trips/{id}/itinerary/{itemId}/move',
  tags,
  summary: 'Reordena ou move o item para outro dia',
  request: {
    params: travelItineraryItemParamsSchema,
    body: jsonBody(travelItineraryMoveInputSchema),
  },
  responses: { 200: jsonContent(travelItinerarySchema, 'Roteiro.'), default: errorResponse },
});

const itineraryTask = createRoute({
  method: 'post',
  path: '/api/v1/travel/trips/{id}/itinerary/{itemId}/task',
  tags,
  summary: 'Transforma o item do roteiro em tarefa',
  request: { params: travelItineraryItemParamsSchema },
  responses: {
    200: jsonContent(z.object({ taskId: z.uuid() }), 'Tarefa criada.'),
    default: errorResponse,
  },
});

const companionList = createRoute({
  method: 'get',
  path: '/api/v1/travel/trips/{id}/companions',
  tags,
  summary: 'Companheiros do próprio dono',
  request: { params: travelTripParams },
  responses: {
    200: jsonContent(travelCompanionListSchema, 'Companheiros.'),
    default: errorResponse,
  },
});

const companionAdd = createRoute({
  method: 'post',
  path: '/api/v1/travel/trips/{id}/companions',
  tags,
  summary: 'Liga uma pessoa da fase 7 à viagem',
  request: { params: travelTripParams, body: jsonBody(travelCompanionInputSchema) },
  responses: {
    201: jsonContent(travelCompanionSchema, 'Companheiro ligado.'),
    default: errorResponse,
  },
});

const companionRemove = createRoute({
  method: 'delete',
  path: '/api/v1/travel/trips/{id}/companions/{personId}',
  tags,
  summary: 'Desliga a pessoa da viagem com desfazer',
  request: { params: travelTripParams.extend({ personId: z.uuid() }) },
  responses: { 200: jsonContent(okSchema, 'Companheiro removido.'), default: errorResponse },
});

const checklistTemplateList = createRoute({
  method: 'get',
  path: '/api/v1/travel/checklist-templates',
  tags,
  summary: 'Modelos de checklist do dono (semeia na primeira leitura)',
  responses: {
    200: jsonContent(travelChecklistTemplateListSchema, 'Modelos.'),
    default: errorResponse,
  },
});

const checklistTemplateCreate = createRoute({
  method: 'post',
  path: '/api/v1/travel/checklist-templates',
  tags,
  summary: 'Cria um modelo de checklist',
  request: { body: jsonBody(travelChecklistTemplateCreateInputSchema) },
  responses: {
    201: jsonContent(travelChecklistTemplateSchema, 'Modelo criado.'),
    default: errorResponse,
  },
});

const checklistTemplateParams = z.strictObject({ id: z.uuid() });

const checklistTemplateUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/travel/checklist-templates/{id}',
  tags,
  summary: 'Edita o modelo com revisão otimista',
  request: {
    params: checklistTemplateParams,
    body: jsonBody(travelChecklistTemplateUpdateInputSchema),
  },
  responses: {
    200: jsonContent(travelChecklistTemplateSchema, 'Modelo alterado.'),
    default: errorResponse,
  },
});

const checklistTemplateDelete = createRoute({
  method: 'delete',
  path: '/api/v1/travel/checklist-templates/{id}',
  tags,
  summary: 'Apaga o modelo com desfazer',
  request: { params: checklistTemplateParams },
  responses: { 200: jsonContent(okSchema, 'Modelo apagado.'), default: errorResponse },
});

const checklistList = createRoute({
  method: 'get',
  path: '/api/v1/travel/trips/{id}/checklists',
  tags,
  summary: 'Checklists da viagem com progresso',
  request: { params: travelTripParams },
  responses: { 200: jsonContent(travelChecklistListSchema, 'Checklists.'), default: errorResponse },
});

const checklistCreate = createRoute({
  method: 'post',
  path: '/api/v1/travel/trips/{id}/checklists',
  tags,
  summary: 'Cria checklist do zero ou a partir de um modelo',
  request: { params: travelTripParams, body: jsonBody(travelChecklistCreateInputSchema) },
  responses: {
    201: jsonContent(travelChecklistSchema, 'Checklist criada.'),
    default: errorResponse,
  },
});

const checklistApply = createRoute({
  method: 'post',
  path: '/api/v1/travel/trips/{id}/checklists/apply',
  tags,
  summary: 'Aplica um modelo de checklist',
  request: { params: travelTripParams, body: jsonBody(travelChecklistApplyInputSchema) },
  responses: {
    201: jsonContent(travelChecklistSchema, 'Checklist criada.'),
    default: errorResponse,
  },
});

const checklistUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/travel/trips/{id}/checklists/{checklistId}',
  tags,
  summary: 'Renomeia ou reordena a checklist',
  request: {
    params: travelChecklistParamsSchema,
    body: jsonBody(travelChecklistUpdateInputSchema),
  },
  responses: {
    200: jsonContent(travelChecklistSchema, 'Checklist alterada.'),
    default: errorResponse,
  },
});

const checklistDelete = createRoute({
  method: 'delete',
  path: '/api/v1/travel/trips/{id}/checklists/{checklistId}',
  tags,
  summary: 'Apaga a checklist com desfazer',
  request: { params: travelChecklistParamsSchema },
  responses: { 200: jsonContent(okSchema, 'Checklist apagada.'), default: errorResponse },
});

const checklistItemCreate = createRoute({
  method: 'post',
  path: '/api/v1/travel/trips/{id}/checklists/{checklistId}/items',
  tags,
  summary: 'Cria item da checklist',
  request: {
    params: travelChecklistParamsSchema,
    body: jsonBody(travelChecklistItemCreateInputSchema),
  },
  responses: {
    201: jsonContent(travelChecklistItemSchema, 'Item criado.'),
    default: errorResponse,
  },
});

const checklistItemUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/travel/trips/{id}/checklists/{checklistId}/items/{itemId}',
  tags,
  summary: 'Edita ou marca o item da checklist',
  request: {
    params: travelChecklistItemParamsSchema,
    body: jsonBody(travelChecklistItemUpdateInputSchema),
  },
  responses: {
    200: jsonContent(travelChecklistItemSchema, 'Item alterado.'),
    default: errorResponse,
  },
});

const checklistItemDelete = createRoute({
  method: 'delete',
  path: '/api/v1/travel/trips/{id}/checklists/{checklistId}/items/{itemId}',
  tags,
  summary: 'Apaga o item da checklist com desfazer',
  request: { params: travelChecklistItemParamsSchema },
  responses: { 200: jsonContent(okSchema, 'Item apagado.'), default: errorResponse },
});

const checklistItemTask = createRoute({
  method: 'post',
  path: '/api/v1/travel/trips/{id}/checklists/{checklistId}/items/{itemId}/task',
  tags,
  summary: 'Transforma o item da checklist em tarefa',
  request: { params: travelChecklistItemParamsSchema },
  responses: {
    200: jsonContent(z.object({ taskId: z.uuid() }), 'Tarefa criada.'),
    default: errorResponse,
  },
});

export function registerTravelRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(travelTripList, (c) =>
    c.json(vault.services.travelTrips.list(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(travelTripCreate, (c) =>
    c.json(vault.services.travelTrips.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  app.openapi(travelTripOverview, (c) =>
    c.json(vault.services.travelTrips.overview(ctxOf(c, vault)), 200),
  );
  app.openapi(travelTripOrder, (c) => {
    vault.services.travelTrips.reorder(ctxOf(c, vault), c.req.valid('json').ids);
    return c.json(OK, 200);
  });
  app.openapi(travelTripGet, (c) =>
    c.json(vault.services.travelTrips.get(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(travelTripImpact, (c) =>
    c.json(vault.services.travelTrips.impact(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(travelTripUpdate, (c) => {
    const { baseRevision, ...patch } = c.req.valid('json');
    return c.json(
      vault.services.travelTrips.update(
        ctxOf(c, vault),
        c.req.valid('param').id,
        baseRevision,
        patch,
      ),
      200,
    );
  });
  app.openapi(travelTripDelete, (c) => {
    vault.services.travelTrips.remove(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });
  app.openapi(travelTripCover, (c) => {
    const { photoId, baseRevision } = c.req.valid('json');
    return c.json(
      vault.services.travelTrips.setCover(
        ctxOf(c, vault),
        c.req.valid('param').id,
        photoId,
        baseRevision,
      ),
      200,
    );
  });
  app.openapi(travelTripArea, (c) => {
    const { lifeAreaId } = c.req.valid('json');
    return c.json(
      vault.services.travelTrips.setArea(ctxOf(c, vault), c.req.valid('param').id, lifeAreaId),
      200,
    );
  });
  app.openapi(travelTripGoal, (c) => {
    const { goalId } = c.req.valid('json');
    return c.json(
      vault.services.travelTrips.setGoal(ctxOf(c, vault), c.req.valid('param').id, goalId),
      200,
    );
  });
  app.openapi(travelTripAccount, (c) => {
    const { accountId } = c.req.valid('json');
    return c.json(
      vault.services.travelTrips.setDefaultAccount(
        ctxOf(c, vault),
        c.req.valid('param').id,
        accountId,
      ),
      200,
    );
  });

  app.openapi(travelTripMap, (c) => {
    const ctx = ctxOf(c, vault);
    const id = c.req.valid('param').id;
    const trip = vault.services.travelTrips.get(ctx, id);
    const reservations = vault.services.travelReservations.list(ctx, id, {}).items;
    const visited = vault.services.travelPlaces.visited(ctx).items;
    const wish = vault.services.travelPlaces.wishlist(ctx).items;
    const places = [...visited, ...wish.filter((place) => place.tripId === id)];
    const visitedCountryCodes = [
      ...new Set(
        visited.flatMap((place) => (place.countryCode === null ? [] : [place.countryCode])),
      ),
    ];
    return c.json({ stops: trip.stops, reservations, places, visitedCountryCodes }, 200);
  });

  app.openapi(itineraryGet, (c) =>
    c.json(vault.services.travelItinerary.days(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(itineraryCreate, (c) =>
    c.json(
      vault.services.travelItinerary.create(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      201,
    ),
  );
  app.openapi(itineraryUpdate, (c) => {
    const { baseRevision, ...patch } = c.req.valid('json');
    const { id, itemId } = c.req.valid('param');
    return c.json(
      vault.services.travelItinerary.update(ctxOf(c, vault), id, itemId, baseRevision, patch),
      200,
    );
  });
  app.openapi(itineraryDelete, (c) => {
    const { id, itemId } = c.req.valid('param');
    vault.services.travelItinerary.remove(ctxOf(c, vault), id, itemId);
    return c.json(OK, 200);
  });
  app.openapi(itineraryMove, (c) => {
    const ctx = ctxOf(c, vault);
    const { id, itemId } = c.req.valid('param');
    vault.services.travelItinerary.move(ctx, id, itemId, c.req.valid('json'));
    return c.json(vault.services.travelItinerary.days(ctx, id), 200);
  });
  app.openapi(itineraryTask, (c) => {
    const { id, itemId } = c.req.valid('param');
    return c.json(vault.services.travelItinerary.toTask(ctxOf(c, vault), id, itemId), 200);
  });

  app.openapi(companionList, (c) =>
    c.json(vault.services.travelCompanions.list(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(companionAdd, (c) =>
    c.json(
      vault.services.travelCompanions.add(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json').personId,
      ),
      201,
    ),
  );
  app.openapi(companionRemove, (c) => {
    const { id, personId } = c.req.valid('param');
    vault.services.travelCompanions.remove(ctxOf(c, vault), id, personId);
    return c.json(OK, 200);
  });

  app.openapi(checklistTemplateList, (c) =>
    c.json(vault.services.travelChecklists.templates(ctxOf(c, vault)), 200),
  );
  app.openapi(checklistTemplateCreate, (c) =>
    c.json(
      vault.services.travelChecklists.createTemplate(ctxOf(c, vault), c.req.valid('json')),
      201,
    ),
  );
  app.openapi(checklistTemplateUpdate, (c) => {
    const { baseRevision, ...patch } = c.req.valid('json');
    return c.json(
      vault.services.travelChecklists.updateTemplate(
        ctxOf(c, vault),
        c.req.valid('param').id,
        baseRevision,
        patch,
      ),
      200,
    );
  });
  app.openapi(checklistTemplateDelete, (c) => {
    vault.services.travelChecklists.removeTemplate(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });

  app.openapi(checklistList, (c) =>
    c.json(vault.services.travelChecklists.list(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(checklistCreate, (c) =>
    c.json(
      vault.services.travelChecklists.create(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      201,
    ),
  );
  app.openapi(checklistApply, (c) =>
    c.json(
      vault.services.travelChecklists.applyTemplate(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json').templateId,
      ),
      201,
    ),
  );
  app.openapi(checklistUpdate, (c) => {
    const { baseRevision, ...patch } = c.req.valid('json');
    const { id, checklistId } = c.req.valid('param');
    return c.json(
      vault.services.travelChecklists.update(ctxOf(c, vault), id, checklistId, baseRevision, patch),
      200,
    );
  });
  app.openapi(checklistDelete, (c) => {
    const { id, checklistId } = c.req.valid('param');
    vault.services.travelChecklists.remove(ctxOf(c, vault), id, checklistId);
    return c.json(OK, 200);
  });
  app.openapi(checklistItemCreate, (c) => {
    const { id, checklistId } = c.req.valid('param');
    return c.json(
      vault.services.travelChecklists.addItem(
        ctxOf(c, vault),
        id,
        checklistId,
        c.req.valid('json'),
      ),
      201,
    );
  });
  app.openapi(checklistItemUpdate, (c) => {
    const { baseRevision, ...patch } = c.req.valid('json');
    const { id, checklistId, itemId } = c.req.valid('param');
    return c.json(
      vault.services.travelChecklists.updateItem(
        ctxOf(c, vault),
        id,
        checklistId,
        itemId,
        baseRevision,
        patch,
      ),
      200,
    );
  });
  app.openapi(checklistItemDelete, (c) => {
    const { id, checklistId, itemId } = c.req.valid('param');
    vault.services.travelChecklists.removeItem(ctxOf(c, vault), id, checklistId, itemId);
    return c.json(OK, 200);
  });
  app.openapi(checklistItemTask, (c) => {
    const { id, checklistId, itemId } = c.req.valid('param');
    return c.json(
      vault.services.travelChecklists.toTask(ctxOf(c, vault), id, checklistId, itemId),
      200,
    );
  });
}
