import { afterEach, describe, expect, it } from 'vitest';
import { MAX_FILE_BYTES } from '@cupula/contracts';
import { contentDisposition } from './routes/files.ts';
import { MAX_UPLOAD_BODY_BYTES } from './security.ts';
import { API, call, cleanup, readError, readJson, signedIn, text } from './test-helpers.ts';
import type { RequestBody, Signed } from './test-helpers.ts';

afterEach(cleanup);

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const USER_CONTENT_CSP = "sandbox; default-src 'none'";

function upload(
  { app, cookie }: Signed,
  content: Uint8Array<ArrayBuffer> | string,
  name: string,
  declaredType = 'application/octet-stream',
): Promise<Response> {
  const form = new FormData();
  form.set('file', new File([content], name, { type: declaredType }));
  return call(app, `${API}/files`, { method: 'POST', cookie, body: form });
}

async function uploadedId(response: Response): Promise<string> {
  expect(response.status).toBe(201);
  return text((await readJson(response)).id);
}

describe('arquivos', () => {
  it('upload de PNG e download com os cabeçalhos certos', async () => {
    const signed = await signedIn();
    // O tipo declarado mente; quem decide é o conteúdo.
    const response = await upload(signed, PNG, 'foto de férias.png', 'text/html');
    expect(response.status).toBe(201);
    const meta = await readJson(response);
    expect(meta).toMatchObject({
      mime: 'image/png',
      size: PNG.length,
      originalName: 'foto de férias.png',
      disposition: 'inline',
    });
    const id = text(meta.id);

    const download = await call(signed.app, `${API}/files/${id}`, { cookie: signed.cookie });
    expect(download.status).toBe(200);
    expect(download.headers.get('content-type')).toBe('image/png');
    expect(download.headers.get('content-length')).toBe(String(PNG.length));
    expect(download.headers.get('content-security-policy')).toBe(USER_CONTENT_CSP);
    expect(download.headers.get('x-content-type-options')).toBe('nosniff');
    expect(download.headers.get('cache-control')).toBe('private, no-store');
    expect(download.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(download.headers.get('content-disposition')).toBe(
      'inline; filename="foto de f_rias.png"; filename*=UTF-8\'\'foto%20de%20f%C3%A9rias.png',
    );
    expect(Buffer.from(await download.arrayBuffer()).equals(PNG)).toBe(true);

    const metaAgain = await call(signed.app, `${API}/files/${id}/meta`, { cookie: signed.cookie });
    expect(await readJson(metaAgain)).toEqual(meta);
  });

  it('texto puro sai inline com charset', async () => {
    const signed = await signedIn();
    const id = await uploadedId(await upload(signed, 'anotação simples', 'nota.txt'));
    const download = await call(signed.app, `${API}/files/${id}`, { cookie: signed.cookie });
    expect(download.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(download.headers.get('content-disposition')).toMatch(/^inline;/);
    expect(await download.text()).toBe('anotação simples');
  });

  it.each([
    ['HTML', '<!doctype html><html><script>alert(1)</script></html>', 'pagina.png', 'text/html'],
    [
      'SVG',
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      'imagem.png',
      'image/svg+xml',
    ],
  ])('%s volta como attachment, com CSP sandbox', async (_label, content, name, mime) => {
    const signed = await signedIn();
    // Extensão e tipo declarado dizem "imagem"; o conteúdo é documento ativo.
    const id = await uploadedId(await upload(signed, content, name, 'image/png'));
    const download = await call(signed.app, `${API}/files/${id}`, { cookie: signed.cookie });
    expect(download.status).toBe(200);
    expect(download.headers.get('content-type')).toBe(mime);
    expect(download.headers.get('content-disposition')).toMatch(/^attachment;/);
    expect(download.headers.get('content-security-policy')).toBe(USER_CONTENT_CSP);
    expect(download.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it.each([
    ['../../etc/passwd'],
    ['..\\..\\windows\\system32\\config'],
    ['relatorio"; filename="evil.exe'],
    ['linha1\r\nSet-Cookie: x=1\r\n.txt'],
    ['a\nb.txt'],
    ['nome%22%0d%0a.txt'],
  ])('nome hostil %j não aparece cru no Content-Disposition', async (name) => {
    const signed = await signedIn();
    const form = new FormData();
    form.set('file', new File(['conteúdo'], 'neutro.txt'));
    form.set('originalName', name);
    const id = await uploadedId(
      await call(signed.app, `${API}/files`, { method: 'POST', cookie: signed.cookie, body: form }),
    );
    const download = await call(signed.app, `${API}/files/${id}`, { cookie: signed.cookie });
    const header = download.headers.get('content-disposition') ?? '';
    // Exatamente a forma `tipo; filename="..."; filename*=UTF-8''...`, sem nada injetado.
    expect(header).toMatch(
      /^inline; filename="[^"\\\r\n/]*"; filename\*=UTF-8''[A-Za-z0-9._~%-]+$/,
    );
    expect(header).not.toMatch(/[\r\n]/);
    expect(header).not.toContain('..');
    expect(header).not.toContain('/');
    expect(header).not.toContain('\\');
    expect(download.headers.get('set-cookie')).toBeNull();
  });

  it('nome hostil vindo do próprio campo do multipart também é saneado', async () => {
    const signed = await signedIn();
    const id = await uploadedId(await upload(signed, 'conteúdo', '../../etc/pass"wd\n.txt'));
    const download = await call(signed.app, `${API}/files/${id}`, { cookie: signed.cookie });
    const header = download.headers.get('content-disposition') ?? '';
    expect(header).toMatch(
      /^inline; filename="[^"\\\r\n/]*"; filename\*=UTF-8''[A-Za-z0-9._~%-]+$/,
    );
    expect(header).not.toContain('..');
  });

  it('o cabeçalho de reserva nunca leva aspas, barra invertida ou não ASCII', () => {
    const header = contentDisposition({
      disposition: 'attachment',
      safeName: 'a"b\\c é (1)\'.txt',
    });
    expect(header).toBe(
      "attachment; filename=\"a_b_c _ (1)'.txt\"; filename*=UTF-8''a%22b%5Cc%20%C3%A9%20%281%29%27.txt",
    );
  });

  it('arquivo acima do limite dá 413', async () => {
    const signed = await signedIn();

    // Tamanho declarado acima do teto: recusado antes de ler o corpo.
    const form = new FormData();
    form.set('file', new File(['x'], 'pequeno.txt'));
    const declared = await call(signed.app, `${API}/files`, {
      method: 'POST',
      cookie: signed.cookie,
      body: form,
      headers: { 'Content-Length': String(MAX_UPLOAD_BODY_BYTES + 1) },
    });
    expect(declared.status).toBe(413);
    expect((await readError(declared)).code).toBe('payload_too_large');

    // Um byte acima de 50 MiB cabe na margem do multipart, e o domínio recusa.
    const tooBig = await upload(
      signed,
      new Uint8Array(MAX_FILE_BYTES + 1).fill(0x61),
      'grande.txt',
    );
    expect(tooBig.status).toBe(413);
    expect((await readError(tooBig)).code).toBe('payload_too_large');

    // Corpo sem Content-Length acima do teto: a leitura é interrompida.
    const huge = await upload(
      signed,
      new Uint8Array(MAX_UPLOAD_BODY_BYTES + 1024).fill(0x61),
      'enorme.txt',
    );
    expect(huge.status).toBe(413);
  }, 60_000);

  it('id inexistente dá 404; id com .. ou malformado dá 400', async () => {
    const { app, cookie } = await signedIn();
    const missing = '01234567-89ab-7def-8123-456789abcdef';
    for (const suffix of ['', '/meta']) {
      const response = await call(app, `${API}/files/${missing}${suffix}`, { cookie });
      expect(response.status).toBe(404);
      expect((await readError(response)).code).toBe('not_found');
    }
    expect((await call(app, `${API}/files/${missing}`, { method: 'DELETE', cookie })).status).toBe(
      404,
    );

    for (const id of [
      '..',
      '..%2F..%2Fkeystore.json',
      '%2e%2e%2fcupula.db',
      '..%5C..%5Cx',
      'abc',
    ]) {
      const response = await call(app, `${API}/files/${id}/meta`, { cookie });
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.status).toBeLessThan(405);
      expect(await response.text()).not.toContain('masterKey');
    }
    for (const id of ['..%2F..%2Fkeystore.json', '..%5C..%5Cx', 'abc']) {
      expect((await call(app, `${API}/files/${id}`, { cookie })).status).toBe(400);
    }
  });

  it('exclusão lógica: depois dela o arquivo não é mais servido', async () => {
    const signed = await signedIn();
    const id = await uploadedId(await upload(signed, PNG, 'a.png'));
    const removed = await call(signed.app, `${API}/files/${id}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(removed.status).toBe(200);
    expect((await call(signed.app, `${API}/files/${id}`, { cookie: signed.cookie })).status).toBe(
      404,
    );
  });

  it('upload inválido: sem arquivo, vazio, campo extra, tipo errado, sem sessão', async () => {
    const { app, cookie } = await signedIn();
    const post = (body: RequestBody, headers: Record<string, string> = {}) =>
      call(app, `${API}/files`, { method: 'POST', cookie, body, headers });

    const noFile = new FormData();
    noFile.set('originalName', 'x.txt');
    expect((await post(noFile)).status).toBe(400);

    const textField = new FormData();
    textField.set('file', 'isto é texto, não arquivo');
    expect((await post(textField)).status).toBe(400);

    const two = new FormData();
    two.append('file', new File(['a'], 'a.txt'));
    two.append('file', new File(['b'], 'b.txt'));
    expect((await post(two)).status).toBe(400);

    const empty = new FormData();
    empty.set('file', new File([], 'vazio.txt'));
    expect((await post(empty)).status).toBe(400);

    const extra = new FormData();
    extra.set('file', new File(['a'], 'a.txt'));
    extra.set('caminho', 'C:/Windows');
    expect((await post(extra)).status).toBe(400);

    expect((await post(JSON.stringify({}), { 'Content-Type': 'application/json' })).status).toBe(
      415,
    );
    expect((await post('lixo', { 'Content-Type': 'multipart/form-data; boundary=x' })).status).toBe(
      400,
    );

    const valid = new FormData();
    valid.set('file', new File(['a'], 'a.txt'));
    expect((await call(app, `${API}/files`, { method: 'POST', body: valid })).status).toBe(401);
  });
});
