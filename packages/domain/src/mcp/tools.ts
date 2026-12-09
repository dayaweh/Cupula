import { z } from 'zod';
import type { McpClient } from '@cupula/contracts';
import type { JsonObject } from '@cupula/db';
import type { Ctx } from '../ctx.ts';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { MCP_RPC_ERRORS, McpGateError } from '../services/mcp-gate.ts';
import { readSettings } from '../services/settings.ts';
import { READ_TOOLS } from './tools-read.ts';
import { WRITE_TOOLS } from './tools-write.ts';
import {
  clientScopeAllows,
  capLists,
  McpToolError,
  MCP_TOOL_FORBIDDEN_MESSAGE,
  MCP_TOOL_INTERNAL_MESSAGE,
  MCP_TOOL_INTERNAL_RPC,
  MCP_TOOL_INVALID_MESSAGE,
  MCP_TOOL_NOT_FOUND_MESSAGE,
} from './tools-base.ts';
import type { McpAccessOutcome } from '@cupula/contracts';
import type { McpTool, McpToolDeps, McpToolListing, McpToolOutput } from './tools-base.ts';

export const MCP_TOOLS: readonly McpTool[] = [...READ_TOOLS, ...WRITE_TOOLS];

export { McpToolError } from './tools-base.ts';
export type {
  McpTool,
  McpToolDeps,
  McpToolListing,
  McpToolModule,
  McpToolOutput,
  McpToolScope,
} from './tools-base.ts';

const ENGLISH_ISSUE =
  /^(Invalid|Unrecognized|Expected|Required|Too small|Too big|String must|Number must|Invalid input)/i;

function invalidArgumentsMessage(error: z.ZodError): string {
  const message = error.issues[0]?.message ?? '';
  if (message.trim().length === 0 || ENGLISH_ISSUE.test(message)) {
    return MCP_TOOL_INVALID_MESSAGE;
  }
  return message;
}

function recordAccess(
  deps: McpToolDeps,
  ctx: Ctx,
  client: McpClient,
  tool: string,
  output: McpToolOutput | null,
  outcome: McpAccessOutcome,
): void {
  const scope = (deps.tools ?? MCP_TOOLS).find((candidate) => candidate.name === tool)?.scope;
  if (scope !== 'read' && outcome === 'ok') {
    return;
  }
  try {
    deps.access.record(ctx, {
      clientId: client.id,
      tool,
      entityType: output?.entityType ?? null,
      entityIds: output?.entityIds ?? null,
      outcome,
    });
  } catch {
    deps.core.logger.warn('Falha ao registrar o acesso da IA.', { tool });
  }
}

export function listMcpTools(
  deps: McpToolDeps,
  userId: string,
  client: McpClient,
): McpToolListing[] {
  deps.gate.checkRate(client.id, deps.core.now());
  const ai = readSettings(deps.core.db, userId).ai;
  if (!ai.enabled) {
    return [];
  }
  const tools = deps.tools ?? MCP_TOOLS;
  return tools
    .filter((tool) => tool.module === 'always' || ai.modules[tool.module])
    .filter((tool) => clientScopeAllows(client.scope, tool.scope))
    .map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: z.toJSONSchema(tool.inputSchema),
    }));
}

function errorOutcome(rpcCode: number): McpAccessOutcome {
  return rpcCode === MCP_RPC_ERRORS.FORBIDDEN ||
    rpcCode === MCP_RPC_ERRORS.NOT_FOUND ||
    rpcCode === MCP_RPC_ERRORS.MODULE_DISABLED
    ? 'denied'
    : 'error';
}

export function callMcpTool(
  deps: McpToolDeps,
  ctx: Ctx,
  client: McpClient,
  name: string,
  args: unknown,
): JsonObject {
  const tools = deps.tools ?? MCP_TOOLS;
  const tool = tools.find((candidate) => candidate.name === name);
  const ai = readSettings(deps.core.db, ctx.userId).ai;
  const moduleOn = tool !== undefined && (tool.module === 'always' || ai.modules[tool.module]);

  if (tool === undefined || !moduleOn) {
    deps.gate.check(ctx.userId, client, { now: ctx.now() });
    throw new McpToolError(MCP_RPC_ERRORS.NOT_FOUND, MCP_TOOL_NOT_FOUND_MESSAGE);
  }

  deps.gate.check(
    ctx.userId,
    client,
    tool.module === 'always' ? { now: ctx.now() } : { module: tool.module, now: ctx.now() },
  );

  if (!clientScopeAllows(client.scope, tool.scope)) {
    recordAccess(deps, ctx, client, tool.name, null, 'denied');
    throw new McpToolError(MCP_RPC_ERRORS.FORBIDDEN, MCP_TOOL_FORBIDDEN_MESSAGE);
  }

  const parsed = tool.inputSchema.safeParse(args);
  if (!parsed.success) {
    recordAccess(deps, ctx, client, tool.name, null, 'error');
    throw new McpToolError(MCP_RPC_ERRORS.INVALID_ARGUMENTS, invalidArgumentsMessage(parsed.error));
  }

  try {
    const output = tool.run(deps, ctx, parsed.data);
    const data = capLists(output.data);
    recordAccess(deps, ctx, client, tool.name, output, 'ok');
    return data;
  } catch (error) {
    if (error instanceof McpGateError) {
      recordAccess(deps, ctx, client, tool.name, null, errorOutcome(error.rpcCode));
      throw error;
    }
    if (error instanceof McpToolError) {
      recordAccess(deps, ctx, client, tool.name, null, errorOutcome(error.rpcCode));
      throw error;
    }
    if (error instanceof NotFoundError) {
      recordAccess(deps, ctx, client, tool.name, null, 'denied');
      throw new McpToolError(MCP_RPC_ERRORS.NOT_FOUND, error.message);
    }
    if (error instanceof ForbiddenError) {
      recordAccess(deps, ctx, client, tool.name, null, 'denied');
      throw new McpToolError(MCP_RPC_ERRORS.FORBIDDEN, error.message);
    }
    if (error instanceof ValidationError) {
      recordAccess(deps, ctx, client, tool.name, null, 'error');
      throw new McpToolError(MCP_RPC_ERRORS.INVALID_ARGUMENTS, error.message);
    }
    if (error instanceof ConflictError) {
      recordAccess(deps, ctx, client, tool.name, null, 'error');
      throw new McpToolError(MCP_RPC_ERRORS.INVALID_ARGUMENTS, error.message);
    }
    deps.core.logger.error('Ferramenta da IA falhou.', { tool: tool.name });
    recordAccess(deps, ctx, client, tool.name, null, 'error');
    throw new McpToolError(MCP_TOOL_INTERNAL_RPC, MCP_TOOL_INTERNAL_MESSAGE);
  }
}
