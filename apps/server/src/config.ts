import path from 'node:path';

export const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..', '..');

export const DEFAULT_PORT = 4317;
export const LOOPBACK_HOST = '127.0.0.1';
/**
 * Nome pelo qual o navegador chega à Cúpula. Os navegadores resolvem `*.localhost` para o
 * loopback sem DNS, e um nome próprio isola o cookie de sessão dos outros serviços em
 * `127.0.0.1` e `localhost` (cookies não se separam por porta). Ver ADR 0003.
 */
export const CANONICAL_HOSTNAME = 'cupula.localhost';
export const LEGACY_HOSTNAMES: readonly string[] = ['127.0.0.1', 'localhost'];

/** `cupula.localhost:<porta>`, sem a porta quando é a padrão do http (o navegador a omite). */
export function canonicalHost(port: number): string {
  return port === 80 ? CANONICAL_HOSTNAME : `${CANONICAL_HOSTNAME}:${port}`;
}

export function canonicalOrigin(port: number): string {
  return `http://${canonicalHost(port)}`;
}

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

export function resolveDataDir(env: Env): string {
  const raw = env.CUPULA_DATA_DIR?.trim() ?? '';
  return path.resolve(REPO_ROOT, raw === '' ? 'data' : raw);
}

export function defaultWebDist(): string {
  return path.join(REPO_ROOT, 'apps', 'web', 'dist');
}
