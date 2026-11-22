import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { settings as settingsTable, users as usersTable } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { cachedSettings, createSettingsService } from './settings.ts';
import type { SettingsService } from './settings.ts';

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
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-settings-online')),
    filesKey: Buffer.alloc(32, 51),
    dbKey: Buffer.alloc(32, 52),
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    now: env.clock.now,
  });
  settings = createSettingsService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

describe('interruptor "Recursos online" (2.13 e I16)', () => {
  it('vem ligado por padrão e o patch grava e a leitura devolve', () => {
    expect(settings.get(ctx).online).toEqual({ enabled: true });
    expect(cachedSettings(core, ctx.userId).online).toEqual({ enabled: true });

    const patched = settings.patch(ctx, { online: { enabled: false } });
    expect(patched.online).toEqual({ enabled: false });
    expect(settings.get(ctx).online).toEqual({ enabled: false });
    expect(cachedSettings(core, ctx.userId).online).toEqual({ enabled: false });

    const stored = core.db
      .select()
      .from(settingsTable)
      .where(and(eq(settingsTable.userId, ctx.userId), eq(settingsTable.key, 'online')))
      .get();
    expect(stored?.valueJson).toEqual({ enabled: false });

    expect(settings.patch(ctx, { online: { enabled: true } }).online).toEqual({ enabled: true });
    expect(settings.get(ctx).online).toEqual({ enabled: true });
  });

  it('não mexe nas outras preferências e cada usuário tem o seu interruptor', () => {
    settings.patch(ctx, { online: { enabled: false }, theme: 'dark' });
    expect(settings.get(ctx)).toMatchObject({
      theme: 'dark',
      online: { enabled: false },
    });

    const other = newIdUser();
    expect(settings.get(other).online).toEqual({ enabled: true });
    expect(settings.get(other).theme).toBe('system');
  });
});

function newIdUser(): Ctx {
  const id = '00000000-0000-4000-8000-000000000001';
  const now = env.clock.now();
  handle.db
    .insert(usersTable)
    .values({ id, displayName: 'Outra pessoa', createdAt: now, updatedAt: now })
    .run();
  return userCtx(id, 'req-outra', env.clock.now);
}
