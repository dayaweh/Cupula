import { and, desc, eq, gt, isNull, lte } from 'drizzle-orm';
import { LIMITS, MCP_LIMITS } from '@cupula/contracts';
import type { McpApproval, McpApprovalStatus } from '@cupula/contracts';
import { mcpApprovals, mcpClients, newId, notifications, scoped, touch } from '@cupula/db';
import type { JsonObject } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { DomainError, NotFoundError, ValidationError } from '../errors.ts';
import { approvalPreview } from '../mcp/approval-preview.ts';

export const MCP_APPROVAL_PENDING_LIMIT_MESSAGE = 'Há pedidos demais esperando aprovação';
const MISSING_MESSAGE = 'Pedido da IA não encontrado.';
export const APPROVALS_LINK = '/ia/pedidos';
const NOTIFICATION_PREFIX = 'A IA pediu: ';

export function approvalNotificationTitle(summary: string): string {
  return Array.from(`${NOTIFICATION_PREFIX}${summary}`).slice(0, LIMITS.title).join('');
}

export function approvalLinkOf(id: string): string {
  return `${APPROVALS_LINK}?pedido=${id}`;
}

function unreadNotificationOf(id: string) {
  return and(isNull(notifications.readAt), eq(notifications.link, approvalLinkOf(id)));
}

export function revokeClientApprovals(
  core: Core,
  ctx: Ctx,
  clientId: string,
  revokeClient: () => void,
): void {
  const { db } = core;
  const now = ctx.now();
  core.transaction(() => {
    const pendentes = db
      .select({ id: mcpApprovals.id })
      .from(mcpApprovals)
      .where(
        and(
          scoped(mcpApprovals, ctx.userId),
          eq(mcpApprovals.clientId, clientId),
          eq(mcpApprovals.status, 'pending'),
        ),
      )
      .all();
    db.update(mcpApprovals)
      .set({ status: 'rejected', decidedAt: now, ...touch(now) })
      .where(
        and(
          scoped(mcpApprovals, ctx.userId),
          eq(mcpApprovals.clientId, clientId),
          eq(mcpApprovals.status, 'pending'),
        ),
      )
      .run();
    for (const pendente of pendentes) {
      db.update(notifications)
        .set({ readAt: now, ...touch(now) })
        .where(and(scoped(notifications, ctx.userId), unreadNotificationOf(pendente.id)))
        .run();
    }
    revokeClient();
  });
}

export interface McpApprovalCreateInput {
  readonly clientId: string;
  readonly tool: string;
  readonly args: JsonObject;
  readonly summary: string;
  readonly itemUpdatedAt: number;
  readonly subtaskCount?: number;
}

export interface McpApprovalQuery {
  readonly status?: McpApprovalStatus;
}

export interface McpApprovalOrder {
  readonly id: string;
  readonly userId: string;
  readonly clientId: string;
  readonly tool: string;
  readonly args: JsonObject;
  readonly summary: string;
  readonly itemUpdatedAt: number;
  readonly subtaskCount: number | null;
  readonly createdAt: number;
}

export type McpApprovalExecution =
  | { readonly ok: true; readonly result: JsonObject }
  | { readonly ok: false; readonly reason: string };

export type McpApprovalExecutor = (order: McpApprovalOrder) => McpApprovalExecution;

export interface McpApprovalsService {
  create(ctx: Ctx, input: McpApprovalCreateInput): McpApproval;
  list(ctx: Ctx, query: McpApprovalQuery): { items: McpApproval[] };
  get(ctx: Ctx, id: string): McpApproval;
  approve(ctx: Ctx, id: string, execute: McpApprovalExecutor): McpApproval;
  reject(ctx: Ctx, id: string): McpApproval;
  expire(now: number): number;
}

interface ApprovalRow {
  id: string;
  userId: string;
  clientId: string;
  clientName: string;
  tool: string;
  argsJson: JsonObject;
  summary: string;
  status: McpApprovalStatus;
  resultJson: JsonObject | null;
  createdAt: number;
  expiresAt: number;
  decidedAt: number | null;
}

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function storedArgs(input: McpApprovalCreateInput): JsonObject {
  return {
    args: input.args,
    itemUpdatedAt: input.itemUpdatedAt,
    subtaskCount: input.subtaskCount ?? null,
  };
}

function readArgs(row: ApprovalRow): {
  args: JsonObject;
  itemUpdatedAt: number;
  subtaskCount: number | null;
} {
  const envelope = row.argsJson;
  const args = isJsonObject(envelope['args']) ? envelope['args'] : envelope;
  const itemUpdatedAt =
    typeof envelope['itemUpdatedAt'] === 'number' ? envelope['itemUpdatedAt'] : row.createdAt;
  const subtaskCount =
    typeof envelope['subtaskCount'] === 'number' ? envelope['subtaskCount'] : null;
  return { args, itemUpdatedAt, subtaskCount };
}

function toApproval(row: ApprovalRow): McpApproval {
  return {
    id: row.id,
    clientId: row.clientId,
    clientName: row.clientName,
    tool: row.tool,
    summary: row.summary,
    status: row.status,
    result: row.resultJson,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    decidedAt: row.decidedAt,
  };
}

function orderOf(row: ApprovalRow): McpApprovalOrder {
  const { args, itemUpdatedAt, subtaskCount } = readArgs(row);
  return {
    id: row.id,
    userId: row.userId,
    clientId: row.clientId,
    tool: row.tool,
    args,
    summary: row.summary,
    itemUpdatedAt,
    subtaskCount,
    createdAt: row.createdAt,
  };
}

class ExecutionRefused extends Error {}

export function createMcpApprovalsService(core: Core): McpApprovalsService {
  const { db } = core;

  const columns = {
    id: mcpApprovals.id,
    userId: mcpApprovals.userId,
    clientId: mcpApprovals.clientId,
    clientName: mcpClients.name,
    tool: mcpApprovals.tool,
    argsJson: mcpApprovals.argsJson,
    summary: mcpApprovals.summary,
    status: mcpApprovals.status,
    resultJson: mcpApprovals.resultJson,
    createdAt: mcpApprovals.createdAt,
    expiresAt: mcpApprovals.expiresAt,
    decidedAt: mcpApprovals.decidedAt,
  };

  function present(row: ApprovalRow): McpApproval {
    const approval = toApproval(row);
    const preview =
      row.status === 'pending'
        ? approvalPreview(db, row.userId, row.tool, readArgs(row).args)
        : undefined;
    return preview === undefined ? approval : { ...approval, preview };
  }

  function ownRow(ctx: Ctx, id: string): ApprovalRow {
    const row = db
      .select(columns)
      .from(mcpApprovals)
      .innerJoin(mcpClients, eq(mcpClients.id, mcpApprovals.clientId))
      .where(and(scoped(mcpApprovals, ctx.userId), eq(mcpApprovals.id, id)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_MESSAGE);
    }
    return row;
  }

  function expireIfDue(ctx: Ctx, id: string, now: number): void {
    db.update(mcpApprovals)
      .set({ status: 'expired', decidedAt: now, ...touch(now) })
      .where(
        and(
          scoped(mcpApprovals, ctx.userId),
          eq(mcpApprovals.id, id),
          eq(mcpApprovals.status, 'pending'),
          lte(mcpApprovals.expiresAt, now),
        ),
      )
      .run();
  }

  function readNotification(userId: string, id: string, now: number): void {
    db.update(notifications)
      .set({ readAt: now, ...touch(now) })
      .where(and(scoped(notifications, userId), unreadNotificationOf(id)))
      .run();
  }

  function finish(
    id: string,
    now: number,
    status: 'executed' | 'failed',
    result: JsonObject,
  ): void {
    db.update(mcpApprovals)
      .set({ status, resultJson: result, updatedAt: now })
      .where(eq(mcpApprovals.id, id))
      .run();
  }

  return {
    create(ctx, input) {
      const client = db
        .select({ id: mcpClients.id, name: mcpClients.name })
        .from(mcpClients)
        .where(and(scoped(mcpClients, ctx.userId), eq(mcpClients.id, input.clientId)))
        .get();
      if (client === undefined) {
        throw new NotFoundError('Cliente da IA não encontrado.');
      }
      const pending = db
        .select({ id: mcpApprovals.id })
        .from(mcpApprovals)
        .where(
          and(
            scoped(mcpApprovals, ctx.userId),
            eq(mcpApprovals.clientId, input.clientId),
            eq(mcpApprovals.status, 'pending'),
            gt(mcpApprovals.expiresAt, ctx.now()),
          ),
        )
        .all();
      if (pending.length >= MCP_LIMITS.maxPendingApprovalsPerClient) {
        throw new ValidationError(MCP_APPROVAL_PENDING_LIMIT_MESSAGE);
      }
      const id = newId();
      const now = ctx.now();
      core.transaction(() => {
        db.insert(mcpApprovals)
          .values({
            id,
            userId: ctx.userId,
            clientId: input.clientId,
            createdAt: now,
            updatedAt: now,
            tool: input.tool,
            argsJson: storedArgs(input),
            summary: input.summary,
            status: 'pending',
            expiresAt: now + MCP_LIMITS.approvalTtlMs,
          })
          .run();
        db.insert(notifications)
          .values({
            id: newId(),
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            title: approvalNotificationTitle(input.summary),
            body: client.name,
            link: approvalLinkOf(id),
          })
          .run();
      });
      return present(ownRow(ctx, id));
    },

    list(ctx, query) {
      const rows = db
        .select(columns)
        .from(mcpApprovals)
        .innerJoin(mcpClients, eq(mcpClients.id, mcpApprovals.clientId))
        .where(
          and(
            scoped(mcpApprovals, ctx.userId),
            query.status === undefined ? undefined : eq(mcpApprovals.status, query.status),
          ),
        )
        .orderBy(desc(mcpApprovals.createdAt), desc(mcpApprovals.id))
        .all();
      return { items: rows.map(present) };
    },

    get(ctx, id) {
      return present(ownRow(ctx, id));
    },

    approve(ctx, id, execute) {
      ownRow(ctx, id);
      const now = ctx.now();
      return core.transaction(() => {
        const transition = db
          .update(mcpApprovals)
          .set({ status: 'approved', decidedAt: now, updatedAt: now })
          .where(
            and(
              scoped(mcpApprovals, ctx.userId),
              eq(mcpApprovals.id, id),
              eq(mcpApprovals.status, 'pending'),
              gt(mcpApprovals.expiresAt, now),
            ),
          )
          .run();
        if (transition.changes === 0) {
          expireIfDue(ctx, id, now);
          readNotification(ctx.userId, id, now);
          return present(ownRow(ctx, id));
        }
        readNotification(ctx.userId, id, now);
        const row = ownRow(ctx, id);
        try {
          const outcome = core.transaction(() => {
            const result = execute(orderOf(row));
            if (!result.ok) {
              throw new ExecutionRefused(result.reason);
            }
            return result;
          });
          finish(id, now, 'executed', outcome.result);
        } catch (error) {
          const reason =
            error instanceof ExecutionRefused || error instanceof DomainError
              ? error.message
              : 'Falha ao executar o pedido.';
          finish(id, now, 'failed', { reason });
        }
        return present(ownRow(ctx, id));
      });
    },

    reject(ctx, id) {
      ownRow(ctx, id);
      const now = ctx.now();
      return core.transaction(() => {
        expireIfDue(ctx, id, now);
        db.update(mcpApprovals)
          .set({ status: 'rejected', decidedAt: now, ...touch(now) })
          .where(
            and(
              scoped(mcpApprovals, ctx.userId),
              eq(mcpApprovals.id, id),
              eq(mcpApprovals.status, 'pending'),
            ),
          )
          .run();
        readNotification(ctx.userId, id, now);
        return present(ownRow(ctx, id));
      });
    },

    expire(now) {
      return core.transaction(() => {
        const due = db
          .select({ id: mcpApprovals.id })
          .from(mcpApprovals)
          .where(
            and(
              eq(mcpApprovals.status, 'pending'),
              lte(mcpApprovals.expiresAt, now),
              isNull(mcpApprovals.deletedAt),
            ),
          )
          .all();
        const changes = db
          .update(mcpApprovals)
          .set({ status: 'expired', decidedAt: now, ...touch(now) })
          .where(
            and(
              eq(mcpApprovals.status, 'pending'),
              lte(mcpApprovals.expiresAt, now),
              isNull(mcpApprovals.deletedAt),
            ),
          )
          .run().changes;
        for (const { id } of due) {
          db.update(notifications)
            .set({ readAt: now, ...touch(now) })
            .where(unreadNotificationOf(id))
            .run();
        }
        return changes;
      });
    },
  };
}
