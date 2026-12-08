import path from 'node:path';
import { createRoute } from '@hono/zod-openapi';
import {
  idParamsSchema,
  mcpActivityPageSchema,
  mcpActivityQuerySchema,
  mcpApprovalListSchema,
  mcpApprovalQuerySchema,
  mcpApprovalSchema,
  mcpClientCreateInputSchema,
  mcpClientCreatedSchema,
  mcpClientListSchema,
  mcpClientPatchInputSchema,
  mcpClientSchema,
  mcpConnectionSchema,
} from '@cupula/contracts';
import { executeMcpApproval, ValidationError } from '@cupula/domain';
import { REPO_ROOT } from '../config.ts';
import { ctxOf, sessionOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent } from '../http.ts';

const tags = ['ai'];

const aiClientList = createRoute({
  method: 'get',
  path: '/api/v1/ai/clients',
  tags,
  summary: 'Lista os clientes da IA conectada, sem token',
  responses: { 200: jsonContent(mcpClientListSchema, 'Clientes.'), default: errorResponse },
});

const aiClientCreate = createRoute({
  method: 'post',
  path: '/api/v1/ai/clients',
  tags,
  summary: 'Cria um cliente da IA e devolve o token uma vez só',
  request: { body: jsonBody(mcpClientCreateInputSchema) },
  responses: {
    201: jsonContent(mcpClientCreatedSchema, 'Cliente criado; o token só aparece aqui.'),
    default: errorResponse,
  },
});

const aiClientPatch = createRoute({
  method: 'patch',
  path: '/api/v1/ai/clients/{id}',
  tags,
  summary: 'Renomeia ou muda o escopo de um cliente',
  request: { params: idParamsSchema, body: jsonBody(mcpClientPatchInputSchema) },
  responses: { 200: jsonContent(mcpClientSchema, 'Cliente alterado.'), default: errorResponse },
});

const aiClientRevoke = createRoute({
  method: 'post',
  path: '/api/v1/ai/clients/{id}/revoke',
  tags,
  summary: 'Revoga um cliente na hora',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(mcpClientSchema, 'Cliente revogado.'), default: errorResponse },
});

const aiApprovalList = createRoute({
  method: 'get',
  path: '/api/v1/ai/approvals',
  tags,
  summary: 'Lista os pedidos de aprovação',
  request: { query: mcpApprovalQuerySchema },
  responses: { 200: jsonContent(mcpApprovalListSchema, 'Pedidos.'), default: errorResponse },
});

const aiApprovalApprove = createRoute({
  method: 'post',
  path: '/api/v1/ai/approvals/{id}/approve',
  tags,
  summary: 'Aprova e executa um pedido',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(mcpApprovalSchema, 'Pedido decidido.'), default: errorResponse },
});

const aiApprovalReject = createRoute({
  method: 'post',
  path: '/api/v1/ai/approvals/{id}/reject',
  tags,
  summary: 'Recusa um pedido',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(mcpApprovalSchema, 'Pedido decidido.'), default: errorResponse },
});

const aiActivity = createRoute({
  method: 'get',
  path: '/api/v1/ai/activity',
  tags,
  summary: 'Escritas, leituras e pedidos da IA por cliente',
  request: { query: mcpActivityQuerySchema },
  responses: {
    200: jsonContent(mcpActivityPageSchema, 'Página da atividade.'),
    default: errorResponse,
  },
});

const aiConnection = createRoute({
  method: 'get',
  path: '/api/v1/ai/connection',
  tags,
  summary: 'Porta do servidor e caminho da ponte, para as receitas de conexão',
  responses: {
    200: jsonContent(mcpConnectionSchema, 'Dados da conexão.'),
    default: errorResponse,
  },
});

const BRIDGE_PATH = path.join(REPO_ROOT, 'scripts', 'mcp-ponte.ts');

export function registerAiRoutes(app: App, { vault, port }: RouteDeps): void {
  app.openapi(aiConnection, (c) => {
    sessionOf(c);
    return c.json({ port, bridgePath: BRIDGE_PATH }, 200);
  });

  app.openapi(aiClientList, (c) => c.json(vault.services.mcp.clients.list(ctxOf(c, vault)), 200));

  app.openapi(aiClientCreate, async (c) => {
    const input = c.req.valid('json');
    await vault.confirmPassword(sessionOf(c).sessionId, input.password, c.get('requestId'));
    const created = vault.services.mcp.clients.create(ctxOf(c, vault), {
      name: input.name,
      scope: input.scope,
    });
    c.header('Cache-Control', 'no-store');
    return c.json({ ...created.client, token: created.token }, 201);
  });

  app.openapi(aiClientPatch, async (c) => {
    const input = c.req.valid('json');
    if (input.password !== undefined) {
      await vault.confirmPassword(sessionOf(c).sessionId, input.password, c.get('requestId'));
    }
    const ctx = ctxOf(c, vault);
    const id = c.req.valid('param').id;
    const renamed =
      input.name === undefined ? undefined : vault.services.mcp.clients.rename(ctx, id, input.name);
    if (input.scope === undefined) {
      if (renamed === undefined) {
        throw new ValidationError('Informe ao menos um campo.');
      }
      return c.json(renamed, 200);
    }
    return c.json(vault.services.mcp.clients.setScope(ctx, id, input.scope), 200);
  });

  app.openapi(aiClientRevoke, (c) =>
    c.json(vault.services.mcp.clients.revoke(ctxOf(c, vault), c.req.valid('param').id), 200),
  );

  app.openapi(aiApprovalList, (c) => {
    const query = c.req.valid('query');
    return c.json(
      vault.services.mcp.approvals.list(
        ctxOf(c, vault),
        query.status === undefined ? {} : { status: query.status },
      ),
      200,
    );
  });

  app.openapi(aiApprovalApprove, (c) => {
    const ctx = ctxOf(c, vault);
    const deps = vault.services.mcp.deps(vault);
    return c.json(
      vault.services.mcp.approvals.approve(ctx, c.req.valid('param').id, (order) =>
        executeMcpApproval(deps, ctx, order),
      ),
      200,
    );
  });

  app.openapi(aiApprovalReject, (c) =>
    c.json(vault.services.mcp.approvals.reject(ctxOf(c, vault), c.req.valid('param').id), 200),
  );

  app.openapi(aiActivity, (c) => {
    const query = c.req.valid('query');
    return c.json(
      vault.services.mcp.access.list(ctxOf(c, vault), {
        ...(query.clientId === undefined ? {} : { clientId: query.clientId }),
        ...(query.kind === undefined ? {} : { kind: query.kind }),
        ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
      }),
      200,
    );
  });
}
