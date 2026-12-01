import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deriveSubkey, parseKeystore, unlockKeystore, zeroize } from '@cupula/crypto';
import type { KdfParams } from '@cupula/crypto';
import { openDatabase } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import type { Ctx } from './ctx.ts';
import { createCupula } from './vault.ts';
import type { SessionGrant, Vault } from './vault.ts';

export const TEST_KDF: KdfParams = { memoryKiB: 8, iterations: 1, parallelism: 1 };
export const PASSWORD = 'senha mestra de teste';
export const START = 1_800_000_000_000;
export const LIST = { limit: 100 } as const;

export interface TestClock {
  now: () => number;
  advance(ms: number): void;
}

export function createClock(start = START): TestClock {
  let current = start;
  return {
    now: () => current,
    advance(ms) {
      current += ms;
    },
  };
}

const dirs: string[] = [];
const vaults: Vault[] = [];

export function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'cupula-domain-'));
  dirs.push(dir);
  return dir;
}

export function newVault(dataDir: string, clock: TestClock): Vault {
  const vault = createCupula({ dataDir, now: clock.now, testKdf: TEST_KDF });
  vaults.push(vault);
  return vault;
}

export function cleanup(): void {
  for (const vault of vaults.splice(0)) {
    const inicio = performance.now();
    vault.close();
    const ms = performance.now() - inicio;
    if (ms > 200) console.warn(`[medicao-limpeza] vault.close ${ms.toFixed(0)}ms`);
  }
  for (const dir of dirs.splice(0)) {
    const inicio = performance.now();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    const ms = performance.now() - inicio;
    if (ms > 200) console.warn(`[medicao-limpeza] rmSync ${ms.toFixed(0)}ms`);
  }
}

export interface OpenVault {
  dataDir: string;
  clock: TestClock;
  vault: Vault;
  grant: SessionGrant;
  ctx: Ctx;
}

export async function openVault(): Promise<OpenVault> {
  const dataDir = tempDir();
  const clock = createClock();
  const vault = newVault(dataDir, clock);
  const grant = await vault.setup(PASSWORD);
  return { dataDir, clock, vault, grant, ctx: vault.ctx(grant, 'req-teste') };
}

export async function rawHandle(dataDir: string, password = PASSWORD): Promise<DatabaseHandle> {
  const keystore = parseKeystore(
    JSON.parse(readFileSync(path.join(dataDir, 'keystore.json'), 'utf8')),
    { allowWeakKdfForTests: true },
  );
  const masterKey = await unlockKeystore(keystore, password, { allowWeakKdfForTests: true });
  try {
    return openDatabase({
      path: path.join(dataDir, 'cupula.db'),
      key: deriveSubkey(masterKey, 'db'),
    });
  } finally {
    zeroize(masterKey);
  }
}
