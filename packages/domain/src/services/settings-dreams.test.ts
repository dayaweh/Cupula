import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createDreamBoardsService } from './dream-boards.ts';
import type { DreamBoardsService } from './dream-boards.ts';
import { createSettingsService } from './settings.ts';
import type { SettingsService } from './settings.ts';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let settings: SettingsService;
let boards: DreamBoardsService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-ajustes-sonhos')),
    filesKey: Buffer.alloc(32, 77),
    dbKey: Buffer.alloc(32, 78),
    logger: silentLogger,
    now: env.clock.now,
  });
  settings = createSettingsService(core);
  boards = createDreamBoardsService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

describe('ajustes dos sonhos (2.13 e 4.7)', () => {
  it('traz revisitar desligado por padrão', () => {
    expect(settings.get(ctx).dreams).toEqual({ revisit: 'off' });
  });

  it('grava e devolve as três frequências de revisitar', () => {
    expect(settings.patch(ctx, { dreams: { revisit: 'monthly' } }).dreams).toEqual({
      revisit: 'monthly',
    });
    expect(settings.get(ctx).dreams).toEqual({ revisit: 'monthly' });

    settings.patch(ctx, { dreams: { revisit: 'quarterly' } });
    expect(settings.get(ctx).dreams).toEqual({ revisit: 'quarterly' });

    settings.patch(ctx, { dreams: { revisit: 'off' } });
    expect(settings.get(ctx).dreams).toEqual({ revisit: 'off' });
  });

  it('a chave interna da última visita não entra no get nem no patch', () => {
    settings.patch(ctx, { dreams: { revisit: 'monthly' } });
    boards.ensureMain(ctx);
    boards.visit(ctx);

    expect(settings.get(ctx).dreams).toEqual({ revisit: 'monthly' });
    expect(settings.get(ctx)).not.toHaveProperty('dreams.lastVisitAt');

    settings.patch(ctx, { theme: 'dark' });
    expect(settings.get(ctx).dreams).toEqual({ revisit: 'monthly' });
    expect(settings.get(ctx).theme).toBe('dark');
  });
});
