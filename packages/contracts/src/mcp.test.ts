import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  MCP_LIMITS,
  MCP_MODULES,
  mcpActivityItemSchema,
  mcpApprovalSchema,
  mcpApprovalStatusSchema,
  mcpClientCreateInputSchema,
  mcpClientCreatedSchema,
  mcpClientPatchInputSchema,
  mcpClientSchema,
  mcpClientScopeSchema,
  settingsPatchSchema,
  settingsSchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';

const CLIENT = {
  id: ID,
  name: 'Claude Code',
  scope: 'read',
  createdAt: 1_700_000_000_000,
  lastUsedAt: null,
  revokedAt: null,
} as const;

describe('MCP — contratos (fase 11, 1 e 2.6)', () => {
  it('MCP_LIMITS traz os números nomeados da seção 1 e da 2.6', () => {
    expect(MCP_LIMITS).toEqual({
      maxClients: 10,
      maxPendingApprovalsPerClient: 20,
      callsPerMinute: 120,
      maxItemsPerResponse: 50,
      maxNoteChars: 8_000,
      maxBodyBytes: 262_144,
      maxWriteBytes: 65_536,
      approvalTtlMs: 86_400_000,
      retentionDays: 90,
      authFailuresPerMinute: 20,
      authFailuresTotalPerMinute: 200,
    });
  });

  it('MCP_MODULES é a lista fechada dos nove módulos', () => {
    expect(MCP_MODULES).toEqual([
      'notes',
      'projects',
      'agenda',
      'goals',
      'finance',
      'people',
      'travel',
      'dreams',
      'journal',
    ]);
  });

  it('o escopo do cliente é read ou write', () => {
    expect(mcpClientScopeSchema.safeParse('read').success).toBe(true);
    expect(mcpClientScopeSchema.safeParse('write').success).toBe(true);
    expect(mcpClientScopeSchema.safeParse('admin').success).toBe(false);
  });

  it('o cliente devolvido pela API nunca leva token nem hash', () => {
    const parsed = mcpClientSchema.parse({ ...CLIENT, token: 'cmcp_x', tokenHash: 'abc' });
    expect(parsed).toEqual(CLIENT);
    expect(parsed).not.toHaveProperty('token');
    expect(parsed).not.toHaveProperty('tokenHash');
  });

  it('criar cliente pede nome de 1 a 60 caracteres, senha e escopo read por padrão', () => {
    const parsed = mcpClientCreateInputSchema.parse({ name: '  Claude Code  ', password: 'senha' });
    expect(parsed).toEqual({ name: 'Claude Code', password: 'senha', scope: 'read' });
    expect(mcpClientCreateInputSchema.safeParse({ name: '', password: 'senha' }).success).toBe(
      false,
    );
    expect(
      mcpClientCreateInputSchema.safeParse({ name: 'a'.repeat(61), password: 'senha' }).success,
    ).toBe(false);
    expect(mcpClientCreateInputSchema.safeParse({ name: 'Claude Code' }).success).toBe(false);
    expect(
      mcpClientCreateInputSchema.safeParse({
        name: 'Claude Code',
        password: 'senha',
        scope: 'write',
      }).success,
    ).toBe(true);
    expect(
      mcpClientCreateInputSchema.safeParse({ name: 'Claude Code', password: 'senha', extra: 1 })
        .success,
    ).toBe(false);
  });

  it('a resposta de criação é o cliente mais o token, que só aparece ali', () => {
    const created = mcpClientCreatedSchema.parse({ ...CLIENT, token: 'cmcp_token' });
    expect(created.token).toBe('cmcp_token');
    expect(created.id).toBe(ID);
  });

  it('o patch pede a senha mestra quando liga o escopo write', () => {
    expect(mcpClientPatchInputSchema.safeParse({ name: 'Outro nome' }).success).toBe(true);
    expect(mcpClientPatchInputSchema.safeParse({ scope: 'read' }).success).toBe(true);
    expect(mcpClientPatchInputSchema.safeParse({}).success).toBe(false);
    expect(mcpClientPatchInputSchema.safeParse({ password: 'senha-mestra' }).success).toBe(false);
    expect(mcpClientPatchInputSchema.safeParse({ scope: 'write' }).success).toBe(false);
    expect(
      mcpClientPatchInputSchema.safeParse({ scope: 'write', password: 'senha mestra' }).success,
    ).toBe(true);
    expect(mcpClientPatchInputSchema.safeParse({ scope: 'write', password: '' }).success).toBe(
      false,
    );
    expect(mcpClientPatchInputSchema.safeParse({ scope: 'admin' }).success).toBe(false);
    expect(mcpClientPatchInputSchema.safeParse({ extra: 1 }).success).toBe(false);
  });

  it('os estados do pedido são os seis do contrato', () => {
    for (const status of ['pending', 'approved', 'rejected', 'expired', 'executed', 'failed']) {
      expect(mcpApprovalStatusSchema.safeParse(status).success).toBe(true);
    }
    expect(mcpApprovalStatusSchema.safeParse('done').success).toBe(false);
  });

  it('o pedido devolvido pela API tem cliente, resumo, datas e resultado nulo', () => {
    const approval = {
      id: ID,
      clientId: ID,
      clientName: 'Claude Code',
      tool: 'apagar_tarefa',
      summary: "Apagar a tarefa 'Pagar IPTU' e 2 subtarefas",
      status: 'pending',
      result: null,
      createdAt: 1_700_000_000_000,
      expiresAt: 1_700_086_400_000,
      decidedAt: null,
    };
    expect(mcpApprovalSchema.parse(approval)).toEqual(approval);
    expect(mcpApprovalSchema.safeParse({ ...approval, status: 'done' }).success).toBe(false);
  });

  it('a atividade mistura escrita, leitura e pedido, sem conteúdo de nota', () => {
    const base = {
      id: ID,
      clientId: ID,
      clientName: 'Claude Code',
      tool: 'ler_nota',
      summary: 'Leu a nota "Lista do mercado"',
      title: null,
      entityType: 'page',
      entityId: ID,
      linkable: false,
      outcome: 'ok',
      undoable: false,
      createdAt: 1_700_000_000_000,
    } as const;
    for (const kind of ['write', 'read', 'approval']) {
      expect(mcpActivityItemSchema.safeParse({ ...base, kind }).success).toBe(true);
    }
    expect(mcpActivityItemSchema.safeParse({ ...base, kind: 'login' }).success).toBe(false);
    expect(
      mcpActivityItemSchema.safeParse({ ...base, kind: 'read', content: 'texto' }).success,
    ).toBe(true);
    expect(
      mcpActivityItemSchema.parse({ ...base, kind: 'read', content: 'texto' }),
    ).not.toHaveProperty('content');
  });
});

describe('MCP — settings.ai (fase 11, 3.2)', () => {
  it('a IA começa desligada e os módulos seguem a decisão do dono', () => {
    expect(DEFAULT_SETTINGS.ai).toEqual({
      enabled: false,
      modules: {
        notes: true,
        projects: true,
        agenda: true,
        goals: true,
        finance: false,
        people: false,
        travel: true,
        dreams: true,
        journal: false,
      },
    });
  });

  it('um cofre antigo sem o bloco ai lê os padrões', () => {
    const legacy = {
      theme: DEFAULT_SETTINGS.theme,
      density: DEFAULT_SETTINGS.density,
      locale: DEFAULT_SETTINGS.locale,
      autoLockMinutes: DEFAULT_SETTINGS.autoLockMinutes,
      backup: DEFAULT_SETTINGS.backup,
      calendar: DEFAULT_SETTINGS.calendar,
      online: DEFAULT_SETTINGS.online,
      dreams: DEFAULT_SETTINGS.dreams,
      home: DEFAULT_SETTINGS.home,
      journal: DEFAULT_SETTINGS.journal,
      review: DEFAULT_SETTINGS.review,
      quotes: DEFAULT_SETTINGS.quotes,
      weather: DEFAULT_SETTINGS.weather,
      year: DEFAULT_SETTINGS.year,
    };
    expect(settingsSchema.parse(legacy).ai).toEqual(DEFAULT_SETTINGS.ai);
    expect(settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ai: undefined }).success).toBe(true);
  });

  it('o patch aceita o interruptor geral e módulos parciais, sem chave fora da lista', () => {
    expect(settingsPatchSchema.safeParse({ ai: { enabled: true } }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ ai: { modules: { finance: true } } }).success).toBe(
      true,
    );
    expect(
      settingsPatchSchema.safeParse({ ai: { enabled: true, modules: { people: true } } }).success,
    ).toBe(true);
    expect(settingsPatchSchema.safeParse({ ai: { modules: { projetos: true } } }).success).toBe(
      false,
    );
    expect(settingsPatchSchema.safeParse({ ai: { enabled: 'sim' } }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ ai: true }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ ai: { enabled: true, extra: 1 } }).success).toBe(false);
  });
});
