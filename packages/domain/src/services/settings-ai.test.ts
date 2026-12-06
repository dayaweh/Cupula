import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newId, settings as settingsTable } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createMcpClientsService } from './mcp-clients.ts';
import { createMcpGateService, McpGateError } from './mcp-gate.ts';
import { createSettingsService } from './settings.ts';
import type { SettingsService } from './settings.ts';

import { DEFAULT_SETTINGS } from '@cupula/contracts';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let settings: SettingsService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-ajustes-ia')),
    filesKey: Buffer.alloc(32, 151),
    dbKey: Buffer.alloc(32, 152),
    logger: silentLogger,
    now: env.clock.now,
  });
  settings = createSettingsService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

function storeKey(key: string, value: unknown): void {
  const now = env.clock.now();
  handle.db
    .insert(settingsTable)
    .values({
      id: newId(),
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      key,
      valueJson: value as never,
    })
    .run();
}

describe('ajustes da fase 11: bloco ai (3.2)', () => {
  it('um cofre sem o bloco lê a IA desligada e os módulos padrão', () => {
    storeKey('theme', 'dark');
    expect(settings.get(ctx).ai).toEqual(DEFAULT_SETTINGS.ai);
    expect(settings.get(ctx).ai.enabled).toBe(false);
    expect(settings.get(ctx).ai.modules.finance).toBe(false);
  });

  it('um bloco ai válido gravado é lido', () => {
    const stored = { enabled: true, modules: { ...DEFAULT_SETTINGS.ai.modules, finance: true } };
    storeKey('ai', stored);
    expect(settings.get(ctx).ai).toEqual(stored);
  });

  it('um bloco ai gravado com valor inválido cai no padrão', () => {
    storeKey('ai', { enabled: 'sim' });
    expect(settings.get(ctx).ai).toEqual(DEFAULT_SETTINGS.ai);
  });

  it('pede a senha mestra só ao ligar o geral ou os módulos sensíveis', () => {
    expect(settings.prepare(ctx, { ai: { enabled: true } }).reauthenticate).toBe(true);
    expect(settings.prepare(ctx, { ai: { enabled: false } }).reauthenticate).toBe(false);
    expect(settings.prepare(ctx, { ai: { modules: { finance: true } } }).reauthenticate).toBe(true);
    expect(settings.prepare(ctx, { ai: { modules: { people: true } } }).reauthenticate).toBe(true);
    expect(settings.prepare(ctx, { ai: { modules: { journal: true } } }).reauthenticate).toBe(true);
    expect(settings.prepare(ctx, { ai: { modules: { notes: true } } }).reauthenticate).toBe(false);
    expect(settings.prepare(ctx, { ai: { modules: { goals: false } } }).reauthenticate).toBe(false);
    expect(settings.prepare(ctx, { ai: { modules: { finance: false } } }).reauthenticate).toBe(
      false,
    );
  });

  it('grava o geral e os módulos parciais por cima do que já existe', () => {
    settings.patch(
      ctx,
      { ai: { enabled: true, modules: { finance: true, people: true } } },
      { reauthenticated: true },
    );
    expect(settings.get(ctx).ai).toEqual({
      enabled: true,
      modules: { ...DEFAULT_SETTINGS.ai.modules, finance: true, people: true },
    });
    settings.patch(ctx, { ai: { enabled: false, modules: { notes: false } } });
    expect(settings.get(ctx).ai).toEqual({
      enabled: false,
      modules: {
        ...DEFAULT_SETTINGS.ai.modules,
        notes: false,
        finance: true,
        people: true,
      },
    });
  });

  it('o cache dos interruptores cai na hora para o gate', () => {
    const client = createMcpClientsService(core).create(ctx, {
      name: 'Claude Code',
      scope: 'read',
    }).client;
    const gate = createMcpGateService(core, {
      vault: { state: 'open', hasUsableSession: () => true },
    });
    expect(() => {
      gate.check(ctx.userId, client, { now: env.clock.now() });
    }).toThrow(McpGateError);

    settings.patch(ctx, { ai: { enabled: true } }, { reauthenticated: true });
    expect(() => {
      gate.check(ctx.userId, client, { now: env.clock.now() });
    }).not.toThrow();

    settings.patch(ctx, { ai: { enabled: false } });
    try {
      gate.check(ctx.userId, client, { now: env.clock.now() });
      throw new Error('O gate deveria recusar com a IA desligada.');
    } catch (error) {
      expect(error).toBeInstanceOf(McpGateError);
      expect((error as McpGateError).rpcCode).toBe(-32003);
    }
  });
});
