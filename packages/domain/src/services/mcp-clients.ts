import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { MCP_LIMITS } from '@cupula/contracts';
import type { McpClient, McpClientScope } from '@cupula/contracts';
import { mcpApprovals, mcpClients, newId, notifications, scoped, touch } from '@cupula/db';
import type { McpClient as McpClientRow } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError, ValidationError } from '../errors.ts';
import { APPROVALS_LINK, approvalNotificationTitle } from './mcp-approvals.ts';

export const MCP_TOKEN_PREFIX = 'cmcp_';
export const MCP_TOKEN_PATTERN = /^cmcp_[A-Za-z0-9_-]{43}$/;
export const MCP_LAST_USED_INTERVAL_MS = 60_000;

const MISSING_MESSAGE = 'Cliente da IA não encontrado.';
const LIMIT_MESSAGE = `Você já tem ${String(MCP_LIMITS.maxClients)} clientes da IA. Revogue um para criar outro.`;

export interface McpClientCreateInput {
  readonly name: string;
  readonly scope: McpClientScope;
}

export interface McpClientWithToken {
  readonly client: McpClient;
  readonly token: string;
}

export interface McpAuthenticatedClient {
  readonly client: McpClient;
  readonly userId: string;
}

export interface McpClientsService {
  create(ctx: Ctx, input: McpClientCreateInput): McpClientWithToken;
  list(ctx: Ctx): { items: McpClient[] };
  rename(ctx: Ctx, id: string, name: string): McpClient;
  setScope(ctx: Ctx, id: string, scope: McpClientScope): McpClient;
  revoke(ctx: Ctx, id: string): McpClient;
  authenticate(token: string, now: number): McpAuthenticatedClient | null;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function newToken(): string {
  return `${MCP_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
}

function ownName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length < 1) {
    throw new ValidationError('Dê um nome ao cliente.');
  }
  if (trimmed.length > 60) {
    throw new ValidationError('Use no máximo 60 caracteres.');
  }
  return trimmed;
}

function toClient(row: McpClientRow): McpClient {
  return {
    id: row.id,
    name: row.name,
    scope: row.scope,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    revokedAt: row.revokedAt,
  };
}

export function createMcpClientsService(core: Core): McpClientsService {
  const { db } = core;

  function ownRow(ctx: Ctx, id: string): McpClientRow {
    const row = db
      .select()
      .from(mcpClients)
      .where(and(scoped(mcpClients, ctx.userId), eq(mcpClients.id, id)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_MESSAGE);
    }
    return row;
  }

  function markUsed(clientId: string, now: number): void {
    const row = db
      .select({ lastUsedAt: mcpClients.lastUsedAt })
      .from(mcpClients)
      .where(and(eq(mcpClients.id, clientId), isNull(mcpClients.deletedAt)))
      .get();
    if (row === undefined) {
      return;
    }
    if (row.lastUsedAt !== null && now - row.lastUsedAt < MCP_LAST_USED_INTERVAL_MS) {
      return;
    }
    db.update(mcpClients)
      .set({ lastUsedAt: now, ...touch(now) })
      .where(and(eq(mcpClients.id, clientId), isNull(mcpClients.deletedAt)))
      .run();
  }

  return {
    create(ctx, input) {
      const active = db
        .select({ id: mcpClients.id })
        .from(mcpClients)
        .where(and(scoped(mcpClients, ctx.userId), isNull(mcpClients.revokedAt)))
        .all();
      if (active.length >= MCP_LIMITS.maxClients) {
        throw new ValidationError(LIMIT_MESSAGE);
      }
      const id = newId();
      const now = ctx.now();
      const token = newToken();
      db.insert(mcpClients)
        .values({
          id,
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          name: ownName(input.name),
          tokenHash: hashToken(token),
          scope: input.scope,
          lastUsedAt: null,
          revokedAt: null,
        })
        .run();
      return { client: toClient(ownRow(ctx, id)), token };
    },

    list(ctx) {
      const rows = db
        .select()
        .from(mcpClients)
        .where(scoped(mcpClients, ctx.userId))
        .orderBy(desc(mcpClients.createdAt), desc(mcpClients.id))
        .all();
      return { items: rows.map(toClient) };
    },

    rename(ctx, id, name) {
      ownRow(ctx, id);
      db.update(mcpClients)
        .set({ name: ownName(name), ...touch(ctx.now()) })
        .where(and(scoped(mcpClients, ctx.userId), eq(mcpClients.id, id)))
        .run();
      return toClient(ownRow(ctx, id));
    },

    setScope(ctx, id, scope) {
      ownRow(ctx, id);
      db.update(mcpClients)
        .set({ scope, ...touch(ctx.now()) })
        .where(and(scoped(mcpClients, ctx.userId), eq(mcpClients.id, id)))
        .run();
      return toClient(ownRow(ctx, id));
    },

    revoke(ctx, id) {
      const row = ownRow(ctx, id);
      if (row.revokedAt !== null) {
        return toClient(row);
      }
      const now = ctx.now();
      const pendentes = db
        .select({ summary: mcpApprovals.summary })
        .from(mcpApprovals)
        .where(
          and(
            scoped(mcpApprovals, ctx.userId),
            eq(mcpApprovals.clientId, id),
            eq(mcpApprovals.status, 'pending'),
          ),
        )
        .all();
      db.update(mcpApprovals)
        .set({ status: 'rejected', decidedAt: now, ...touch(now) })
        .where(
          and(
            scoped(mcpApprovals, ctx.userId),
            eq(mcpApprovals.clientId, id),
            eq(mcpApprovals.status, 'pending'),
          ),
        )
        .run();
      for (const pendente of pendentes) {
        db.update(notifications)
          .set({ readAt: now, ...touch(now) })
          .where(
            and(
              scoped(notifications, ctx.userId),
              isNull(notifications.readAt),
              eq(notifications.title, approvalNotificationTitle(pendente.summary)),
              eq(notifications.body, row.name),
              eq(notifications.link, APPROVALS_LINK),
            ),
          )
          .run();
      }
      db.update(mcpClients)
        .set({ revokedAt: now, ...touch(now) })
        .where(and(scoped(mcpClients, ctx.userId), eq(mcpClients.id, id)))
        .run();
      return toClient(ownRow(ctx, id));
    },

    authenticate(token, now) {
      if (!MCP_TOKEN_PATTERN.test(token)) {
        return null;
      }
      const row = db
        .select()
        .from(mcpClients)
        .where(
          and(
            eq(mcpClients.tokenHash, hashToken(token)),
            isNull(mcpClients.revokedAt),
            isNull(mcpClients.deletedAt),
          ),
        )
        .get();
      if (row === undefined) {
        return null;
      }
      markUsed(row.id, now);
      return { client: toClient(row), userId: row.userId };
    },
  };
}
