import { ValidationError } from '../errors.ts';

/**
 * Endpoints do Google (contrato da fase 3, seções 4.1, 6.5 e 6.9).
 *
 * Os hosts são **constantes**: nenhuma URL de requisição vem de parâmetro, de resposta ou de
 * banco. A única alternativa é o servidor falso dos testes, aceito só quando `CUPULA_E2E=1`
 * e quando o endereço é loopback — em produção o cliente usa `GOOGLE_ENDPOINTS` e mais nada.
 */

export interface GoogleEndpoints {
  /** `https://accounts.google.com/o/oauth2/v2/auth` — navegação do dono, não uma chamada. */
  readonly auth: string;
  /** `https://oauth2.googleapis.com/token` — troca de código e renovação. */
  readonly token: string;
  /** `https://oauth2.googleapis.com/revoke` — revogação na desconexão. */
  readonly revoke: string;
  /** `https://www.googleapis.com/calendar/v3` — Calendar API. */
  readonly api: string;
}

/** Endpoints de produção: os únicos hosts que o app alcança (6.5). */
export const GOOGLE_ENDPOINTS: GoogleEndpoints = Object.freeze({
  auth: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token', // scan-secrets: allow (URL pública do endpoint)
  revoke: 'https://oauth2.googleapis.com/revoke',
  api: 'https://www.googleapis.com/calendar/v3',
});

/** Nome da variável que aponta o app para o servidor falso (6.9). */
export const GOOGLE_TEST_ENDPOINTS_ENV = 'CUPULA_GOOGLE_TEST_ENDPOINTS';
/** Variável que autoriza a alternativa de endpoints. Sem `'1'`, o desvio é recusado. */
export const GOOGLE_E2E_ENV = 'CUPULA_E2E';
/** Prefixo do endereço do falso; o restante do caminho é o mesmo do Google. */
const TEST_ENDPOINT_PATHS = Object.freeze({
  auth: '/o/oauth2/v2/auth',
  token: '/token',
  revoke: '/revoke',
  api: '/calendar/v3',
});

/** Parte do ambiente que interessa aqui; o processo passa `process.env`. */
export interface GoogleEndpointsEnv {
  readonly CUPULA_E2E?: string | undefined;
  readonly CUPULA_GOOGLE_TEST_ENDPOINTS?: string | undefined;
}

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '::1']);

/** Verdadeiro só para loopback (mesma lista da guarda de rede dos testes). */
export function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase();
  const withoutBrackets = lower.startsWith('[') && lower.endsWith(']') ? lower.slice(1, -1) : lower;
  return LOOPBACK_HOSTS.has(withoutBrackets);
}

function endpointsFromBase(baseUrl: string): GoogleEndpoints {
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new ValidationError('Endereço de teste do Google inválido.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ValidationError('Endereço de teste do Google inválido.');
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new ValidationError('Endereço de teste do Google inválido.');
  }
  const base = parsed.origin + parsed.pathname.replace(/\/+$/u, '');
  return Object.freeze({
    auth: `${base}${TEST_ENDPOINT_PATHS.auth}`,
    token: `${base}${TEST_ENDPOINT_PATHS.token}`,
    revoke: `${base}${TEST_ENDPOINT_PATHS.revoke}`,
    api: `${base}${TEST_ENDPOINT_PATHS.api}`,
  });
}

/**
 * Resolve os endpoints do processo.
 *
 * Sem `CUPULA_GOOGLE_TEST_ENDPOINTS`, devolve a constante de produção. Com ela, **recusa** se
 * `CUPULA_E2E` não for exatamente `'1'` ou se o host não for loopback — nunca há um caminho em
 * que o app de produção fale com outro host (S20).
 */
export function googleEndpointsFromEnv(env: GoogleEndpointsEnv = process.env): GoogleEndpoints {
  const testBase = env.CUPULA_GOOGLE_TEST_ENDPOINTS;
  if (testBase === undefined || testBase.trim().length === 0) {
    return GOOGLE_ENDPOINTS;
  }
  if (env.CUPULA_E2E !== '1') {
    throw new ValidationError('Endereço de teste do Google só é aceito em e2e.');
  }
  let parsed: URL;
  try {
    parsed = new URL(testBase.trim());
  } catch {
    throw new ValidationError('Endereço de teste do Google inválido.');
  }
  if (!isLoopbackHost(parsed.hostname)) {
    throw new ValidationError('Endereço de teste do Google precisa ser loopback.');
  }
  return endpointsFromBase(testBase.trim());
}
