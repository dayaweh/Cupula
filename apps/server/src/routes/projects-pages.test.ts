import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  API,
  call,
  cleanup,
  readError,
  readItems,
  readJson,
  signedIn,
  text,
} from '../test-helpers.ts';
import type { Signed } from '../test-helpers.ts';

afterEach(cleanup);

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';

async function createCupola(signed: Signed, name = 'Casa'): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/cupolas`, {
    cookie: signed.cookie,
    json: { name },
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

async function createPage(signed: Signed, title: string): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/pages`, {
    cookie: signed.cookie,
    json: { title },
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

async function createProject(
  signed: Signed,
  body: Readonly<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/projects`, { cookie: signed.cookie, json: body });
  expect(response.status).toBe(201);
  return readJson(response);
}

function emptyDoc(): Record<string, unknown> {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: randomUUID() },
        content: [{ type: 'text', text: 'Piso, bancada e armários.' }],
      },
    ],
  };
}

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

async function uploadAttachment(
  signed: Signed,
  pageId: string,
  contents = 'cronograma',
): Promise<Record<string, unknown>> {
  const form = new FormData();
  form.set('file', new Blob([contents], { type: 'text/plain' }), 'cronograma.txt');
  form.set('pageId', pageId);
  const response = await call(signed.app, `${API}/files`, {
    method: 'POST',
    cookie: signed.cookie,
    body: form,
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

async function uploadCover(signed: Signed, pageId: string): Promise<Record<string, unknown>> {
  const form = new FormData();
  form.set('file', new Blob([PNG], { type: 'image/png' }), 'capa.png');
  form.set('pageId', pageId);
  const response = await call(signed.app, `${API}/files`, {
    method: 'POST',
    cookie: signed.cookie,
    body: form,
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

describe('nota de projeto compartilhada pelas rotas (4.5 e 5.5)', () => {
  it('liga a nota, lê pelo papel do dono, salva conteúdo, versão, anexo, capa e export.md', async () => {
    const signed = await signedIn();
    const cupolaId = text((await createCupola(signed)).id);
    const note = await createPage(signed, 'Reforma da cozinha');
    const noteId = text(note.id);
    const project = await createProject(signed, {
      cupolaId,
      name: 'Reforma da cozinha',
      pageId: noteId,
      palette: 'amber',
    });
    const projectId = text(project.id);

    expect(project).toMatchObject({
      pageId: noteId,
      note: { pageId: noteId, title: 'Reforma da cozinha', deletedAt: null, myRole: 'owner' },
    });

    const detail = await readJson(
      await call(signed.app, `${API}/pages/${noteId}`, { cookie: signed.cookie }),
    );
    expect(detail).toMatchObject({ id: noteId, cupolaId, myRole: 'owner' });

    const tree = await readItems(await call(signed.app, `${API}/pages`, { cookie: signed.cookie }));
    expect(tree.map((page) => page.id)).not.toContain(noteId);

    const renamed = await call(signed.app, `${API}/pages/${noteId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { title: 'Reforma — nota do projeto' },
    });
    expect(renamed.status).toBe(200);
    expect(await readJson(renamed)).toMatchObject({ title: 'Reforma — nota do projeto' });

    const saved = await call(signed.app, `${API}/pages/${noteId}/content`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: detail.revision, doc: emptyDoc() },
    });
    expect(saved.status).toBe(200);
    expect(await readJson(saved)).toMatchObject({ revision: Number(detail.revision) + 1 });

    const version = await call(signed.app, `${API}/pages/${noteId}/versions`, {
      cookie: signed.cookie,
      json: { label: 'Antes da obra' },
    });
    expect(version.status).toBe(201);
    const versions = await readItems(
      await call(signed.app, `${API}/pages/${noteId}/versions`, { cookie: signed.cookie }),
    );
    expect(versions.map((item) => item.label)).toContain('Antes da obra');

    const file = await uploadAttachment(signed, noteId);
    const fileId = text(file.id);
    expect(file).toMatchObject({ originalName: 'cronograma.txt' });
    const download = await call(signed.app, `${API}/files/${fileId}`, { cookie: signed.cookie });
    expect(download.status).toBe(200);
    expect(await download.text()).toBe('cronograma');
    expect(
      (await call(signed.app, `${API}/files/${fileId}/meta`, { cookie: signed.cookie })).status,
    ).toBe(200);

    const coverFile = await uploadCover(signed, noteId);
    const cover = await call(signed.app, `${API}/pages/${noteId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { coverFileId: text(coverFile.id) },
    });
    expect(cover.status).toBe(200);
    expect(await readJson(cover)).toMatchObject({ coverFileId: text(coverFile.id) });

    const exported = await call(signed.app, `${API}/pages/${noteId}/export.md`, {
      cookie: signed.cookie,
    });
    expect(exported.status).toBe(200);
    expect(exported.headers.get('content-type')).toContain('text/markdown');
    expect(await exported.text()).toContain('Reforma — nota do projeto');

    const targets = await readItems(
      await call(signed.app, `${API}/pages/link-targets?q=reforma&cupolaId=${cupolaId}`, {
        cookie: signed.cookie,
      }),
    );
    expect(targets.map((item) => item.id)).toEqual([noteId]);

    const personalTargets = await readItems(
      await call(signed.app, `${API}/pages/link-targets?q=reforma`, { cookie: signed.cookie }),
    );
    expect(personalTargets.map((item) => item.id)).not.toContain(noteId);

    const favorite = await call(signed.app, `${API}/pages/${noteId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { isFavorite: true },
    });
    expect(favorite.status).toBe(409);
    const moved = await call(signed.app, `${API}/pages/${noteId}/move`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { parentId: null, position: 0 },
    });
    expect(moved.status).toBe(409);

    expect(
      (
        await call(signed.app, `${API}/projects/${projectId}`, {
          method: 'DELETE',
          cookie: signed.cookie,
        })
      ).status,
    ).toBe(200);
    expect(
      (await call(signed.app, `${API}/projects/${projectId}`, { cookie: signed.cookie })).status,
    ).toBe(404);
    const returned = await readJson(
      await call(signed.app, `${API}/pages/${noteId}`, { cookie: signed.cookie }),
    );
    expect(returned).toMatchObject({ id: noteId, cupolaId: null, myRole: null });
    expect(
      (
        await readItems(
          await call(signed.app, `${API}/pages/${noteId}/versions`, { cookie: signed.cookie }),
        )
      ).length,
    ).toBeGreaterThan(0);
    expect(
      (await call(signed.app, `${API}/files/${fileId}`, { cookie: signed.cookie })).status,
    ).toBe(200);
  });

  it('nota inexistente responde 404 nas rotas de página, versão, anexo e exportação', async () => {
    const signed = await signedIn();
    const cases: readonly (readonly [string, string, Record<string, unknown> | undefined])[] = [
      ['GET', `/pages/${MISSING_ID}`, undefined],
      ['PATCH', `/pages/${MISSING_ID}`, { title: 'x' }],
      ['PATCH', `/pages/${MISSING_ID}/content`, { baseRevision: 1, doc: emptyDoc() }],
      ['GET', `/pages/${MISSING_ID}/versions`, undefined],
      ['POST', `/pages/${MISSING_ID}/versions`, {}],
      ['GET', `/pages/${MISSING_ID}/backlinks`, undefined],
      ['GET', `/pages/${MISSING_ID}/attached`, undefined],
      ['GET', `/pages/${MISSING_ID}/export.md`, undefined],
      ['DELETE', `/pages/${MISSING_ID}`, undefined],
      ['POST', `/pages/${MISSING_ID}/restore`, undefined],
      ['DELETE', `/pages/${MISSING_ID}/purge`, undefined],
      ['GET', `/files/${MISSING_ID}`, undefined],
      ['GET', `/files/${MISSING_ID}/meta`, undefined],
      ['DELETE', `/files/${MISSING_ID}`, undefined],
    ];
    for (const [method, route, body] of cases) {
      const response = await call(signed.app, `${API}${route}`, {
        method,
        cookie: signed.cookie,
        ...(body === undefined ? {} : { json: body }),
      });
      expect([route, response.status]).toEqual([route, 404]);
      expect((await readError(response)).code).toBe('not_found');
    }
  });
});
