import { randomUUID } from 'node:crypto';
import { OpenAPIHono } from '@hono/zod-openapi';
import { afterEach, describe, expect, it } from 'vitest';
import type { EditorDoc } from '@cupula/contracts';
import { silentLogger } from '@cupula/domain';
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
import { registerSystemRoutes } from './system.ts';
import { registerTemplateRoutes } from './templates.ts';
import {
  API,
  call,
  cleanup,
  PORT,
  readError,
  readItems,
  readJson,
  signedIn,
  text,
} from '../test-helpers.ts';
import type { Harness } from '../test-helpers.ts';

/**
 * Rotas HTTP de modelos (contrato da fase 1, seções 2.12, 4.6, 5.4 e 9.3 C2).
 *
 * O `app.ts` ganha `registerTemplateRoutes` no fechamento da pista C; até lá o teste monta a
 * mesma pilha de `createApp` e registra as rotas ao final.
 */

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';

let counter = 0;
function newBlockId(): string {
  counter += 1;
  return `0193f000-0000-7000-8000-${counter.toString(16).padStart(12, '0')}`;
}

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
  registerTemplateRoutes(app, deps);
  return app;
}

function docWithText(value: string): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: newBlockId() },
        content: [{ type: 'text', text: value }],
      },
    ],
  };
}

afterEach(cleanup);

describe('GET /templates', () => {
  it('devolve os sete embutidos e nenhum próprio', async () => {
    const harness = await signedIn();
    const app = createNotesApp(harness);
    const listed = await call(app, `${API}/templates`, { cookie: harness.cookie });
    expect(listed.status).toBe(200);

    const items = await readItems(listed);
    expect(items).toHaveLength(7);
    expect(items.every((item) => item.builtin === true)).toBe(true);
    expect(items.map((item) => item.ref)).toContain('b.meeting');
  });

  it('sem sessão dá 401', async () => {
    const harness = await signedIn();
    const app = createNotesApp(harness);
    expect((await call(app, `${API}/templates`)).status).toBe(401);
  });
});

describe('GET /templates/:ref', () => {
  it('embutido devolve o documento inicial validado', async () => {
    const harness = await signedIn();
    const app = createNotesApp(harness);
    const response = await call(app, `${API}/templates/b.meeting`, { cookie: harness.cookie });
    expect(response.status).toBe(200);

    const detail = await readJson(response);
    expect(detail).toMatchObject({ ref: 'b.meeting', builtin: true });
    expect(typeof detail['name']).toBe('string');
    expect(detail.doc).toMatchObject({ type: 'doc', attrs: { version: 1 } });
  });

  it('ref inválida dá 400 e modelo inexistente dá 404', async () => {
    const harness = await signedIn();
    const app = createNotesApp(harness);
    expect((await call(app, `${API}/templates/nao-e-ref`, { cookie: harness.cookie })).status).toBe(
      400,
    );
    expect(
      (await call(app, `${API}/templates/${MISSING_ID}`, { cookie: harness.cookie })).status,
    ).toBe(404);
  });
});

describe('CRUD de modelo próprio', () => {
  it('cria, lê, altera e exclui', async () => {
    const harness = await signedIn();
    const app = createNotesApp(harness);
    const created = await call(app, `${API}/templates`, {
      cookie: harness.cookie,
      json: { name: 'Minha revisão', description: 'Semanal', doc: docWithText('começo') },
    });
    expect(created.status).toBe(201);
    const summary = await readJson(created);
    expect(summary).toMatchObject({
      builtin: false,
      name: 'Minha revisão',
      description: 'Semanal',
    });
    const ref = text(summary.ref);

    const detail = await readJson(
      await call(app, `${API}/templates/${ref}`, { cookie: harness.cookie }),
    );
    expect(detail.doc).toMatchObject({ type: 'doc' });
    expect(text(JSON.stringify(detail.doc))).toContain('começo');

    const patched = await call(app, `${API}/templates/${ref}`, {
      method: 'PATCH',
      cookie: harness.cookie,
      json: { name: 'Revisão da semana', icon: '📝' },
    });
    expect(patched.status).toBe(200);
    expect(await readJson(patched)).toMatchObject({ ref, name: 'Revisão da semana', icon: '📝' });

    const listed = await readItems(await call(app, `${API}/templates`, { cookie: harness.cookie }));
    expect(listed).toHaveLength(8);

    const removed = await call(app, `${API}/templates/${ref}`, {
      method: 'DELETE',
      cookie: harness.cookie,
    });
    expect(removed.status).toBe(200);
    expect(await readJson(removed)).toEqual({ ok: true });
    expect(
      await readItems(await call(app, `${API}/templates`, { cookie: harness.cookie })),
    ).toHaveLength(7);
    expect((await call(app, `${API}/templates/${ref}`, { cookie: harness.cookie })).status).toBe(
      404,
    );
  });

  it('nome repetido dá 409 e documento inválido dá 400', async () => {
    const harness = await signedIn();
    const app = createNotesApp(harness);
    const input = { name: 'Viagem longa', doc: docWithText('roteiro') };
    expect(
      (await call(app, `${API}/templates`, { cookie: harness.cookie, json: input })).status,
    ).toBe(201);
    const duplicated = await call(app, `${API}/templates`, {
      cookie: harness.cookie,
      json: { ...input, name: 'viagem LONGA' },
    });
    expect(duplicated.status).toBe(409);
    expect((await readError(duplicated)).code).toBe('conflict');

    const invalidDoc = await call(app, `${API}/templates`, {
      cookie: harness.cookie,
      json: { name: 'Quebrado', doc: { type: 'doc', attrs: { version: 1 }, content: [] } },
    });
    expect(invalidDoc.status).toBe(400);
  });

  it('documento com fileId inexistente dá 404 na criação e no PATCH (SEG-1-03)', async () => {
    const harness = await signedIn();
    const app = createNotesApp(harness);
    const withImage = {
      type: 'doc',
      attrs: { version: 1 },
      content: [{ type: 'imageBlock', attrs: { blockId: newBlockId(), fileId: randomUUID() } }],
    };

    const created = await call(app, `${API}/templates`, {
      cookie: harness.cookie,
      json: { name: 'Com anexo fantasma', doc: withImage },
    });
    expect(created.status).toBe(404);
    expect((await readError(created)).code).toBe('not_found');

    const valid = await readJson(
      await call(app, `${API}/templates`, {
        cookie: harness.cookie,
        json: { name: 'Sem anexo', doc: docWithText('ok') },
      }),
    );
    const patched = await call(app, `${API}/templates/${text(valid.ref)}`, {
      method: 'PATCH',
      cookie: harness.cookie,
      json: { doc: withImage },
    });
    expect(patched.status).toBe(404);
  });

  it('embutido não pode ser alterado nem excluído (403)', async () => {
    const harness = await signedIn();
    const app = createNotesApp(harness);
    const patched = await call(app, `${API}/templates/b.meeting`, {
      method: 'PATCH',
      cookie: harness.cookie,
      json: { name: 'Outro nome' },
    });
    expect(patched.status).toBe(403);
    expect((await readError(patched)).code).toBe('forbidden');

    const removed = await call(app, `${API}/templates/b.meeting`, {
      method: 'DELETE',
      cookie: harness.cookie,
    });
    expect(removed.status).toBe(403);
  });

  it('alteração sem X-Cupula-Request é recusada pela proteção da fase 0', async () => {
    const harness = await signedIn();
    const app = createNotesApp(harness);
    const blocked = await call(app, `${API}/templates`, {
      cookie: harness.cookie,
      json: { name: 'Sem CSRF', doc: docWithText('x') },
      headers: { 'X-Cupula-Request': null },
    });
    expect(blocked.status).toBe(403);
  });
});
