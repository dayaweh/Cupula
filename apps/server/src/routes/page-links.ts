import { createRoute } from '@hono/zod-openapi';
import {
  cursorQuerySchema,
  idParamsSchema,
  idSchema,
  pageGraphQuerySchema,
  pageGraphSchema,
  pageLinkListSchema,
  pageLinkTargetListSchema,
  pageLinkTargetQuerySchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonContent } from '../http.ts';

/**
 * Vínculos, backlinks e grafo (contrato da fase 1, seções 2.5, 2.15, 5.2 e 9.3 C2).
 *
 * `GET /pages/graph` é estática e precisa ser registrada **antes** de `GET /pages/:id`
 * (tarefa C1): por isso `registerPageLinkRoutes` deve ser chamado antes de
 * `registerPageRoutes` em `app.ts`. `GET /pages/:id/backlinks` não conflita, porque tem um
 * segmento a mais do que `/pages/:id`.
 *
 * Nada aqui fala com o banco: a rota valida a entrada com o contrato e repassa ao
 * `PageLinksService`, que já filtra por usuário e resolve título × id (2.5).
 */

const tags = ['pages'];

const graphRoute = createRoute({
  method: 'get',
  path: '/api/v1/pages/graph',
  tags,
  summary: 'Grafo de vínculos entre páginas',
  description:
    'Nós e arestas das menções resolvidas, com filtro por página (1–2 saltos) e por tag. ' +
    'Acima de 500 nós ou 2 000 arestas a resposta vem com `truncated: true`.',
  request: { query: pageGraphQuerySchema },
  responses: {
    200: jsonContent(pageGraphSchema, 'Nós e arestas do grafo.'),
    default: errorResponse,
  },
});

/**
 * O contrato da fase 1 tipa só `q`; a fase 6 acrescenta `cupolaId` para o autocomplete da
 * nota de cúpula (5.5). O campo é declarado aqui, ao lado da rota, para o schema fechado não
 * recusar o parâmetro antes de `linkTargets` receber o terceiro argumento.
 */
const linkTargetsQuerySchema = pageLinkTargetQuerySchema.extend({
  cupolaId: idSchema.optional(),
});

const linkTargetsRoute = createRoute({
  method: 'get',
  path: '/api/v1/pages/link-targets',
  tags,
  summary: 'Busca títulos para o autocomplete do `[[ ]]`',
  description:
    'Só páginas vivas, por título normalizado; até 10 itens. Sem `cupolaId`, só páginas ' +
    'pessoais; com `cupolaId`, só notas daquela cúpula (fase 6, 4.5 e 5.5).',
  request: { query: linkTargetsQuerySchema },
  responses: {
    200: jsonContent(pageLinkTargetListSchema, 'Títulos possíveis para o vínculo.'),
    default: errorResponse,
  },
});

const backlinksRoute = createRoute({
  method: 'get',
  path: '/api/v1/pages/{id}/backlinks',
  tags,
  summary: 'Páginas que mencionam esta, paginadas por cursor',
  description:
    'Inclui as pendentes cujo título digitado é o desta página e marca "na lixeira" quem ' +
    'menciona e está na lixeira.',
  request: { params: idParamsSchema, query: cursorQuerySchema },
  responses: {
    200: jsonContent(pageLinkListSchema, 'Backlinks da página.'),
    default: errorResponse,
  },
});

export function registerPageLinkRoutes(app: App, { vault }: RouteDeps): void {
  // Estática antes de `/pages/{id}` (ordem do contrato, seção 5).
  app.openapi(linkTargetsRoute, (c) => {
    const { q, cupolaId } = c.req.valid('query');
    // Sem `cupolaId` o autocomplete é pessoal; com ele, só a mesma cúpula (4.5).
    return c.json(vault.services.pageLinks.linkTargets(ctxOf(c, vault), q, cupolaId ?? null), 200);
  });

  app.openapi(graphRoute, (c) =>
    c.json(vault.services.pageLinks.graph(ctxOf(c, vault), c.req.valid('query')), 200),
  );

  app.openapi(backlinksRoute, (c) =>
    c.json(
      vault.services.pageLinks.backlinks(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('query'),
      ),
      200,
    ),
  );
}
