import type { Ctx } from '../ctx.ts';
import { DomainError, NotFoundError } from '../errors.ts';
import type { McpApprovalExecution, McpApprovalOrder } from '../services/mcp-approvals.ts';
import { isWriteTool, performWriteAction, writeItemState } from './tools-write.ts';
import type { McpToolDeps } from './tools-base.ts';

export function executeMcpApproval(
  deps: McpToolDeps,
  ctx: Ctx,
  order: McpApprovalOrder,
): McpApprovalExecution {
  if (!isWriteTool(order.tool)) {
    return { ok: false, reason: 'Pedido desconhecido.' };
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
