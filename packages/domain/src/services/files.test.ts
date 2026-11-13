import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_FILE_BYTES } from '@cupula/contracts';
import type { Ctx } from '../ctx.ts';
import { IntegrityError, NotFoundError, PayloadTooLargeError, ValidationError } from '../errors.ts';
import { cleanup, openVault } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { detectMime, dispositionFor, sanitizeFileName } from './file-type.ts';
import type { FilesService } from './files.ts';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'latin1');
const HTML = Buffer.from('<!DOCTYPE html><html><body><script>alert(1)</script></body></html>');
const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><circle r="1"/></svg>',
);

let env: OpenVault;
let ctx: Ctx;
let files: FilesService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  files = env.vault.services.files;
});

afterEach(cleanup);

function blobPath(id: string): string {
  return path.join(env.dataDir, 'files', id.slice(0, 2), id);
}

describe('detecção de tipo', () => {
  it('usa os magic bytes e ignora a extensão', async () => {
    const meta = await files.upload(ctx, { bytes: PNG, originalName: 'inofensivo.txt' });
    expect(meta).toMatchObject({ mime: 'image/png', disposition: 'inline', size: PNG.length });
    const fake = await files.upload(ctx, {
      bytes: Buffer.from('só um texto'),
      originalName: 'foto.png',
    });
    expect(fake).toMatchObject({ mime: 'text/plain', disposition: 'inline' });
  });

  it('HTML e SVG vão como attachment, com qualquer nome', async () => {
    for (const [bytes, name, mime] of [
      [HTML, 'pagina.html', 'text/html'],
      [HTML, 'foto.png', 'text/html'],
      [SVG, 'imagem.svg', 'image/svg+xml'],
      [SVG, 'notas.txt', 'image/svg+xml'],
      [Buffer.from('texto <ScRiPt >alert(1)</script>'), 'a.txt', 'text/html'],
      [Buffer.from('\ufeff  <?xml version="1.0"?><a/>'), 'a.txt', 'application/xml'],
    ] as const) {
      const meta = await files.upload(ctx, { bytes, originalName: name });
      expect(meta.disposition).toBe('attachment');
      expect(meta.mime).toBe(mime);
      expect((await files.getContent(ctx, meta.id)).disposition).toBe('attachment');
    }
  });

  it('binário sem assinatura é octet-stream; PDF é inline', async () => {
    expect(await detectMime(Buffer.from([0x00, 0x01, 0x02, 0xff, 0xfe]))).toBe(
      'application/octet-stream',
    );
    expect(await detectMime(Buffer.from([0xc3, 0x28, 0x41]))).toBe('application/octet-stream');
    expect(await detectMime(Buffer.from('linha 1\r\n\tlinha 2 — ação'))).toBe('text/plain');
    expect(await detectMime(PDF)).toBe('application/pdf');
    expect(dispositionFor('application/pdf')).toBe('inline');
    expect(dispositionFor('audio/mpeg')).toBe('inline');
    expect(dispositionFor('video/mp4')).toBe('inline');
    expect(dispositionFor('application/octet-stream')).toBe('attachment');
    expect(dispositionFor('application/zip')).toBe('attachment');
    expect(dispositionFor('application/xhtml+xml')).toBe('attachment');
    expect(dispositionFor('text/javascript')).toBe('attachment');
  });
});

describe('nomes hostis', () => {
  it.each([
    ['../../x', 'x'],
    ['..\\..\\windows\\system32\\cfg.ini', 'cfg.ini'],
    ['C:\\Users\\a\\b.txt', 'b.txt'],
    ['a\u0000b', 'ab'],
    ['a\r\nSet-Cookie: x=1', 'aSet-Cookie_ x=1'],
    ['"; filename=x', '_ filename=x'],
    ['   ', 'arquivo'],
    ['', 'arquivo'],
    ['..', 'arquivo'],
    ['.', 'arquivo'],
    ['/', 'arquivo'],
    ['.htaccess', 'htaccess'],
    ['fatura\u202Efdp.exe', 'faturafdp.exe'],
    ['relatório final.pdf', 'relatório final.pdf'],
    ['CON', '_CON'],
    ['nul.txt', '_nul.txt'],
  ])('%j vira %j', (input, expected) => {
    expect(sanitizeFileName(input)).toBe(expected);
  });

  it('limita o tamanho preservando a extensão', () => {
    const safe = sanitizeFileName(`${'a'.repeat(1000)}.pdf`);
    expect(safe).toHaveLength(200);
    expect(safe.endsWith('.pdf')).toBe(true);
    expect(sanitizeFileName('b'.repeat(1000))).toHaveLength(200);
  });

  it('o nome saneado nunca tem caminho, controle ou aspas', async () => {
    for (const name of [
      '../../x',
      'a\u0000b',
      '"; filename=x',
      'a'.repeat(1000),
      '   ',
      '..\\..\\boot.ini',
      'x\r\ny',
    ]) {
      const meta = await files.upload(ctx, { bytes: PNG, originalName: name });
      const { safeName } = await files.getContent(ctx, meta.id);
      expect(safeName).toBe(meta.safeName);
      expect(safeName).not.toMatch(/[/\\"\p{Cc}]/u);
      expect(safeName).not.toContain('..');
      expect(safeName.length).toBeGreaterThan(0);
      expect(safeName.length).toBeLessThanOrEqual(200);
      expect(meta.originalName.length).toBeLessThanOrEqual(512);
      expect(meta.originalName).not.toMatch(/\p{Cc}/u);
    }
    // O nome nunca chega ao disco: lá só existem ids.
    const onDisk = readdirSync(path.join(env.dataDir, 'files'), { recursive: true }).map(String);
    expect(onDisk.every((entry) => /^[0-9a-f]{2}([/\\][0-9a-f-]{36})?$/.test(entry))).toBe(true);
  });
});

describe('armazenamento', () => {
  it('ida e volta, com SHA-256 do conteúdo em claro', async () => {
    const bytes = Buffer.from('conteúdo muito secreto do diário '.repeat(50));
    const meta = await files.upload(ctx, { bytes, originalName: 'diário.txt' });
    expect(meta.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(files.getMeta(ctx, meta.id)).toEqual(meta);

    const content = await files.getContent(ctx, meta.id);
    expect(content.bytes.equals(bytes)).toBe(true);
    expect(content).toMatchObject({
      mime: 'text/plain',
      size: bytes.length,
      safeName: 'diário.txt',
      disposition: 'inline',
    });
  });

  it('aceita Uint8Array que é uma fatia de um buffer maior', async () => {
    const big = new Uint8Array(100).fill(65);
    const slice = big.subarray(10, 20);
    const meta = await files.upload(ctx, { bytes: slice, originalName: 'a.txt' });
    expect(meta.size).toBe(10);
    expect((await files.getContent(ctx, meta.id)).bytes.toString()).toBe('AAAAAAAAAA');
  });

  it('o blob no disco não contém o conteúdo em claro', async () => {
    const marker = 'MARCADOR-EM-CLARO-1234567890';
    const bytes = Buffer.from(marker.repeat(20));
    const meta = await files.upload(ctx, { bytes, originalName: 'segredo.txt' });
    const blob = readFileSync(blobPath(meta.id));
    expect(blob.includes(marker)).toBe(false);
    expect(blob.includes('segredo.txt')).toBe(false);
    // versão(1) + iv(12) + tag(16) + conteúdo cifrado.
    expect(blob.length).toBe(bytes.length + 29);
  });

  it('conteúdo adulterado no disco falha ao ler', async () => {
    const meta = await files.upload(ctx, { bytes: PNG, originalName: 'a.png' });
    const target = blobPath(meta.id);
    const blob = readFileSync(target);
    blob[blob.length - 1] = (blob[blob.length - 1] ?? 0) ^ 0xff;
    writeFileSync(target, blob);
    await expect(files.getContent(ctx, meta.id)).rejects.toBeInstanceOf(IntegrityError);
  });

  it('blob de um arquivo não serve para outro (AAD = id)', async () => {
    const a = await files.upload(ctx, { bytes: Buffer.from('arquivo A'), originalName: 'a.txt' });
    const b = await files.upload(ctx, { bytes: Buffer.from('arquivo B'), originalName: 'b.txt' });
    writeFileSync(blobPath(b.id), readFileSync(blobPath(a.id)));
    await expect(files.getContent(ctx, b.id)).rejects.toBeInstanceOf(IntegrityError);
  });

  it('recusa arquivo acima do limite e arquivo vazio, sem deixar blob', async () => {
    await expect(
      files.upload(ctx, { bytes: Buffer.alloc(MAX_FILE_BYTES + 1), originalName: 'grande.bin' }),
    ).rejects.toBeInstanceOf(PayloadTooLargeError);
    await expect(
      files.upload(ctx, { bytes: Buffer.alloc(0), originalName: 'vazio.txt' }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(readdirSync(env.dataDir)).not.toContain('files');
  });

  it('exclusão é lógica: some das leituras, o blob fica, e dá para desfazer', async () => {
    const meta = await files.upload(ctx, { bytes: PNG, originalName: 'a.png' });
    files.delete(ctx, meta.id);
    expect(() => files.getMeta(ctx, meta.id)).toThrow(NotFoundError);
    await expect(files.getContent(ctx, meta.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(() => {
      files.delete(ctx, meta.id);
    }).toThrow(NotFoundError);
    expect(readFileSync(blobPath(meta.id)).length).toBeGreaterThan(0);

    const { activity } = env.vault.services;
    const removed = activity.list(ctx, { limit: 10, entityId: meta.id }).items[0];
    activity.undo(ctx, removed?.id ?? '');
    expect((await files.getContent(ctx, meta.id)).bytes.equals(PNG)).toBe(true);
  });

  it('o histórico do upload não guarda o conteúdo', async () => {
    const marker = 'CONTEUDO-QUE-NAO-PODE-VAZAR';
    const meta = await files.upload(ctx, { bytes: Buffer.from(marker), originalName: 'a.txt' });
    const entries = env.vault.services.activity.list(ctx, { limit: 10, entityId: meta.id }).items;
    expect(entries).toHaveLength(1);
    expect(JSON.stringify(entries)).not.toContain(marker);
  });
});
