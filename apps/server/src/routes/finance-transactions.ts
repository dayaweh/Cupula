import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  financeCardStatementsQuerySchema,
  financeCardStatementsSchema,
  financeDeleteResultSchema,
  financeStatementPayInputSchema,
  financeStatementPaymentResultSchema,
  financeStatementSchema,
  financeTransactionClearInputSchema,
  financeTransactionCreateInputSchema,
  financeTransactionExportQuerySchema,
  financeTransactionListQuerySchema,
  financeTransactionListSchema,
  financeTransactionSchema,
  financeTransactionScopeQuerySchema,
  financeTransactionUpdateInputSchema,
  idParamsSchema,
  idSchema,
  monthSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';
import { USER_CONTENT_CSP } from './files.ts';

const tags = ['finance'];

const cardMonthParamsSchema = z.strictObject({ id: idSchema, month: monthSchema });

const transactionList = createRoute({
  method: 'get',
  path: '/api/v1/finance/transactions',
  tags,
  summary: 'Lista os lançamentos do período por cursor, com os filtros da tela',
  request: { query: financeTransactionListQuerySchema },
  responses: {
    200: jsonContent(financeTransactionListSchema, 'Lançamentos.'),
    default: errorResponse,
  },
});

const transactionCreate = createRoute({
  method: 'post',
  path: '/api/v1/finance/transactions',
  tags,
  summary: 'Cria receita, despesa (com parcelas no cartão), transferência ou ajuste',
  request: { body: jsonBody(financeTransactionCreateInputSchema) },
  responses: {
    201: jsonContent(financeTransactionSchema, 'Lançamento criado.'),
    default: errorResponse,
  },
});

const transactionExport = createRoute({
  method: 'get',
  path: '/api/v1/finance/transactions/export.csv',
  tags,
  summary: 'Exporta os lançamentos do filtro atual em CSV (download, UTF-8 com BOM)',
  request: { query: financeTransactionExportQuerySchema },
  responses: {
    200: {
      description: 'CSV dos lançamentos, como download.',
      content: { 'text/csv': { schema: { type: 'string' } } },
    },
    default: errorResponse,
  },
});

const transactionGet = createRoute({
  method: 'get',
  path: '/api/v1/finance/transactions/{id}',
  tags,
  summary: 'Detalhe do lançamento',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(financeTransactionSchema, 'Lançamento.'), default: errorResponse },
});

const transactionUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/finance/transactions/{id}',
  tags,
  summary: 'Altera o lançamento ou a parcela e as seguintes (`scope=following`)',
  request: {
    params: idParamsSchema,
    query: financeTransactionScopeQuerySchema,
    body: jsonBody(financeTransactionUpdateInputSchema),
  },
  responses: {
    200: jsonContent(financeTransactionSchema, 'Lançamento alterado.'),
    default: errorResponse,
  },
});

const transactionDelete = createRoute({
  method: 'delete',
  path: '/api/v1/finance/transactions/{id}',
  tags,
  summary: 'Exclui o lançamento ou a parcela e as seguintes (com desfazer)',
  request: { params: idParamsSchema, query: financeTransactionScopeQuerySchema },
  responses: {
    200: jsonContent(financeDeleteResultSchema, 'Lançamento excluído.'),
    default: errorResponse,
  },
});

const transactionClear = createRoute({
  method: 'post',
  path: '/api/v1/finance/transactions/{id}/clear',
  tags,
  summary: 'Efetiva o previsto, com valor opcional (conta de luz varia)',
  request: { params: idParamsSchema, body: jsonBody(financeTransactionClearInputSchema) },
  responses: {
    200: jsonContent(financeTransactionSchema, 'Lançamento efetivado.'),
    default: errorResponse,
  },
});

const statementsList = createRoute({
  method: 'get',
  path: '/api/v1/finance/cards/{id}/statements',
  tags,
  summary: 'Lista as faturas do cartão no intervalo de meses (até 24)',
  request: { params: idParamsSchema, query: financeCardStatementsQuerySchema },
  responses: {
    200: jsonContent(financeCardStatementsSchema, 'Faturas.'),
    default: errorResponse,
  },
});

const statementGet = createRoute({
  method: 'get',
  path: '/api/v1/finance/cards/{id}/statements/{month}',
  tags,
  summary: 'A fatura do mês, com as compras e o estado calculado',
  request: { params: cardMonthParamsSchema },
  responses: { 200: jsonContent(financeStatementSchema, 'Fatura.'), default: errorResponse },
});

const statementPay = createRoute({
  method: 'post',
  path: '/api/v1/finance/cards/{id}/statements/{month}/pay',
  tags,
  summary: 'Paga (ou paga parte de) a fatura, por transferência da conta pagadora',
  request: { params: cardMonthParamsSchema, body: jsonBody(financeStatementPayInputSchema) },
  responses: {
    200: jsonContent(financeStatementPaymentResultSchema, 'Pagamento da fatura e novo estado.'),
    default: errorResponse,
  },
});

export function registerFinanceTransactionRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(transactionList, (c) =>
    c.json(vault.services.financeTransactions.list(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(transactionCreate, (c) =>
    c.json(vault.services.financeTransactions.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  app.openapi(transactionExport, (c) => {
    const exported = vault.services.financeTransactions.exportCsv(
      ctxOf(c, vault),
      c.req.valid('query'),
    );
    return new Response(exported.csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${exported.fileName}"`,
        'Content-Security-Policy': USER_CONTENT_CSP,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    });
  });

  app.openapi(transactionGet, (c) =>
    c.json(vault.services.financeTransactions.get(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(transactionUpdate, (c) =>
    c.json(
      vault.services.financeTransactions.update(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
        c.req.valid('query').scope,
      ),
      200,
    ),
  );
  app.openapi(transactionDelete, (c) => {
    vault.services.financeTransactions.remove(
      ctxOf(c, vault),
      c.req.valid('param').id,
      c.req.valid('query').scope,
    );
    return c.json(OK, 200);
  });
  app.openapi(transactionClear, (c) =>
    c.json(
      vault.services.financeTransactions.clear(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      200,
    ),
  );

  app.openapi(statementsList, (c) =>
    c.json(
      vault.services.financeTransactions.statements(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('query').from,
        c.req.valid('query').to,
      ),
      200,
    ),
  );
  app.openapi(statementGet, (c) =>
    c.json(
      vault.services.financeTransactions.statement(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('param').month,
      ),
      200,
    ),
  );
  app.openapi(statementPay, (c) =>
    c.json(
      vault.services.financeTransactions.payStatement(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('param').month,
        c.req.valid('json').fromAccountId,
        c.req.valid('json').amountCents,
        c.req.valid('json').day,
      ),
      200,
    ),
  );
}
