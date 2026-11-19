import { randomUUID } from 'node:crypto';
import { OpenAPIHono } from '@hono/zod-openapi';
import { afterEach, describe, expect, it } from 'vitest';
import type { EditorDoc } from '@cupula/contracts';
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
import { registerNoteDatabaseRoutes } from './note-databases.ts';
import { registerPageExportRoutes } from './page-export.ts';
import { registerPageLinkRoutes } from './page-links.ts';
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
import type { Harness, Signed } from '../test-helpers.ts';

/**
 * Rotas HTTP de vínculos e grafo (contrato da fase 1, seções 2.5, 2.15, 5.2 e 9.3 C2).
 *
 * O `app.ts` ainda não registra as rotas desta tarefa (a linha entra no fechamento da pista
 * C), então o teste monta a mesma pilha de `createApp` e acrescenta `registerPageLinkRoutes`
 * ao final; as proteções da fase 0 (sessão, Host, Origin, CSRF e cabeçalhos) são as de
 * produção, vindas dos mesmos middlewares.
 */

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
  registerPageLinkRoutes(app, deps);
  registerNoteDatabaseRoutes(app, deps);
  registerTemplateRoutes(app, deps);
  registerPageExportRoutes(app, deps);
  return app;
}

interface Seeded extends Signed {
  readonly app: App;
  readonly ctx: Ctx;
}

/** Cofre aberto com sessão e o `Ctx` do mesmo usuário, para semear pelo domínio. */
async function seeded(): Promise<Seeded> {
  const harness = await signedIn();
  const token = harness.cookie.slice(harness.cookie.indexOf('=') + 1);
  return {
    ...harness,
    app: createNotesApp(harness),
    ctx: harness.vault.ctx(harness.vault.authenticate(token), 'teste-http'),
  };
}

function paragraph(...targets: string[]): EditorDoc['content'][number] {
  return {
    type: 'paragraph',
    attrs: { blockId: randomUUID() },
    content: targets.map((target) => ({ type: 'wikilink', attrs: { target } })),
  };
}

function docWithLinks(...targets: string[]): EditorDoc {
  return { type: 'doc', attrs: { version: 1 }, content: [paragraph(...targets)] };
}

/** Ids dos nós do grafo, sem confiar no formato da resposta. */
function idsOf(value: unknown): string[] {
  if (!Array.isArray(value)) {
    throw new Error('Esperava uma lista de nós.');
  }
  return value.map((item) => {
    const id: unknown = typeof item === 'object' && item !== null ? Reflect.get(item, 'id') : null;
    if (typeof id !== 'string') {
      throw new Error('Esperava um nó com id.');
    }
    return id;
  });
}

afterEach(cleanup);

describe('GET /pages/:id/backlinks', () => {
  it('lista quem menciona, com paginação por cursor e estado do vínculo', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const target = vault.services.pages.create(ctx, { title: 'Ação da semana' });
    const first = vault.services.pages.create(ctx, { title: 'Fonte um' });
    const second = vault.services.pages.create(ctx, { title: 'Fonte dois' });
    vault.services.pageLinks.reconcile(ctx, first.id, docWithLinks('Ação da semana'));
    vault.services.pageLinks.reconcile(ctx, second.id, docWithLinks('Ação da semana'));

    const page = await call(app, `${API}/pages/${target.id}/backlinks?limit=1`, { cookie });
    expect(page.status).toBe(200);
    const body = await readJson(page);
    const items = await readItems(
      await call(app, `${API}/pages/${target.id}/backlinks?limit=1`, { cookie }),
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      pageId: first.id,
      title: 'Fonte um',
      targetId: target.id,
      pending: false,
      deletedAt: null,
    });
    const cursor = text(body.nextCursor);

    const next = await call(
      app,
      `${API}/pages/${target.id}/backlinks?limit=1&cursor=${encodeURIComponent(cursor)}`,
      { cookie },
    );
    expect(next.status).toBe(200);
    expect(await readItems(next)).toEqual([
      expect.objectContaining({ pageId: second.id, targetId: target.id, pending: false }),
    ]);
  });

  it('marca a página que menciona como na lixeira', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const target = vault.services.pages.create(ctx, { title: 'Alvo' });
    const source = vault.services.pages.create(ctx, { title: 'Origem' });
    vault.services.pageLinks.reconcile(ctx, source.id, docWithLinks('Alvo'));
    vault.services.pages.trash(ctx, source.id);

    const items = await readItems(
      await call(app, `${API}/pages/${target.id}/backlinks`, { cookie }),
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ pageId: source.id });
    expect(typeof items[0]?.['deletedAt']).toBe('number');
  });

  it('página inexistente dá 404, limite inválido dá 400 e sem sessão dá 401', async () => {
    const { app, cookie } = await seeded();
    const missing = '01234567-89ab-7def-8123-456789abcdef';

    const notFound = await call(app, `${API}/pages/${missing}/backlinks`, { cookie });
    expect(notFound.status).toBe(404);
    expect((await readError(notFound)).code).toBe('not_found');

    expect((await call(app, `${API}/pages/${missing}/backlinks?limit=0`, { cookie })).status).toBe(
      400,
    );
    expect((await call(app, `${API}/pages/${missing}/backlinks`)).status).toBe(401);
  });
});

describe('documento OpenAPI', () => {
  it('lista as rotas de vínculos, grafo, banco, modelos e exportação', async () => {
    const harness = await signedIn();
    const app = createNotesApp(harness);
    const document = app.getOpenAPIDocument({
      openapi: '3.0.3',
      info: { title: 'Cúpula', version: '9.9.9' },
    });
    const paths: unknown = document['paths'];
    if (typeof paths !== 'object' || paths === null) {
      throw new Error('O documento OpenAPI não tem paths.');
    }

    for (const path of [
      '/api/v1/pages/graph',
      '/api/v1/pages/{id}/backlinks',
      '/api/v1/pages/{id}/databases/{blockId}/fields',
      '/api/v1/pages/{id}/databases/{blockId}/rows',
      '/api/v1/pages/{id}/databases/{blockId}/rows/{rowId}',
      '/api/v1/pages/{id}/export.md',
      '/api/v1/templates',
      '/api/v1/templates/{ref}',
    ]) {
      expect(Object.hasOwn(paths, path)).toBe(true);
    }
  });
});

describe('GET /pages/graph', () => {
  it('devolve nós e arestas das menções resolvidas, com profundidade', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const a = vault.services.pages.create(ctx, { title: 'Grafo A' });
    const b = vault.services.pages.create(ctx, { title: 'Grafo B' });
    const c = vault.services.pages.create(ctx, { title: 'Grafo C' });
    vault.services.pageLinks.reconcile(ctx, a.id, docWithLinks('Grafo B'));
    vault.services.pageLinks.reconcile(ctx, b.id, docWithLinks('Grafo C'));

    const one = await call(app, `${API}/pages/graph?pageId=${a.id}&depth=1`, { cookie });
    expect(one.status).toBe(200);
    const oneBody = await readJson(one);
    expect(idsOf(oneBody['nodes']).sort()).toEqual([a.id, b.id].sort());
    expect(oneBody['edges']).toEqual([{ sourceId: a.id, targetId: b.id }]);
    expect(oneBody['truncated']).toBe(false);

    const two = await readJson(
      await call(app, `${API}/pages/graph?pageId=${a.id}&depth=2`, { cookie }),
    );
    expect(two.nodes).toHaveLength(3);
    expect(two.edges).toHaveLength(2);
    expect(two.truncated).toBe(false);
    expect(c.id).toBeTruthy();
  });

  it('truncated sempre vem booleano, mesmo no grafo vazio', async () => {
    const { app, cookie } = await seeded();
    expect(await readJson(await call(app, `${API}/pages/graph`, { cookie }))).toEqual({
      nodes: [],
      edges: [],
      truncated: false,
    });
  });

  it('página inexistente dá 404, profundidade fora da faixa dá 400 e sem sessão dá 401', async () => {
    const { app, cookie } = await seeded();
    const missing = '01234567-89ab-7def-8123-456789abcdef';

    const notFound = await call(app, `${API}/pages/graph?pageId=${missing}`, { cookie });
    expect(notFound.status).toBe(404);
    expect((await readError(notFound)).code).toBe('not_found');

    expect((await call(app, `${API}/pages/graph?depth=3`, { cookie })).status).toBe(400);
    expect((await call(app, `${API}/pages/graph?pageId=nao-e-uuid`, { cookie })).status).toBe(400);
    expect((await call(app, `${API}/pages/graph`)).status).toBe(401);
  });
});

describe('GET /pages/link-targets (SEG-1-06)', () => {
  it('é estática de verdade: devolve títulos, não cai em /pages/{id}', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const alfa = vault.services.pages.create(ctx, { title: 'Projeto Alfa' });
    const beta = vault.services.pages.create(ctx, { title: 'Projeto Beta' });
    vault.services.pages.create(ctx, { title: 'Viagem' });

    const response = await call(app, `${API}/pages/link-targets?q=projeto`, { cookie });
    expect(response.status).toBe(200);
    const body = await readJson(response);
    expect(body.items).toEqual([
      { id: alfa.id, title: 'Projeto Alfa', icon: null },
      { id: beta.id, title: 'Projeto Beta', icon: null },
    ]);
  });

  it('com `cupolaId` resolve só as notas da cúpula; sem ele, o autocomplete é pessoal', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const personal = vault.services.pages.create(ctx, { title: 'Projeto Pessoal' });
    const space = vault.services.cupolas.ensurePersonal(ctx);
    const note = vault.services.pages.create(ctx, { title: 'Projeto Reforma' });
    // A nota vira nota de cúpula ao ser ligada ao projeto (2.2).
    vault.services.projects.create(ctx, {
      cupolaId: space.id,
      name: 'Reforma',
      pageId: note.id,
    });

    // Sem o parâmetro, só páginas pessoais — a nota de cúpula não aparece (4.5).
    const personalResponse = await call(app, `${API}/pages/link-targets?q=projeto`, { cookie });
    expect(personalResponse.status).toBe(200);
    expect((await readItems(personalResponse)).map((item) => text(item.id))).toEqual([personal.id]);

    // Com a cúpula, só as notas dela; o terceiro argumento de `linkTargets` é o caminho.
    const cupolaResponse = await call(
      app,
      `${API}/pages/link-targets?q=projeto&cupolaId=${space.id}`,
      { cookie },
    );
    expect(cupolaResponse.status).toBe(200);
    expect((await readItems(cupolaResponse)).map((item) => text(item.id))).toEqual([note.id]);

    // Cúpula fora do acesso responde 404, nunca confirma a existência (6.2).
    const missing = await call(
      app,
      `${API}/pages/link-targets?q=projeto&cupolaId=01234567-89ab-7def-8123-456789abcdef`,
      { cookie },
    );
    expect(missing.status).toBe(404);
    expect((await readError(missing)).code).toBe('not_found');
  });

  it('termo inválido ou vazio dá 400', async () => {
    const { app, cookie } = await seeded();
    expect((await call(app, `${API}/pages/link-targets?q=`, { cookie })).status).toBe(400);
    expect(
      (await call(app, `${API}/pages/link-targets?q=${'a'.repeat(121)}`, { cookie })).status,
    ).toBe(400);
  });
});
