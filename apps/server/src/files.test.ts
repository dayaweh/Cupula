import { readdirSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_FILE_BYTES } from '@cupula/contracts';
import { contentDisposition, PDF_CONTENT_CSP } from './routes/files.ts';
import { MAX_UPLOAD_BODY_BYTES } from './security.ts';
import { SESSION_COOKIE } from './session.ts';
import {
  API,
  call,
  cleanup,
  createHarness,
  PASSWORD,
  readError,
  readJson,
  signedIn,
  text,
} from './test-helpers.ts';
import type { RequestBody, Signed } from './test-helpers.ts';

afterEach(cleanup);

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
/** PDF mínimo válido: assinatura `%PDF-`, catálogo e `%%EOF`. Sem marcação ativa dentro. */
const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n',
  'latin1',
);
const USER_CONTENT_CSP = "sandbox; default-src 'none'; frame-ancestors 'none'";
const ACTIVE_MARKUP = '<!doctype html><script>alert(1)</script>';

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

  it('PDF sai inline, com SAMEORIGIN e frame-ancestors, mantendo o sandbox (spike P1)', async () => {
    const signed = await signedIn();
    const id = await uploadedId(await upload(signed, PDF, 'relatorio.pdf', 'application/pdf'));
    const download = await call(signed.app, `${API}/files/${id}`, { cookie: signed.cookie });
    expect(download.status).toBe(200);
    expect(download.headers.get('content-type')).toBe('application/pdf');
    expect(download.headers.get('content-disposition')).toMatch(/^inline;/);
    // Única rota com moldura liberada, e só para a própria origem.
    expect(download.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(download.headers.get('content-security-policy')).toBe(PDF_CONTENT_CSP);
    expect(download.headers.get('content-security-policy')).toContain("frame-ancestors 'self'");
    // O sandbox continua, e nunca com `allow-scripts` (contrato 6.3).
    expect(download.headers.get('content-security-policy')).toContain('sandbox');
    expect(download.headers.get('content-security-policy')).not.toContain('allow-scripts');
    expect(download.headers.get('x-content-type-options')).toBe('nosniff');
    expect(download.headers.get('cache-control')).toBe('private, no-store');
    expect(Buffer.from(await download.arrayBuffer()).equals(PDF)).toBe(true);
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
    ['GIF+HTML', Buffer.concat([Buffer.from('GIF89a'), Buffer.from(ACTIVE_MARKUP)])],
    ['PDF+HTML', Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from(ACTIVE_MARKUP)])],
    [
      'HTML em UTF-16',
      Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(ACTIVE_MARKUP, 'utf16le')]),
    ],
    [
      'WebM falso',
      Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from(ACTIVE_MARKUP)]),
    ],
  ])('S6: poliglota %s continua attachment, nunca inline', async (_label, content) => {
    const signed = await signedIn();
    // Extensão e tipo declarado dizem "imagem"; o conteúdo é binário com HTML dentro.
    const id = await uploadedId(await upload(signed, content, 'anexo.png', 'image/png'));
    const meta = await readJson(
      await call(signed.app, `${API}/files/${id}/meta`, { cookie: signed.cookie }),
    );
    expect(meta).toMatchObject({ mime: 'application/octet-stream', disposition: 'attachment' });
    const download = await call(signed.app, `${API}/files/${id}`, { cookie: signed.cookie });
    expect(download.status).toBe(200);
    expect(download.headers.get('content-type')).toBe('application/octet-stream');
    expect(download.headers.get('content-disposition')).toMatch(/^attachment;/);
    expect(download.headers.get('content-security-policy')).toBe(USER_CONTENT_CSP);
    expect(download.headers.get('x-content-type-options')).toBe('nosniff');
    // Nem o poliglota nem nada fora do PDF ganha moldura.
    expect(download.headers.get('x-frame-options')).toBe('DENY');
  });

  it('S7: SVG com script e onload nunca é inline, não vira imagem e não tem moldura', async () => {
    const signed = await signedIn();
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>';
    const id = await uploadedId(await upload(signed, svg, 'logo.png', 'image/png'));
    const meta = await readJson(
      await call(signed.app, `${API}/files/${id}/meta`, { cookie: signed.cookie }),
    );
    // Tipo pela assinatura; sem dimensões (não é raster, o editor não pode exibir como <img>).
    expect(meta).toMatchObject({
      mime: 'image/svg+xml',
      disposition: 'attachment',
      width: null,
      height: null,
    });
    const download = await call(signed.app, `${API}/files/${id}`, { cookie: signed.cookie });
    expect(download.headers.get('content-type')).toBe('image/svg+xml');
    expect(download.headers.get('content-disposition')).toMatch(/^attachment;/);
    expect(download.headers.get('content-security-policy')).toBe(USER_CONTENT_CSP);
    expect(download.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(download.headers.get('x-frame-options')).toBe('DENY');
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

  it('campo multipart desconhecido, inclusive __proto__, dá 400 (SEG-1-13)', async () => {
    const signed = await signedIn();
    for (const name of ['__proto__', 'constructor', 'campoExtra']) {
      const form = new FormData();
      form.set('file', new File(['conteúdo'], 'neutro.txt'));
      form.set(name, 'x');
      const response = await call(signed.app, `${API}/files`, {
        method: 'POST',
        cookie: signed.cookie,
        body: form,
      });
      expect(response.status, name).toBe(400);
      expect((await readError(response)).code).toBe('validation_error');
    }
  });

  it('S5: nome com </script>, CRLF, RTL e .. sai escapado e com filename* correto', async () => {
    const signed = await signedIn();
    // O nome "de exibição" traz todas as armadilhas; o cabeçalho não pode herdá-las.
    const hostil = '..\\..\\</script>\r\n\u202Egnp.exe.pdf';
    const id = await uploadedId(await upload(signed, 'conteúdo', hostil));
    const download = await call(signed.app, `${API}/files/${id}`, { cookie: signed.cookie });
    const header = download.headers.get('content-disposition') ?? '';
    // Forma exata: só ASCII imprimível no `filename=` e RFC 5987 no `filename*`.
    expect(header).toBe(
      'inline; filename="script_gnp.exe.pdf"; filename*=UTF-8\'\'script_gnp.exe.pdf',
    );
    for (const forbidden of ['<', '>', '/', '\\', '\r', '\n', '\u202E', '..', '</script>']) {
      expect(header).not.toContain(forbidden);
    }
    const star = /filename\*=UTF-8''([^;]+)$/.exec(header)?.[1] ?? '';
    expect(decodeURIComponent(star)).toBe('script_gnp.exe.pdf');
    expect(download.headers.get('set-cookie')).toBeNull();
    // O nome completo só volta no metadado para exibição (o front usa `<bdi>`/`safeName`).
    const meta = await readJson(
      await call(signed.app, `${API}/files/${id}/meta`, { cookie: signed.cookie }),
    );
    expect(text(meta.safeName)).toBe('script_gnp.exe.pdf');
    expect(text(meta.safeName)).not.toContain('</script>');

    // `..` com separadores nunca atravessa: o nome vira o último segmento.
    const traversal = await uploadedId(await upload(signed, 'conteúdo', '..\\..\\segredo.txt'));
    const traversalDownload = await call(signed.app, `${API}/files/${traversal}`, {
      cookie: signed.cookie,
    });
    expect(traversalDownload.headers.get('content-disposition')).toBe(
      'inline; filename="segredo.txt"; filename*=UTF-8\'\'segredo.txt',
    );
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

  it('S8: ../, %2e%2e, NUL e UUID maiúsculo em fileId dão 400/404 sem tocar no disco', async () => {
    const signed = await signedIn();
    // Um arquivo legítimo garante que a pasta `files/` existe e dá a linha de base.
    const legit = await uploadedId(await upload(signed, PNG, 'a.png'));
    const filesDir = path.join(signed.dataDir, 'files');
    const listing = (): string[] =>
      readdirSync(filesDir, { recursive: true })
        .map((entry) => String(entry))
        .sort();
    const before = listing();
    const getContent = vi.spyOn(signed.vault.services.files, 'getContent');

    for (const hostile of [
      '..',
      '..%2F..%2Fcupula.db',
      '%2e%2e%2f%2e%2e%2fkeystore.json',
      '..%5C..%5Cx',
      'a%00b',
      '%00',
      '01234567-89AB-7DEF-8123-456789ABCDEF',
    ]) {
      for (const suffix of ['', '/meta']) {
        const response = await call(signed.app, `${API}/files/${hostile}${suffix}`, {
          cookie: signed.cookie,
        });
        expect(response.status).toBeGreaterThanOrEqual(400);
        expect(response.status).toBeLessThan(405);
        const raw = await response.text();
        for (const leak of ['masterKey', 'SQLite format', 'root:']) {
          expect(raw).not.toContain(leak);
        }
      }
    }

    // A validação barra antes de qualquer leitura de blob.
    expect(getContent).not.toHaveBeenCalled();
    expect(listing()).toEqual(before);
    // E o caminho normal continua inteiro.
    expect(
      (await call(signed.app, `${API}/files/${legit}`, { cookie: signed.cookie })).status,
    ).toBe(200);
  });

  it('upload com pageId: prende à nota, recusa nota de outro usuário e aceita sem nota', async () => {
    // Vault próprio para ter o `userId` do dono (o setup devolve a concessão).
    const harness = createHarness();
    const grant = await harness.vault.setup(PASSWORD);
    const cookie = `${SESSION_COOKIE}=${grant.token}`;
    const ctx = harness.vault.ctx({ userId: grant.userId }, 'teste-anexo');
    const page = harness.vault.services.pages.create(ctx, { title: 'Com anexo' });

    // "Outro usuário": outro cofre, com uma nota de id válido que não é desta conta.
    const other = createHarness();
    const otherGrant = await other.vault.setup(PASSWORD);
    const otherCtx = other.vault.ctx({ userId: otherGrant.userId }, 'teste-outro');
    const foreignPage = other.vault.services.pages.create(otherCtx, { title: 'De outra pessoa' });
    other.vault.close();

    const post = (pageId?: string) => {
      const form = new FormData();
      form.set('file', new File([PNG], 'a.png'));
      if (pageId !== undefined) {
        form.set('pageId', pageId);
      }
      return call(harness.app, `${API}/files`, { method: 'POST', cookie, body: form });
    };

    const accepted = await post(page.id);
    expect(accepted.status).toBe(201);
    const filesDir = path.join(harness.dataDir, 'files');
    const listing = (): string[] =>
      readdirSync(filesDir, { recursive: true })
        .map((entry) => String(entry))
        .sort();
    const before = listing();

    // Nota de outro usuário é 404 (e não revela que existe), sem gravar blob nem linha.
    const foreign = await post(foreignPage.id);
    expect(foreign.status).toBe(404);
    expect((await readError(foreign)).code).toBe('not_found');
    expect(listing()).toEqual(before);

    // UUID válido que não é nota desta conta: mesma resposta.
    expect((await post('01234567-89ab-7def-8123-456789abcdef')).status).toBe(404);
    // Sem `pageId`, o arquivo é avulso.
    expect((await post()).status).toBe(201);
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
