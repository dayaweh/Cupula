import { useEffect, useState } from 'react';

export interface BlobUrlCacheOptions {
  readonly maxEntries?: number | undefined;
  readonly maxBytes?: number | undefined;
  readonly createObjectURL?: ((blob: Blob) => string) | undefined;
  readonly revokeObjectURL?: ((url: string) => void) | undefined;
}

interface BlobUrlEntry {
  readonly url: string;
  readonly size: number;
}

export const BLOB_CACHE_MAX_ENTRIES = 50;
export const BLOB_CACHE_MAX_BYTES = 100 * 1024 * 1024;

export class BlobUrlCache {
  readonly #entries = new Map<string, BlobUrlEntry>();
  readonly #pending = new Map<string, Promise<string>>();
  readonly #maxEntries: number;
  readonly #maxBytes: number;
  readonly #createObjectURL: (blob: Blob) => string;
  readonly #revokeObjectURL: (url: string) => void;
  #bytes = 0;
  #disposed = false;

  constructor(options: BlobUrlCacheOptions = {}) {
    this.#maxEntries = Math.max(1, Math.trunc(options.maxEntries ?? BLOB_CACHE_MAX_ENTRIES));
    this.#maxBytes = Math.max(1, Math.trunc(options.maxBytes ?? BLOB_CACHE_MAX_BYTES));
    this.#createObjectURL = options.createObjectURL ?? ((blob) => URL.createObjectURL(blob));
    this.#revokeObjectURL =
      options.revokeObjectURL ??
      ((url) => {
        URL.revokeObjectURL(url);
      });
  }

  get size(): number {
    return this.#entries.size;
  }

  get bytes(): number {
    return this.#bytes;
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  get(fileId: string): string | null {
    const entry = this.#entries.get(fileId);
    if (entry === undefined) return null;
    this.#entries.delete(fileId);
    this.#entries.set(fileId, entry);
    return entry.url;
  }

  set(fileId: string, blob: Blob): string {
    this.delete(fileId);

    const url = this.#createObjectURL(blob);
    if (this.#disposed) {
      this.#revokeObjectURL(url);
      return url;
    }

    this.#entries.set(fileId, { url, size: blob.size });
    this.#bytes += blob.size;
    this.#evict();
    return url;
  }

  async load(fileId: string, loader: () => Promise<Blob>): Promise<string> {
    const cached = this.get(fileId);
    if (cached !== null) return cached;

    const pending = this.#pending.get(fileId);
    if (pending !== undefined) return pending;

    const promise = (async (): Promise<string> => {
      try {
        const blob = await loader();
        return this.set(fileId, blob);
      } finally {
        this.#pending.delete(fileId);
      }
    })();

    this.#pending.set(fileId, promise);
    return promise;
  }

  delete(fileId: string): boolean {
    const entry = this.#entries.get(fileId);
    if (entry === undefined) return false;
    this.#entries.delete(fileId);
    this.#bytes = Math.max(0, this.#bytes - entry.size);
    this.#revokeObjectURL(entry.url);
    return true;
  }

  dispose(): void {
    this.#disposed = true;
    this.#pending.clear();
    for (const fileId of [...this.#entries.keys()]) this.delete(fileId);
    this.#bytes = 0;
  }

  #evict(): void {
    while (this.#entries.size > this.#maxEntries) {
      if (!this.#removeOldest()) return;
    }
    while (this.#bytes > this.#maxBytes && this.#entries.size > 1) {
      if (!this.#removeOldest()) return;
    }
  }

  #removeOldest(): boolean {
    const oldest = this.#entries.keys().next();
    if (oldest.done === true) return false;
    this.delete(oldest.value);
    return true;
  }
}

export function useBlobUrlCache(options: BlobUrlCacheOptions = {}): BlobUrlCache {
  const [cache] = useState(() => new BlobUrlCache(options));

  useEffect(
    () => () => {
      cache.dispose();
    },
    [cache],
  );

  return cache;
}
