import { ValidationError } from '../errors.ts';

export interface GoogleEndpoints {
  readonly auth: string;
  readonly token: string;
  readonly revoke: string;
  readonly api: string;
}

export const GOOGLE_ENDPOINTS: GoogleEndpoints = Object.freeze({
  auth: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token', // scan-secrets: allow (URL pública do endpoint)
  revoke: 'https://oauth2.googleapis.com/revoke',
  api: 'https://www.googleapis.com/calendar/v3',
});

export const GOOGLE_TEST_ENDPOINTS_ENV = 'CUPULA_GOOGLE_TEST_ENDPOINTS';
export const GOOGLE_E2E_ENV = 'CUPULA_E2E';
const TEST_ENDPOINT_PATHS = Object.freeze({
  auth: '/o/oauth2/v2/auth',
  token: '/token',
  revoke: '/revoke',
  api: '/calendar/v3',
});

export interface GoogleEndpointsEnv {
  readonly CUPULA_E2E?: string | undefined;
  readonly CUPULA_GOOGLE_TEST_ENDPOINTS?: string | undefined;
}

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '::1']);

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
