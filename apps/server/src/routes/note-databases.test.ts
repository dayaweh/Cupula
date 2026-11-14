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
import { registerSystemRoutes } from './system.ts';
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
 * Rotas HTTP do banco de dados do bloco (contrato da fase 1, seÃ§Ãµes 2.3, 4.5, 5.3 e 9.3 C2).
 *
 * O `app.ts` ganha `registerNoteDatabaseRoutes` no fechamento da pista C; atÃ© lÃ¡ o teste monta
 * a mesma pilha de `createApp` e registra as rotas ao final, com as proteÃ§Ãµes reais.
 */

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';

/**
 * `blockId` é o id que o editor gera: `crypto.randomUUID()` (v4), não o v7 de `newId` do
 * banco. Todos os testes desta rota usam v4 de propósito (SEG-1-05).
 */
function newBlockId(): string {
  return randomUUID();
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
      : new Response('NÃ£o encontrado.\n', {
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
  registerNoteDatabaseRoutes(app, deps);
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

function docWithDatabase(blockId: string, paragraphId: string): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      { type: 'databaseBlock', attrs: { blockId, view: 'table', title: 'Tarefas' } },
      { type: 'paragraph', attrs: { blockId: paragraphId } },
    ],
  };
}

/** PÃ¡gina viva com um `databaseBlock` no documento, criada pelo serviÃ§o de pÃ¡ginas. */
function pageWithBlock(
  ctx: Ctx,
  vault: Seeded['vault'],
): { pageId: string; blockId: string; paragraphId: string } {
  const blockId = newBlockId();
  const paragraphId = newBlockId();
  const page = vault.services.pages.create(ctx, {
    title: 'Base de tarefas',
    doc: docWithDatabase(blockId, paragraphId),
  });
  return { pageId: page.id, blockId, paragraphId };
}

const FIELDS = [
  { key: 'nome', label: 'Nome', fieldType: 'text' },
  { key: 'feito', label: 'Feito', fieldType: 'checkbox' },
];

afterEach(cleanup);

describe('campos do bloco', () => {
  it('lista vazio, substitui a definiÃ§Ã£o e devolve na ordem', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const { pageId, blockId } = pageWithBlock(ctx, vault);
    const base = `${API}/pages/${pageId}/databases/${blockId}/fields`;

    expect(await readJson(await call(app, base, { cookie }))).toEqual({ items: [] });

    const replaced = await call(app, base, { method: 'PUT', cookie, json: { fields: FIELDS } });
    expect(replaced.status).toBe(200);
    const fields = await readItems(replaced);
    expect(fields.map((field) => field.key)).toEqual(['nome', 'feito']);
    expect(fields[0]).toMatchObject({
      pageId,
      blockId,
      label: 'Nome',
      fieldType: 'text',
      options: null,
      position: 0,
    });

    const listed = await call(app, base, { cookie });
    expect(await readItems(listed)).toHaveLength(2);
  });

  it('campo repetido e opÃ§Ãµes em campo que nÃ£o Ã© seleÃ§Ã£o dÃ£o 400', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const { pageId, blockId } = pageWithBlock(ctx, vault);
    const url = `${API}/pages/${pageId}/databases/${blockId}/fields`;

    const duplicated = await call(app, url, {
      method: 'PUT',
      cookie,
      json: { fields: [FIELDS[0], { ...FIELDS[0], label: 'Outro' }] },
    });
    expect(duplicated.status).toBe(400);

    const wrongOptions = await call(app, url, {
      method: 'PUT',
      cookie,
      json: {
        fields: [
          { key: 'nome', label: 'Nome', fieldType: 'text', options: [{ id: 'a', label: 'A' }] },
        ],
      },
    });
    expect(wrongOptions.status).toBe(400);
  });
});

describe('linhas do bloco', () => {
  it('cria, pagina por cursor, altera e exclui', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const { pageId, blockId } = pageWithBlock(ctx, vault);
    const fieldsUrl = `${API}/pages/${pageId}/databases/${blockId}/fields`;
    const rowsUrl = `${API}/pages/${pageId}/databases/${blockId}/rows`;
    await call(app, fieldsUrl, { method: 'PUT', cookie, json: { fields: FIELDS } });

    const first = await call(app, rowsUrl, {
      cookie,
      json: { values: { nome: 'Ana', feito: false } },
    });
    expect(first.status).toBe(201);
    const firstRow = await readJson(first);
    expect(firstRow).toMatchObject({
      pageId,
      blockId,
      values: { nome: 'Ana', feito: false },
      position: 0,
    });
    const firstId = text(firstRow.id);

    const second = await call(app, rowsUrl, { cookie, json: { values: { nome: 'Bia' } } });
    expect(second.status).toBe(201);

    const page = await call(app, `${rowsUrl}?limit=1`, { cookie });
    expect(page.status).toBe(200);
    const pageBody = await readJson(page);
    expect(pageBody.items).toEqual([expect.objectContaining({ id: firstId })]);
    const cursor = text(pageBody.nextCursor);

    const rest = await readItems(
      await call(app, `${rowsUrl}?limit=1&cursor=${encodeURIComponent(cursor)}`, { cookie }),
    );
    expect(rest).toHaveLength(1);
    expect(rest[0]).toMatchObject({ values: { nome: 'Bia' } });

    const patched = await call(app, `${rowsUrl}/${firstId}`, {
      method: 'PATCH',
      cookie,
      json: { values: { nome: 'Ana Maria' }, position: 1 },
    });
    expect(patched.status).toBe(200);
    expect(await readJson(patched)).toMatchObject({
      id: firstId,
      values: { nome: 'Ana Maria', feito: false },
    });
    expect((await readItems(await call(app, rowsUrl, { cookie }))).map((row) => row.id)).toEqual([
      rest[0]?.id,
      firstId,
    ]);

    const removed = await call(app, `${rowsUrl}/${firstId}`, { method: 'DELETE', cookie });
    expect(removed.status).toBe(200);
    expect(await readJson(removed)).toEqual({ ok: true });
    expect(await readItems(await call(app, rowsUrl, { cookie }))).toHaveLength(1);
  });

  it('valor incompatÃ­vel com o campo e chave desconhecida dÃ£o 400', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const { pageId, blockId } = pageWithBlock(ctx, vault);
    const fieldsUrl = `${API}/pages/${pageId}/databases/${blockId}/fields`;
    const rowsUrl = `${API}/pages/${pageId}/databases/${blockId}/rows`;
    await call(app, fieldsUrl, { method: 'PUT', cookie, json: { fields: FIELDS } });

    const wrongType = await call(app, rowsUrl, { cookie, json: { values: { feito: 'sim' } } });
    expect(wrongType.status).toBe(400);

    const unknownKey = await call(app, rowsUrl, { cookie, json: { values: { outro: 'x' } } });
    expect(unknownKey.status).toBe(400);
  });
});

describe('bloco inexistente e tipo errado', () => {
  it('bloco que nÃ£o estÃ¡ no documento dÃ¡ 404; bloco de outro tipo dÃ¡ 400', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const { pageId, paragraphId } = pageWithBlock(ctx, vault);

    const missing = await call(app, `${API}/pages/${pageId}/databases/${MISSING_ID}/fields`, {
      cookie,
    });
    expect(missing.status).toBe(404);
    expect((await readError(missing)).code).toBe('not_found');

    const wrongType = await call(app, `${API}/pages/${pageId}/databases/${paragraphId}/rows`, {
      cookie,
    });
    expect(wrongType.status).toBe(400);
    expect((await readError(wrongType)).code).toBe('validation_error');
  });

  it('pÃ¡gina inexistente dÃ¡ 404, id malformado dÃ¡ 400 e sem sessÃ£o dÃ¡ 401', async () => {
    const { app, cookie } = await seeded();
    expect(
      (await call(app, `${API}/pages/${MISSING_ID}/databases/${MISSING_ID}/fields`, { cookie }))
        .status,
    ).toBe(404);
    expect(
      (await call(app, `${API}/pages/${MISSING_ID}/databases/nao-e-uuid/fields`, { cookie }))
        .status,
    ).toBe(400);
    expect(
      (await call(app, `${API}/pages/${MISSING_ID}/databases/${MISSING_ID}/fields`)).status,
    ).toBe(401);
  });

  it('escrita sem X-Cupula-Request Ã© recusada pela proteÃ§Ã£o da fase 0', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const { pageId, blockId } = pageWithBlock(ctx, vault);
    const blocked = await call(app, `${API}/pages/${pageId}/databases/${blockId}/fields`, {
      method: 'PUT',
      cookie,
      json: { fields: FIELDS },
      headers: { 'X-Cupula-Request': null },
    });
    expect(blocked.status).toBe(403);
  });
});
