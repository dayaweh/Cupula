import type { z } from 'zod';
import { MCP_LIMITS } from '@cupula/contracts';
import type { ErrorCode, McpClient, McpModule } from '@cupula/contracts';
import type { JsonObject, JsonValue } from '@cupula/db';
import type { Core } from '../core.ts';
import { DomainError } from '../errors.ts';
import type { Ctx } from '../ctx.ts';
import type { Services } from '../services/index.ts';
import type { McpAccessService } from '../services/mcp-access.ts';
import type { McpApprovalsService } from '../services/mcp-approvals.ts';
import type { McpGateService } from '../services/mcp-gate.ts';
import { readSettings } from '../services/settings.ts';

export type McpToolModule = McpModule | 'always';
export type McpToolScope = 'read' | 'write';

export interface McpToolDeps {
  readonly core: Core;
  readonly services: Services;
  readonly gate: McpGateService;
  readonly access: McpAccessService;
  readonly approvals: McpApprovalsService;
  readonly tools?: readonly McpTool[] | undefined;
}

export interface McpToolOutput {
  readonly entityType: string | null;
  readonly entityIds: readonly string[];
  readonly data: JsonObject;
}

export interface McpTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: z.ZodType;
  readonly module: McpToolModule;
  readonly scope: McpToolScope;
  readonly requiresApproval: boolean;
  run(deps: McpToolDeps, ctx: Ctx, args: unknown): McpToolOutput;
}

export interface McpToolDefinition<S extends z.ZodType> {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: S;
  readonly module: McpToolModule;
  readonly scope: McpToolScope;
  readonly requiresApproval: boolean;
  run(deps: McpToolDeps, ctx: Ctx, args: z.output<S>): McpToolOutput;
}

export interface McpToolListing {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
}

export interface LimitedList<T> {
  readonly itens: T[];
  readonly truncado: boolean;
}

export const MCP_TOOL_NOT_FOUND_MESSAGE =
  'Ferramenta não encontrada ou desligada nas Configurações.';
export const MCP_TOOL_FORBIDDEN_MESSAGE = 'Este cliente não tem permissão para essa ferramenta.';
export const MCP_TOOL_INVALID_MESSAGE = 'Argumentos inválidos para a ferramenta.';
export const MCP_TOOL_INTERNAL_MESSAGE = 'Não foi possível concluir o pedido.';
export const MCP_TOOL_INTERNAL_RPC = -32603;

const DOMAIN_CODE: Readonly<Record<number, ErrorCode>> = Object.freeze({
  [-32006]: 'forbidden',
  [-32007]: 'not_found',
  [-32602]: 'validation_error',
  [-32603]: 'internal_error',
});

export class McpToolError extends DomainError {
  readonly rpcCode: number;
  readonly code: ErrorCode;

  constructor(rpcCode: number, message: string) {
    super(message);
    this.rpcCode = rpcCode;
    this.code = DOMAIN_CODE[rpcCode] ?? 'internal_error';
  }
}

export function defineTool<S extends z.ZodType>(definition: McpToolDefinition<S>): McpTool {
  return definition;
}

export function limited<T>(items: readonly T[], limit: number, more = false): LimitedList<T> {
  const max = Math.min(Math.max(limit, 1), MCP_LIMITS.maxItemsPerResponse);
  return { itens: items.slice(0, max), truncado: more || items.length > max };
}

const ARRAY_KEYS = new Set([
  'itens',
  'subtarefas',
  'pessoas',
  'marcos',
  'checkins',
  'paradas',
  'roteiro',
  'checklists',
  'companheiros',
  'progresso',
  'quadros',
  'circulos',
  'tags',
  'orcamentos',
  'contas',
  'proximasContas',
]);

export function capLists(data: JsonObject): JsonObject {
  let cut = false;
  const out: JsonObject = {};
  for (const [key, value] of Object.entries(data)) {
    if (Array.isArray(value) && ARRAY_KEYS.has(key)) {
      const page = limited(value as readonly JsonValue[], MCP_LIMITS.maxItemsPerResponse);
      out[key] = page.itens;
      if (page.truncado) {
        cut = true;
      }
      continue;
    }
    out[key] = value;
  }
  if (cut) {
    out['truncado'] = true;
  }
  return out;
}

export function aiModulesOf(deps: McpToolDeps, userId: string): McpModuleState {
  return readSettings(deps.core.db, userId).ai.modules;
}

export type McpModuleState = Readonly<Record<McpModule, boolean>>;

export const PERSON_PLACEHOLDER = '[pessoa]';
export const DREAM_PLACEHOLDER = '[sonho]';

export interface PersonNameSource {
  readonly name: string;
}

export function personLabels(
  people: readonly PersonNameSource[] | undefined,
  enabled: boolean,
): string[] {
  if (people === undefined) {
    return [];
  }
  return people.map((person) => (enabled ? person.name : PERSON_PLACEHOLDER));
}

export function maskPersonMentions(value: unknown): unknown {
  return maskMentions(value, 'personMention', PERSON_PLACEHOLDER);
}

export function maskDreamMentions(value: unknown): unknown {
  return maskMentions(value, 'dreamMention', DREAM_PLACEHOLDER);
}

function maskMentions(value: unknown, nodeType: string, placeholder: string): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => maskMentions(item, nodeType, placeholder));
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  const record = value as Record<string, unknown>;
  if (record['type'] === nodeType) {
    return { type: 'text', text: placeholder };
  }
  const masked: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(record)) {
    masked[key] = maskMentions(inner, nodeType, placeholder);
  }
  return masked;
}

const FORBIDDEN_KEY =
  /^(phone|telefone|e-?mail|mail|photo|foto|fileid|file|token|hash|path|password|senha|caminho|anexo|attachment|imagem|image|chave|secret|segredo)$/i;

function looksSensitive(value: string): boolean {
  if (value.includes('cmcp_')) {
    return true;
  }
  if (/^[A-Za-z]:[\\/]/.test(value) || /^\\\\/.test(value)) {
    return true;
  }
  return /(^|[\\/])Users[\\/]/i.test(value) || /(^|[\\/])home[\\/]/i.test(value);
}

export function sanitizeJson(value: unknown): JsonValue {
  if (typeof value === 'string') {
    return looksSensitive(value) ? null : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeJson);
  }
  if (typeof value === 'object') {
    const clean: JsonObject = {};
    for (const [key, inner] of Object.entries(value)) {
      if (FORBIDDEN_KEY.test(key)) {
        continue;
      }
      clean[key] = sanitizeJson(inner);
    }
    return clean;
  }
  return null;
}

export function clientScopeAllows(
  clientScope: McpClient['scope'],
  required: McpToolScope,
): boolean {
  return required === 'read' || clientScope === 'write';
}
