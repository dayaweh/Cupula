import path from 'node:path';

/** Raiz do repositório, a partir de `apps/server/src`. */
export const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..', '..');

export const DEFAULT_PORT = 4317;
/** O servidor só escuta aqui. Não existe opção para trocar: ver `SECURITY.md`. */
export const LOOPBACK_HOST = '127.0.0.1';

type Env = Readonly<Record<string, string | undefined>>;

export function resolvePort(env: Env): number {
  const raw = env.CUPULA_PORT?.trim() ?? '';
  if (raw === '') {
    return DEFAULT_PORT;
  }
  const port = Number(raw);
  if (!/^\d{1,5}$/.test(raw) || port < 1 || port > 65_535) {
    throw new Error('CUPULA_PORT precisa ser um número de porta entre 1 e 65535.');
  }
  return port;
}

/** Caminho relativo vale a partir da raiz do repositório, não da pasta de onde o comando rodou. */
export function resolveDataDir(env: Env): string {
  const raw = env.CUPULA_DATA_DIR?.trim() ?? '';
  return path.resolve(REPO_ROOT, raw === '' ? 'data' : raw);
}

export function defaultWebDist(): string {
  return path.join(REPO_ROOT, 'apps', 'web', 'dist');
}
