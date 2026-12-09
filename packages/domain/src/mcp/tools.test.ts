import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MCP_LIMITS } from '@cupula/contracts';
import { mcpAccessLog } from '@cupula/db';
import { formatDay } from '../calendar-time.ts';
import { MCP_RPC_ERRORS } from '../services/mcp-gate.ts';
import type { Services } from '../services/index.ts';
import { MCP_TOOLS, callMcpTool, listMcpTools } from './tools.ts';
import type { McpTool } from './tools.ts';
import { openToolsHarness } from '../test-support/mcp-tools-harness.ts';
import type { ToolsHarness } from '../test-support/mcp-tools-harness.ts';
let harness: ToolsHarness;

async function reset(options: Parameters<typeof openToolsHarness>[0] = {}): Promise<ToolsHarness> {
  harness.fixture.close();
  harness = await openToolsHarness(options);
  return harness;
}

beforeEach(async () => {
  harness = await openToolsHarness();
});

afterEach(() => {
  harness.fixture.close();
});

function expectRpc(action: () => unknown, code: number): void {
  try {
    action();
  } catch (error) {
    expect((error as { rpcCode?: number }).rpcCode).toBe(code);
    return;
  }
  throw new Error('Esperava um erro JSON-RPC.');
}

const fakeWriteTool: McpTool = {
  name: 'escrever_de_teste',
  description: 'Ferramenta de teste com escopo de escrita.',
  inputSchema: z.strictObject({}),
  module: 'always',
  scope: 'write',
  run: () => ({ entityType: null, entityIds: [], data: { ok: true } }),
};

describe('listMcpTools (2.8)', () => {
  it('tools/list conta no limite por minuto e responde -32005 depois de 120 chamadas', () => {
    for (let index = 0; index < MCP_LIMITS.callsPerMinute; index += 1) {
      listMcpTools(harness.deps, harness.ctx.userId, harness.client);
    }
    expectRpc(
      () => listMcpTools(harness.deps, harness.ctx.userId, harness.client),
      MCP_RPC_ERRORS.RATE_LIMITED,
    );
  });

  it('devolve lista vazia com a IA desligada', async () => {
    await reset({ enabled: false });
    expect(listMcpTools(harness.deps, harness.ctx.userId, harness.client)).toEqual([]);
  });

  it('filtra por módulo ligado e esconde Finanças, Pessoas e Diário por padrão', () => {
    const names = listMcpTools(harness.deps, harness.ctx.userId, harness.client).map(
      (tool) => tool.name,
    );
    expect(names).toContain('buscar');
    expect(names).toContain('listar_notas');
    expect(names).toContain('ver_agenda');
    expect(names).toContain('consultar_pedido');
    expect(names).not.toContain('listar_pessoas');
    expect(names).not.toContain('listar_lancamentos');
    expect(names).not.toContain('resumo_financas');
    expect(names).not.toContain('ler_diario');
    expect(names).not.toContain('ler_revisao');
  });

  it('mostra as ferramentas quando o dono liga o módulo', async () => {
    await reset({ modules: { finance: true, people: true, journal: true } });
    const names = listMcpTools(harness.deps, harness.ctx.userId, harness.client).map(
      (tool) => tool.name,
    );
    expect(names).toContain('resumo_financas');
    expect(names).toContain('listar_lancamentos');
    expect(names).toContain('listar_pessoas');
    expect(names).toContain('listar_viagens');
    expect(names).toContain('ler_diario');
    expect(names).toContain('ler_revisao');
  });

  it('cliente de leitura não vê ferramenta de escrita', () => {
    const deps = { ...harness.deps, tools: [...MCP_TOOLS, fakeWriteTool] };
    const names = listMcpTools(deps, harness.ctx.userId, harness.client).map((tool) => tool.name);
    expect(names).not.toContain('escrever_de_teste');
    const writer = { ...harness.client, scope: 'write' as const };
    expect(listMcpTools(deps, harness.ctx.userId, writer).map((tool) => tool.name)).toContain(
      'escrever_de_teste',
    );
  });

  it('o schema de entrada sai em JSON Schema', () => {
    const notes = listMcpTools(harness.deps, harness.ctx.userId, harness.client).find(
      (tool) => tool.name === 'ler_nota',
    );
    expect(notes?.inputSchema).toMatchObject({
      type: 'object',
      properties: { id: { type: 'string' } },
      additionalProperties: false,
    });
    expect(notes?.description.includes('@')).toBe(false);
  });
});

describe('callMcpTool: códigos (2.3, 2.8 e 5.3)', () => {
  it('IA desligada responde -32003', async () => {
    await reset({ enabled: false });
    expectRpc(() => harness.call('buscar', { texto: 'café' }), MCP_RPC_ERRORS.AI_DISABLED);
  });

  it('ferramenta desconhecida responde -32007', () => {
    expectRpc(() => harness.call('apagar_tudo'), MCP_RPC_ERRORS.NOT_FOUND);
  });

  it('ferramenta de módulo desligado responde -32007', () => {
    expectRpc(() => harness.call('listar_pessoas'), MCP_RPC_ERRORS.NOT_FOUND);
  });

  it('módulo desligado checado por id responde -32004', async () => {
    await reset({ modules: { journal: false } });
    const day = formatDay(harness.fixture.env.clock.now(), 'America/Sao_Paulo');
    const opened = harness.services.journal.open(harness.ctx, day);
    expectRpc(
      () => harness.call('ler_nota', { id: opened.pageId }),
      MCP_RPC_ERRORS.MODULE_DISABLED,
    );
  });

  it('limite por minuto responde -32005', () => {
    const now = harness.fixture.env.clock.now();
    for (let index = 0; index < MCP_LIMITS.callsPerMinute; index += 1) {
      harness.deps.gate.check(harness.ctx.userId, harness.client, { now });
    }
    expectRpc(() => harness.call('buscar', { texto: 'café' }), MCP_RPC_ERRORS.RATE_LIMITED);
  });

  it('cliente de leitura chamando escrita responde -32006 e grava denied', () => {
    const deps = { ...harness.deps, tools: [...MCP_TOOLS, fakeWriteTool] };
    expectRpc(
      () => callMcpTool(deps, harness.ctx, harness.client, 'escrever_de_teste', {}),
      MCP_RPC_ERRORS.FORBIDDEN,
    );
    const rows = harness.fixture.handle.db.select().from(mcpAccessLog).all();
    const denied = rows.find((row) => row.tool === 'escrever_de_teste');
    expect(denied?.outcome).toBe('denied');
  });

  it('um criar_nota pelo MCP não gera linha de leitura na atividade da IA', async () => {
    await reset({ scope: 'write' });
    harness.call('criar_nota', { titulo: 'Ideia da semana', texto: 'Comprar café' });
    const rows = harness.fixture.handle.db.select().from(mcpAccessLog).all();
    expect(rows.filter((row) => row.tool === 'criar_nota')).toHaveLength(0);
    expect(rows).toHaveLength(0);
  });

  it('argumentos inválidos respondem -32602 com mensagem em pt-BR', () => {
    try {
      harness.call('ler_nota', { id: 'não-é-uuid' });
      throw new Error('Esperava erro.');
    } catch (error) {
      const rpc = error as { rpcCode?: number; message: string };
      expect(rpc.rpcCode).toBe(MCP_RPC_ERRORS.INVALID_ARGUMENTS);
      expect(rpc.message).toMatch(/[áéíóúâêôãõç]|inválid/i);
    }
  });

  it('erro inesperado vira mensagem genérica sem vazar o original', () => {
    const services: Services = {
      ...harness.services,
      search: {
        ...harness.services.search,
        query: () => {
          throw new Error('falhou em C:\\Users\\Fulano\\segredo');
        },
      },
    };
    const deps = { ...harness.deps, services };
    try {
      callMcpTool(deps, harness.ctx, harness.client, 'buscar', { texto: 'café' });
      throw new Error('Esperava erro.');
    } catch (error) {
      const rpc = error as { rpcCode?: number; message: string };
      expect(rpc.rpcCode).toBe(-32603);
      expect(rpc.message).not.toContain('segredo');
      expect(rpc.message).not.toContain('C:\\');
    }
  });
});

describe('callMcpTool: registro de acesso (3.1)', () => {
  it('grava ferramenta, tipo, id e ok sem conteúdo', () => {
    const page = harness.services.pages.create(harness.ctx, {
      title: 'Receitas',
      doc: harness.newDoc(harness.paragraph([harness.text('Segredo do bolo')])),
    });
    const resposta = harness.call('ler_nota', { id: page.id });
    expect(resposta['id']).toBe(page.id);
    const rows = harness.fixture.handle.db.select().from(mcpAccessLog).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      tool: 'ler_nota',
      entityType: 'page',
      entityIdsJson: [page.id],
      outcome: 'ok',
    });
    expect(JSON.stringify(rows[0])).not.toContain('Segredo do bolo');
  });

  it('recusa por id com módulo desligado (-32004) grava denied, não error (achado 7)', async () => {
    await reset({ modules: { journal: false } });
    const day = formatDay(harness.fixture.env.clock.now(), 'America/Sao_Paulo');
    const opened = harness.services.journal.open(harness.ctx, day);
    expectRpc(
      () => harness.call('ler_nota', { id: opened.pageId }),
      MCP_RPC_ERRORS.MODULE_DISABLED,
    );
    const rows = harness.fixture.handle.db.select().from(mcpAccessLog).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tool).toBe('ler_nota');
    expect(rows[0]?.outcome).toBe('denied');
  });

  it('grava error quando os argumentos são inválidos', () => {
    expectRpc(() => harness.call('ler_nota', {}), MCP_RPC_ERRORS.INVALID_ARGUMENTS);
    const rows = harness.fixture.handle.db.select().from(mcpAccessLog).all();
    expect(rows[0]?.outcome).toBe('error');
    expect(rows[0]?.tool).toBe('ler_nota');
  });
});
