import { OpenAPIHono } from '@hono/zod-openapi';
import { afterEach, describe, expect, it } from 'vitest';
import { silentLogger } from '@cupula/domain';
import type { Ctx } from '@cupula/domain';
import { isApiPath } from '../env.ts';
import type { App, AppEnv, RouteDeps } from '../env.ts';
import { createErrorHandler, notFoundResponse, RequestValidationError } from '../errors.ts';
import {
  bodyLimits,
  contentTypeGuard,
  csrfGuard,
  hostAllowlist,
  originCheck,
  requestLog,
  securityHeaders,
} from '../security.ts';
import { sessionGuard } from '../session.ts';
import { registerAuthRoutes } from './auth.ts';
import { registerCoreRoutes } from './core.ts';
import { registerFileRoutes } from './files.ts';
import { registerPageExportRoutes } from './page-export.ts';
import { registerSystemRoutes } from './system.ts';
import { API, call, cleanup, PORT, readError, signedIn } from '../test-helpers.ts';
import type { Harness, Signed } from '../test-helpers.ts';

/**
 * Exportação Markdown por HTTP (contrato da fase 1, seções 2.14, 6.6 S9 e 9.3 C2).
 *
 * O `app.ts` ganha `registerPageExportRoutes` no fechamento da pista C; até lá o teste monta a
 * mesma pilha de `createApp` e registra a rota ao final. O título hostil é semeado pelo
 * domínio de propósito: a rota de criação de página (C1) recusa quebra de linha, e o que se
 * prova aqui é que o **download** não quebra o cabeçalho nem gera HTML.
 */

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';

function createNotesApp(harness: Harness): App {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: (result) => {
      if (!result.success) {
        throw new RequestValidationError(result.target, result.error.issues);
      }
    },
  });

  app.onError(createErrorHandler(silentLogger));
  app.notFound((c) =>
    isApiPath(c.req.path)
      ? notFoundResponse()
      : new Response('Não encontrado.\n', {
          status: 404,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }),
  );

  app.use('*', requestLog(silentLogger));
  app.use('*', securityHeaders());
  app.use('*', hostAllowlist(PORT));
  app.use('*', originCheck(PORT));
  app.use('*', csrfGuard());
  app.use('*', bodyLimits());
  app.use('*', contentTypeGuard());
  app.use('*', sessionGuard(harness.vault));

  const deps: RouteDeps = { vault: harness.vault, now: Date.now, version: '9.9.9' };
  registerAuthRoutes(app, deps);
  registerCoreRoutes(app, deps);
  registerFileRoutes(app, deps);
  registerSystemRoutes(app, deps);
  registerPageExportRoutes(app, deps);
  return app;
}

interface Seeded extends Signed {
  readonly app: App;
  readonly ctx: Ctx;
}

async function seeded(): Promise<Seeded> {
  const harness = await signedIn();
  const token = harness.cookie.slice(harness.cookie.indexOf('=') + 1);
  return {
    ...harness,
    app: createNotesApp(harness),
    ctx: harness.vault.ctx(harness.vault.authenticate(token), 'teste-http'),
  };
}

/** Cabeçalhos que toda resposta de conteúdo do usuário carrega (S9). */
function expectDownloadHeaders(response: Response): string {
  expect(response.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(response.headers.get('content-security-policy')).toBe(
    "sandbox; default-src 'none'; frame-ancestors 'none'",
  );
  expect(response.headers.get('cache-control')).toBe('private, no-store');

  const disposition = response.headers.get('content-disposition') ?? '';
  expect(disposition).toMatch(/^attachment; filename="[^"\\\r\n]+"; filename\*=UTF-8''/);
  expect(disposition).not.toMatch(/[\r\n]/);
  return disposition;
}

afterEach(cleanup);

describe('GET /pages/:id/export.md', () => {
  it('baixa Markdown com os cabeçalhos de download e o front matter', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const page = vault.services.pages.create(ctx, { title: 'Ação da semana' });

    const response = await call(app, `${API}/pages/${page.id}/export.md`, { cookie });
    expect(response.status).toBe(200);
    const disposition = expectDownloadHeaders(response);
    expect(disposition).toContain("filename*=UTF-8''A%C3%A7%C3%A3o%20da%20semana.md");

    const markdown = await response.text();
    expect(markdown.startsWith('---\n')).toBe(true);
    expect(markdown).toContain('title:');
    expect(markdown).toContain('# Ação da semana');
    expect(markdown.split('\n---\n')).toHaveLength(2);
  });

  it('S9: título hostil não gera HTML nem quebra o cabeçalho', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const page = vault.services.pages.create(ctx, { title: '---\n"x"' });
    const hostile = vault.services.pages.create(ctx, { title: '<script>alert(1)</script>' });

    const first = await call(app, `${API}/pages/${page.id}/export.md`, { cookie });
    expect(first.status).toBe(200);
    const disposition = expectDownloadHeaders(first);
    expect(disposition).not.toContain('"x"');
    const markdown = await first.text();
    expect(markdown.split('\n---\n')).toHaveLength(2);
    expect(markdown).not.toContain('<script');

    const second = await call(app, `${API}/pages/${hostile.id}/export.md`, { cookie });
    expect(second.status).toBe(200);
    const hostileDisposition = expectDownloadHeaders(second);
    expect(hostileDisposition).not.toMatch(/[<>]/);
    expect(await second.text()).not.toContain('<script');
  });

  it('página inexistente dá 404 e sem sessão dá 401', async () => {
    const { app, cookie } = await seeded();
    const missing = await call(app, `${API}/pages/${MISSING_ID}/export.md`, { cookie });
    expect(missing.status).toBe(404);
    expect((await readError(missing)).code).toBe('not_found');
    expect((await call(app, `${API}/pages/${MISSING_ID}/export.md`)).status).toBe(401);
  });
});
