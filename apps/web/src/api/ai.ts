import {
  mcpActivityPageSchema,
  mcpApprovalListSchema,
  mcpApprovalSchema,
  mcpClientCreatedSchema,
  mcpClientListSchema,
  mcpClientSchema,
  mcpConnectionSchema,
  type McpActivityPage,
  type McpActivityQuery,
  type McpApproval,
  type McpApprovalList,
  type McpApprovalStatus,
  type McpClient,
  type McpClientCreateInput,
  type McpClientCreated,
  type McpClientList,
  type McpClientPatchInput,
  type McpConnection,
} from '@cupula/contracts';
import { apiRequest } from './client.ts';

export const getAiConnection = (signal?: AbortSignal): Promise<McpConnection> =>
  apiRequest({
    path: '/ai/connection',
    schema: mcpConnectionSchema,
    ...(signal ? { signal } : {}),
  });

export const listAiClients = (signal?: AbortSignal): Promise<McpClientList> =>
  apiRequest({
    path: '/ai/clients',
    schema: mcpClientListSchema,
    ...(signal ? { signal } : {}),
  });

export const createAiClient = (input: McpClientCreateInput): Promise<McpClientCreated> =>
  apiRequest({
    method: 'POST',
    path: '/ai/clients',
    body: input,
    schema: mcpClientCreatedSchema,
    silent: true,
  });

export const patchAiClient = (id: string, input: McpClientPatchInput): Promise<McpClient> =>
  apiRequest({
    method: 'PATCH',
    path: `/ai/clients/${encodeURIComponent(id)}`,
    body: input,
    schema: mcpClientSchema,
    silent: input.password !== undefined,
  });

export const revokeAiClient = (id: string): Promise<McpClient> =>
  apiRequest({
    method: 'POST',
    path: `/ai/clients/${encodeURIComponent(id)}/revoke`,
    schema: mcpClientSchema,
  });

export const listAiApprovals = (
  status?: McpApprovalStatus,
  signal?: AbortSignal,
): Promise<McpApprovalList> =>
  apiRequest({
    path: '/ai/approvals',
    query: { status },
    schema: mcpApprovalListSchema,
    ...(signal ? { signal } : {}),
  });

export const approveAiApproval = (id: string): Promise<McpApproval> =>
  apiRequest({
    method: 'POST',
    path: `/ai/approvals/${encodeURIComponent(id)}/approve`,
    schema: mcpApprovalSchema,
  });

export const rejectAiApproval = (id: string): Promise<McpApproval> =>
  apiRequest({
    method: 'POST',
    path: `/ai/approvals/${encodeURIComponent(id)}/reject`,
    schema: mcpApprovalSchema,
  });

export const listAiActivity = (
  query: McpActivityQuery,
  signal?: AbortSignal,
): Promise<McpActivityPage> =>
  apiRequest({
    path: '/ai/activity',
    query: { clientId: query.clientId, kind: query.kind, cursor: query.cursor },
    schema: mcpActivityPageSchema,
    ...(signal ? { signal } : {}),
  });
