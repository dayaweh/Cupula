import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CALENDAR_STYLE_HASH,
  CALENDAR_STYLE_HASHES,
  CONTENT_SECURITY_POLICY,
  MAX_FINANCE_IMPORT_BODY_BYTES,
  MAX_UPLOAD_BODY_BYTES,
} from './security.ts';
import { PDF_CONTENT_CSP, USER_CONTENT_CSP } from './routes/files.ts';
import type { App } from './env.ts';
import {
  API,
  call,
  cleanup,
  createHarness,
  HOST,
  ORIGIN,
  PASSWORD,
  PORT,
  readError,
  readJson,
  sessionCookie,
  signedIn,
  text,
  WRONG_PASSWORD,
} from './test-helpers.ts';

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

/**
 * Texto final da CSP (contrato da fase 2, 6.5; decisão 11 do dono; spike P1 em
 * `docs/seguranca/fase-2-spike-csp.md`). O único acréscimo é o hash do `<style>` vazio
 * que o FullCalendar injeta — `style-src` continua sem `'unsafe-inline'`.
 */
const FINAL_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n',
  'latin1',
);

async function uploadFile(
  app: App,
  cookie: string,
  content: Uint8Array<ArrayBuffer> | string,
  name: string,
): Promise<string> {
  const form = new FormData();
  form.set('file', new File([content], name));
  const response = await call(app, `${API}/files`, { method: 'POST', cookie, body: form });
  expect(response.status).toBe(201);
  return text((await readJson(response)).id);
}

function expectSecurityHeaders(response: Response): void {
  expect(response.headers.get('content-security-policy')).toBe(FINAL_CSP);
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  expect(response.headers.get('cross-origin-opener-policy')).toBe('same-origin');
  expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
  expect(response.headers.get('x-frame-options')).toBe('DENY');
  const permissions = response.headers.get('permissions-policy') ?? '';
  for (const feature of ['camera=()', 'microphone=()', 'geolocation=()']) {
    expect(permissions).toContain(feature);
  }
}

describe('fluxo de autenticação', () => {
  it('uninitialized → setup → cookie → rotas autenticadas → logout → 401', async () => {
    const { app } = createHarness();

    const before = await call(app, `${API}/status`);
    expect(before.status).toBe(200);
    expect(await readJson(before)).toEqual({
      state: 'uninitialized',
      authenticated: false,
      locked: false,
      version: '9.9.9',
    });
    expect((await call(app, `${API}/tags`)).status).toBe(401);
    // Login antes de existir cofre é erro de estado, não de senha.
    expect((await call(app, `${API}/auth/login`, { json: { password: PASSWORD } })).status).toBe(
      409,
    );

    const setup = await call(app, `${API}/auth/setup`, { json: { password: PASSWORD } });
    expect(setup.status).toBe(200);
    const [setCookie] = setup.headers.getSetCookie();
    // `__Host-` obriga `Secure`, `Path=/` e nenhum `Domain` (SEG-0-01).
    expect(setCookie).toMatch(/^__Host-cupula_session=[A-Za-z0-9_-]{20,};/);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).toContain('Path=/');
    expect(setCookie).toContain('Secure');
    expect(setCookie).not.toMatch(/Domain=/i);
    const maxAge = Number(/Max-Age=(\d+)/.exec(setCookie ?? '')?.[1]);
    expect(maxAge).toBeGreaterThan(7 * 24 * 3600 - 60);
    expect(maxAge).toBeLessThanOrEqual(7 * 24 * 3600);

    const cookie = sessionCookie(setup);
    const token = cookie.split('=')[1] ?? '';
    const info = await readJson(setup);
    expect(Object.keys(info).sort()).toEqual(['expiresAt', 'locked']);
    expect(JSON.stringify(info)).not.toContain(token);

    const status = await readJson(await call(app, `${API}/status`, { cookie }));
    expect(status).toMatchObject({ state: 'open', authenticated: true, locked: false });
    expect((await call(app, `${API}/tags`, { cookie })).status).toBe(200);
    expect((await call(app, `${API}/auth/session`, { cookie })).status).toBe(200);

    // Setup de novo, com o cofre criado, é recusado.
    const again = await call(app, `${API}/auth/setup`, { json: { password: PASSWORD } });
    expect(again.status).toBe(409);
    expect(again.headers.getSetCookie()).toEqual([]);

    const logout = await call(app, `${API}/auth/logout`, { method: 'POST', cookie });
    expect(logout.status).toBe(200);
    expect(logout.headers.getSetCookie()[0]).toMatch(/^__Host-cupula_session=;.*Max-Age=0/);
    expect((await call(app, `${API}/tags`, { cookie })).status).toBe(401);
    expect((await call(app, `${API}/auth/logout`, { method: 'POST', cookie })).status).toBe(401);
  });

  it('senha fraca no setup dá 400 e o estado continua uninitialized', async () => {
    const { app } = createHarness();
    const response = await call(app, `${API}/auth/setup`, { json: { password: 'curta' } });
    expect(response.status).toBe(400);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await readJson(await call(app, `${API}/status`))).toMatchObject({
      state: 'uninitialized',
    });
  });

  it('novo processo: selado, cookie antigo não vale nem depois do novo login', async () => {
    const first = await signedIn();
    expect((await call(first.app, `${API}/tags`, { cookie: first.cookie })).status).toBe(200);
    first.vault.close();

    const second = createHarness({ dataDir: first.dataDir });
    const sealed = await readJson(
      await call(second.app, `${API}/status`, { cookie: first.cookie }),
    );
    expect(sealed).toMatchObject({ state: 'sealed', authenticated: false });
    expect((await call(second.app, `${API}/tags`, { cookie: first.cookie })).status).toBe(401);
    expect(
      (await call(second.app, `${API}/auth/setup`, { json: { password: PASSWORD } })).status,
    ).toBe(409);

    const login = await call(second.app, `${API}/auth/login`, { json: { password: PASSWORD } });
    expect(login.status).toBe(200);
    const fresh = sessionCookie(login);
    expect(fresh).not.toBe(first.cookie);
    expect((await call(second.app, `${API}/tags`, { cookie: fresh })).status).toBe(200);
    expect((await call(second.app, `${API}/tags`, { cookie: first.cookie })).status).toBe(401);
  });

  it('troca de senha: exige a atual; a nova passa a valer', async () => {
    const { app, cookie } = await signedIn();
    const newPassword = 'outra senha mestra';
    const wrong = await call(app, `${API}/auth/change-password`, {
      cookie,
      json: { currentPassword: WRONG_PASSWORD, newPassword },
    });
    expect(wrong.status).toBe(401);

    const changed = await call(app, `${API}/auth/change-password`, {
      cookie,
      json: { currentPassword: PASSWORD, newPassword },
    });
    expect(changed.status).toBe(200);
    expect((await call(app, `${API}/auth/login`, { json: { password: PASSWORD } })).status).toBe(
      401,
    );
    expect((await call(app, `${API}/auth/login`, { json: { password: newPassword } })).status).toBe(
      200,
    );
  });
});

describe('Host, Origin e CSRF', () => {
  it.each([
    ['evil.com'],
    ['evil.com:4317'],
    ['127.0.0.1:9999'],
    ['127.0.0.1'],
    ['127.0.0.1.evil.com'],
    ['127.0.0.1.evil.com:4317'],
    ['localhost.evil.com:4317'],
    ['127.0.0.1:4317.evil.com'],
    ['[::1]:4317'],
    ['0.0.0.0:4317'],
  ])('Host %s é recusado', async (host) => {
    const { app } = createHarness();
    const response = await call(app, `${API}/status`, { headers: { Host: host } });
    expect(response.status).toBe(403);
    expect((await readError(response)).code).toBe('forbidden');
    expectSecurityHeaders(response);
  });

  it('Host ausente é recusado; só cupula.localhost na porta certa é atendido', async () => {
    const { app } = createHarness();
    expect((await call(app, `${API}/status`, { headers: { Host: null } })).status).toBe(403);
    expect((await call(app, '/', { headers: { Host: null } })).status).toBe(403);
    expect(
      (await call(app, `${API}/status`, { headers: { Host: 'CUPULA.LOCALHOST:4317' } })).status,
    ).toBe(200);
    for (const host of ['cupula.localhost', 'cupula.localhost:9999', 'x.cupula.localhost:4317']) {
      expect((await call(app, `${API}/status`, { headers: { Host: host } })).status).toBe(403);
    }
  });

  it('127.0.0.1 e localhost: a API recusa; a navegação vai para cupula.localhost (308)', async () => {
    const { app } = createHarness();
    for (const host of ['127.0.0.1:4317', 'localhost:4317', 'LOCALHOST:4317']) {
      expect((await call(app, `${API}/status`, { headers: { Host: host } })).status).toBe(403);
      const setup = await call(app, `${API}/auth/setup`, {
        json: { password: PASSWORD },
        headers: { Host: host, Origin: `http://${host.toLowerCase()}` },
      });
      expect(setup.status).toBe(403);

      for (const method of ['GET', 'HEAD']) {
        const response = await call(app, '/configuracoes/backup?aba=1', {
          method,
          headers: { Host: host },
        });
        expect(response.status).toBe(308);
        expect(response.headers.get('location')).toBe(
          'http://cupula.localhost:4317/configuracoes/backup?aba=1',
        );
        expect(response.headers.getSetCookie()).toEqual([]);
        expectSecurityHeaders(response);
      }
      // Alterar estado fora da API também não é redirecionado.
      expect((await call(app, '/', { method: 'POST', headers: { Host: host } })).status).toBe(403);
    }
    expect(await readJson(await call(app, `${API}/status`))).toMatchObject({
      state: 'uninitialized',
    });
  });

  it('o destino do redirecionamento é montado pelo servidor, nunca pelo pedido', async () => {
    const { app } = createHarness();
    for (const target of ['//evil.com/x', '/\\evil.com/x', '/%2F%2Fevil.com']) {
      const response = await call(app, target, { headers: { Host: '127.0.0.1:4317' } });
      expect(response.status).toBe(308);
      const location = new URL(response.headers.get('location') ?? '');
      expect(location.origin).toBe('http://cupula.localhost:4317');
    }
  });

  it.each([
    ['https://evil.com'],
    ['http://evil.com:4317'],
    ['http://127.0.0.1:4317'],
    ['http://localhost:4317'],
    ['https://cupula.localhost:4317'],
    ['http://cupula.localhost:9999'],
    ['http://127.0.0.1:9999'],
    ['https://127.0.0.1:4317'],
    ['http://127.0.0.1:4317.evil.com'],
    ['null'],
  ])('Origin %s é recusado, em GET e em POST', async (origin) => {
    const { app } = createHarness();
    const get = await call(app, `${API}/status`, { headers: { Origin: origin } });
    expect(get.status).toBe(403);
    const post = await call(app, `${API}/auth/setup`, {
      json: { password: PASSWORD },
      headers: { Origin: origin },
    });
    expect(post.status).toBe(403);
    expect(await readJson(await call(app, `${API}/status`))).toMatchObject({
      state: 'uninitialized',
    });
  });

  it('Sec-Fetch-Site: só same-origin e none passam, salvo navegação de documento fora da API', async () => {
    const { app } = createHarness();
    for (const site of ['cross-site', 'same-site']) {
      for (const target of [`${API}/status`, '/', '/assets/app.js']) {
        const response = await call(app, target, { headers: { 'Sec-Fetch-Site': site } });
        expect(response.status).toBe(403);
      }
      // Navegação de documento (link, redirecionamento de 127.0.0.1): recebe só o front.
      const navigation = {
        'Sec-Fetch-Site': site,
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Dest': 'document',
      };
      expect((await call(app, '/', { headers: navigation })).status).toBe(200);
      // Na API, em moldura ou alterando estado, continua recusado.
      expect((await call(app, `${API}/status`, { headers: navigation })).status).toBe(403);
      expect(
        (await call(app, '/', { headers: { ...navigation, 'Sec-Fetch-Dest': 'iframe' } })).status,
      ).toBe(403);
      expect(
        (await call(app, '/', { method: 'POST', headers: { ...navigation, Origin: ORIGIN } }))
          .status,
      ).toBe(403);
    }
    for (const site of ['same-origin', 'none']) {
      expect(
        (await call(app, `${API}/status`, { headers: { 'Sec-Fetch-Site': site } })).status,
      ).toBe(200);
    }
  });

  it('POST sem X-Cupula-Request ou sem Origin é recusado', async () => {
    const { app } = createHarness();
    const json = { password: PASSWORD };
    for (const headers of [
      { 'X-Cupula-Request': null },
      { 'X-Cupula-Request': '0' },
      { 'X-Cupula-Request': 'true' },
      { Origin: null },
    ]) {
      const response = await call(app, `${API}/auth/setup`, { json, headers });
      expect(response.status).toBe(403);
      expect((await readError(response)).message).toBe('Requisição recusada.');
    }
    expect(await readJson(await call(app, `${API}/status`))).toMatchObject({
      state: 'uninitialized',
    });
  });

  it('todo método que altera estado passa pela mesma exigência', async () => {
    const { app, cookie } = await signedIn();
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      const response = await call(app, `${API}/tags`, {
        method,
        cookie,
        headers: { 'X-Cupula-Request': null },
      });
      expect(response.status).toBe(403);
    }
  });

  it('preflight OPTIONS recebe 403 e nenhum cabeçalho Access-Control', async () => {
    const { app } = createHarness();
    for (const origin of ['https://evil.com', ORIGIN]) {
      const response = await call(app, `${API}/tags`, {
        method: 'OPTIONS',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'x-cupula-request, content-type',
        },
      });
      expect(response.status).toBe(403);
      const names = [...response.headers.keys()];
      expect(names.filter((name) => name.startsWith('access-control-'))).toEqual([]);
    }
  });

  it('nenhuma resposta leva cabeçalho de CORS', async () => {
    const { app, cookie } = await signedIn();
    const responses = [
      await call(app, `${API}/status`, { headers: { Origin: ORIGIN } }),
      await call(app, `${API}/tags`, { cookie, headers: { Origin: ORIGIN } }),
      await call(app, `${API}/tags`, { cookie, json: { name: 'x' } }),
    ];
    for (const response of responses) {
      const names = [...response.headers.keys()];
      expect(names.filter((name) => name.startsWith('access-control-'))).toEqual([]);
    }
  });

  it.each([
    ['text/plain'],
    ['application/x-www-form-urlencoded'],
    ['multipart/form-data; boundary=x'],
    ['application/jsonx'],
  ])('POST com Content-Type %s em rota JSON é recusado', async (contentType) => {
    const { app } = createHarness();
    const response = await call(app, `${API}/auth/setup`, {
      method: 'POST',
      body: JSON.stringify({ password: PASSWORD }),
      headers: { 'Content-Type': contentType },
    });
    expect(response.status).toBe(415);
    expect((await readError(response)).code).toBe('validation_error');
    expect(await readJson(await call(app, `${API}/status`))).toMatchObject({
      state: 'uninitialized',
    });
  });

  it('DELETE com corpo text/plain também é recusado (SEG-2-08)', async () => {
    const { app, cookie } = await signedIn();
    // Sem corpo, o DELETE continua passando pelo filtro (e falha depois por rota/409);
    // com corpo e `text/plain`, nem chega à rota.
    const response = await call(app, `${API}/events/01234567-89ab-7def-8123-456789abcdef`, {
      method: 'DELETE',
      cookie,
      body: 'titulo=invadido',
      headers: { 'Content-Type': 'text/plain' },
    });
    expect(response.status).toBe(415);
    expect((await readError(response)).code).toBe('validation_error');
  });

  it('rota JSON sem Content-Type não aceita o corpo', async () => {
    const { app } = createHarness();
    const response = await call(app, `${API}/auth/setup`, {
      method: 'POST',
      body: new Blob([JSON.stringify({ password: PASSWORD })]),
      headers: { 'Content-Type': null },
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(await readJson(await call(app, `${API}/status`))).toMatchObject({
      state: 'uninitialized',
    });
  });
});

describe('cabeçalhos de segurança', () => {
  it('a CSP é exatamente a do contrato', () => {
    expect(CONTENT_SECURITY_POLICY).toBe(FINAL_CSP);
  });

  it('estão em resposta de API, de erro, de 404 e na raiz', async () => {
    const { app, cookie } = await signedIn();
    const ok = await call(app, `${API}/tags`, { cookie });
    const unauthorized = await call(app, `${API}/tags`);
    const invalid = await call(app, `${API}/tags`, { cookie, json: {} });
    const missingApi = await call(app, `${API}/nao-existe`, { cookie });
    const missingStatic = await call(app, '/arquivo.js');
    const root = await call(app, '/');
    expect([
      ok.status,
      unauthorized.status,
      invalid.status,
      missingApi.status,
      missingStatic.status,
      root.status,
    ]).toEqual([200, 401, 400, 404, 404, 200]);
    for (const response of [ok, unauthorized, invalid, missingApi, missingStatic, root]) {
      expectSecurityHeaders(response);
    }
    for (const response of [ok, unauthorized, invalid, missingApi]) {
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
    expect(await readError(missingApi)).toEqual({
      code: 'not_found',
      message: 'Rota não encontrada.',
    });
  });

  it('rota inexistente da API sem sessão não revela se existe', async () => {
    const { app } = await signedIn();
    expect((await call(app, `${API}/nao-existe`)).status).toBe(401);
    expect((await call(app, '/api/outra-coisa')).status).toBe(401);
  });
});

describe('sessão bloqueada', () => {
  it('423 nas rotas; unlock com a senha certa libera, com a errada não', async () => {
    const { app, cookie } = await signedIn();
    expect((await call(app, `${API}/auth/lock`, { method: 'POST', cookie })).status).toBe(200);

    for (const target of [`${API}/tags`, `${API}/settings`, `${API}/openapi.json`]) {
      const response = await call(app, target, { cookie });
      expect(response.status).toBe(423);
      expect((await readError(response)).code).toBe('locked');
    }
    expect((await call(app, `${API}/tags`, { cookie, json: { name: 'x' } })).status).toBe(423);
    expect(
      (
        await call(app, `${API}/auth/change-password`, {
          cookie,
          json: { currentPassword: PASSWORD, newPassword: 'outra senha mestra' },
        })
      ).status,
    ).toBe(423);

    // Estas atendem mesmo com a sessão bloqueada.
    expect(await readJson(await call(app, `${API}/status`, { cookie }))).toMatchObject({
      authenticated: true,
      locked: true,
    });
    expect(await readJson(await call(app, `${API}/auth/session`, { cookie }))).toMatchObject({
      locked: true,
    });

    const wrong = await call(app, `${API}/auth/unlock`, {
      cookie,
      json: { password: WRONG_PASSWORD },
    });
    expect(wrong.status).toBe(401);
    expect((await call(app, `${API}/tags`, { cookie })).status).toBe(423);

    const right = await call(app, `${API}/auth/unlock`, { cookie, json: { password: PASSWORD } });
    expect(right.status).toBe(200);
    expect(await readJson(right)).toMatchObject({ locked: false });
    expect((await call(app, `${API}/tags`, { cookie })).status).toBe(200);
  });

  it('logout funciona com a sessão bloqueada; unlock sem sessão dá 401', async () => {
    const { app, cookie } = await signedIn();
    await call(app, `${API}/auth/lock`, { method: 'POST', cookie });
    expect((await call(app, `${API}/auth/logout`, { method: 'POST', cookie })).status).toBe(200);
    expect(
      (await call(app, `${API}/auth/unlock`, { cookie, json: { password: PASSWORD } })).status,
    ).toBe(401);
  });
});

describe('limite de tentativas', () => {
  it('5 logins errados → 429 com Retry-After; as falhas são idênticas', async () => {
    const { app } = await signedIn();
    const failures: string[] = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await call(app, `${API}/auth/login`, { json: { password: WRONG_PASSWORD } });
      expect(response.status).toBe(401);
      expect(response.headers.getSetCookie()).toEqual([]);
      failures.push(await response.text());
    }
    // Senha errada, curta demais ou enorme: a resposta não distingue o motivo.
    expect(new Set(failures).size).toBe(1);
    expect(failures[0]).toBe(
      JSON.stringify({
        error: {
          code: 'unauthorized',
          message: 'Não foi possível autenticar. Confira a senha e tente de novo.',
        },
      }),
    );

    // Com a espera ativa, nem a senha certa passa.
    for (const password of [WRONG_PASSWORD, PASSWORD]) {
      const limited = await call(app, `${API}/auth/login`, { json: { password } });
      expect(limited.status).toBe(429);
      expect(limited.headers.get('retry-after')).toBe('30');
      expect((await readError(limited)).code).toBe('rate_limited');
    }
  });

  it('senha curta e senha errada dão a mesma resposta no login', async () => {
    const { app } = await signedIn();
    const short = await call(app, `${API}/auth/login`, { json: { password: 'a' } });
    const wrong = await call(app, `${API}/auth/login`, { json: { password: WRONG_PASSWORD } });
    expect(short.status).toBe(401);
    expect(await short.text()).toBe(await wrong.text());
  });
});

describe('validação', () => {
  it('campo extra é recusado, sem ecoar chave nem valor', async () => {
    const { app, cookie } = await signedIn();
    const response = await call(app, `${API}/tags`, {
      cookie,
      json: { name: 'trabalho', chaveSecretaExtra: 'valor-secreto-123' },
    });
    expect(response.status).toBe(400);
    const raw = await response.clone().text();
    expect(raw).not.toContain('valor-secreto-123');
    expect(raw).not.toContain('chaveSecretaExtra');
    const error = await readError(response);
    expect(error.code).toBe('validation_error');
    expect(error.details).toMatchObject({ target: 'json' });
  });

  it('a resposta aponta o campo e não repete o valor enviado', async () => {
    const { app, cookie } = await signedIn();
    const response = await call(app, `${API}/tags`, {
      cookie,
      json: { name: 'ok', color: 'valor-hostil-<script>' },
    });
    expect(response.status).toBe(400);
    const raw = await response.clone().text();
    expect(raw).not.toContain('valor-hostil');
    expect(raw).not.toContain('<script>');
    expect((await readError(response)).details).toEqual({
      target: 'json',
      fields: [{ path: 'color', message: 'Cor inválida: use #RRGGBB.' }],
    });
  });

  it('a senha nunca volta na resposta de validação', async () => {
    const { app } = createHarness();
    const response = await call(app, `${API}/auth/setup`, {
      json: { password: 'senha-que-nao-pode-voltar', outro: 1 },
    });
    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain('senha-que-nao-pode-voltar');
  });

  it('id malformado dá 400', async () => {
    const { app, cookie } = await signedIn();
    for (const id of ['abc', '123', '..%2F..%2Fetc', 'A0000000-0000-7000-8000-000000000000']) {
      const response = await call(app, `${API}/tags/${id}`, { method: 'DELETE', cookie });
      expect(response.status).toBe(400);
      expect((await readError(response)).details).toMatchObject({ target: 'param' });
    }
  });

  it('query inválida dá 400', async () => {
    const { app, cookie } = await signedIn();
    expect((await call(app, `${API}/activity?limit=0`, { cookie })).status).toBe(400);
    expect((await call(app, `${API}/activity?desconhecido=1`, { cookie })).status).toBe(400);
    expect((await call(app, `${API}/search`, { cookie })).status).toBe(400);
  });

  it('JSON inválido dá 400', async () => {
    const { app, cookie } = await signedIn();
    for (const body of ['{"name": ', 'não é json', '']) {
      const response = await call(app, `${API}/tags`, {
        method: 'POST',
        cookie,
        body,
        headers: { 'Content-Type': 'application/json' },
      });
      expect(response.status).toBe(400);
      expect((await readError(response)).code).toBe('validation_error');
    }
  });

  it('corpo acima de 1 MiB dá 413, com e sem Content-Length', async () => {
    const { app, cookie } = await signedIn();
    const big = JSON.stringify({ name: 'a'.repeat(1024 * 1024) });

    // Sem Content-Length: a leitura é interrompida ao passar do limite.
    const streamed = await call(app, `${API}/tags`, {
      method: 'POST',
      cookie,
      body: big,
      headers: { 'Content-Type': 'application/json' },
    });
    expect(streamed.status).toBe(413);
    expect((await readError(streamed)).code).toBe('payload_too_large');

    // Com Content-Length: recusado pelo tamanho declarado, antes de ler.
    const declared = await call(app, `${API}/tags`, {
      method: 'POST',
      cookie,
      body: '{}',
      headers: { 'Content-Type': 'application/json', 'Content-Length': String(big.length) },
    });
    expect(declared.status).toBe(413);

    const fits = await call(app, `${API}/tags`, { cookie, json: { name: 'cabe' } });
    expect(fits.status).toBe(201);
  });
});

describe('erro interno', () => {
  it('500 genérico, sem mensagem interna nem pilha; o log recebe só o erro saneado', async () => {
    const { app, cookie, vault, logs } = await signedIn();
    vi.spyOn(vault.services.tags, 'list').mockImplementation(() => {
      throw new TypeError('falha em C:\\dados\\segredo.db: SELECT * FROM tags');
    });
    const response = await call(app, `${API}/tags`, { cookie });
    expect(response.status).toBe(500);
    const raw = await response.text();
    expect(raw).toBe(
      JSON.stringify({
        error: { code: 'internal_error', message: 'Erro interno. Tente de novo.' },
      }),
    );
    for (const leak of ['segredo', 'SELECT', 'TypeError', 'at ', '.ts']) {
      expect(raw).not.toContain(leak);
    }
    expectSecurityHeaders(response);

    const errors = logs.filter((line) => line.level === 'error');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.fields.error).toBe('Erro interno: TypeError');
    expect(JSON.stringify(logs)).not.toContain('segredo.db');
  });
});

describe('log', () => {
  it('uma linha por requisição, com o padrão da rota e sem a URL crua', async () => {
    const { app, cookie, logs } = await signedIn();
    logs.length = 0;
    const id = '01234567-89ab-7def-8123-456789abcdef';
    const response = await call(app, `${API}/files/${id}/meta?x=busca-secreta`, { cookie });
    expect(response.status).toBe(404);
    const lines = logs.filter((line) => line.message === 'http');
    expect(lines).toHaveLength(1);
    const fields = lines[0]?.fields ?? {};
    expect(Object.keys(fields).sort()).toEqual([
      'durationMs',
      'method',
      'requestId',
      'route',
      'status',
    ]);
    expect(fields).toMatchObject({ method: 'GET', route: '/api/v1/files/:id/meta', status: 404 });
    expect(fields.requestId).toBe(response.headers.get('x-request-id'));
    expect(JSON.stringify(logs)).not.toContain('busca-secreta');
    expect(JSON.stringify(logs)).not.toContain(id);
  });

  it('nenhuma linha tem senha, token, cookie, nome de arquivo ou texto de busca', async () => {
    const { app, logs, vault } = createHarness();
    const newPassword = 'nova senha mestra 2';
    const setup = await call(app, `${API}/auth/setup`, { json: { password: PASSWORD } });
    const cookie = sessionCookie(setup);

    await call(app, `${API}/auth/login`, { json: { password: WRONG_PASSWORD } });
    await call(app, `${API}/tags`, { cookie, json: { name: 'etiqueta-particular' } });
    await call(app, `${API}/search?q=${encodeURIComponent('consulta-particular')}`, { cookie });
    const form = new FormData();
    form.set('file', new File(['conteudo-particular'], 'nome-particular.txt'));
    const upload = await call(app, `${API}/files`, { method: 'POST', cookie, body: form });
    expect(upload.status).toBe(201);
    await call(app, `${API}/auth/lock`, { method: 'POST', cookie });
    await call(app, `${API}/auth/unlock`, { cookie, json: { password: PASSWORD } });
    await call(app, `${API}/auth/change-password`, {
      cookie,
      json: { currentPassword: PASSWORD, newPassword },
    });
    await call(app, `${API}/tags`, { cookie: 'cupula_session=token-forjado-123' });
    const login = await call(app, `${API}/auth/login`, { json: { password: newPassword } });
    const second = sessionCookie(login);
    await call(app, `${API}/auth/logout`, { method: 'POST', cookie });
    vault.close();

    const all = JSON.stringify(logs);
    expect(logs.filter((line) => line.message === 'http').length).toBeGreaterThanOrEqual(11);
    for (const secret of [
      PASSWORD,
      WRONG_PASSWORD,
      newPassword,
      cookie,
      cookie.split('=')[1] ?? '',
      second.split('=')[1] ?? '',
      'token-forjado-123',
      'cupula_session',
      'etiqueta-particular',
      'consulta-particular',
      'nome-particular',
      'conteudo-particular',
      HOST,
    ]) {
      expect(secret.length).toBeGreaterThan(3);
      expect(all).not.toContain(secret);
    }
  });
});

describe('S14: CSP final do documento e das respostas de arquivo', () => {
  it('a CSP do documento é a final da fase 2, com o hash do FullCalendar e sem unsafe-inline em style-src', () => {
    expect(CONTENT_SECURITY_POLICY).toBe(FINAL_CSP);
    expect(CONTENT_SECURITY_POLICY).toContain("style-src 'self'");
    expect(CONTENT_SECURITY_POLICY).not.toContain("style-src 'self' 'unsafe-inline'");
    expect(CONTENT_SECURITY_POLICY).toContain("style-src-attr 'unsafe-inline'");
    expect(CONTENT_SECURITY_POLICY).toContain("object-src 'none'");
    expect(CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'none'");
  });

  it('o hash é o do <style> vazio do FullCalendar, e só ele vai em style-src', () => {
    // O elemento injetado não tem texto (o CSS entra por CSSOM): o hash é o da string vazia.
    const emptyTextHash = `sha256-${createHash('sha256').update('', 'utf8').digest('base64')}`;
    expect(CALENDAR_STYLE_HASH).toBe(emptyTextHash);
    expect(CALENDAR_STYLE_HASHES).toEqual([emptyTextHash]);

    const styleSrc = /style-src ([^;]+);/.exec(CONTENT_SECURITY_POLICY)?.[1];
    expect(styleSrc).toBe(`'self' '${emptyTextHash}'`);
    // Nenhum outro hash e nenhuma palavra-chave frouxa em style-src.
    expect(styleSrc?.match(/sha256-/g)).toHaveLength(1);
    expect(styleSrc).not.toContain('unsafe-inline');
    expect(styleSrc).not.toContain('*');
    expect(styleSrc).not.toContain('data:');
  });

  it('documento, API, erro e 404 usam a CSP final e X-Frame-Options DENY', async () => {
    const { app, cookie } = await signedIn();
    const responses = [
      await call(app, '/'),
      await call(app, `${API}/status`),
      await call(app, `${API}/tags`, { cookie }),
      await call(app, `${API}/tags`),
      await call(app, `${API}/tags`, { cookie, json: {} }),
      await call(app, `${API}/nao-existe`, { cookie }),
      await call(app, '/nao-existe.js'),
    ];
    for (const response of responses) {
      expect(response.headers.get('content-security-policy')).toBe(CONTENT_SECURITY_POLICY);
      expect(response.headers.get('x-frame-options')).toBe('DENY');
    }
  });

  it('só o conteúdo de PDF ganha frame-ancestors self e SAMEORIGIN; o resto fica sandbox/DENY', async () => {
    const { app, cookie } = await signedIn();
    const png = await uploadFile(app, cookie, PNG, 'foto.png');
    const html = await uploadFile(
      app,
      cookie,
      '<!doctype html><html><script>alert(1)</script></html>',
      'pagina.png',
    );
    const pdf = await uploadFile(app, cookie, PDF, 'relatorio.pdf');

    const [pngResponse, htmlResponse, pdfResponse, pdfMeta, pngMeta] = await Promise.all([
      call(app, `${API}/files/${png}`, { cookie }),
      call(app, `${API}/files/${html}`, { cookie }),
      call(app, `${API}/files/${pdf}`, { cookie }),
      call(app, `${API}/files/${pdf}/meta`, { cookie }),
      call(app, `${API}/files/${png}/meta`, { cookie }),
    ]);

    // Conteúdo do usuário que não é PDF: nenhuma moldura, nem por CSP (SEG-1-09).
    for (const response of [pngResponse, htmlResponse]) {
      expect(response.headers.get('content-security-policy')).toBe(USER_CONTENT_CSP);
      expect(USER_CONTENT_CSP).toContain("frame-ancestors 'none'");
      expect(response.headers.get('x-frame-options')).toBe('DENY');
    }
    // Metadados nunca são moldura, nem os do PDF.
    for (const response of [pdfMeta, pngMeta]) {
      expect(response.headers.get('content-security-policy')).toBe(CONTENT_SECURITY_POLICY);
      expect(response.headers.get('x-frame-options')).toBe('DENY');
    }

    expect(pdfResponse.headers.get('content-type')).toBe('application/pdf');
    expect(pdfResponse.headers.get('content-security-policy')).toBe(PDF_CONTENT_CSP);
    expect(pdfResponse.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(PDF_CONTENT_CSP).toContain("frame-ancestors 'self'");
    expect(PDF_CONTENT_CSP).toContain('sandbox');
    expect(PDF_CONTENT_CSP).not.toContain('allow-scripts');
    expect(PDF_CONTENT_CSP).not.toBe(CONTENT_SECURITY_POLICY);

    // Em toda a varredura, um único SAMEORIGIN: a resposta de conteúdo do PDF.
    const sameOrigin = [pngResponse, htmlResponse, pdfResponse, pdfMeta, pngMeta].filter(
      (response) => response.headers.get('x-frame-options') === 'SAMEORIGIN',
    );
    expect(sameOrigin).toEqual([pdfResponse]);
  });
});

/**
 * Fase 3, 5.1 itens 1–3 e 9.3 C2 (teste de segurança S18). O callback do Google chega do
 * navegador em `127.0.0.1:<porta>` — loopback do app Desktop —, sem o cookie `__Host-` de
 * `cupula.localhost` e sem `Origin`. A exceção de `Host`/`Origin` é **estreita**: só `GET`, só o
 * caminho exato e só esse `Host`. Nenhuma outra rota, método ou host a herda.
 *
 * Estes casos não falam com o Google: sem `state`, o serviço já responde `expirado`.
 */
describe('S18: callback do Google — exceção estreita de Host, método, caminho e Origin', () => {
  const CALLBACK = `${API}/integrations/google/callback`;
  const LOOPBACK = `127.0.0.1:${PORT}`;

  it('GET no caminho exato com Host de loopback responde 303, sem sessão e com a resposta vazia', async () => {
    const { app } = await signedIn();
    // Sem cookie de sessão: a rota é pública e resolve o usuário pelo `state` (2.2, passo 4).
    const response = await call(app, CALLBACK, { headers: { Host: LOOPBACK } });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(
      `${ORIGIN}/configuracoes/integracoes?google=expirado`,
    );
    // Nunca JSON, nunca HTML e nunca corpo: só `Location`.
    expect(response.headers.get('content-type')).toBeNull();
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await response.text()).toBe('');
    expectSecurityHeaders(response);
  });

  it('o Location é do host canônico, não do Host recebido', async () => {
    const { app } = await signedIn();
    const response = await call(app, CALLBACK, { headers: { Host: LOOPBACK } });
    const location = new URL(response.headers.get('location') ?? '');
    expect(location.origin).toBe(ORIGIN);
    expect(location.host).not.toContain('127.0.0.1');
  });

  it('query inválida também vira 303 fechado, nunca JSON (5.1 e 6.2)', async () => {
    const { app } = await signedIn();
    const response = await call(app, `${CALLBACK}?code=${'a'.repeat(600)}`, {
      headers: { Host: LOOPBACK },
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(
      `${ORIGIN}/configuracoes/integracoes?google=erro`,
    );
    expect(response.headers.get('content-type')).toBeNull();
    expect(await response.text()).toBe('');
  });

  it('a navegação que volta do Google (cross-site, navegação de documento, sem Origin) passa', async () => {
    const { app } = await signedIn();
    const response = await call(app, `${CALLBACK}?error=access_denied`, {
      headers: {
        Host: LOOPBACK,
        'Sec-Fetch-Site': 'cross-site',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Dest': 'document',
      },
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(
      `${ORIGIN}/configuracoes/integracoes?google=expirado`,
    );
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'])(
    '%s no callback com Host de loopback continua 403',
    async (method) => {
      const { app } = await signedIn();
      const response = await call(app, CALLBACK, { method, headers: { Host: LOOPBACK } });
      expect(response.status).toBe(403);
      // HEAD não tem corpo por definição; os outros saem no envelope de erro de sempre.
      if (method !== 'HEAD') {
        expect((await readError(response)).code).toBe('forbidden');
      }
      expectSecurityHeaders(response);
    },
  );

  it.each([
    `${API}/integrations/google/callback/`,
    `${API}/integrations/google/callback/x`,
    `${API}/integrations/google/callbac`,
    `${API}/integrations/google/callbackx`,
    `${API}/status`,
    `${API}/integrations/google/status`,
    `${API}/integrations/google/connect`,
    `${API}/integrations/google/calendars`,
    `${API}/integrations/google/disconnect`,
    `${API}/tags`,
  ])('%s com Host de loopback continua 403', async (target) => {
    const { app } = await signedIn();
    const response = await call(app, target, { headers: { Host: LOOPBACK } });
    expect(response.status).toBe(403);
    expect((await readError(response)).code).toBe('forbidden');
  });

  it.each([
    ['127.0.0.1:9999'],
    ['127.0.0.1'],
    ['[::1]:4317'],
    ['localhost:4317'],
    ['127.0.0.1.evil.com'],
    ['127.0.0.1:4317.evil.com'],
    ['0.0.0.0:4317'],
    ['cupula.localhost:9999'],
    ['evil.com'],
  ])('Host %s no callback não herda a exceção (403)', async (host) => {
    const { app } = await signedIn();
    const response = await call(app, CALLBACK, { headers: { Host: host } });
    expect(response.status).toBe(403);
  });

  it('Host ausente no callback é 403', async () => {
    const { app } = await signedIn();
    const response = await call(app, CALLBACK, { headers: { Host: null } });
    expect(response.status).toBe(403);
  });

  it.each([
    ['https://evil.com'],
    ['http://127.0.0.1:4317'],
    ['http://localhost:4317'],
    ['https://cupula.localhost:4317'],
    ['http://cupula.localhost:9999'],
    ['null'],
  ])('Origin %s no callback de loopback é recusado (403)', async (origin) => {
    const { app } = await signedIn();
    const response = await call(app, CALLBACK, { headers: { Host: LOOPBACK, Origin: origin } });
    expect(response.status).toBe(403);
    expect((await readError(response)).code).toBe('forbidden');
  });

  it('com o cofre selado responde 303 para /entrar?google=fechado, nunca 401 nem JSON', async () => {
    const { app, vault } = await signedIn();
    vault.close();
    const response = await call(app, `${CALLBACK}?code=codigo&state=qualquer`, {
      headers: { Host: LOOPBACK },
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(`${ORIGIN}/entrar?google=fechado`);
    expect(response.headers.get('content-type')).toBeNull();
    expect(await response.text()).toBe('');
  });

  it('o callback não abre exceção para o loopback fora da API (o 308 de sempre continua)', async () => {
    const { app } = await signedIn();
    const response = await call(app, '/entrar', { headers: { Host: LOOPBACK } });
    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe(`${ORIGIN}/entrar`);
  });
});

/*
 * SEG-3-05 (S28): a integração fala com o Google **só pelo servidor** (contrato da fase 3,
 * 2.4). O navegador continua com `connect-src 'self'`: nenhuma diretiva de CSP pode citar
 * `accounts.google.com`, `googleapis.com` ou `google.com`, porque isso abriria a porta que a
 * 2.4 fechou e exporia token/URL de autorização ao front. A varredura do `apps/web/dist` é do
 * e2e (não roda build aqui); este teste cobre a CSP que o servidor emite em todas as respostas.
 */
describe('SEG-3-05 (S28): a CSP não abre a porta para o Google', () => {
  const FORBIDDEN_HOSTS = ['accounts.google.com', 'googleapis.com', 'google.com'] as const;

  it.each(FORBIDDEN_HOSTS)('nenhuma diretiva das CSPs conhecidas cita %s', (host) => {
    for (const policy of [CONTENT_SECURITY_POLICY, USER_CONTENT_CSP, PDF_CONTENT_CSP]) {
      for (const directive of policy.split(';')) {
        expect(directive).not.toContain(host);
      }
    }
  });

  it('documento, API, erro e arquivo respondem sem domínio do Google no cabeçalho', async () => {
    const { app, cookie } = await signedIn();
    const png = await uploadFile(app, cookie, PNG, 'foto.png');
    const responses = [
      await call(app, '/'),
      await call(app, `${API}/status`),
      await call(app, `${API}/tags`, { cookie }),
      await call(app, `${API}/nao-existe`, { cookie }),
      await call(app, `${API}/files/${png}`, { cookie }),
    ];
    for (const response of responses) {
      const policy = response.headers.get('content-security-policy') ?? '';
      expect(policy).not.toBe('');
      for (const directive of policy.split(';')) {
        for (const host of FORBIDDEN_HOSTS) {
          expect(directive).not.toContain(host);
        }
      }
    }
  });
});

/**
 * Hábitos, metas e Roda da Vida (fase 4, 6.6): as três famílias de rota passam pela mesma
 * exigência de sessão e de CSRF das fases anteriores. As regras de negócio de cada uma
 * ficam nos testes de rota (`habits.test.ts`, `goals.test.ts` e `life-wheel.test.ts`).
 */
describe('fase 4: sessão e CSRF em hábitos, metas e Roda da Vida', () => {
  const READS = ['/habits', '/habits/today', '/goals', '/life-wheel?from=2026-01&to=2026-01'];
  const WRITES: readonly (readonly [string, string])[] = [
    ['POST', '/habits'],
    ['PUT', '/habits/order'],
    ['POST', '/goals'],
    ['PUT', '/goals/order'],
    ['PUT', '/life-wheel/2026-01'],
  ];

  it('sem sessão, toda leitura responde 401 e não revela se a rota existe', async () => {
    const { app } = createHarness();
    for (const route of READS) {
      const response = await call(app, `${API}${route}`);
      expect([route, response.status]).toEqual([route, 401]);
      expect((await readError(response)).code).toBe('unauthorized');
    }
  });

  it('sem X-Cupula-Request ou sem Origin, toda escrita responde 403', async () => {
    const { app, cookie } = await signedIn();
    const json = { title: 'x' };
    for (const [method, route] of WRITES) {
      for (const headers of [{ 'X-Cupula-Request': null }, { Origin: null }]) {
        const response = await call(app, `${API}${route}`, { method, cookie, json, headers });
        expect([route, response.status]).toEqual([route, 403]);
        expect((await readError(response)).message).toBe('Requisição recusada.');
      }
    }
  });
});

/**
 * Finanças (fase 5, 5 e 6): contas, categorias, lançamentos e cartão passam pela mesma
 * exigência de sessão, CSRF e `Origin` das fases anteriores. As regras de negócio de cada
 * família ficam em `finance.test.ts`.
 */
describe('fase 5: sessão e CSRF em finanças', () => {
  const READS = [
    '/finance/accounts',
    '/finance/categories',
    '/finance/transactions?from=2026-01-01&to=2026-01-31',
    '/finance/transactions/export.csv?from=2026-01-01&to=2026-01-31',
    '/finance/cards/01234567-89ab-7def-8123-456789abcdef/statements?from=2026-01&to=2026-01',
    // Fase 5 (2.5, 2.6 e 2.8): recorrências, assinaturas, orçamento, painéis e visão geral.
    '/finance/recurrences',
    '/finance/subscriptions',
    '/finance/budgets/2026-01',
    '/finance/reports/categories?month=2026-01',
    '/finance/reports/income-expense',
    '/finance/reports/net-worth?from=2026-01&to=2026-06',
    '/finance/reports/month-projection',
    '/finance/reports/top-expenses?from=2026-01-01&to=2026-01-31',
    '/finance/reports/cash-flow',
    '/finance/overview',
  ];
  const WRITES: readonly (readonly [string, string])[] = [
    ['POST', '/finance/accounts'],
    ['PUT', '/finance/accounts/order'],
    ['POST', '/finance/accounts/01234567-89ab-7def-8123-456789abcdef/archive'],
    ['POST', '/finance/accounts/01234567-89ab-7def-8123-456789abcdef/adjust'],
    ['POST', '/finance/categories'],
    ['PUT', '/finance/categories/order'],
    ['POST', '/finance/transactions'],
    ['POST', '/finance/transactions/01234567-89ab-7def-8123-456789abcdef/clear'],
    ['DELETE', '/finance/transactions/01234567-89ab-7def-8123-456789abcdef'],
    ['POST', '/finance/cards/01234567-89ab-7def-8123-456789abcdef/statements/2026-01/pay'],
    ['POST', '/finance/recurrences'],
    ['PATCH', '/finance/recurrences/01234567-89ab-7def-8123-456789abcdef'],
    ['DELETE', '/finance/recurrences/01234567-89ab-7def-8123-456789abcdef'],
    ['POST', '/finance/recurrences/01234567-89ab-7def-8123-456789abcdef/pause'],
    ['POST', '/finance/recurrences/01234567-89ab-7def-8123-456789abcdef/resume'],
    ['POST', '/finance/recurrences/01234567-89ab-7def-8123-456789abcdef/skip'],
    ['PUT', '/finance/budgets/default/01234567-89ab-7def-8123-456789abcdef'],
    ['PUT', '/finance/budgets/2026-01/01234567-89ab-7def-8123-456789abcdef'],
  ];

  it('sem sessão, toda leitura responde 401 e não revela se a rota existe', async () => {
    const { app } = createHarness();
    for (const route of READS) {
      const response = await call(app, `${API}${route}`);
      expect([route, response.status]).toEqual([route, 401]);
      expect((await readError(response)).code).toBe('unauthorized');
    }
  });

  it('sem X-Cupula-Request ou sem Origin, toda escrita responde 403', async () => {
    const { app, cookie } = await signedIn();
    const json = { name: 'x' };
    for (const [method, route] of WRITES) {
      for (const headers of [{ 'X-Cupula-Request': null }, { Origin: null }]) {
        const response = await call(app, `${API}${route}`, { method, cookie, json, headers });
        expect([route, response.status]).toEqual([route, 403]);
        expect((await readError(response)).message).toBe('Requisição recusada.');
      }
    }
  });
});

/**
 * SEG-5-01 (fase 5, 6.1 e 6.3): o multipart é exceção **estreita**, só na prévia do extrato.
 * As demais rotas de finanças continuam só em JSON; a prévia tem teto próprio (5 MB + a
 * moldura do multipart), bem menor que os 50 MiB do upload de anexos, e não herda o teto de
 * `/files` — nem o contrário.
 */
describe('fase 5: multipart só na prévia do extrato', () => {
  const PREVIEW = `${API}/finance/imports/preview`;
  const ACCOUNT = '01234567-89ab-7def-8123-456789abcdef';

  function extratoForm(): FormData {
    const form = new FormData();
    form.set('accountId', ACCOUNT);
    form.set('format', 'csv');
    form.set(
      'file',
      new File(['Data;Descrição;Valor\n05/11/2026;Padaria;-45,90\n'], 'extrato.csv'),
    );
    return form;
  }

  it.each([`${API}/finance/transactions`, `${API}/finance/imports/commit`])(
    'multipart em %s responde 415',
    async (target) => {
      const { app, cookie } = await signedIn();
      const response = await call(app, target, {
        method: 'POST',
        cookie,
        body: extratoForm(),
      });
      expect(response.status).toBe(415);
      expect((await readError(response)).code).toBe('validation_error');
    },
  );

  it('text/plain na prévia responde 415', async () => {
    const { app, cookie } = await signedIn();
    const response = await call(app, PREVIEW, {
      method: 'POST',
      cookie,
      body: 'accountId=x',
      headers: { 'Content-Type': 'text/plain' },
    });
    expect(response.status).toBe(415);
    expect((await readError(response)).code).toBe('validation_error');
  });

  it('corpo acima de 5 MB + moldura responde 413 antes de ler', async () => {
    const { app, cookie } = await signedIn();
    const form = extratoForm();
    const response = await call(app, PREVIEW, {
      method: 'POST',
      cookie,
      body: form,
      // Declarado acima do teto da prévia: o limite recusa sem consumir o corpo.
      headers: { 'Content-Length': String(MAX_FINANCE_IMPORT_BODY_BYTES + 1) },
    });
    expect(response.status).toBe(413);
    expect((await readError(response)).code).toBe('payload_too_large');
  });

  it('o upload de /files continua com o teto dele, não com o da prévia', async () => {
    const { app, cookie } = await signedIn();
    const form = new FormData();
    form.set('file', new File(['x'], 'pequeno.txt'));

    // Acima do teto da prévia e abaixo do teto de anexos: o upload aceita.
    const fitsUpload = await call(app, `${API}/files`, {
      method: 'POST',
      cookie,
      body: form,
      headers: { 'Content-Length': String(MAX_FINANCE_IMPORT_BODY_BYTES + 1024) },
    });
    expect(fitsUpload.status).toBe(201);

    // Acima do teto de anexos: recusado pelo limite do upload, não pelo da prévia.
    const aboveUpload = await call(app, `${API}/files`, {
      method: 'POST',
      cookie,
      body: form,
      headers: { 'Content-Length': String(MAX_UPLOAD_BODY_BYTES + 1) },
    });
    expect(aboveUpload.status).toBe(413);
    expect((await readError(aboveUpload)).code).toBe('payload_too_large');
  });
});
