import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  dreamBoardCreateInputSchema,
  dreamBoardBackgroundInputSchema,
  dreamBoardDeleteResultSchema,
  dreamBoardDetailSchema,
  dreamBoardItemCreateInputSchema,
  dreamBoardItemParamsSchema,
  dreamBoardItemSchema,
  dreamBoardItemUpdateInputSchema,
  dreamBoardListQuerySchema,
  dreamBoardListSchema,
  dreamBoardOrderInputSchema,
  dreamBoardParamsSchema,
  dreamBoardUpdateInputSchema,
  dreamLayoutInputSchema,
  dreamMosaicMoveInputSchema,
  dreamTravelCandidatesSchema,
  dreamFromTravelInputSchema,
  dreamDetailSchema,
  okSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

const tags = ['dreams'];

const boardList = createRoute({
  method: 'get',
  path: '/api/v1/dreams/boards',
  tags,
  summary: 'Quadros legíveis (cria o principal pessoal se não houver)',
  request: { query: dreamBoardListQuerySchema },
  responses: { 200: jsonContent(dreamBoardListSchema, 'Quadros.'), default: errorResponse },
});

const boardCreate = createRoute({
  method: 'post',
  path: '/api/v1/dreams/boards',
  tags,
  summary: 'Cria o quadro no escopo pessoal ou da cúpula',
  request: { body: jsonBody(dreamBoardCreateInputSchema) },
  responses: { 201: jsonContent(dreamBoardDetailSchema, 'Quadro criado.'), default: errorResponse },
});

const boardOrder = createRoute({
  method: 'put',
  path: '/api/v1/dreams/boards/order',
  tags,
  summary: 'Grava a ordem inteira dos quadros do escopo numa transação',
  request: { body: jsonBody(dreamBoardOrderInputSchema) },
  responses: { 200: jsonContent(okSchema, 'Ordem gravada.'), default: errorResponse },
});

const boardGet = createRoute({
  method: 'get',
  path: '/api/v1/dreams/boards/{id}',
  tags,
  summary: 'Quadro com itens ativos, sonhos e papel',
  request: { params: dreamBoardParamsSchema },
  responses: { 200: jsonContent(dreamBoardDetailSchema, 'Quadro.'), default: errorResponse },
});

const boardUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/dreams/boards/{id}',
  tags,
  summary: 'Renomeia o quadro com revisão otimista',
  request: { params: dreamBoardParamsSchema, body: jsonBody(dreamBoardUpdateInputSchema) },
  responses: {
    200: jsonContent(dreamBoardDetailSchema, 'Quadro alterado.'),
    default: errorResponse,
  },
});

const boardDelete = createRoute({
  method: 'delete',
  path: '/api/v1/dreams/boards/{id}',
  tags,
  summary: 'Apaga o quadro com desfazer e promove o principal',
  request: { params: dreamBoardParamsSchema },
  responses: {
    200: jsonContent(dreamBoardDeleteResultSchema, 'Quadro apagado, com o novo principal.'),
    default: errorResponse,
  },
});

const boardMain = createRoute({
  method: 'put',
  path: '/api/v1/dreams/boards/{id}/main',
  tags,
  summary: 'Torna o quadro o principal do escopo',
  request: { params: dreamBoardParamsSchema },
  responses: {
    200: jsonContent(dreamBoardDetailSchema, 'Quadro principal.'),
    default: errorResponse,
  },
});

const itemCreate = createRoute({
  method: 'post',
  path: '/api/v1/dreams/boards/{id}/items',
  tags,
  summary: 'Põe sonho, frase ou imagem no quadro',
  request: { params: dreamBoardParamsSchema, body: jsonBody(dreamBoardItemCreateInputSchema) },
  responses: { 201: jsonContent(dreamBoardItemSchema, 'Item criado.'), default: errorResponse },
});

const itemUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/dreams/boards/{id}/items/{itemId}',
  tags,
  summary: 'Edita o texto ou o estilo da frase do quadro',
  request: { params: dreamBoardItemParamsSchema, body: jsonBody(dreamBoardItemUpdateInputSchema) },
  responses: { 200: jsonContent(dreamBoardItemSchema, 'Item alterado.'), default: errorResponse },
});

const itemDelete = createRoute({
  method: 'delete',
  path: '/api/v1/dreams/boards/{id}/items/{itemId}',
  tags,
  summary: 'Tira o item do quadro com desfazer',
  request: { params: dreamBoardItemParamsSchema },
  responses: { 200: jsonContent(okSchema, 'Item apagado.'), default: errorResponse },
});

const background = createRoute({
  method: 'put',
  path: '/api/v1/dreams/boards/{id}/background',
  tags,
  summary: 'Troca o fundo do quadro entre os prontos e a imagem do usuário',
  request: { params: dreamBoardParamsSchema, body: jsonBody(dreamBoardBackgroundInputSchema) },
  responses: {
    200: jsonContent(dreamBoardDetailSchema, 'Fundo alterado.'),
    default: errorResponse,
  },
});

const layout = createRoute({
  method: 'put',
  path: '/api/v1/dreams/boards/{id}/layout',
  tags,
  summary: 'Grava a geometria dos itens alterados com a revisão do layout',
  request: { params: dreamBoardParamsSchema, body: jsonBody(dreamLayoutInputSchema) },
  responses: {
    200: jsonContent(dreamBoardDetailSchema, 'Layout gravado.'),
    default: errorResponse,
  },
});

const mosaicMove = createRoute({
  method: 'post',
  path: '/api/v1/dreams/boards/{id}/items/{itemId}/mosaic-move',
  tags,
  summary: 'Reordena o item no mosaico com a revisão do layout',
  request: {
    params: dreamBoardItemParamsSchema,
    body: jsonBody(dreamMosaicMoveInputSchema),
  },
  responses: {
    200: jsonContent(dreamBoardDetailSchema, 'Mosaico reordenado.'),
    default: errorResponse,
  },
});

const travelCandidates = createRoute({
  method: 'get',
  path: '/api/v1/dreams/boards/{boardId}/travel-candidates',
  tags,
  summary: 'Viagens sonho e lugares desejados que ainda não viraram sonho',
  request: { params: z.strictObject({ boardId: z.uuid() }) },
  responses: {
    200: jsonContent(dreamTravelCandidatesSchema, 'Candidatos.'),
    default: errorResponse,
  },
});

const fromTravel = createRoute({
  method: 'post',
  path: '/api/v1/dreams/boards/{boardId}/from-travel',
  tags,
  summary: 'Traz a viagem ou o lugar para o quadro como sonho ligado',
  request: {
    params: z.strictObject({ boardId: z.uuid() }),
    body: jsonBody(dreamFromTravelInputSchema),
  },
  responses: { 201: jsonContent(dreamDetailSchema, 'Sonho criado.'), default: errorResponse },
});

export function registerDreamBoardRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(boardList, (c) =>
    c.json(vault.services.dreamBoards.list(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(boardCreate, (c) =>
    c.json(vault.services.dreamBoards.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  app.openapi(boardOrder, (c) => {
    vault.services.dreamBoards.reorder(ctxOf(c, vault), c.req.valid('json').ids);
    return c.json(OK, 200);
  });
  app.openapi(boardGet, (c) =>
    c.json(vault.services.dreamBoards.get(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(boardUpdate, (c) => {
    const { baseRevision, ...patch } = c.req.valid('json');
    return c.json(
      vault.services.dreamBoards.update(
        ctxOf(c, vault),
        c.req.valid('param').id,
        baseRevision,
        patch,
      ),
      200,
    );
  });
  app.openapi(boardDelete, (c) => {
    const { mainBoardId } = vault.services.dreamBoards.remove(
      ctxOf(c, vault),
      c.req.valid('param').id,
    );
    return c.json({ ok: true as const, mainBoardId }, 200);
  });
  app.openapi(boardMain, (c) =>
    c.json(vault.services.dreamBoards.setMain(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(itemCreate, (c) =>
    c.json(
      vault.services.dreamBoards.addItem(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      201,
    ),
  );
  app.openapi(itemUpdate, (c) => {
    const { baseRevision, ...patch } = c.req.valid('json');
    const { id, itemId } = c.req.valid('param');
    return c.json(
      vault.services.dreamBoards.updateItem(ctxOf(c, vault), id, itemId, baseRevision, patch),
      200,
    );
  });
  app.openapi(itemDelete, (c) => {
    const { id, itemId } = c.req.valid('param');
    vault.services.dreamBoards.removeItem(ctxOf(c, vault), id, itemId);
    return c.json(OK, 200);
  });
  app.openapi(background, (c) =>
    c.json(
      vault.services.dreamBoards.setBackground(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      200,
    ),
  );
  app.openapi(layout, (c) => {
    const { layoutRevision, items } = c.req.valid('json');
    return c.json(
      vault.services.dreamBoards.saveLayout(
        ctxOf(c, vault),
        c.req.valid('param').id,
        layoutRevision,
        items,
      ),
      200,
    );
  });
  app.openapi(mosaicMove, (c) => {
    const { id, itemId } = c.req.valid('param');
    return c.json(
      vault.services.dreamBoards.moveMosaic(ctxOf(c, vault), id, itemId, c.req.valid('json')),
      200,
    );
  });
  app.openapi(travelCandidates, (c) =>
    c.json(
      vault.services.dreamLinks.travelCandidates(ctxOf(c, vault), c.req.valid('param').boardId),
      200,
    ),
  );
  app.openapi(fromTravel, async (c) =>
    c.json(
      await vault.services.dreamLinks.fromTravel(
        ctxOf(c, vault),
        c.req.valid('param').boardId,
        c.req.valid('json'),
      ),
      201,
    ),
  );
}
