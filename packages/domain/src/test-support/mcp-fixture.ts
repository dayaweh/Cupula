import path from 'node:path';
import { newId, settings as settingsTable } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';

export interface McpFixture {
  readonly env: OpenVault;
  readonly handle: DatabaseHandle;
  readonly core: Core;
  readonly ctx: Ctx;
  close(): void;
}

export async function openMcpFixture(): Promise<McpFixture> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-mcp')),
    filesKey: Buffer.alloc(32, 161),
    dbKey: Buffer.alloc(32, 162),
    logger: silentLogger,
    now: env.clock.now,
  });
  return {
    env,
    handle,
    core,
    ctx: env.ctx,
    close() {
      handle.close();
      cleanup();
    },
  };
}

export function insertSetting(fixture: McpFixture, key: string, value: unknown): void {
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(settingsTable)
    .values({
      id: newId(),
      userId: fixture.ctx.userId,
      createdAt: now,
      updatedAt: now,
      key,
      valueJson: value as never,
    })
    .run();
}
