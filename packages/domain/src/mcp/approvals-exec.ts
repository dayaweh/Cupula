import { and, eq } from 'drizzle-orm';
import { mcpClients } from '@cupula/db';
import type { Ctx } from '../ctx.ts';
import { DomainError, NotFoundError } from '../errors.ts';
import type { McpApprovalExecution, McpApprovalOrder } from '../services/mcp-approvals.ts';
import { MCP_AI_DISABLED_MESSAGE, MCP_MODULE_DISABLED_MESSAGE } from '../services/mcp-gate.ts';
import { readSettings } from '../services/settings.ts';
import type { McpTool, McpToolDeps } from './tools-base.ts';
import { WRITE_TOOLS, performWriteAction, writeItemState } from './tools-write.ts';

function clientReason(deps: McpToolDeps, tool: McpTool, order: McpApprovalOrder): string | null {
  const client = deps.core.db
    .select({ scope: mcpClients.scope, revokedAt: mcpClients.revokedAt })
    .from(mcpClients)
    .where(and(eq(mcpClients.id, order.clientId), eq(mcpClients.userId, order.userId)))
    .get();
  if (client === undefined) {
    return 'O cliente da IA não existe mais.';
  }
  if (client.revokedAt !== null) {
    return 'O cliente foi revogado depois do pedido.';
  }
  if (client.scope !== 'write') {
    return 'O cliente foi rebaixado para leitura depois do pedido.';
  }
  const ai = readSettings(deps.core.db, order.userId).ai;
  if (!ai.enabled) {
    return MCP_AI_DISABLED_MESSAGE;
  }
  if (tool.module !== 'always' && !ai.modules[tool.module]) {
    return MCP_MODULE_DISABLED_MESSAGE;
  }
  return null;
}

export function executeMcpApproval(
  deps: McpToolDeps,
  ctx: Ctx,
  order: McpApprovalOrder,
): McpApprovalExecution {
  const tool = WRITE_TOOLS.find((candidate) => candidate.name === order.tool);
  if (tool === undefined) {
    return { ok: false, reason: 'Pedido desconhecido.' };
  }
  const parsed = tool.inputSchema.safeParse(order.args);
  if (!parsed.success) {
    return { ok: false, reason: 'Os argumentos do pedido não conferem.' };
  }
  if (
    (tool.name === 'apagar_tarefa' || tool.name === 'apagar_nota') &&
    order.subtaskCount === null
  ) {
    return { ok: false, reason: 'O pedido não registra quantos itens filhos apagar.' };
  }
  const blocked = clientReason(deps, tool, order);
  if (blocked !== null) {
    return { ok: false, reason: blocked };
  }
  const execCtx: Ctx = {
    ...ctx,
    userId: order.userId,
    actor: { type: 'mcp', id: order.clientId },
  };
  try {
    const state = writeItemState(deps, execCtx, order.tool, order.args);
    if (state !== null) {
      if (state.updatedAt !== order.itemUpdatedAt) {
        return { ok: false, reason: 'O item mudou depois do pedido' };
      }
      if (order.subtaskCount !== null && state.subtaskCount !== order.subtaskCount) {
        return { ok: false, reason: 'O número de subtarefas mudou depois do pedido' };
      }
    }
    const output = performWriteAction(deps, execCtx, order.tool, order.args);
    return { ok: true, result: output.data };
  } catch (error) {
    if (error instanceof NotFoundError) {
      return { ok: false, reason: 'O item não existe mais.' };
    }
    if (error instanceof DomainError) {
      return { ok: false, reason: error.message };
    }
    throw error;
  }
}
