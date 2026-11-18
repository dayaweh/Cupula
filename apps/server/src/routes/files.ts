import { createRoute } from '@hono/zod-openapi';
import {
  fileMetaSchema,
  fileUploadFieldsSchema,
  idParamsSchema,
  okSchema,
} from '@cupula/contracts';
import { ValidationError } from '@cupula/domain';
import type { FileContent } from '@cupula/domain';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { RequestValidationError } from '../errors.ts';
import { errorResponse, jsonContent, OK } from '../http.ts';

const tags = ['files'];
const FILE_FIELD = 'file';
/**
 * CSP das respostas com conteúdo enviado pelo usuário: nada roda, nada carrega e nada
 * embute a resposta (SEG-1-09). O `X-Frame-Options: DENY` continua como defesa legada.
 */
export const USER_CONTENT_CSP = "sandbox; default-src 'none'; frame-ancestors 'none'";
/**
 * CSP do PDF. Mantém o `sandbox` (sem `allow-scripts`) e acrescenta só
 * `frame-ancestors 'self'`, para a prévia no editor. Spike P1: o visualizador nativo do
 * Chrome roda numa moldura da extensão dele; o `sandbox` desta resposta não o bloqueia.
 */
export const PDF_CONTENT_CSP = "sandbox; default-src 'none'; frame-ancestors 'self'";
/** Tipo com prévia em moldura. Todo o resto continua `DENY`/`frame-ancestors 'none'`. */
const PDF_MIME = 'application/pdf';

const uploadRoute = createRoute({
  method: 'post',
  path: '/api/v1/files',
  tags,
  summary: 'Envia um arquivo (multipart, campo `file`)',
  request: {
    body: {
      required: true,
      content: {
        // Schema só para a documentação: o multipart é lido e conferido na própria rota.
        'multipart/form-data': {
          schema: {
            type: 'object',
            required: [FILE_FIELD],
            properties: {
              [FILE_FIELD]: { type: 'string', format: 'binary' },
              originalName: { type: 'string', maxLength: 4096 },
              pageId: { type: 'string', format: 'uuid' },
              transactionId: { type: 'string', format: 'uuid' },
            },
          },
        },
      },
    },
  },
  responses: { 201: jsonContent(fileMetaSchema, 'Arquivo guardado.'), default: errorResponse },
});

const contentRoute = createRoute({
  method: 'get',
  path: '/api/v1/files/{id}',
  tags,
  summary: 'Conteúdo do arquivo',
  request: { params: idParamsSchema },
  responses: {
    200: {
      description: 'Conteúdo binário, com o tipo detectado pelo servidor.',
      content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } },
    },
    default: errorResponse,
  },
});

const metaRoute = createRoute({
  method: 'get',
  path: '/api/v1/files/{id}/meta',
  tags,
  summary: 'Metadados do arquivo',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(fileMetaSchema, 'Metadados.'), default: errorResponse },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/api/v1/files/{id}',
  tags,
  summary: 'Exclusão lógica do arquivo',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(okSchema, 'Arquivo excluído.'), default: errorResponse },
});

/** RFC 5987: tudo que não é `attr-char` vai em percentual sobre UTF-8. */
function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * `Content-Disposition` montado aqui a partir do nome já saneado pelo domínio. O
 * `filename=` de reserva fica só com ASCII imprimível, sem aspas nem barra invertida; o
 * nome completo vai em `filename*`.
 */
export function contentDisposition(content: Pick<FileContent, 'disposition' | 'safeName'>): string {
  const fallback = content.safeName.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `${content.disposition}; filename="${fallback}"; filename*=UTF-8''${encodeRfc5987(content.safeName)}`;
}

export function registerFileRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(uploadRoute, async (c) => {
    const ctx = ctxOf(c, vault);
    let form: FormData;
    try {
      // Lê o corpo inteiro na memória. O teto já foi aplicado por `bodyLimits` antes de
      // chegar aqui, e o domínio também cifra o arquivo inteiro na memória.
      form = await c.req.formData();
    } catch {
      throw new ValidationError('Não foi possível ler o envio. Use multipart/form-data.');
    }

    const uploads = form.getAll(FILE_FIELD);
    const [file] = uploads;
    if (uploads.length !== 1 || !(file instanceof File)) {
      throw new ValidationError('Envie exatamente um arquivo no campo "file".');
    }
    // `Object.fromEntries` cria propriedade própria para `__proto__`; um objeto literal
    // descartaria o campo em silêncio e o `strictObject` não o veria (SEG-1-13).
    const fields: Record<string, unknown> = Object.fromEntries(
      [...form.entries()].filter(([name]) => name !== FILE_FIELD),
    );
    const parsed = fileUploadFieldsSchema.safeParse(fields);
    if (!parsed.success) {
      throw new RequestValidationError('form', parsed.error.issues);
    }

    // O tipo declarado no multipart (`file.type`) não é lido: o domínio decide pelo conteúdo.
    const meta = await vault.services.files.upload(ctx, {
      bytes: new Uint8Array(await file.arrayBuffer()),
      originalName: parsed.data.originalName ?? file.name,
      ...(parsed.data.pageId === undefined ? {} : { pageId: parsed.data.pageId }),
      ...(parsed.data.transactionId === undefined
        ? {}
        : { transactionId: parsed.data.transactionId }),
    });
    return c.json(meta, 201);
  });

  app.openapi(contentRoute, async (c) => {
    const content = await vault.services.files.getContent(ctxOf(c, vault), c.req.valid('param').id);
    const contentType = content.mime === 'text/plain' ? 'text/plain; charset=utf-8' : content.mime;
    // Só o PDF pode entrar em moldura, e só da própria origem (spike P1); o resto do
    // conteúdo do usuário continua `DENY` (o middleware põe o cabeçalho quando falta).
    const isPdf = content.mime === PDF_MIME;
    const headers: Record<string, string> = {
      'Content-Type': contentType,
      'Content-Length': String(content.size),
      'Content-Disposition': contentDisposition(content),
      'Content-Security-Policy': isPdf ? PDF_CONTENT_CSP : USER_CONTENT_CSP,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
      ...(isPdf ? { 'X-Frame-Options': 'SAMEORIGIN' } : {}),
    };
    return new Response(new Uint8Array(content.bytes), { status: 200, headers });
  });

  app.openapi(metaRoute, (c) =>
    c.json(vault.services.files.getMeta(ctxOf(c, vault), c.req.valid('param').id), 200),
  );

  app.openapi(deleteRoute, (c) => {
    vault.services.files.delete(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });
}
