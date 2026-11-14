import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { BlobUrlCache, useBlobUrlCache } from './blob-cache.ts';

/*
 * Cache de URLs `blob:` dos anexos (contrato da fase 1, seção 2.10): LRU de 50 entradas ou
 * 100 MB e revogação com `URL.revokeObjectURL` ao descartar a entrada, ao substituí-la e ao
 * desmontar o componente — sem vazar o `Blob` na memória.
 */

interface FakeUrls {
  readonly created: string[];
  readonly revoked: string[];
  readonly createObjectURL: (blob: Blob) => string;
  readonly revokeObjectURL: (url: string) => void;
}

function fakeUrls(): FakeUrls {
  const created: string[] = [];
  const revoked: string[] = [];
  let next = 0;

  return {
    created,
    revoked,
    createObjectURL: () => {
      const url = `blob:test/${String(next)}`;
      next += 1;
      created.push(url);
      return url;
    },
    revokeObjectURL: (url: string) => {
      revoked.push(url);
    },
  };
}

function blobOfSize(size: number): Blob {
  return new Blob(['x'.repeat(size)]);
}

function deferredBlob(): {
  readonly promise: Promise<Blob>;
  readonly resolve: (blob: Blob) => void;
} {
  let resolve: (blob: Blob) => void = () => undefined;
  const promise = new Promise<Blob>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('BlobUrlCache', () => {
  it('guarda, devolve a mesma URL e revoga ao apagar', () => {
    const urls = fakeUrls();
    const cache = new BlobUrlCache({
      createObjectURL: urls.createObjectURL,
      revokeObjectURL: urls.revokeObjectURL,
    });

    const url = cache.set('a', blobOfSize(10));
    expect(cache.get('a')).toBe(url);
    expect(cache.size).toBe(1);
    expect(cache.bytes).toBe(10);

    expect(cache.delete('a')).toBe(true);
    expect(urls.revoked).toEqual([url]);
    expect(cache.size).toBe(0);
    expect(cache.bytes).toBe(0);
  });

  it('descarta a entrada mais antiga quando passa do teto de entradas', () => {
    const urls = fakeUrls();
    const cache = new BlobUrlCache({
      maxEntries: 2,
      createObjectURL: urls.createObjectURL,
      revokeObjectURL: urls.revokeObjectURL,
    });

    const a = cache.set('a', blobOfSize(1));
    cache.set('b', blobOfSize(1));
    cache.set('c', blobOfSize(1));

    expect(cache.size).toBe(2);
    expect(cache.get('a')).toBeNull();
    expect(urls.revoked).toEqual([a]);
  });

  it('ler uma entrada a renova no LRU', () => {
    const urls = fakeUrls();
    const cache = new BlobUrlCache({
      maxEntries: 2,
      createObjectURL: urls.createObjectURL,
      revokeObjectURL: urls.revokeObjectURL,
    });

    cache.set('a', blobOfSize(1));
    cache.set('b', blobOfSize(1));
    expect(cache.get('a')).not.toBeNull();

    cache.set('c', blobOfSize(1));

    expect(cache.get('b')).toBeNull();
    expect(cache.get('a')).not.toBeNull();
  });

  it('respeita o teto de bytes', () => {
    const urls = fakeUrls();
    const cache = new BlobUrlCache({
      maxBytes: 15,
      createObjectURL: urls.createObjectURL,
      revokeObjectURL: urls.revokeObjectURL,
    });

    cache.set('a', blobOfSize(10));
    cache.set('b', blobOfSize(10));

    expect(cache.size).toBe(1);
    expect(cache.bytes).toBe(10);
    expect(urls.revoked).toHaveLength(1);
  });

  it('carrega uma vez só para chamadas simultâneas do mesmo anexo', async () => {
    const urls = fakeUrls();
    const cache = new BlobUrlCache({
      createObjectURL: urls.createObjectURL,
      revokeObjectURL: urls.revokeObjectURL,
    });
    const deferred = deferredBlob();
    let calls = 0;
    const loader = (): Promise<Blob> => {
      calls += 1;
      return deferred.promise;
    };

    const first = cache.load('a', loader);
    const second = cache.load('a', loader);
    deferred.resolve(blobOfSize(4));

    expect(await first).toBe(await second);
    expect(calls).toBe(1);
    expect(cache.get('a')).not.toBeNull();
  });

  it('descarta tudo e revoga as URLs, sem aceitar entrada nova depois', () => {
    const urls = fakeUrls();
    const cache = new BlobUrlCache({
      createObjectURL: urls.createObjectURL,
      revokeObjectURL: urls.revokeObjectURL,
    });

    const a = cache.set('a', blobOfSize(1));
    const b = cache.set('b', blobOfSize(1));
    cache.dispose();

    expect(cache.disposed).toBe(true);
    expect(cache.size).toBe(0);
    expect(urls.revoked).toEqual(expect.arrayContaining([a, b]));

    cache.set('c', blobOfSize(1));
    expect(cache.size).toBe(0);
    expect(urls.revoked).toHaveLength(3);
  });

  it('carga que termina depois do descarte não deixa URL viva', async () => {
    const urls = fakeUrls();
    const cache = new BlobUrlCache({
      createObjectURL: urls.createObjectURL,
      revokeObjectURL: urls.revokeObjectURL,
    });
    const deferred = deferredBlob();

    const pending = cache.load('a', () => deferred.promise);
    cache.dispose();
    deferred.resolve(blobOfSize(3));

    const url = await pending;
    expect(urls.revoked).toEqual([url]);
    expect(cache.size).toBe(0);
    expect(cache.bytes).toBe(0);
  });
});

describe('useBlobUrlCache', () => {
  it('revoga todas as URLs ao desmontar', () => {
    const urls = fakeUrls();
    const { result, unmount } = renderHook(() =>
      useBlobUrlCache({
        createObjectURL: urls.createObjectURL,
        revokeObjectURL: urls.revokeObjectURL,
      }),
    );

    const url = result.current.set('a', blobOfSize(2));
    expect(result.current.get('a')).toBe(url);

    unmount();

    expect(urls.revoked).toEqual([url]);
    expect(result.current.disposed).toBe(true);
  });
});
