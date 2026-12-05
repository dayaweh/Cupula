import path from 'node:path';
import { DEFAULT_SETTINGS, MCP_LIMITS } from '@cupula/contracts';
import type {
  EditorBlock,
  EditorDoc,
  EditorInlineNode,
  McpClient,
  McpModule,
} from '@cupula/contracts';
import type { JsonObject } from '@cupula/db';
import { newId } from '@cupula/db';
import type { Ctx } from '../ctx.ts';
import { createServices } from '../services/index.ts';
import type { Services } from '../services/index.ts';
import { createMcpAccessService } from '../services/mcp-access.ts';
import { createMcpApprovalsService } from '../services/mcp-approvals.ts';
import { createMcpClientsService } from '../services/mcp-clients.ts';
import { createMcpGateService } from '../services/mcp-gate.ts';
import { insertSetting, openMcpFixture } from './mcp-fixture.ts';
import type { McpFixture } from './mcp-fixture.ts';
import { callMcpTool } from '../mcp/tools.ts';
import type { McpToolDeps } from '../mcp/tools.ts';

export interface ToolsHarness {
  readonly fixture: McpFixture;
  readonly services: Services;
  readonly client: McpClient;
  readonly ctx: Ctx;
  readonly deps: McpToolDeps;
  call(name: string, args?: unknown): JsonObject;
  newDoc(...blocks: readonly EditorBlock[]): EditorDoc;
  paragraph(content?: readonly EditorInlineNode[]): EditorBlock;
  personMention(personId: string, name: string): EditorInlineNode;
  dreamMention(dreamId: string, title: string): EditorInlineNode;
  text(value: string): EditorInlineNode;
}

export interface HarnessOptions {
  readonly enabled?: boolean;
  readonly scope?: McpClient['scope'];
  readonly modules?: Partial<Record<McpModule, boolean>>;
}

const FORBIDDEN_KEYS = new Set([
  'phone',
  'telefone',
  'email',
  'e-mail',
  'mail',
  'photo',
  'foto',
  'photofileid',
  'token',
  'hash',
  'path',
  'fileid',
  'file',
  'password',
  'senha',
  'caminho',
  'anexo',
  'attachment',
  'imagem',
  'image',
  'chave',
  'secret',
  'segredo',
]);

export const SEED_LITERALS = Object.freeze({
  email: 'marina@example.com',
  phone: '+55 11 99999-0000',
  phoneDigits: '99999-0000',
});

const FORBIDDEN_LITERALS: readonly string[] = Object.freeze([
  'cmcp_',
  '/home/',
  SEED_LITERALS.email,
  SEED_LITERALS.phone,
  SEED_LITERALS.phoneDigits,
]);

export function assertNoForbiddenFields(value: unknown, trail = 'resposta'): void {
  if (typeof value === 'string') {
    for (const literal of FORBIDDEN_LITERALS) {
      if (value.includes(literal)) {
        throw new Error(`Dado proibido "${literal}" vazou em ${trail}`);
      }
    }
    if (/(^|[^A-Za-z])[A-Za-z]:[\\/]/.test(value) || value.startsWith('\\\\')) {
      throw new Error(`Caminho de disco vazou em ${trail}`);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      assertNoForbiddenFields(item, `${trail}[${String(index)}]`);
    });
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, inner] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(key.toLowerCase())) {
        throw new Error(`Campo proibido "${key}" em ${trail}`);
      }
      assertNoForbiddenFields(inner, `${trail}.${key}`);
    }
  }
}

export async function openToolsHarness(options: HarnessOptions = {}): Promise<ToolsHarness> {
  const fixture = await openMcpFixture();
  const services = createServices(fixture.core);
  const clients = createMcpClientsService(fixture.core);
  const created = clients.create(fixture.ctx, {
    name: 'Claude Code',
    scope: options.scope ?? 'read',
  });
  const client = created.client;
  insertSetting(fixture, 'ai', {
    enabled: options.enabled ?? true,
    modules: { ...DEFAULT_SETTINGS.ai.modules, ...options.modules },
  });
  const gate = createMcpGateService(fixture.core, {
    vault: {
      state: 'open',
      hasUsableSession: () => true,
    },
  });
  const access = createMcpAccessService(fixture.core);
  const approvals = createMcpApprovalsService(fixture.core);
  const deps: McpToolDeps = {
    core: fixture.core,
    services,
    gate,
    access,
    approvals,
  };
  const ctx: Ctx = {
    ...fixture.ctx,
    actor: { type: 'mcp', id: client.id },
  };
  return {
    fixture,
    services,
    client,
    ctx,
    deps,
    call(name, args) {
      return callMcpTool(deps, ctx, client, name, args ?? {});
    },
    newDoc(...blocks) {
      return { type: 'doc', attrs: { version: 1 }, content: blocks };
    },
    paragraph(content = []) {
      return { type: 'paragraph', attrs: { blockId: newId() }, content };
    },
    personMention(personId, name) {
      return { type: 'personMention', attrs: { personId, name } };
    },
    dreamMention(dreamId, title) {
      return { type: 'dreamMention', attrs: { dreamId, title } };
    },
    text(value) {
      return { type: 'text', text: value };
    },
  };
}

export function maxItems(): number {
  return MCP_LIMITS.maxItemsPerResponse;
}

export function dataDirOf(harness: ToolsHarness): string {
  return path.join(harness.fixture.env.dataDir, 'files-tools');
}
