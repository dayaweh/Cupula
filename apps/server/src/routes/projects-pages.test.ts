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

/**
 * Testes HTTP da nota de projeto compartilhada (contrato da fase 6, seções 4.5, 5.5 e 9.3 C2).
 *
 * A sessão do cofre é de um usuário só, então as rotas provam o caminho do **dono** da cúpula:
 * a nota ligada ao projeto é lida e escrita pelas rotas de página, versões, anexo, capa e
 * `export.md`, e volta a ser pessoal quando o projeto é apagado. A matriz de papéis com
 * usuário sintético (viewer/editor e o 404 do não-membro) é provada em `pages-cupola.test.ts`
 * e em `projects.test.ts` (9.3).
 */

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

/** PNG de 1×1 para a capa: só imagem é aceita em `coverFileId` (fase 1, 4.5). */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/** Envia um texto como anexo da nota, pelo multipart da rota de arquivos. */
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

/** Envia a capa da nota (imagem) pelo mesmo multipart, com `pageId`. */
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

    // O projeto aponta para a nota e o detalhe já devolve o papel de quem pediu.
    expect(project).toMatchObject({
      pageId: noteId,
      note: { pageId: noteId, title: 'Reforma da cozinha', deletedAt: null, myRole: 'owner' },
    });

    // `GET /pages/:id` abre a nota de cúpula e devolve a cúpula e o papel (5.5).
    const detail = await readJson(
      await call(signed.app, `${API}/pages/${noteId}`, { cookie: signed.cookie }),
    );
    expect(detail).toMatchObject({ id: noteId, cupolaId, myRole: 'owner' });

    // A lista pessoal continua só pessoal: a nota não aparece na árvore (4.5).
    const tree = await readItems(await call(signed.app, `${API}/pages`, { cookie: signed.cookie }));
    expect(tree.map((page) => page.id)).not.toContain(noteId);

    // Metadados e conteúdo são escrita de página (o dono da cúpula escreve).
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

    // Versões: criar e listar pela nota de cúpula (5.5).
    const version = await call(signed.app, `${API}/pages/${noteId}/versions`, {
      cookie: signed.cookie,
      json: { label: 'Antes da obra' },
    });
    expect(version.status).toBe(201);
    const versions = await readItems(
      await call(signed.app, `${API}/pages/${noteId}/versions`, { cookie: signed.cookie }),
    );
    expect(versions.map((item) => item.label)).toContain('Antes da obra');

    // Anexo: o upload com `pageId` grava sob o dono dos dados e a nota o cita (4.5).
    const file = await uploadAttachment(signed, noteId);
    const fileId = text(file.id);
    expect(file).toMatchObject({ originalName: 'cronograma.txt' });
    const download = await call(signed.app, `${API}/files/${fileId}`, { cookie: signed.cookie });
    expect(download.status).toBe(200);
    expect(await download.text()).toBe('cronograma');
    expect(
      (await call(signed.app, `${API}/files/${fileId}/meta`, { cookie: signed.cookie })).status,
    ).toBe(200);

    // Capa: mesma escrita da página; o detalhe devolve o arquivo escolhido.
    const coverFile = await uploadCover(signed, noteId);
    const cover = await call(signed.app, `${API}/pages/${noteId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { coverFileId: text(coverFile.id) },
    });
    expect(cover.status).toBe(200);
    expect(await readJson(cover)).toMatchObject({ coverFileId: text(coverFile.id) });

    // Exportação em Markdown segue a leitura da página (4.5).
    const exported = await call(signed.app, `${API}/pages/${noteId}/export.md`, {
      cookie: signed.cookie,
    });
    expect(exported.status).toBe(200);
    expect(exported.headers.get('content-type')).toContain('text/markdown');
    expect(await exported.text()).toContain('Reforma — nota do projeto');

    // O autocomplete da nota de cúpula resolve dentro da cúpula (5.5).
    const targets = await readItems(
      await call(signed.app, `${API}/pages/link-targets?q=reforma&cupolaId=${cupolaId}`, {
        cookie: signed.cookie,
      }),
    );
    expect(targets.map((item) => item.id)).toEqual([noteId]);

    // O `[[ ]]` da nota não atravessa para a árvore pessoal: sem `cupolaId` ela não aparece.
    const personalTargets = await readItems(
      await call(signed.app, `${API}/pages/link-targets?q=reforma`, { cookie: signed.cookie }),
    );
    expect(personalTargets.map((item) => item.id)).not.toContain(noteId);

    // Favorito e "mover" são pessoais: a nota de cúpula é plana e recusa os dois (4.5).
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

    // Apagar o projeto devolve a nota ao estado pessoal, sem apagar conteúdo (2.2 e 5.3).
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
    // A versão e o anexo continuam lá depois de a nota voltar a ser pessoal.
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
