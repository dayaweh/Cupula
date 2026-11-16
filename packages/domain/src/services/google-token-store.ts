import type { Core } from '../core.ts';

/**
 * Cache do access token do Google, só em memória (contrato da fase 3, 2.3, 4.3 e REV-3-02).
 *
 * O token nunca vai para o disco: vive num `Map` do processo, preenchido no callback ou sob
 * demanda, e morre no `dispose()` (cofre fechado ou sessão bloqueada) — reiniciar custa um
 * `refresh`, que é uma requisição local barata.
 *
 * **Um cache só por conjunto de serviços.** O motor (puxada/envio/espelho) e o serviço de
 * contas lêem e renovam o mesmo `Map`: antes havia dois, e a desconexão limpava apenas o do
 * serviço de contas — a primeira rodada depois de reconectar saía com o token que o `revoke`
 * tinha acabado de invalidar. A chave é o `Core` porque um processo pode abrir mais de um
 * cofre (testes, backup), e cada um tem o seu.
 */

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

/** O cache do motor e do serviço de contas para o mesmo cofre (REV-3-02). */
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
