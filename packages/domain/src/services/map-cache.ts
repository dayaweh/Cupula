import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { LIMITS } from '@cupula/contracts';
import { ValidationError } from '../errors.ts';
import type { MapAsset } from '../external/types.ts';

const DAY_MS = 24 * 60 * 60 * 1_000;
const MAX_KEY_LENGTH = 300;
const CONTENT_TYPE = /^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+$/u;

export interface MapCache {
  read(key: string): Promise<MapAsset | null>;
  write(key: string, asset: MapAsset): Promise<void>;
  totalBytes(): Promise<number>;
}

export interface MapCacheOptions {
  readonly dir: string;
  readonly maxBytes?: number | undefined;
  readonly ttlDays?: number | undefined;
  readonly now?: (() => number) | undefined;
}

interface Meta {
  readonly key: string;
  readonly contentType: string;
  readonly size: number;
  readonly storedAt: number;
  readonly lastAccess: number;
}

function isTestRun(): boolean {
  return process.env.VITEST === 'true' || process.env.NODE_ENV === 'test';
}

function assertDir(dir: string): string {
  if (!path.isAbsolute(dir)) {
    throw new ValidationError('Pasta do cache de mapas inválida.');
  }
  const resolved = path.resolve(dir);
  if (isTestRun()) {
    const forbidden = path.resolve(process.cwd(), 'data');
    if (resolved === forbidden || resolved.startsWith(`${forbidden}${path.sep}`)) {
      throw new ValidationError('Pasta do cache de mapas inválida.');
    }
  }
  return resolved;
}

function assertKey(key: string): void {
  if (key.length === 0 || key.length > MAX_KEY_LENGTH) {
    throw new ValidationError('Chave de cache inválida.');
  }
}

function assertMaxBytes(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > LIMITS.travelMapCacheBytes) {
    throw new ValidationError('Teto do cache de mapas inválido.');
  }
  return value;
}

function hashOf(key: string): string {
  return createHash('sha256').update(key, 'utf8').digest('hex');
}

function isMeta(value: unknown): value is Meta {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record['key'] === 'string' &&
    typeof record['contentType'] === 'string' &&
    typeof record['size'] === 'number' &&
    typeof record['storedAt'] === 'number' &&
    typeof record['lastAccess'] === 'number'
  );
}

export async function createMapCache(options: MapCacheOptions): Promise<MapCache> {
  const dir = assertDir(options.dir);
  const maxBytes = assertMaxBytes(options.maxBytes ?? LIMITS.travelMapCacheBytes);
  const ttlMs = (options.ttlDays ?? LIMITS.travelMapCacheTtlDays) * DAY_MS;
  const now = options.now ?? Date.now;
  await mkdir(dir, { recursive: true });

  function pathsFor(hash: string): { data: string; meta: string } {
    return { data: path.join(dir, `${hash}.data`), meta: path.join(dir, `${hash}.meta`) };
  }

  async function readMeta(hash: string): Promise<Meta | null> {
    try {
      const raw = await readFile(pathsFor(hash).meta, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      return isMeta(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  async function removeEntry(hash: string): Promise<void> {
    await unlink(pathsFor(hash).data).catch(() => undefined);
    await unlink(pathsFor(hash).meta).catch(() => undefined);
  }

  async function listEntries(): Promise<Array<{ hash: string; meta: Meta }>> {
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return [];
    }
    const entries: Array<{ hash: string; meta: Meta }> = [];
    for (const name of names) {
      if (!name.endsWith('.meta')) {
        continue;
      }
      const hash = name.slice(0, -'.meta'.length);
      const meta = await readMeta(hash);
      if (meta === null) {
        await removeEntry(hash);
        continue;
      }
      entries.push({ hash, meta });
    }
    return entries;
  }

  async function prune(): Promise<void> {
    const entries = await listEntries();
    const current = now();
    let total = 0;
    const live: Array<{ hash: string; meta: Meta }> = [];
    for (const entry of entries) {
      if (current - entry.meta.storedAt > ttlMs) {
        await removeEntry(entry.hash);
        continue;
      }
      live.push(entry);
      total += entry.meta.size;
    }
    if (total <= maxBytes) {
      return;
    }
    live.sort((left, right) => left.meta.lastAccess - right.meta.lastAccess);
    for (const entry of live) {
      if (total <= maxBytes) {
        break;
      }
      await removeEntry(entry.hash);
      total -= entry.meta.size;
    }
  }

  return {
    async read(key) {
      assertKey(key);
      const hash = hashOf(key);
      const meta = await readMeta(hash);
      if (meta === null) {
        return null;
      }
      const current = now();
      if (current - meta.storedAt > ttlMs) {
        await removeEntry(hash);
        return null;
      }
      let bytes: Buffer;
      try {
        bytes = await readFile(pathsFor(hash).data);
      } catch {
        await removeEntry(hash);
        return null;
      }
      const touched: Meta = { ...meta, lastAccess: current };
      await writeFile(pathsFor(hash).meta, JSON.stringify(touched), 'utf8').catch(() => undefined);
      return { bytes, contentType: meta.contentType };
    },

    async write(key, asset) {
      assertKey(key);
      if (!CONTENT_TYPE.test(asset.contentType)) {
        throw new ValidationError('Tipo do objeto de mapa inválido.');
      }
      const bytes = Buffer.from(asset.bytes);
      if (bytes.byteLength > maxBytes) {
        return;
      }
      const hash = hashOf(key);
      const current = now();
      const meta: Meta = {
        key,
        contentType: asset.contentType,
        size: bytes.byteLength,
        storedAt: current,
        lastAccess: current,
      };
      await writeFile(pathsFor(hash).data, bytes);
      await writeFile(pathsFor(hash).meta, JSON.stringify(meta), 'utf8');
      await prune();
    },

    async totalBytes() {
      const entries = await listEntries();
      return entries.reduce((sum, entry) => sum + entry.meta.size, 0);
    },
  };
}
