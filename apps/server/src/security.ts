import { randomUUID } from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { routePath } from 'hono/route';
import { FINANCE_IMPORT_MAX_BYTES, MAX_FILE_BYTES } from '@cupula/contracts';
import { PayloadTooLargeError } from '@cupula/domain';
import type { Logger } from '@cupula/domain';
import { canonicalHost, canonicalOrigin, LEGACY_HOSTNAMES, LOOPBACK_HOST } from './config.ts';
import { API_PREFIX, GOOGLE_CALLBACK_PATH, isApiPath } from './env.ts';
import type { AppEnv } from './env.ts';
import { refused, unsupportedMediaType } from './errors.ts';

type Middleware = MiddlewareHandler<AppEnv>;

export const MAX_JSON_BYTES = 1024 * 1024;
/** Teto do corpo do upload: o arquivo mais a moldura do multipart (limites, cabeçalhos, nome). */
export const MAX_UPLOAD_BODY_BYTES = MAX_FILE_BYTES + 1024 * 1024;
/**
 * Teto do corpo da prévia de extrato (fase 5, 2.9 e 6.3): o arquivo de até 5 MB mais a moldura.
 * Não reusa o teto de 50 MiB do upload de arquivos.
 */
export const MAX_FINANCE_IMPORT_BODY_BYTES = FINANCE_IMPORT_MAX_BYTES + 1024 * 1024;

/**
 * Hash de CSP do `<style>` que o FullCalendar 6.1.22 injeta (contrato da fase 2, 6.5,
 * spike P1 relatado em `docs/seguranca/fase-2-spike-csp.md`).
 *
 * O pacote não publica CSS: na montagem ele cria **um** `<style data-fullcalendar>` sem
 * texto e insere as 249 regras por `sheet.insertRule`. A CSP confere o texto do elemento
 * — vazio —, então o hash que autoriza o calendário é o SHA-256 da string vazia. O hash
 * do texto das regras **não** autoriza o elemento (conferido no Chrome; ver o relatório).
 *
 * Consequências, registradas para quem subir a versão: o CSS continua vindo de JS, então
 * este hash não cobre o conteúdo das regras; o que mantém a política fechada é
 * `script-src 'self'` e a ausência de HTML injetado. `node scripts/calendar-csp-hashes.mjs
 * --check` (e o teste S14) falha quando o FullCalendar deixa o elemento vazio de ser vazio.
 */
export const CALENDAR_STYLE_HASH = 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=';

/** Todos os hashes de `<style>` aceitos hoje: só o do elemento vazio do FullCalendar. */
export const CALENDAR_STYLE_HASHES = [CALENDAR_STYLE_HASH] as const;

/** CSP do contrato (`docs/arquitetura.md`, "Segurança HTTP") com o hash do calendário. */
export const CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self'; " +
  `style-src 'self' ${CALENDAR_STYLE_HASHES.map((hash) => `'${hash}'`).join(' ')}; ` +
  "style-src-attr 'unsafe-inline'; " +
  "img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; " +
  "base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

const PERMISSIONS_POLICY = [
  'accelerometer',
  'autoplay',
  'bluetooth',
  'browsing-topics',
  'camera',
  'display-capture',
  'encrypted-media',
  'geolocation',
  'gyroscope',
  'hid',
  'idle-detection',
  'magnetometer',
  'microphone',
  'midi',
  'payment',
  'screen-wake-lock',
  'serial',
  'usb',
  'xr-spatial-tracking',
]
  .map((feature) => `${feature}=()`)
  .join(', ');

const KNOWN_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
const SAFE_METHODS = new Set(['GET', 'HEAD']);
const JSON_CONTENT_TYPE = /^application\/json\s*(;.*)?$/i;
const MULTIPART_CONTENT_TYPE = /^multipart\/form-data\s*;/i;

export function isUploadRequest(method: string, pathname: string): boolean {
  return method === 'POST' && pathname === `${API_PREFIX}/files`;
}

/**
 * Única rota de finanças que aceita multipart: a prévia do extrato. As demais continuam só
 * em JSON (exceção estreita, SEG-5-01).
 */
export function isFinanceImportPreviewRequest(method: string, pathname: string): boolean {
  return method === 'POST' && pathname === `${API_PREFIX}/finance/imports/preview`;
}

/** Rotas que recebem multipart, cada uma com o seu teto. */
function isMultipartRequest(method: string, pathname: string): boolean {
  return isUploadRequest(method, pathname) || isFinanceImportPreviewRequest(method, pathname);
}

/**
 * Id próprio de cada requisição (o do cliente não é aproveitado) e uma linha de log com
 * método, padrão da rota, status e duração. A URL crua, o corpo e os cabeçalhos não entram:
 * a query pode ter o texto da busca, e os cabeçalhos têm o cookie.
 */
export function requestLog(logger: Logger): Middleware {
  return async (c, next) => {
    const requestId = randomUUID();
    const startedAt = performance.now();
    c.set('requestId', requestId);
    c.set('session', undefined);
    await next();
    c.res.headers.set('X-Request-Id', requestId);
    logger.info('http', {
      method: KNOWN_METHODS.has(c.req.method) ? c.req.method : 'OTHER',
      route: routePath(c),
      status: c.res.status,
      durationMs: Math.round(performance.now() - startedAt),
      requestId,
    });
  };
}

/**
 * Cabeçalhos de segurança em toda resposta. Fica antes das conferências de Host e Origin
 * na cadeia porque age na volta: assim as recusas e os erros também saem com eles.
 */
export function securityHeaders(): Middleware {
  return async (c, next) => {
    await next();
    const { headers } = c.res;
    // O download de arquivo do usuário define uma CSP mais dura (`sandbox`); essa fica.
    if (!headers.has('Content-Security-Policy')) {
      headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    }
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'no-referrer');
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set('Cross-Origin-Resource-Policy', 'same-origin');
    headers.set('Permissions-Policy', PERMISSIONS_POLICY);
    // A prévia de PDF (rota de arquivos) pede `SAMEORIGIN` para a moldura da própria
    // origem; ela já vem da rota e não é sobrescrita aqui. Todo o resto é `DENY`.
    if (!headers.has('X-Frame-Options')) {
      headers.set('X-Frame-Options', 'DENY');
    }
    if (isApiPath(c.req.path) && !headers.has('Cache-Control')) {
      headers.set('Cache-Control', 'no-store');
    }
  };
}

/** `Host` de um nome antigo (`127.0.0.1` ou `localhost`) nesta porta. */
function legacyHosts(port: number): Set<string> {
  const hosts = new Set<string>();
  for (const name of LEGACY_HOSTNAMES) {
    hosts.add(`${name}:${port}`);
    if (port === 80) {
      hosts.add(name);
    }
  }
  return hosts;
}

/**
 * Navegação de documento: o navegador está abrindo uma página na aba (ou janela), não um
 * script buscando dados. Fora de `/api` isso só devolve o `index.html` ou um arquivo do
 * front, que não carregam dado nenhum nem alteram estado.
 */
function isDocumentNavigation(c: Context<AppEnv>): boolean {
  return (
    SAFE_METHODS.has(c.req.method) &&
    !isApiPath(c.req.path) &&
    c.req.header('sec-fetch-mode')?.toLowerCase() === 'navigate' &&
    c.req.header('sec-fetch-dest')?.toLowerCase() === 'document'
  );
}

/**
 * `Host` do callback do Google: **só** o loopback na porta do servidor (contrato da fase 3,
 * 5.1 item 1). Sem `localhost`, sem outra porta, sem subdomínio e sem curinga. Na porta 80 o
 * navegador omite a porta no `Host`, e `127.0.0.1` é o mesmo endereço — exatamente a regra que
 * `legacyHosts` já usa para `cupula.localhost`.
 */
function loopbackHosts(port: number): Set<string> {
  const hosts = new Set<string>([`${LOOPBACK_HOST}:${port}`]);
  if (port === 80) {
    hosts.add(LOOPBACK_HOST);
  }
  return hosts;
}

/**
 * Exceção estreita do callback OAuth (fase 3, 2.2, 5.1 itens 1–3 e 9.3 C2): **só** `GET`, **só**
 * o caminho exato e **só** o `Host` de loopback da porta do servidor.
 *
 * O Google devolve o navegador para `http://127.0.0.1:<porta>/api/v1/integrations/google/callback`
 * (redirect de app Desktop é loopback), e o cookie `__Host-` de `cupula.localhost` não viaja
 * para `127.0.0.1`. Por isso esta rota não depende de sessão nem de `Origin`: a prova é o
 * `state` de uso único conferido no serviço (2.2 e 6.2). Qualquer variação — método, caminho ou
 * host — continua `403`; nenhuma outra rota ganha a exceção (teste S18).
 */
export function isGoogleCallbackRequest(c: Context<AppEnv>, port: number): boolean {
  return (
    c.req.method === 'GET' &&
    c.req.path === GOOGLE_CALLBACK_PATH &&
    loopbackHosts(port).has(c.req.header('host')?.toLowerCase() ?? '')
  );
}

/**
 * Lista fechada de `Host`: barra DNS rebinding (um domínio de fora apontado para 127.0.0.1).
 * Só `cupula.localhost:<porta>` é atendido. Abrir a página por `127.0.0.1` ou `localhost`
 * (GET ou HEAD fora de `/api`) recebe `308` para o mesmo caminho no nome canônico, montado
 * com valores do servidor; o `Host` recebido nunca entra na URL. O resto é `403`.
 */
export function hostAllowlist(port: number): Middleware {
  const canonical = canonicalHost(port);
  const legacy = legacyHosts(port);
  const origin = canonicalOrigin(port);
  return async (c, next) => {
    const host = c.req.header('host')?.toLowerCase();
    if (host === canonical) {
      await next();
      return;
    }
    // Fase 3 (5.1 item 1): o callback do Google responde direto no loopback, sem `308` e sem
    // sessão. É a única exceção de `Host`; o resto do loopback continua `403` na `/api`.
    if (isGoogleCallbackRequest(c, port)) {
      await next();
      return;
    }
    if (host !== undefined && legacy.has(host)) {
      if (SAFE_METHODS.has(c.req.method) && !isApiPath(c.req.path)) {
        const requested = new URL(c.req.url);
        // Só caminho e query vêm da requisição; esquema, nome e porta são os do servidor.
        const target = new URL(origin);
        target.pathname = requested.pathname;
        target.search = requested.search;
        c.header('Cache-Control', 'no-store');
        return c.redirect(target.href, 308);
      }
    }
    throw refused();
  };
}

/**
 * Sem CORS: `Origin`, quando vem, tem de ser a própria origem, e nenhum cabeçalho
 * `Access-Control-*` é emitido. Preflight é sempre recusado.
 *
 * `Sec-Fetch-Site`: a `/api` só atende a própria origem (`same-origin`), navegação direta
 * (`none`) ou cliente fora do navegador (sem o cabeçalho). Fora da `/api` vale o mesmo, com
 * uma exceção: navegação de documento (GET de página na aba) passa com qualquer valor. Ela
 * chega como `cross-site` depois do redirecionamento de `127.0.0.1` ou vinda de um link, só
 * recebe o front (sem dado), não leva o cookie `SameSite=Strict` e não pode ser embutida
 * em moldura (`frame-ancestors 'none'`).
 */
export function originCheck(port: number): Middleware {
  const allowed = canonicalOrigin(port);
  return async (c, next) => {
    const origin = c.req.header('origin');
    if (origin !== undefined && origin !== allowed) {
      throw refused();
    }
    if (c.req.method === 'OPTIONS') {
      throw refused();
    }
    const site = c.req.header('sec-fetch-site')?.toLowerCase();
    const trusted = site === undefined || site === 'same-origin' || site === 'none';
    // O callback do Google chega como navegação `cross-site` e sem `Origin` (5.1 item 3); a
    // exceção é a mesma do `Host` — só `GET`, caminho exato e loopback. `Origin` presente
    // continua tendo de ser o canônico: um `Origin` hostil no callback é `403` (S18).
    if (!trusted && !isDocumentNavigation(c) && !isGoogleCallbackRequest(c, port)) {
      throw refused();
    }
    await next();
  };
}

/**
 * CSRF: alteração de estado exige o cabeçalho próprio (um formulário de outro site não
 * consegue mandar) e `Origin` presente; a validade do `Origin` já foi conferida antes.
 */
export function csrfGuard(): Middleware {
  return async (c, next) => {
    if (!SAFE_METHODS.has(c.req.method)) {
      if (c.req.header('x-cupula-request') !== '1' || c.req.header('origin') === undefined) {
        throw refused();
      }
    }
    await next();
  };
}

/**
 * Limite de corpo. Com `Content-Length`, recusa antes de ler; sem ele, a leitura para
 * assim que o limite é ultrapassado.
 */
export function bodyLimits(): Middleware {
  const json = bodyLimit({
    maxSize: MAX_JSON_BYTES,
    onError: () => {
      throw new PayloadTooLargeError('O corpo da requisição passa do limite de 1 MiB.');
    },
  });
  const upload = bodyLimit({
    maxSize: MAX_UPLOAD_BODY_BYTES,
    onError: () => {
      throw new PayloadTooLargeError('O arquivo passa do limite de 50 MiB.');
    },
  });
  const importPreview = bodyLimit({
    maxSize: MAX_FINANCE_IMPORT_BODY_BYTES,
    onError: () => {
      throw new PayloadTooLargeError('O arquivo passa do limite de 5 MB.');
    },
  });
  return (c, next) => {
    const { method, path } = c.req;
    if (isUploadRequest(method, path)) {
      return upload(c, next);
    }
    if (isFinanceImportPreviewRequest(method, path)) {
      return importPreview(c, next);
    }
    return json(c, next);
  };
}

function declaresBody(headers: Headers): boolean {
  if (headers.has('transfer-encoding')) {
    return true;
  }
  const length = headers.get('content-length');
  return length !== null && length !== '0';
}

/**
 * Corpo da API só em JSON (ou multipart no upload). `text/plain` e os tipos de formulário
 * são os que outro site consegue enviar sem preflight; aqui eles nem chegam à rota.
 *
 * Vale para **todo método com corpo**, não só `POST`/`PUT`/`PATCH`: `DELETE` com
 * `text/plain` também passava pelo filtro (SEG-2-08). Método seguro e requisição sem
 * `Content-Type` nem corpo continuam passando.
 */
export function contentTypeGuard(): Middleware {
  return async (c, next) => {
    const { method } = c.req;
    if (isApiPath(c.req.path) && !SAFE_METHODS.has(method)) {
      const contentType = c.req.header('content-type');
      if (isMultipartRequest(method, c.req.path)) {
        if (contentType === undefined || !MULTIPART_CONTENT_TYPE.test(contentType)) {
          throw unsupportedMediaType('multipart/form-data');
        }
      } else if (contentType !== undefined) {
        if (!JSON_CONTENT_TYPE.test(contentType)) {
          throw unsupportedMediaType('application/json');
        }
      } else if (declaresBody(c.req.raw.headers)) {
        throw unsupportedMediaType('application/json');
      }
    }
    await next();
  };
}
