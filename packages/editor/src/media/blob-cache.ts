import { useEffect, useState } from 'react';

/**
 * Cache de URLs `blob:` para imagens de anexo (contrato da fase 1, seção 2.10).
 *
 * A rota `GET /api/v1/files/:id` responde `Cache-Control: private, no-store`, então o navegador
 * não guarda a imagem: sem cache, cada rolagem baixaria e decodificaria a mesma foto de novo.
 * Este cache é um LRU de 50 entradas ou 100 MB, como o contrato pede, e a URL criada com
 * `URL.createObjectURL` é **sempre** revogada com `URL.revokeObjectURL` — ao ser descartada do
 * LRU, ao ser substituída e no descarte do cache (desmontar o componente), para não segurar o
 * `Blob` na memória.
 *
 * O cache é independente de React na classe `BlobUrlCache`; `useBlobUrlCache` amarra o tempo de
 * vida ao componente.
 */

export interface BlobUrlCacheOptions {
  /** Teto de entradas (50 no contrato). */
  readonly maxEntries?: number | undefined;
  /** Teto de bytes somados dos blobs guardados (100 MB no contrato). */
  readonly maxBytes?: number | undefined;
  /** Injeção para teste; em produção é `URL.createObjectURL`. */
  readonly createObjectURL?: ((blob: Blob) => string) | undefined;
  /** Injeção para teste; em produção é `URL.revokeObjectURL`. */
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

  /** Entradas guardadas agora. */
  get size(): number {
    return this.#entries.size;
  }

  /** Bytes somados das entradas guardadas agora. */
  get bytes(): number {
    return this.#bytes;
  }

  /** Cache já descartado? Depois disso, nada fica guardado. */
  get disposed(): boolean {
    return this.#disposed;
  }

  /** URL guardada para o anexo, movendo a entrada para o topo do LRU. */
  get(fileId: string): string | null {
    const entry = this.#entries.get(fileId);
    if (entry === undefined) return null;
    this.#entries.delete(fileId);
    this.#entries.set(fileId, entry);
    return entry.url;
  }

  /**
   * Guarda um blob já carregado e devolve a URL `blob:`. Se o cache já foi descartado, a URL é
   * revogada na hora: melhor devolver uma URL morta do que vazar memória depois do desmonte.
   */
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

  /**
   * URL do anexo, carregando o blob quando ainda não está no cache. Chamadas simultâneas para o
   * mesmo `fileId` compartilham uma carga só.
   */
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

  /** Tira o anexo do cache, revogando a URL. */
  delete(fileId: string): boolean {
    const entry = this.#entries.get(fileId);
    if (entry === undefined) return false;
    this.#entries.delete(fileId);
    this.#bytes = Math.max(0, this.#bytes - entry.size);
    this.#revokeObjectURL(entry.url);
    return true;
  }

  /**
   * Descarta tudo e marca o cache como encerrado. É o caminho do desmonte do componente: as
   * cargas que ainda estiverem em andamento não deixam URL viva para trás.
   */
  dispose(): void {
    this.#disposed = true;
    this.#pending.clear();
    for (const fileId of [...this.#entries.keys()]) this.delete(fileId);
    this.#bytes = 0;
  }

  /** Mantém o LRU dentro dos dois tetos, revogando o mais antigo primeiro. */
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

/**
 * Cache com o tempo de vida do componente: criado uma vez e descartado (com revogação de todas
 * as URLs) ao desmontar.
 */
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
