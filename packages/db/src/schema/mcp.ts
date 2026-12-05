import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { baseColumns } from './base.ts';
import { coreColumns, enumCheck } from './columns.ts';
import type { JsonObject } from './columns.ts';
import { users } from './users.ts';

export const MCP_CLIENT_SCOPES = ['read', 'write'] as const;
export type McpClientScope = (typeof MCP_CLIENT_SCOPES)[number];

export const MCP_APPROVAL_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'expired',
  'executed',
  'failed',
] as const;
export type McpApprovalStatus = (typeof MCP_APPROVAL_STATUSES)[number];

export const MCP_ACCESS_OUTCOMES = ['ok', 'denied', 'error'] as const;
export type McpAccessOutcome = (typeof MCP_ACCESS_OUTCOMES)[number];

export const mcpClients = sqliteTable(
  'mcp_clients',
  {
    ...baseColumns(),
    name: text('name').notNull(),
    tokenHash: text('token_hash').notNull(),
    scope: text('scope', { enum: MCP_CLIENT_SCOPES }).notNull().default('read'),
    lastUsedAt: integer('last_used_at'),
    revokedAt: integer('revoked_at'),
  },
  (t) => [
    uniqueIndex('mcp_clients_token_hash_uq').on(t.tokenHash),
    index('mcp_clients_user_idx').on(t.userId),
    check('mcp_clients_name_ck', sql`length("name") between 1 and 60`),
    enumCheck('mcp_clients_scope_ck', 'scope', MCP_CLIENT_SCOPES),
  ],
);

export const mcpApprovals = sqliteTable(
  'mcp_approvals',
  {
    ...baseColumns(),
    clientId: text('client_id')
      .notNull()
      .references(() => mcpClients.id),
    tool: text('tool').notNull(),
    argsJson: text('args_json', { mode: 'json' }).$type<JsonObject>().notNull(),
    summary: text('summary').notNull(),
    status: text('status', { enum: MCP_APPROVAL_STATUSES }).notNull().default('pending'),
    resultJson: text('result_json', { mode: 'json' }).$type<JsonObject>(),
    expiresAt: integer('expires_at').notNull(),
    decidedAt: integer('decided_at'),
  },
  (t) => [
    index('mcp_approvals_user_status_idx').on(t.userId, t.status),
    index('mcp_approvals_pending_expiry_idx')
      .on(t.expiresAt)
      .where(sql`"status" = 'pending'`),
    enumCheck('mcp_approvals_status_ck', 'status', MCP_APPROVAL_STATUSES),
  ],
);

const accessColumns = coreColumns();

export const mcpAccessLog = sqliteTable(
  'mcp_access_log',
  {
    id: accessColumns.id,
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    createdAt: accessColumns.createdAt,
    clientId: text('client_id')
      .notNull()
      .references(() => mcpClients.id),
    tool: text('tool').notNull(),
    entityType: text('entity_type'),
    entityIdsJson: text('entity_ids_json', { mode: 'json' }).$type<string[]>(),
    outcome: text('outcome', { enum: MCP_ACCESS_OUTCOMES }).notNull(),
  },
  (t) => [
    index('mcp_access_log_user_client_created_idx').on(t.userId, t.clientId, t.createdAt),
    index('mcp_access_log_created_idx').on(t.createdAt),
    enumCheck('mcp_access_log_outcome_ck', 'outcome', MCP_ACCESS_OUTCOMES),
  ],
);

export type McpClient = typeof mcpClients.$inferSelect;
export type NewMcpClient = typeof mcpClients.$inferInsert;
export type McpApproval = typeof mcpApprovals.$inferSelect;
export type NewMcpApproval = typeof mcpApprovals.$inferInsert;
export type McpAccessLog = typeof mcpAccessLog.$inferSelect;
export type NewMcpAccessLog = typeof mcpAccessLog.$inferInsert;
