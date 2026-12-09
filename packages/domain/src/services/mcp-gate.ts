import { and, eq, inArray, isNull } from 'drizzle-orm';
import { MAX_PAGE_DEPTH, MCP_LIMITS } from '@cupula/contracts';
import type { AiSettings, ErrorCode, McpClient, McpModule, ServerState } from '@cupula/contracts';
import { dreams, pages, people, travelTrips } from '@cupula/db';
import type { CupulaDatabase } from '@cupula/db';
import type { Core } from '../core.ts';
import { DomainError } from '../errors.ts';
import { cachedSettings } from './settings.ts';
import type { DeepReadonly } from './settings.ts';
import { specialPageKindOf } from './special-page-guard.ts';

export const MCP_RPC_ERRORS = Object.freeze({
  VAULT_SEALED: -32001,
  VAULT_LOCKED: -32002,
  AI_DISABLED: -32003,
  MODULE_DISABLED: -32004,
  RATE_LIMITED: -32005,
  FORBIDDEN: -32006,
  NOT_FOUND: -32007,
  INVALID_ARGUMENTS: -32602,
} as const);

export type McpGateRpcCode = -32001 | -32002 | -32003 | -32004 | -32005;

const DOMAIN_CODE: Readonly<Record<McpGateRpcCode, ErrorCode>> = Object.freeze({
  [-32001]: 'sealed',
  [-32002]: 'locked',
  [-32003]: 'forbidden',
  [-32004]: 'forbidden',
  [-32005]: 'rate_limited',
});

export const MCP_VAULT_SEALED_MESSAGE = 'A Cúpula está fechada. Abra o app e entre com a senha.';
export const MCP_VAULT_LOCKED_MESSAGE =
  'A Cúpula está bloqueada. Desbloqueie o app para a IA continuar.';
export const MCP_AI_DISABLED_MESSAGE = 'A IA conectada está desligada nas Configurações.';
export const MCP_MODULE_DISABLED_MESSAGE = 'Este módulo está desligado nas Configurações.';
export const MCP_RATE_LIMITED_MESSAGE =
  'Muitas chamadas em um minuto. Aguarde antes de tentar de novo.';

export const RATE_WINDOW_MS = 60_000;

export class McpGateError extends DomainError {
  readonly rpcCode: McpGateRpcCode;
  readonly code: ErrorCode;

  constructor(rpcCode: McpGateRpcCode, message: string) {
    super(message);
    this.rpcCode = rpcCode;
    this.code = DOMAIN_CODE[rpcCode];
  }
}

export interface McpGateVault {
  readonly state: ServerState;
  hasUsableSession(userId: string, now: number): boolean;
}

export interface McpGateOptions {
  readonly vault: McpGateVault;
}

export interface McpGateCheckOptions {
  readonly module?: McpModule;
  readonly now: number;
}

export interface McpGateService {
  check(userId: string, client: McpClient, options: McpGateCheckOptions): void;
  checkRate(clientId: string, now: number): void;
  assertPageAllowed(userId: string, pageId: string): void;
  assertSubtreeAllowed(userId: string, pageId: string): void;
  trackedClients(): number;
}

function pageAndAncestors(db: CupulaDatabase, pageId: string): string[] {
  const chain = [pageId];
  const seen = new Set<string>(chain);
  let current = pageId;
  for (let depth = 0; depth < MAX_PAGE_DEPTH; depth += 1) {
    const row = db
      .select({ parentId: pages.parentId })
      .from(pages)
      .where(eq(pages.id, current))
      .get();
    const parentId = row?.parentId ?? null;
    if (parentId === null || seen.has(parentId)) {
      break;
    }
    const parent = db.select({ id: pages.id }).from(pages).where(eq(pages.id, parentId)).get();
    if (parent === undefined) {
      throw new McpGateError(MCP_RPC_ERRORS.MODULE_DISABLED, MCP_MODULE_DISABLED_MESSAGE);
    }
    seen.add(parentId);
    chain.push(parentId);
    current = parentId;
  }
  return chain;
}

export function liveDescendantIds(db: CupulaDatabase, pageId: string): string[] {
  const ids: string[] = [];
  const seen = new Set<string>([pageId]);
  let level = [pageId];
  while (level.length > 0) {
    const children = db
      .select({ id: pages.id, deletedAt: pages.deletedAt })
      .from(pages)
      .where(inArray(pages.parentId, level))
      .all();
    level = [];
    for (const child of children) {
      if (seen.has(child.id)) {
        continue;
      }
      seen.add(child.id);
      level.push(child.id);
      if (child.deletedAt === null) {
        ids.push(child.id);
      }
    }
  }
  return ids;
}

export function createMcpGateService(core: Core, options: McpGateOptions): McpGateService {
  const calls = new Map<string, number[]>();

  function readAi(userId: string): DeepReadonly<AiSettings> {
    return cachedSettings(core, userId).ai;
  }

  function forgetIdleClients(now: number): void {
    for (const [clientId, times] of calls) {
      if (!times.some((at) => now - at < RATE_WINDOW_MS)) {
        calls.delete(clientId);
      }
    }
  }

  function enforceRate(clientId: string, now: number): void {
    forgetIdleClients(now);
    const current = (calls.get(clientId) ?? []).filter((at) => now - at < RATE_WINDOW_MS);
    if (current.length >= MCP_LIMITS.callsPerMinute) {
      calls.set(clientId, current);
      throw new McpGateError(MCP_RPC_ERRORS.RATE_LIMITED, MCP_RATE_LIMITED_MESSAGE);
    }
    current.push(now);
    calls.set(clientId, current);
  }

  function moduleDisabled(): never {
    throw new McpGateError(MCP_RPC_ERRORS.MODULE_DISABLED, MCP_MODULE_DISABLED_MESSAGE);
  }

  function assertOwnPageAllowed(
    ai: DeepReadonly<AiSettings>,
    userId: string,
    pageId: string,
  ): void {
    if (specialPageKindOf(core.db, userId, pageId) !== null && !ai.modules.journal) {
      moduleDisabled();
    }
    const person = core.db
      .select({ id: people.id })
      .from(people)
      .where(and(eq(people.pageId, pageId), isNull(people.deletedAt)))
      .get();
    if (person !== undefined && !ai.modules.people) {
      moduleDisabled();
    }
    const trip = core.db
      .select({ id: travelTrips.id })
      .from(travelTrips)
      .where(and(eq(travelTrips.pageId, pageId), isNull(travelTrips.deletedAt)))
      .get();
    if (trip !== undefined && !ai.modules.travel) {
      moduleDisabled();
    }
    const dream = core.db
      .select({ id: dreams.id })
      .from(dreams)
      .where(and(eq(dreams.pageId, pageId), isNull(dreams.deletedAt)))
      .get();
    if (dream !== undefined && !ai.modules.dreams) {
      moduleDisabled();
    }
  }

  return {
    check(userId, client, checkOptions) {
      if (options.vault.state !== 'open') {
        throw new McpGateError(MCP_RPC_ERRORS.VAULT_SEALED, MCP_VAULT_SEALED_MESSAGE);
      }
      if (!options.vault.hasUsableSession(userId, checkOptions.now)) {
        throw new McpGateError(MCP_RPC_ERRORS.VAULT_LOCKED, MCP_VAULT_LOCKED_MESSAGE);
      }
      const ai = readAi(userId);
      if (!ai.enabled) {
        throw new McpGateError(MCP_RPC_ERRORS.AI_DISABLED, MCP_AI_DISABLED_MESSAGE);
      }
      if (checkOptions.module !== undefined && !ai.modules[checkOptions.module]) {
        moduleDisabled();
      }
      enforceRate(client.id, checkOptions.now);
    },

    checkRate(clientId, now) {
      enforceRate(clientId, now);
    },

    trackedClients() {
      return calls.size;
    },

    assertPageAllowed(userId, pageId) {
      const ai = readAi(userId);
      for (const id of pageAndAncestors(core.db, pageId)) {
        assertOwnPageAllowed(ai, userId, id);
      }
    },

    assertSubtreeAllowed(userId, pageId) {
      const ai = readAi(userId);
      for (const id of liveDescendantIds(core.db, pageId)) {
        assertOwnPageAllowed(ai, userId, id);
      }
    },
  };
}
