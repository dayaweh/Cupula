import path from 'node:path';
import { Core, createRegistry, silentLogger, type Logger, type Services } from '@cupula/domain';
import { DiskFileStore } from '@cupula/storage';
import {
  cleanup as cleanupDomain,
  openVault,
  rawHandle,
} from '../../../../packages/domain/src/test-helpers.ts';
import type { OpenVault } from '../../../../packages/domain/src/test-helpers.ts';
import { createServices } from '../../../../packages/domain/src/services/index.ts';
import { createFakeMapTileClient } from '../../../../packages/domain/src/test-support/travel-fake-maps.ts';
import type { FakeMapTileClient } from '../../../../packages/domain/src/test-support/travel-fake-maps.ts';
import { createFakePlaceSearchClient } from '../../../../packages/domain/src/test-support/travel-fake-places.ts';
import type { FakePlaceSearchClient } from '../../../../packages/domain/src/test-support/travel-fake-places.ts';
import { createFakeTravelRateClient } from '../../../../packages/domain/src/test-support/travel-fake-rates.ts';
import type { FakeTravelRateClient } from '../../../../packages/domain/src/test-support/travel-fake-rates.ts';
import { createApp } from '../app.ts';
import type { App } from '../env.ts';
import { PORT } from '../test-helpers.ts';
import { SESSION_COOKIE } from '../session.ts';

export interface TravelHarness {
  readonly env: OpenVault;
  readonly core: Core;
  readonly services: Services;
  readonly app: App;
  readonly cookie: string;
  readonly logs: readonly string[];
  readonly rates: FakeTravelRateClient;
  readonly places: FakePlaceSearchClient;
  readonly maps: FakeMapTileClient;
  close(): void;
}

export async function openTravelHarness(): Promise<TravelHarness> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const rates = createFakeTravelRateClient();
  const places = createFakePlaceSearchClient();
  const maps = createFakeMapTileClient();
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-server-test')),
    filesKey: Buffer.alloc(32, 41),
    dbKey: Buffer.alloc(32, 42),
    logger: silentLogger,
    now: env.clock.now,
  });
  const services = createServices(core, {
    external: { rates: rates.client, places: places.client, maps: maps.client },
  });
  Object.defineProperty(env.vault, 'services', { value: services, configurable: true });
  const logs: string[] = [];
  const capture =
    (level: string): Logger['info'] =>
    (message, fields) => {
      logs.push(`${level} ${message} ${JSON.stringify(fields ?? {})}`);
    };
  const logger: Logger = { info: capture('info'), warn: capture('warn'), error: capture('error') };
  const app = createApp({
    vault: env.vault,
    port: PORT,
    logger,
    version: '9.9.9',
    webDist: path.join(env.dataDir, 'sem-front'),
  });
  return {
    env,
    core,
    services,
    app,
    cookie: `${SESSION_COOKIE}=${env.grant.token}`,
    logs,
    rates,
    places,
    maps,
    close() {
      handle.close();
      cleanupDomain();
    },
  };
}
