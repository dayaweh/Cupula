import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { DEFAULT_SETTINGS, MCP_LIMITS } from '@cupula/contracts';
import type { McpModule } from '@cupula/contracts';
import type { ServerState } from '@cupula/contracts';
import { dreams, newId, pages, people, specialPages, travelTrips } from '@cupula/db';
import { cupolaMembers, cupolas, users } from '@cupula/db';
import { openMcpFixture, insertSetting } from '../test-support/mcp-fixture.ts';
import type { McpFixture } from '../test-support/mcp-fixture.ts';
import { MCP_RPC_ERRORS, McpGateError, createMcpGateService } from './mcp-gate.ts';
import type { McpGateService } from './mcp-gate.ts';
import { createMcpClientsService } from './mcp-clients.ts';

let fixture: McpFixture;
let clientId: string;

beforeEach(async () => {
  fixture = await openMcpFixture();
  clientId = createMcpClientsService(fixture.core).create(fixture.ctx, {
    name: 'Claude Code',
    scope: 'write',
  }).client.id;
});

afterEach(() => {
  fixture.close();
});

function enableAi(modules: Partial<Record<McpModule, boolean>> = {}): void {
  insertSetting(fixture, 'ai', {
    enabled: true,
    modules: { ...DEFAULT_SETTINGS.ai.modules, ...modules },
  });
}

function gate(state: ServerState, usable: boolean): McpGateService {
  return createMcpGateService(fixture.core, {
    vault: {
      state,
      hasUsableSession: () => usable,
    },
  });
}

function client() {
  return {
    id: clientId,
    name: 'Claude Code',
    scope: 'read' as const,
    createdAt: 0,
    lastUsedAt: null,
    revokedAt: null,
  };
}

function createPage(title: string): string {
  const now = fixture.env.clock.now();
  const id = newId();
  fixture.handle.db
    .insert(pages)
    .values({
      id,
      userId: fixture.ctx.userId,
      createdAt: now,
      updatedAt: now,
      title,
      titleKey: title.toLowerCase(),
    })
    .run();
  return id;
}

function expectCode(action: () => void, code: number): void {
  try {
    action();
    throw new Error('Esperava McpGateError');
  } catch (error) {
    expect(error).toBeInstanceOf(McpGateError);
    expect((error as McpGateError).rpcCode).toBe(code);
  }
}

describe('mcp-gate (2.3, 2.8 e 5.3)', () => {
  it('a ordem do contrato começa pelo cofre selado', () => {
    const service = gate('sealed', false);
    expectCode(() => {
      service.check(fixture.ctx.userId, client(), { module: 'finance', now: 0 });
    }, -32001);
    expect(MCP_RPC_ERRORS.VAULT_SEALED).toBe(-32001);
  });

  it('sem sessão utilizável responde -32002', () => {
    const service = gate('open', false);
    expectCode(() => {
      service.check(fixture.ctx.userId, client(), { module: 'finance', now: 0 });
    }, -32002);
  });

  it('IA desligada responde -32003 antes do módulo', () => {
    const service = gate('open', true);
    expectCode(() => {
      service.check(fixture.ctx.userId, client(), { module: 'finance', now: 0 });
    }, -32003);
  });

  it('módulo desligado responde -32004 e o ligado passa', () => {
    enableAi({ finance: false, notes: true });
    const service = gate('open', true);
    expectCode(() => {
      service.check(fixture.ctx.userId, client(), { module: 'finance', now: 0 });
    }, -32004);
    expect(() => {
      service.check(fixture.ctx.userId, client(), { module: 'notes', now: 0 });
    }).not.toThrow();
  });

  it('limite por minuto responde -32005 e reabre na janela seguinte', () => {
    enableAi({ notes: true });
    const service = gate('open', true);
    const now = fixture.env.clock.now();
    for (let index = 0; index < MCP_LIMITS.callsPerMinute; index += 1) {
      service.check(fixture.ctx.userId, client(), { module: 'notes', now });
    }
    expectCode(() => {
      service.check(fixture.ctx.userId, client(), { module: 'notes', now });
    }, -32005);
    expect(() => {
      service.check(fixture.ctx.userId, client(), {
        module: 'notes',
        now: now + 60_000,
      });
    }).not.toThrow();
  });

  it('o limite é por cliente', () => {
    enableAi({ notes: true });
    const service = gate('open', true);
    const now = fixture.env.clock.now();
    const other = createMcpClientsService(fixture.core).create(fixture.ctx, {
      name: 'Outro',
      scope: 'read',
    }).client;
    for (let index = 0; index < MCP_LIMITS.callsPerMinute; index += 1) {
      service.check(fixture.ctx.userId, client(), { module: 'notes', now });
    }
    expect(() => {
      service.check(fixture.ctx.userId, other, { module: 'notes', now });
    }).not.toThrow();
  });

  it('a limpeza de outro cliente não libera antes dos 60 s quem chegou ao limite', () => {
    enableAi({ notes: true });
    const service = gate('open', true);
    const now = fixture.env.clock.now();
    const other = createMcpClientsService(fixture.core).create(fixture.ctx, {
      name: 'Outro',
      scope: 'read',
    }).client;
    for (let index = 0; index < MCP_LIMITS.callsPerMinute; index += 1) {
      service.check(fixture.ctx.userId, client(), { module: 'notes', now });
    }
    service.check(fixture.ctx.userId, other, { module: 'notes', now: now + 30_000 });
    expectCode(() => {
      service.check(fixture.ctx.userId, client(), { module: 'notes', now: now + 59_999 });
    }, -32005);
    expect(() => {
      service.check(fixture.ctx.userId, client(), { module: 'notes', now: now + 60_000 });
    }).not.toThrow();
  });

  it('um cliente que parou de chamar por mais de 60 s sai do mapa de limite', () => {
    enableAi({ notes: true });
    const service = gate('open', true);
    const now = fixture.env.clock.now();
    const other = createMcpClientsService(fixture.core).create(fixture.ctx, {
      name: 'Outro',
      scope: 'read',
    }).client;
    service.check(fixture.ctx.userId, client(), { module: 'notes', now });
    expect(service.trackedClients()).toBe(1);
    service.check(fixture.ctx.userId, other, { module: 'notes', now: now + 60_000 });
    expect(service.trackedClients()).toBe(1);
  });

  it('a página de diário ou revisão fecha com o módulo journal desligado', () => {
    enableAi({ journal: false });
    const service = gate('open', true);
    const journalPage = createPage('Diário');
    const reviewPage = createPage('Revisões');
    fixture.handle.db
      .insert(specialPages)
      .values({
        id: newId(),
        userId: fixture.ctx.userId,
        createdAt: fixture.env.clock.now(),
        updatedAt: fixture.env.clock.now(),
        kind: 'journal',
        pageId: journalPage,
      })
      .run();
    fixture.handle.db
      .insert(specialPages)
      .values({
        id: newId(),
        userId: fixture.ctx.userId,
        createdAt: fixture.env.clock.now(),
        updatedAt: fixture.env.clock.now(),
        kind: 'reviews',
        pageId: reviewPage,
      })
      .run();
    expectCode(() => {
      service.assertPageAllowed(fixture.ctx.userId, journalPage);
    }, -32004);
    expectCode(() => {
      service.assertPageAllowed(fixture.ctx.userId, reviewPage);
    }, -32004);
  });

  it('a nota ligada a pessoa, viagem ou sonho fecha com o módulo dono desligado', () => {
    enableAi({ people: false, travel: false, dreams: false });
    const service = gate('open', true);
    const now = fixture.env.clock.now();
    const personPage = createPage('Pessoa');
    const tripPage = createPage('Viagem');
    const dreamPage = createPage('Sonho');
    fixture.handle.db
      .insert(people)
      .values({
        id: newId(),
        userId: fixture.ctx.userId,
        createdAt: now,
        updatedAt: now,
        name: 'Pessoa',
        nameKey: 'pessoa',
        pageId: personPage,
      })
      .run();
    fixture.handle.db
      .insert(travelTrips)
      .values({
        id: newId(),
        userId: fixture.ctx.userId,
        createdAt: now,
        updatedAt: now,
        name: 'Viagem',
        pageId: tripPage,
        status: 'planning',
        timeZone: 'America/Sao_Paulo',
      })
      .run();
    fixture.handle.db
      .insert(dreams)
      .values({
        id: newId(),
        userId: fixture.ctx.userId,
        createdAt: now,
        updatedAt: now,
        title: 'Sonho',
        pageId: dreamPage,
        horizonKind: 'someday',
      })
      .run();
    expectCode(() => {
      service.assertPageAllowed(fixture.ctx.userId, personPage);
    }, -32004);
    expectCode(() => {
      service.assertPageAllowed(fixture.ctx.userId, tripPage);
    }, -32004);
    expectCode(() => {
      service.assertPageAllowed(fixture.ctx.userId, dreamPage);
    }, -32004);
  });

  it('com os módulos ligados a página ligada e a página solta passam', () => {
    enableAi({ people: true, travel: true, dreams: true, journal: true });
    const service = gate('open', true);
    const now = fixture.env.clock.now();
    const personPage = createPage('Pessoa');
    const loosePage = createPage('Solta');
    fixture.handle.db
      .insert(people)
      .values({
        id: newId(),
        userId: fixture.ctx.userId,
        createdAt: now,
        updatedAt: now,
        name: 'Pessoa',
        nameKey: 'pessoa',
        pageId: personPage,
      })
      .run();
    expect(() => {
      service.assertPageAllowed(fixture.ctx.userId, personPage);
    }).not.toThrow();
    expect(() => {
      service.assertPageAllowed(fixture.ctx.userId, loosePage);
    }).not.toThrow();
  });

  it('um pai órfão não deixa a página passar: recusa com -32004 mesmo com os módulos ligados', () => {
    enableAi();
    const service = gate('open', true);
    const child = createPage('Filha de pai perdido');
    fixture.handle.sqlite.pragma('foreign_keys = OFF');
    fixture.handle.db.update(pages).set({ parentId: newId() }).where(eq(pages.id, child)).run();
    expectCode(() => {
      service.assertPageAllowed(fixture.ctx.userId, child);
    }, -32004);
  });

  it('a nota da viagem de outro membro da cúpula fecha com Viagens desligado', () => {
    enableAi({ travel: false });
    const service = gate('open', true);
    const now = fixture.env.clock.now();
    const otherUser = newId();
    const cupolaId = newId();
    const tripPage = newId();
    fixture.handle.db
      .insert(users)
      .values({ id: otherUser, createdAt: now, updatedAt: now, displayName: 'Outro membro' })
      .run();
    fixture.handle.db
      .insert(cupolas)
      .values({
        id: cupolaId,
        userId: fixture.ctx.userId,
        name: 'Cúpula da casa',
        isPersonal: false,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      })
      .run();
    for (const [userId, role] of [
      [fixture.ctx.userId, 'owner'],
      [otherUser, 'editor'],
    ] as const) {
      fixture.handle.db
        .insert(cupolaMembers)
        .values({
          id: newId(),
          userId,
          cupolaId,
          role,
          createdAt: now,
          updatedAt: now,
          revision: 1,
        })
        .run();
    }
    fixture.handle.db
      .insert(pages)
      .values({
        id: tripPage,
        userId: otherUser,
        createdAt: now,
        updatedAt: now,
        title: 'Viagem do outro',
        titleKey: 'viagem do outro',
        cupolaId,
      })
      .run();
    fixture.handle.db
      .insert(travelTrips)
      .values({
        id: newId(),
        userId: otherUser,
        cupolaId,
        createdAt: now,
        updatedAt: now,
        name: 'Viagem do outro',
        pageId: tripPage,
        status: 'planning',
        timeZone: 'America/Sao_Paulo',
      })
      .run();
    expectCode(() => {
      service.assertPageAllowed(fixture.ctx.userId, tripPage);
    }, -32004);
  });
});
