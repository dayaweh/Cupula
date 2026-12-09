import { and, desc, eq, inArray, lt, notInArray } from 'drizzle-orm';
import { MCP_LIMITS } from '@cupula/contracts';
import type {
  McpAccessOutcome,
  McpActivityItem,
  McpActivityKind,
  McpApprovalStatus,
} from '@cupula/contracts';
import { activityLog, mcpAccessLog, mcpApprovals, mcpClients, newId, scoped } from '@cupula/db';
import type { JsonObject } from '@cupula/db';
import { afterKeyCursor, toKeyPage } from '../core.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError } from '../errors.ts';
import { MCP_TOOLS } from '../mcp/tools.ts';

export const MCP_PURGE_FINAL_STATUSES: readonly McpApprovalStatus[] = [
  'executed',
  'failed',
  'rejected',
  'expired',
];

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

export interface McpAccessRecordInput {
  readonly clientId: string;
  readonly tool: string;
  readonly entityType?: string | null;
  readonly entityIds?: readonly string[] | null;
  readonly outcome: McpAccessOutcome;
}

export interface McpAccessQuery {
  readonly clientId?: string;
  readonly kind?: McpActivityKind;
  readonly cursor?: string;
  readonly limit?: number;
}

export interface McpAccessPage {
  readonly items: McpActivityItem[];
  readonly nextCursor: string | null;
}

export interface McpAccessService {
  record(ctx: Ctx, input: McpAccessRecordInput): void;
  list(ctx: Ctx, query?: McpAccessQuery): McpAccessPage;
  purge(now: number): { accessLogs: number; approvals: number };
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined) {
    return DEFAULT_LIMIT;
  }
  return Math.min(Math.max(limit, 1), MAX_LIMIT);
}

function writeToolNames(): string[] {
  return MCP_TOOLS.filter((tool) => tool.scope === 'write').map((tool) => tool.name);
}

function readSummary(entityType: string | null): string {
  return entityType === null ? 'Leitura' : `Leitura em ${entityType}`;
}

function accessSummary(outcome: McpAccessOutcome, tool: string, entityType: string | null): string {
  if (outcome === 'denied') return `Recusado · ${tool}`;
  if (outcome === 'error') return `Falhou · ${tool}`;
  return readSummary(entityType);
}

function acceptsUndo(
  core: Core,
  row: { entityType: string; undoable: boolean; action: string; undoneAt: number | null },
): boolean {
  return (
    row.undoable &&
    row.action !== 'custom' &&
    row.undoneAt === null &&
    (core.registry.find(row.entityType)?.undoable === true ||
      core.registry.findUndoHandler(row.entityType) !== undefined)
  );
}

function titleOfWrite(after: JsonObject | null, before: JsonObject | null): string | null {
  for (const snapshot of [after, before]) {
    const title = snapshot?.['title'];
    if (typeof title === 'string' && title.trim() !== '') {
      return title;
    }
  }
  return null;
}

function isLive(core: Core, entityType: string, entityId: string): boolean {
  const definition = core.registry.find(entityType);
  if (definition === undefined) {
    return false;
  }
  const row = core.registry.rawRow(core.db, definition, entityId);
  return row !== null && (row['deletedAt'] ?? null) === null;
}

export function createMcpAccessService(core: Core): McpAccessService {
  const { db } = core;

  return {
    record(ctx, input) {
      const client = db
        .select({ id: mcpClients.id })
        .from(mcpClients)
        .where(and(scoped(mcpClients, ctx.userId), eq(mcpClients.id, input.clientId)))
        .get();
      if (client === undefined) {
        throw new NotFoundError('Cliente da IA não encontrado.');
      }
      const entityIds =
        input.entityIds === undefined || input.entityIds === null
          ? null
          : input.entityIds.slice(0, MCP_LIMITS.maxItemsPerResponse);
      db.insert(mcpAccessLog)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: ctx.now(),
          clientId: input.clientId,
          tool: input.tool,
          entityType: input.entityType ?? null,
          entityIdsJson: entityIds,
          outcome: input.outcome,
        })
        .run();
    },

    list(ctx, query = {}) {
      const limit = clampLimit(query.limit);
      const items: McpActivityItem[] = [];
      const clientFilter = (clientId: unknown): boolean =>
        query.clientId === undefined || clientId === query.clientId;

      const writeNames = writeToolNames();
      const accessScopes: readonly ('read' | 'write')[] =
        query.kind === undefined
          ? ['read', 'write']
          : query.kind === 'read'
            ? ['read']
            : query.kind === 'write'
              ? ['write']
              : [];
      for (const scope of accessScopes) {
        const rows = db
          .select({
            id: mcpAccessLog.id,
            createdAt: mcpAccessLog.createdAt,
            clientId: mcpAccessLog.clientId,
            clientName: mcpClients.name,
            tool: mcpAccessLog.tool,
            entityType: mcpAccessLog.entityType,
            entityIdsJson: mcpAccessLog.entityIdsJson,
            outcome: mcpAccessLog.outcome,
          })
          .from(mcpAccessLog)
          .innerJoin(mcpClients, eq(mcpClients.id, mcpAccessLog.clientId))
          .where(
            and(
              eq(mcpAccessLog.userId, ctx.userId),
              query.clientId === undefined ? undefined : eq(mcpAccessLog.clientId, query.clientId),
              scope === 'write'
                ? inArray(mcpAccessLog.tool, writeNames.length === 0 ? [''] : writeNames)
                : writeNames.length === 0
                  ? undefined
                  : notInArray(mcpAccessLog.tool, writeNames),
              afterKeyCursor(mcpAccessLog.createdAt, mcpAccessLog.id, query.cursor, 'desc'),
            ),
          )
          .orderBy(desc(mcpAccessLog.createdAt), desc(mcpAccessLog.id))
          .limit(limit + 1)
          .all();
        for (const row of rows) {
          items.push({
            id: row.id,
            kind: scope,
            clientId: row.clientId,
            clientName: row.clientName,
            tool: row.tool,
            summary: accessSummary(row.outcome, row.tool, row.entityType),
            title: null,
            entityType: row.entityType,
            entityId: row.entityIdsJson?.[0] ?? null,
            linkable: false,
            outcome: row.outcome,
            undoable: false,
            createdAt: row.createdAt,
          });
        }
      }

      if (query.kind === undefined || query.kind === 'approval') {
        const rows = db
          .select({
            id: mcpApprovals.id,
            createdAt: mcpApprovals.createdAt,
            clientId: mcpApprovals.clientId,
            clientName: mcpClients.name,
            tool: mcpApprovals.tool,
            summary: mcpApprovals.summary,
          })
          .from(mcpApprovals)
          .innerJoin(mcpClients, eq(mcpClients.id, mcpApprovals.clientId))
          .where(
            and(
              scoped(mcpApprovals, ctx.userId),
              query.clientId === undefined ? undefined : eq(mcpApprovals.clientId, query.clientId),
              afterKeyCursor(mcpApprovals.createdAt, mcpApprovals.id, query.cursor, 'desc'),
            ),
          )
          .orderBy(desc(mcpApprovals.createdAt), desc(mcpApprovals.id))
          .limit(limit + 1)
          .all();
        for (const row of rows) {
          items.push({
            id: row.id,
            kind: 'approval',
            clientId: row.clientId,
            clientName: row.clientName,
            tool: row.tool,
            summary: row.summary,
            title: null,
            entityType: null,
            entityId: null,
            linkable: false,
            outcome: null,
            undoable: false,
            createdAt: row.createdAt,
          });
        }
      }

      if (query.kind === undefined || query.kind === 'write') {
        const rows = db
          .select({
            id: activityLog.id,
            createdAt: activityLog.createdAt,
            clientId: activityLog.actorId,
            clientName: mcpClients.name,
            entityType: activityLog.entityType,
            entityId: activityLog.entityId,
            summary: activityLog.summary,
            undoable: activityLog.undoable,
            undoneAt: activityLog.undoneAt,
            action: activityLog.action,
            beforeJson: activityLog.beforeJson,
            afterJson: activityLog.afterJson,
          })
          .from(activityLog)
          .innerJoin(mcpClients, eq(mcpClients.id, activityLog.actorId))
          .where(
            and(
              eq(activityLog.userId, ctx.userId),
              eq(activityLog.actorType, 'mcp'),
              eq(mcpClients.userId, ctx.userId),
              query.clientId === undefined ? undefined : eq(activityLog.actorId, query.clientId),
              afterKeyCursor(activityLog.createdAt, activityLog.id, query.cursor, 'desc'),
            ),
          )
          .orderBy(desc(activityLog.createdAt), desc(activityLog.id))
          .limit(limit + 1)
          .all();
        for (const row of rows) {
          if (row.clientId === null || !clientFilter(row.clientId)) {
            continue;
          }
          items.push({
            id: row.id,
            kind: 'write',
            clientId: row.clientId,
            clientName: row.clientName,
            tool: row.entityType,
            summary: row.summary,
            title: titleOfWrite(row.afterJson, row.beforeJson),
            entityType: row.entityType,
            entityId: row.entityId,
            linkable: row.undoneAt === null && isLive(core, row.entityType, row.entityId),
            outcome: null,
            undoable: acceptsUndo(core, row),
            createdAt: row.createdAt,
          });
        }
      }

      items.sort((left, right) => {
        if (left.createdAt !== right.createdAt) {
          return right.createdAt - left.createdAt;
        }
        return left.id < right.id ? 1 : left.id > right.id ? -1 : 0;
      });
      return toKeyPage(
        items,
        limit,
        (item) => item.createdAt,
        (item) => item,
      );
    },

    purge(now) {
      const cutoff = now - MCP_LIMITS.retentionDays * 86_400_000;
      const accessLogs = db
        .delete(mcpAccessLog)
        .where(lt(mcpAccessLog.createdAt, cutoff))
        .run().changes;
      const approvals = db
        .delete(mcpApprovals)
        .where(
          and(
            lt(mcpApprovals.createdAt, cutoff),
            inArray(mcpApprovals.status, [...MCP_PURGE_FINAL_STATUSES]),
          ),
        )
        .run().changes;
      return { accessLogs, approvals };
    },
  };
}
