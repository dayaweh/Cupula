import { createRoute } from '@hono/zod-openapi';
import {
  financeAccountAdjustInputSchema,
  financeAccountCreateInputSchema,
  financeAccountListQuerySchema,
  financeAccountListSchema,
  financeAccountOrderInputSchema,
  financeAccountSchema,
  financeAccountUpdateInputSchema,
  financeCategoryCreateInputSchema,
  financeCategoryDeleteQuerySchema,
  financeCategoryListSchema,
  financeCategoryOrderInputSchema,
  financeCategorySchema,
  financeCategoryUpdateInputSchema,
  financeDeleteResultSchema,
  idParamsSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

/**
 * Rotas HTTP de contas e categorias de Finanças (contrato da fase 5, seções 2.2, 2.3, 4.2, 5
 * e 6).
 *
 * A ordem é a do contrato: `PUT /finance/accounts/order` vem antes de `/finance/accounts/{id}`
 * e `PUT /finance/categories/order` antes de `/finance/categories/{id}`, senão `order` seria
 * lida como identificador. Nenhuma rota fala com o banco: leitura e escrita passam pelo
 * `FinanceAccountsService` e pelo `FinanceCategoriesService`, que filtram por usuário e
 * devolvem `404` para id de outro usuário (6.2), nunca `403`.
 *
 * Saldo, dívida, disponível e revisão são calculados no serviço: os schemas de entrada do
 * contrato são estritos e não aceitam campo calculado (6.1 e 6.6). A edição da conta confere
 * `baseRevision` (409 com `details.currentRevision`) e o teto de contas responde `409` (6.4).
 */

const tags = ['finance'];

const accountList = createRoute({
  method: 'get',
  path: '/api/v1/finance/accounts',
  tags,
  summary: 'Lista as contas na ordem da tela, com saldo calculado (arquivadas quando pedidas)',
  request: { query: financeAccountListQuerySchema },
  responses: { 200: jsonContent(financeAccountListSchema, 'Contas.'), default: errorResponse },
});

const accountCreate = createRoute({
  method: 'post',
  path: '/api/v1/finance/accounts',
  tags,
  summary: 'Cria uma conta (corrente, poupança, dinheiro, investimento ou cartão)',
  request: { body: jsonBody(financeAccountCreateInputSchema) },
  responses: { 201: jsonContent(financeAccountSchema, 'Conta criada.'), default: errorResponse },
});

const accountOrder = createRoute({
  method: 'put',
  path: '/api/v1/finance/accounts/order',
  tags,
  summary: 'Reordena as contas (lista completa de ids, na ordem final)',
  request: { body: jsonBody(financeAccountOrderInputSchema) },
  responses: {
    200: jsonContent(financeAccountListSchema, 'Contas na nova ordem.'),
    default: errorResponse,
  },
});

const accountGet = createRoute({
  method: 'get',
  path: '/api/v1/finance/accounts/{id}',
  tags,
  summary: 'Detalhe da conta, com saldo, dívida e disponível calculados',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(financeAccountSchema, 'Conta.'), default: errorResponse },
});

const accountUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/finance/accounts/{id}',
  tags,
  summary: 'Altera a conta com revisão otimista (409 com `details.currentRevision`)',
  request: { params: idParamsSchema, body: jsonBody(financeAccountUpdateInputSchema) },
  responses: { 200: jsonContent(financeAccountSchema, 'Conta alterada.'), default: errorResponse },
});

const accountDelete = createRoute({
  method: 'delete',
  path: '/api/v1/finance/accounts/{id}',
  tags,
  summary: 'Exclui a conta sem lançamentos (com lançamentos, 409 sugere arquivar)',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(financeDeleteResultSchema, 'Conta excluída.'),
    default: errorResponse,
  },
});

const accountArchive = createRoute({
  method: 'post',
  path: '/api/v1/finance/accounts/{id}/archive',
  tags,
  summary: 'Arquiva a conta sem apagar o histórico',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(financeAccountSchema, 'Conta arquivada.'),
    default: errorResponse,
  },
});

const accountUnarchive = createRoute({
  method: 'post',
  path: '/api/v1/finance/accounts/{id}/unarchive',
  tags,
  summary: 'Desarquiva a conta',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(financeAccountSchema, 'Conta desarquivada.'),
    default: errorResponse,
  },
});

const accountAdjust = createRoute({
  method: 'post',
  path: '/api/v1/finance/accounts/{id}/adjust',
  tags,
  summary: 'Ajusta o saldo do dia: a diferença vira lançamento de ajuste',
  request: { params: idParamsSchema, body: jsonBody(financeAccountAdjustInputSchema) },
  responses: {
    200: jsonContent(financeAccountSchema, 'Conta com o saldo ajustado.'),
    default: errorResponse,
  },
});

const categoryList = createRoute({
  method: 'get',
  path: '/api/v1/finance/categories',
  tags,
  summary: 'Lista a árvore de categorias de um nível (padrão semeado na primeira leitura)',
  responses: { 200: jsonContent(financeCategoryListSchema, 'Categorias.'), default: errorResponse },
});

const categoryCreate = createRoute({
  method: 'post',
  path: '/api/v1/finance/categories',
  tags,
  summary: 'Cria uma categoria ou subcategoria (mesmo tipo da mãe, um nível só)',
  request: { body: jsonBody(financeCategoryCreateInputSchema) },
  responses: {
    201: jsonContent(financeCategorySchema, 'Categoria criada.'),
    default: errorResponse,
  },
});

const categoryOrder = createRoute({
  method: 'put',
  path: '/api/v1/finance/categories/order',
  tags,
  summary: 'Reordena as categorias (lista completa de ids, na ordem final)',
  request: { body: jsonBody(financeCategoryOrderInputSchema) },
  responses: {
    200: jsonContent(financeCategoryListSchema, 'Categorias na nova ordem.'),
    default: errorResponse,
  },
});

const categoryUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/finance/categories/{id}',
  tags,
  summary: 'Altera a categoria',
  request: { params: idParamsSchema, body: jsonBody(financeCategoryUpdateInputSchema) },
  responses: {
    200: jsonContent(financeCategorySchema, 'Categoria alterada.'),
    default: errorResponse,
  },
});

const categoryDelete = createRoute({
  method: 'delete',
  path: '/api/v1/finance/categories/{id}',
  tags,
  summary: 'Exclui a categoria; com lançamentos, `moveTo` recebe os lançamentos',
  request: { params: idParamsSchema, query: financeCategoryDeleteQuerySchema },
  responses: {
    200: jsonContent(financeDeleteResultSchema, 'Categoria excluída.'),
    default: errorResponse,
  },
});

/** Registro das rotas de contas e categorias, com as fixas antes das que recebem id. */
export function registerFinanceRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(accountList, (c) =>
    c.json(vault.services.financeAccounts.list(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(accountCreate, (c) =>
    c.json(vault.services.financeAccounts.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  // `/finance/accounts/order` antes de `/finance/accounts/{id}`: `order` não é um id.
  app.openapi(accountOrder, (c) =>
    c.json(vault.services.financeAccounts.reorder(ctxOf(c, vault), c.req.valid('json')), 200),
  );

  app.openapi(accountGet, (c) =>
    c.json(vault.services.financeAccounts.get(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(accountUpdate, (c) =>
    c.json(
      vault.services.financeAccounts.update(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      200,
    ),
  );
  app.openapi(accountArchive, (c) =>
    c.json(vault.services.financeAccounts.archive(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(accountUnarchive, (c) =>
    c.json(vault.services.financeAccounts.unarchive(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(accountAdjust, (c) =>
    c.json(
      vault.services.financeAccounts.adjustBalance(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      200,
    ),
  );
  app.openapi(accountDelete, (c) => {
    vault.services.financeAccounts.remove(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });

  app.openapi(categoryList, (c) =>
    c.json(vault.services.financeCategories.list(ctxOf(c, vault)), 200),
  );
  app.openapi(categoryCreate, (c) =>
    c.json(vault.services.financeCategories.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  // `/finance/categories/order` antes de `/finance/categories/{id}` pelo mesmo motivo.
  app.openapi(categoryOrder, (c) =>
    c.json(vault.services.financeCategories.reorder(ctxOf(c, vault), c.req.valid('json')), 200),
  );
  app.openapi(categoryUpdate, (c) =>
    c.json(
      vault.services.financeCategories.update(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      200,
    ),
  );
  app.openapi(categoryDelete, (c) => {
    vault.services.financeCategories.remove(
      ctxOf(c, vault),
      c.req.valid('param').id,
      c.req.valid('query').moveTo ?? null,
    );
    return c.json(OK, 200);
  });
}
