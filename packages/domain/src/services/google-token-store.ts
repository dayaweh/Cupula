import type { Core } from '../core.ts';

export interface CachedAccessToken {
  readonly token: string;
  readonly expiresAt: number;
}

export interface GoogleAccessTokenStore {
  get(accountId: string): CachedAccessToken | undefined;
  set(accountId: string, value: CachedAccessToken): void;
  delete(accountId: string): void;
  clear(): void;
}

const stores = new WeakMap<Core, GoogleAccessTokenStore>();

export function accessTokenStore(core: Core): GoogleAccessTokenStore {
  const existing = stores.get(core);
  if (existing !== undefined) {
    return existing;
  }
  const tokens = new Map<string, CachedAccessToken>();
  const store: GoogleAccessTokenStore = {
    get(accountId) {
      return tokens.get(accountId);
    },
    set(accountId, value) {
      tokens.set(accountId, value);
    },
    delete(accountId) {
      tokens.delete(accountId);
    },
    clear() {
      tokens.clear();
    },
  };
  stores.set(core, store);
  return store;
}
