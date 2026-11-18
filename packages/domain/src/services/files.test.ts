import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  activityLog,
  attachments,
  files as filesTable,
  newId,
  noteDbRows,
  pageContents,
  pageVersions,
  pages,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { MAX_ATTACHMENTS_PER_PAGE, MAX_FILE_BYTES, NOTE_LIMITS } from '@cupula/contracts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import {
  ConflictError,
  IntegrityError,
  NotFoundError,
  PayloadTooLargeError,
  ValidationError,
} from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import {
  detectMime,
  dispositionFor,
  extractIndexedText,
  MAX_EXTRACTED_TEXT_CHARS,
  MAX_TEXT_EXTRACTION_BYTES,
  sanitizeFileName,
} from './file-type.ts';
import type { FilesService } from './files.ts';
import {
  createFilesOrphansJob,
  createNotesPurgeDeletedJob,
  FILES_ORPHANS_JOB_KIND,
  NOTES_TRASH_RETENTION_MS,
} from './files-jobs.ts';
import type { JobRun } from '../scheduler.ts';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'latin1');
const HTML = Buffer.from('<!DOCTYPE html><html><body><script>alert(1)</script></body></html>');
const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><circle r="1"/></svg>',
);
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

/** JPEG 3×2 montado só com os marcadores que `image-size` lê (SOI, APP0, SOF0, EOI). */
const JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x02, 0x00, 0x03, 0x03, 0x01, 0x22,
  0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9,
]);

function u32(value: number): Buffer {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32BE(value, 0);
  return buffer;
}

function box(type: string, payload: Buffer): Buffer {
  const buffer = Buffer.alloc(8 + payload.length);
  buffer.writeUInt32BE(8 + payload.length, 0);
  buffer.write(type, 4, 'latin1');
  payload.copy(buffer, 8);
  return buffer;
}

/** WebP VP8X 7×5, com só o cabeçalho. */
const WEBP = Buffer.alloc(30);
WEBP.write('RIFF', 0, 'latin1');
WEBP.writeUInt32LE(22, 4);
WEBP.write('WEBP', 8, 'latin1');
WEBP.write('VP8X', 12, 'latin1');
WEBP.writeUInt32LE(10, 16);
WEBP[20] = 0;
WEBP.writeUIntLE(7 - 1, 24, 3);
WEBP.writeUIntLE(5 - 1, 27, 3);

/** AVIF 320×200: ftyp + meta/iprp/ipco/ispe, que é o caminho lido pelo `image-size`. */
const AVIF = Buffer.concat([
  box(
    'ftyp',
    Buffer.concat([
      Buffer.from('avif', 'latin1'),
      u32(0),
      Buffer.from('avif', 'latin1'),
      Buffer.from('mif1', 'latin1'),
    ]),
  ),
  box(
    'meta',
    Buffer.concat([
      Buffer.alloc(4),
      box('iprp', box('ipco', box('ispe', Buffer.concat([Buffer.alloc(4), u32(320), u32(200)])))),
    ]),
  ),
]);

/** PNG de 10 000×5 000 = 50 MP: só a assinatura e o IHDR, o bastante para a recusa. */
const BIG_PNG = Buffer.alloc(24);
Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(BIG_PNG, 0);
BIG_PNG.writeUInt32BE(13, 8);
BIG_PNG.write('IHDR', 12, 'latin1');
BIG_PNG.writeUInt32BE(10_000, 16);
BIG_PNG.writeUInt32BE(5_000, 20);

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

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

async function withDb<T>(run: (db: DatabaseHandle['db']) => T): Promise<T> {
  const handle = await rawHandle(env.dataDir);
  try {
    return run(handle.db);
  } finally {
    handle.close();
  }
}

async function fileRow(id: string) {
  const handle = await rawHandle(env.dataDir);
  try {
    return handle.db.select().from(filesTable).where(eq(filesTable.id, id)).get();
  } finally {
    handle.close();
  }
}

interface PageInsertOptions {
  readonly parentId?: string | null;
  readonly deletedAt?: number | null;
}

function insertPage(db: DatabaseHandle['db'], id: string, options: PageInsertOptions = {}): void {
  const now = env.clock.now();
  db.insert(pages)
    .values({
      id,
      userId: env.grant.userId,
      createdAt: now,
      updatedAt: now,
      deletedAt: options.deletedAt ?? null,
      parentId: options.parentId ?? null,
      title: 'Nota',
      titleKey: 'nota',
      position: 0,
    })
    .run();
}

/** Blob no disco sem linha em `files`, como o de um upload interrompido. */
function writeOrphanBlob(): string {
  const key = newId();
  const target = blobPath(key);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, Buffer.from(`órfão ${key}`));
  return key;
}

function setBlobAge(key: string, ageMs: number): void {
  const when = new Date(env.clock.now() - ageMs);
  utimesSync(blobPath(key), when, when);
}

function jobRun(kind: string): JobRun {
  return { id: newId(), kind, userId: env.grant.userId, payload: null, attempts: 1 };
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

  it('upload binário continua desfazível; o de texto não guarda conteúdo no histórico', async () => {
    const binary = await files.upload(ctx, { bytes: PNG, originalName: 'a.png' });
    const { activity } = env.vault.services;
    const binaryEntry = activity.list(ctx, { limit: 10, entityId: binary.id }).items[0];
    expect(binaryEntry?.undoable).toBe(true);
    activity.undo(ctx, binaryEntry?.id ?? '');
    expect(() => files.getMeta(ctx, binary.id)).toThrow(NotFoundError);

    const marker = 'MARCADOR-QUE-NAO-VAI-PARA-O-LOG';
    const text = await files.upload(ctx, { bytes: Buffer.from(marker), originalName: 'a.txt' });
    const textEntry = activity.list(ctx, { limit: 10, entityId: text.id }).items[0];
    expect(JSON.stringify(textEntry)).not.toContain(marker);
    // Sem o texto no retrato, o desfazer do upload não é oferecido (o binário continua).
    expect(textEntry?.undoable).toBe(false);
    expect(() => activity.undo(ctx, textEntry?.id ?? '')).toThrow(ValidationError);
  });

  it('exclusão de arquivo de texto não leva o texto ao histórico e continua desfazível (SEG-1-01)', async () => {
    const marker = 'TEXTO-APAGADO-QUE-NAO-PODE-FICAR-NO-LOG';
    const meta = await files.upload(ctx, {
      bytes: Buffer.from(`linha 1\n${marker}\nlinha 3`),
      originalName: 'diario.txt',
    });
    files.delete(ctx, meta.id);

    const { activity } = env.vault.services;
    const entry = activity.list(ctx, { limit: 10, entityType: 'file', entityId: meta.id }).items[0];
    expect(entry?.action).toBe('delete');
    expect(JSON.stringify(entry)).not.toContain(marker);
    expect(entry?.before).not.toHaveProperty('extractedText');
    expect(entry?.before?.['extractedTextSha256']).toMatch(/^[0-9a-f]{64}$/);
    expect(entry?.before?.['extractedTextBytes']).toBeGreaterThan(0);

    // O desfazer da exclusão não precisa do texto: só de `deletedAt`.
    activity.undo(ctx, entry?.id ?? '');
    await expect(files.getContent(ctx, meta.id)).resolves.toBeDefined();
    expect((await files.getContent(ctx, meta.id)).bytes.toString()).toContain(marker);
  });

  it('histórico gravado antes da correção é servido sem o texto (SEG-1-01)', async () => {
    const marker = 'HISTORICO-ANTIGO-QUE-NAO-PODE-REAPARECER';
    const meta = await files.upload(ctx, {
      bytes: Buffer.from(marker),
      originalName: 'antigo.txt',
    });
    const handle = await rawHandle(env.dataDir);
    try {
      handle.db
        .update(activityLog)
        .set({
          beforeJson: { extractedText: marker },
          afterJson: { extractedText: marker },
        })
        .where(eq(activityLog.entityId, meta.id))
        .run();
    } finally {
      handle.close();
    }

    const entry = env.vault.services.activity.list(ctx, {
      limit: 10,
      entityType: 'file',
      entityId: meta.id,
    }).items[0];
    expect(JSON.stringify(entry)).not.toContain(marker);
    expect(entry?.before?.['extractedTextSha256']).toMatch(/^[0-9a-f]{64}$/);
  });

  it('o histórico do upload não guarda o conteúdo', async () => {
    const marker = 'CONTEUDO-QUE-NAO-PODE-VAZAR';
    const meta = await files.upload(ctx, { bytes: Buffer.from(marker), originalName: 'a.txt' });
    const entries = env.vault.services.activity.list(ctx, { limit: 10, entityId: meta.id }).items;
    expect(entries).toHaveLength(1);
    expect(JSON.stringify(entries)).not.toContain(marker);
  });
});

describe('dimensões de imagem', () => {
  it.each([
    ['PNG', PNG, 'foto.png', 'image/png', 1, 1],
    ['JPEG', JPEG, 'foto.jpg', 'image/jpeg', 3, 2],
    ['WebP', WEBP, 'foto.webp', 'image/webp', 7, 5],
    ['GIF', GIF, 'foto.gif', 'image/gif', 1, 1],
    ['AVIF', AVIF, 'foto.avif', 'image/avif', 320, 200],
  ] as const)(
    '%s preenche largura e altura',
    async (_name, bytes, fileName, mime, width, height) => {
      const meta = await files.upload(ctx, { bytes, originalName: fileName });
      expect(meta).toMatchObject({ mime, width, height, disposition: 'inline' });
      expect(files.getMeta(ctx, meta.id)).toEqual(meta);
    },
  );

  it('recusa imagem acima de 40 megapixels sem gravar blob nem linha', async () => {
    await expect(
      files.upload(ctx, { bytes: BIG_PNG, originalName: 'enorme.png' }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(readdirSync(env.dataDir)).not.toContain('files');
  });

  it('SVG nunca é inline nem ganha dimensões (S7, domínio)', async () => {
    const meta = await files.upload(ctx, { bytes: SVG, originalName: 'desenho.svg' });
    expect(meta).toMatchObject({
      mime: 'image/svg+xml',
      disposition: 'attachment',
      width: null,
      height: null,
    });
    const content = await files.getContent(ctx, meta.id);
    expect(content.disposition).toBe('attachment');
  });

  it('poliglota continua attachment, mesmo com cabeçalho de imagem ou PDF', async () => {
    const gifHtml = Buffer.concat([
      Buffer.from('GIF89a'),
      Buffer.from('<html><script>alert(1)</script></html>'),
    ]);
    const pdfHtml = Buffer.concat([PDF, Buffer.from('<script>alert(1)</script>')]);
    for (const [bytes, name, mime] of [
      [gifHtml, 'foto.gif', 'application/octet-stream'],
      [pdfHtml, 'documento.pdf', 'application/octet-stream'],
    ] as const) {
      const meta = await files.upload(ctx, { bytes, originalName: name });
      expect(meta).toMatchObject({ mime, disposition: 'attachment', width: null, height: null });
      expect((await files.getContent(ctx, meta.id)).disposition).toBe('attachment');
    }
  });
});

describe('texto extraído para a busca', () => {
  it('extrai text/plain (que é como Markdown chega) e indexa pelo corpo', async () => {
    const meta = await files.upload(ctx, {
      bytes: Buffer.from('# Reunião\n\npauta da reunião de segunda'),
      originalName: 'anotacoes.md',
    });
    expect(meta.mime).toBe('text/plain');
    const row = await fileRow(meta.id);
    expect(row?.extractedText).toContain('pauta da reunião de segunda');
    const hits = env.vault.services.search.query(ctx, {
      q: 'pauta',
      limit: 10,
      entityTypes: ['file'],
    });
    expect(hits.items.map((hit) => hit.entityId)).toContain(meta.id);
  });

  it('aceita os tipos textuais previstos e ignora binário', () => {
    expect(extractIndexedText('text/markdown', Buffer.from('# título'))).toBe('# título');
    expect(extractIndexedText('text/csv', Buffer.from('a,b\n1,2'))).toBe('a,b\n1,2');
    expect(extractIndexedText('image/png', PNG)).toBeNull();
    expect(extractIndexedText('application/pdf', PDF)).toBeNull();
  });

  it('trunca em 100 000 caracteres e não extrai acima de 1 MiB', async () => {
    const longText = `${'a'.repeat(MAX_EXTRACTED_TEXT_CHARS)}FIM-DEPOIS-DO-TETO`;
    const truncated = await files.upload(ctx, {
      bytes: Buffer.from(longText),
      originalName: 'longo.txt',
    });
    const row = await fileRow(truncated.id);
    expect(row?.extractedText).toHaveLength(MAX_EXTRACTED_TEXT_CHARS);
    expect(row?.extractedText).not.toContain('FIM-DEPOIS-DO-TETO');

    const huge = await files.upload(ctx, {
      bytes: Buffer.alloc(MAX_TEXT_EXTRACTION_BYTES + 1, 0x61),
      originalName: 'gigante.txt',
    });
    expect((await fileRow(huge.id))?.extractedText).toBeNull();
  });

  it('o índice FTS do arquivo respeita NOTE_LIMITS.indexedTextLength (REV-1-05)', async () => {
    const meta = await files.upload(ctx, {
      bytes: Buffer.from('b'.repeat(NOTE_LIMITS.indexedTextLength + 2_000)),
      originalName: 'texto-grande.txt',
    });
    const handle = await rawHandle(env.dataDir);
    try {
      const value: unknown = handle.sqlite
        .prepare('SELECT body FROM search_fts WHERE entity_type = ? AND entity_id = ?')
        .pluck()
        .get('file', meta.id);
      expect(typeof value === 'string' ? value.length : 0).toBe(NOTE_LIMITS.indexedTextLength);
    } finally {
      handle.close();
    }
  });
});

describe('limite de anexos por nota', () => {
  it('grava o vínculo quando o upload informa a nota', async () => {
    const pageId = newId();
    await withDb((db) => {
      insertPage(db, pageId);
    });
    const meta = await files.upload(ctx, { bytes: PNG, originalName: 'a.png', pageId });
    await withDb((db) => {
      const rows = db.select().from(attachments).all();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        fileId: meta.id,
        entityType: 'page',
        entityId: pageId,
        position: 0,
      });
    });
  });

  it('recusa o 201º anexo e não deixa arquivo órfão', async () => {
    const pageId = newId();
    await withDb((db) => {
      insertPage(db, pageId);
    });
    const first = await files.upload(ctx, { bytes: PNG, originalName: 'a.png', pageId });
    await withDb((db) => {
      const now = env.clock.now();
      for (let index = 1; index < MAX_ATTACHMENTS_PER_PAGE; index += 1) {
        db.insert(attachments)
          .values({
            id: newId(),
            userId: env.grant.userId,
            createdAt: now,
            updatedAt: now,
            fileId: first.id,
            entityType: 'page',
            entityId: pageId,
            position: index,
          })
          .run();
      }
    });

    await expect(
      files.upload(ctx, { bytes: PNG, originalName: 'b.png', pageId }),
    ).rejects.toBeInstanceOf(ConflictError);
    await withDb((db) => {
      expect(db.select().from(filesTable).all()).toHaveLength(1);
      expect(db.select().from(attachments).all()).toHaveLength(MAX_ATTACHMENTS_PER_PAGE);
    });
  });

  it('nota inexistente é 404 antes de gravar qualquer coisa', async () => {
    await expect(
      files.upload(ctx, { bytes: PNG, originalName: 'a.png', pageId: newId() }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(readdirSync(env.dataDir)).not.toContain('files');
  });
});

/** Cria uma conta e um lançamento do dono do cofre; devolve o id do lançamento. */
function insertFinanceTransaction(): string {
  const { financeAccounts, financeCategories, financeTransactions } = env.vault.services;
  const account = financeAccounts.create(ctx, {
    name: 'Nubank',
    kind: 'checking',
    openingBalanceCents: 0,
    openingDay: '2026-01-01',
  });
  const category = financeCategories.create(ctx, { name: 'Mercado', kind: 'expense' });
  const transaction = financeTransactions.create(ctx, {
    kind: 'expense',
    day: '2026-01-02',
    amountCents: 4_590,
    accountId: account.id,
    categoryId: category.id,
    description: 'Mercado',
  });
  return transaction.id;
}

describe('anexo de lançamento (I7)', () => {
  it('grava o vínculo em `attachments` e conta no lançamento', async () => {
    const transactionId = insertFinanceTransaction();
    const meta = await files.upload(ctx, {
      bytes: PNG,
      originalName: 'cupom.png',
      transactionId,
    });
    await withDb((db) => {
      const rows = db
        .select()
        .from(attachments)
        .where(eq(attachments.entityId, transactionId))
        .all();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        fileId: meta.id,
        entityType: 'finance_transaction',
        entityId: transactionId,
      });
    });
  });

  it('recusa o 6º anexo e não deixa arquivo órfão', async () => {
    const transactionId = insertFinanceTransaction();
    for (let index = 0; index < 5; index += 1) {
      await files.upload(ctx, { bytes: PNG, originalName: `${String(index)}.png`, transactionId });
    }
    await expect(
      files.upload(ctx, { bytes: PNG, originalName: 'sexto.png', transactionId }),
    ).rejects.toBeInstanceOf(ConflictError);
    await withDb((db) => {
      expect(db.select().from(filesTable).all()).toHaveLength(5);
      expect(
        db.select().from(attachments).where(eq(attachments.entityId, transactionId)).all(),
      ).toHaveLength(5);
    });
  });

  it('lançamento de outro usuário responde 404 antes de gravar', async () => {
    const handle = await rawHandle(env.dataDir);
    const otherId = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e6a';
    try {
      handle.sqlite
        .prepare(
          `insert into users (id, created_at, updated_at, deleted_at, display_name, locale, timezone)
           values (?, 1, 1, null, 'Outra pessoa', 'pt-BR', 'UTC')`,
        )
        .run(otherId);
    } finally {
      handle.close();
    }
    const otherCtx = { ...ctx, userId: otherId, actor: { type: 'user' as const, id: otherId } };
    const account = env.vault.services.financeAccounts.create(otherCtx, {
      name: 'Conta alheia',
      kind: 'checking',
      openingBalanceCents: 0,
      openingDay: '2026-01-01',
    });
    const category = env.vault.services.financeCategories.create(otherCtx, {
      name: 'Mercado',
      kind: 'expense',
    });
    const foreign = env.vault.services.financeTransactions.create(otherCtx, {
      kind: 'expense',
      day: '2026-01-02',
      amountCents: 100,
      accountId: account.id,
      categoryId: category.id,
      description: 'Do outro',
    });

    await expect(
      files.upload(ctx, { bytes: PNG, originalName: 'a.png', transactionId: foreign.id }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(readdirSync(env.dataDir)).not.toContain('files');
  });
});

describe('job files.orphans', () => {
  it('apaga só o blob sem linha e com carência vencida', async () => {
    const oldOrphan = writeOrphanBlob();
    setBlobAge(oldOrphan, 25 * HOUR);
    const freshOrphan = writeOrphanBlob();
    setBlobAge(freshOrphan, 0);
    const uploaded = await files.upload(ctx, { bytes: PNG, originalName: 'a.png' });
    setBlobAge(uploaded.id, 25 * HOUR);

    const result = await files.purgeOrphans(ctx);
    expect(result.removed).toBe(1);
    expect(existsSync(blobPath(oldOrphan))).toBe(false);
    expect(existsSync(blobPath(freshOrphan))).toBe(true);
    // Linha em `files` recém-criada ainda está dentro da carência e protege o blob; a
    // varredura de linhas órfãs só recolhe depois de 24 h (REV-1-16).
    expect(existsSync(blobPath(uploaded.id))).toBe(true);
  });

  it('recolhe linha de `files` sem referência viva depois da carência (REV-1-16)', async () => {
    // Upload colado/arrastado que não terminou em bloco: linha e blob, nenhuma referência.
    const loose = await files.upload(ctx, { bytes: PNG, originalName: 'solto.png' });
    env.clock.advance(25 * HOUR);

    const result = await files.purgeOrphans(ctx);
    expect(result.rows).toBe(1);
    expect(result.removed).toBe(1);
    expect(existsSync(blobPath(loose.id))).toBe(false);
    expect(await fileRow(loose.id)).toBeUndefined();
    expect(() => files.getMeta(ctx, loose.id)).toThrow(NotFoundError);
  });

  it('não recolhe linha de `files` com anexo vivo nem dentro da carência (REV-1-16)', async () => {
    const pageId = newId();
    await withDb((db) => {
      insertPage(db, pageId);
    });
    const attached = await files.upload(ctx, {
      bytes: PNG,
      originalName: 'presa.png',
      pageId,
    });

    // Dentro da carência: nada acontece, mesmo sem referência.
    const fresh = await files.upload(ctx, { bytes: PNG, originalName: 'nova.png' });
    expect((await files.purgeOrphans(ctx)).rows).toBe(0);
    expect(await fileRow(fresh.id)).toBeDefined();

    env.clock.advance(25 * HOUR);
    const result = await files.purgeOrphans(ctx);
    // A nova também venceu, mas o arquivo com anexo vivo fica.
    expect(result.rows).toBe(1);
    expect(await fileRow(fresh.id)).toBeUndefined();
    expect(await fileRow(attached.id)).toBeDefined();
    expect(existsSync(blobPath(attached.id))).toBe(true);
  });

  it('nunca apaga blob referenciado por nota, versão ou linha de banco de dados', async () => {
    const inPage = writeOrphanBlob();
    const inVersion = writeOrphanBlob();
    const inRow = writeOrphanBlob();
    for (const key of [inPage, inVersion, inRow]) {
      setBlobAge(key, 25 * HOUR);
    }
    await withDb((db) => {
      const now = env.clock.now();
      const pageId = newId();
      insertPage(db, pageId);
      db.insert(pageContents)
        .values({
          id: newId(),
          userId: env.grant.userId,
          createdAt: now,
          updatedAt: now,
          pageId,
          contentJson: { type: 'doc', content: [{ type: 'imageBlock', fileId: inPage }] },
          contentText: '',
          contentBytes: 2,
          contentHash: 'hash',
          revision: 1,
        })
        .run();
      db.insert(pageVersions)
        .values({
          id: newId(),
          userId: env.grant.userId,
          createdAt: now,
          updatedAt: now,
          pageId,
          title: 'Nota',
          contentJson: { type: 'doc', content: [{ type: 'fileBlock', fileId: inVersion }] },
          kind: 'auto',
          actorType: 'user',
          revision: 1,
          size: 2,
        })
        .run();
      db.insert(noteDbRows)
        .values({
          id: newId(),
          userId: env.grant.userId,
          createdAt: now,
          updatedAt: now,
          pageId,
          blockId: newId(),
          valuesJson: { anexo: inRow },
          position: 0,
        })
        .run();
    });

    const result = await files.purgeOrphans(ctx);
    expect(result.removed).toBe(0);
    for (const key of [inPage, inVersion, inRow]) {
      expect(existsSync(blobPath(key))).toBe(true);
    }
  });

  it('nunca apaga blob que tem linha em `files` de outro usuário', async () => {
    const key = writeOrphanBlob();
    setBlobAge(key, 25 * HOUR);
    const otherUser = newId();
    await withDb((db) => {
      const now = env.clock.now();
      db.insert(users)
        .values({ id: otherUser, createdAt: now, updatedAt: now, displayName: 'Outra pessoa' })
        .run();
      db.insert(filesTable)
        .values({
          id: key,
          userId: otherUser,
          createdAt: now,
          updatedAt: now,
          storageKey: key,
          sha256: '0'.repeat(64),
          mime: 'text/plain',
          size: 1,
          originalName: 'dela.txt',
        })
        .run();
    });

    const result = await files.purgeOrphans(ctx);
    expect(result.removed).toBe(0);
    expect(existsSync(blobPath(key))).toBe(true);
  });

  it('o job adia a rodada inteira enquanto há backup em andamento', async () => {
    const oldOrphan = writeOrphanBlob();
    setBlobAge(oldOrphan, 25 * HOUR);
    const partial = path.join(env.dataDir, 'backups', '.20260101-000000-abc.partial');
    mkdirSync(partial, { recursive: true });

    const handle = await rawHandle(env.dataDir);
    try {
      const handler = createFilesOrphansJob(
        { db: handle.db, dataDir: env.dataDir, logger: silentLogger },
        files,
      );
      const first = await handler(jobRun(FILES_ORPHANS_JOB_KIND), ctx);
      expect(first?.nextRunAt).toBe(ctx.now() + HOUR);
      expect(existsSync(blobPath(oldOrphan))).toBe(true);

      rmSync(partial, { recursive: true, force: true });
      const second = await handler(jobRun(FILES_ORPHANS_JOB_KIND), ctx);
      expect(second?.nextRunAt).toBe(ctx.now() + DAY);
      expect(existsSync(blobPath(oldOrphan))).toBe(false);
    } finally {
      handle.close();
    }
  });
});

describe('job notes.purge_deleted', () => {
  it('purga só as páginas na lixeira há mais de 30 dias, uma raiz por subárvore', async () => {
    const now = env.clock.now();
    const oldRoot = newId();
    const oldChild = newId();
    const recent = newId();
    const alive = newId();
    // O pai vencido aparece antes do filho para a chave estrangeira valer.
    await withDb((db) => {
      insertPage(db, oldRoot, { deletedAt: now - NOTES_TRASH_RETENTION_MS - DAY });
      insertPage(db, oldChild, {
        parentId: oldRoot,
        deletedAt: now - NOTES_TRASH_RETENTION_MS - DAY,
      });
      insertPage(db, recent, { deletedAt: now - 10 * DAY });
      insertPage(db, alive);
    });

    const purged: string[] = [];
    const handle = await rawHandle(env.dataDir);
    try {
      const handler = createNotesPurgeDeletedJob(
        { db: handle.db, dataDir: env.dataDir, logger: silentLogger },
        (_ctx, id) => {
          purged.push(id);
        },
      );
      const outcome = await handler(jobRun('notes.purge_deleted'), ctx);
      expect(purged).toEqual([oldRoot]);
      expect(outcome?.nextRunAt).toBe(now + DAY);
    } finally {
      handle.close();
    }
  });

  it('uma falha não impede as outras e o job termina em erro para o agendador', async () => {
    const now = env.clock.now();
    const first = newId();
    const second = newId();
    await withDb((db) => {
      insertPage(db, first, { deletedAt: now - NOTES_TRASH_RETENTION_MS - DAY });
      insertPage(db, second, { deletedAt: now - NOTES_TRASH_RETENTION_MS - DAY });
    });

    const purged: string[] = [];
    const handle = await rawHandle(env.dataDir);
    try {
      const handler = createNotesPurgeDeletedJob(
        { db: handle.db, dataDir: env.dataDir, logger: silentLogger },
        (_ctx, id) => {
          purged.push(id);
          if (id === first) {
            throw new IntegrityError('falha simulada na purga');
          }
        },
      );
      await expect(handler(jobRun('notes.purge_deleted'), ctx)).rejects.toBeInstanceOf(
        IntegrityError,
      );
      expect(new Set(purged)).toEqual(new Set([first, second]));
    } finally {
      handle.close();
    }
  });
});
