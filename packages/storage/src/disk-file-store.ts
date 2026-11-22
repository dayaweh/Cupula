import { randomBytes } from 'node:crypto';
import { link, mkdir, open, readdir, readFile, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { FileAlreadyExistsError, FileNotFoundError, InvalidStorageKeyError } from './errors.ts';
import type { FileStore } from './file-store.ts';

const KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHARD_PATTERN = /^[0-9a-f]{2}$/;

function errorCode(error: unknown): string | undefined {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  return undefined;
}

export class DiskFileStore implements FileStore {
  readonly #root: string;

  constructor(rootDir: string) {
    this.#root = path.resolve(rootDir);
  }

  #pathFor(key: string): string {
    if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
      throw new InvalidStorageKeyError();
    }
    const resolved = path.resolve(this.#root, key.slice(0, 2), key);
    if (!resolved.startsWith(this.#root + path.sep)) {
      throw new InvalidStorageKeyError();
    }
    return resolved;
  }

  async put(key: string, data: Buffer): Promise<void> {
    const target = this.#pathFor(key);
    if (await this.exists(key)) {
      throw new FileAlreadyExistsError();
    }
    await mkdir(path.dirname(target), { recursive: true });

    const temp = `${target}.${randomBytes(8).toString('hex')}.tmp`;
    try {
      const handle = await open(temp, 'wx');
      try {
        await handle.writeFile(data);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await this.#publish(temp, target);
    } finally {
      await unlink(temp).catch(() => undefined);
    }
  }

  async #publish(temp: string, target: string): Promise<void> {
    try {
      // `link` falha com EEXIST de forma atômica; `rename` sobrescreveria em silêncio.
      await link(temp, target);
      return;
    } catch (error) {
      const code = errorCode(error);
      if (code === 'EEXIST') {
        throw new FileAlreadyExistsError();
      }
      // Sistemas de arquivos sem ligação física (FAT, exFAT, algumas pastas de rede).
      if (code !== 'EPERM' && code !== 'ENOTSUP' && code !== 'ENOSYS' && code !== 'EISDIR') {
        throw error;
      }
    }
    if (await this.#isFile(target)) {
      throw new FileAlreadyExistsError();
    }
    await rename(temp, target);
  }

  async get(key: string): Promise<Buffer> {
    const target = this.#pathFor(key);
    try {
      return await readFile(target);
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        throw new FileNotFoundError();
      }
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    const target = this.#pathFor(key);
    try {
      await unlink(target);
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') {
        throw error;
      }
    }
  }

  async exists(key: string): Promise<boolean> {
    return this.#isFile(this.#pathFor(key));
  }

  async stat(key: string): Promise<{ size: number }> {
    const target = this.#pathFor(key);
    try {
      const info = await stat(target);
      if (!info.isFile()) {
        throw new FileNotFoundError();
      }
      return { size: info.size };
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        throw new FileNotFoundError();
      }
      throw error;
    }
  }

  async *list(): AsyncGenerator<string, void, undefined> {
    for (const shard of await this.#readDir(this.#root)) {
      if (!SHARD_PATTERN.test(shard)) {
        continue;
      }
      for (const name of await this.#readDir(path.join(this.#root, shard))) {
        if (KEY_PATTERN.test(name) && name.startsWith(shard)) {
          yield name;
        }
      }
    }
  }

  async #isFile(target: string): Promise<boolean> {
    try {
      return (await stat(target)).isFile();
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        return false;
      }
      throw error;
    }
  }

  async #readDir(dir: string): Promise<string[]> {
    try {
      return await readdir(dir);
    } catch (error) {
      const code = errorCode(error);
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        return [];
      }
      throw error;
    }
  }
}
