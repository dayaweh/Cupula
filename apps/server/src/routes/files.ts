import { createRoute } from '@hono/zod-openapi';
import {
  fileMetaSchema,
  fileUploadFieldsSchema,
  idParamsSchema,
  okSchema,
} from '@cupula/contracts';
import { ValidationError, ForbiddenError, NotFoundError } from '@cupula/domain';
import type { Ctx, FileContent, Vault } from '@cupula/domain';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { RequestValidationError } from '../errors.ts';
import { errorResponse, jsonContent, OK } from '../http.ts';

const tags = ['files'];
const FILE_FIELD = 'file';
export const USER_CONTENT_CSP = "sandbox; default-src 'none'; frame-ancestors 'none'";
/** O visualizador de PDF do Chrome precisa da moldura sem `sandbox`; a CSP da resposta mantém o sandbox sem `allow-scripts`. */
export const PDF_CONTENT_CSP = "sandbox; default-src 'none'; frame-ancestors 'self'";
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

export function contentDisposition(content: Pick<FileContent, 'disposition' | 'safeName'>): string {
  const fallback = content.safeName.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `${content.disposition}; filename="${fallback}"; filename*=UTF-8''${encodeRfc5987(content.safeName)}`;
}

function filesOfTrip(vault: Vault, ctx: Ctx, tripId: string): Set<string> {
  const files = new Set<string>();
  for (const photo of vault.services.travelPhotos.list(ctx, tripId).items) {
    files.add(photo.fileId);
  }
  for (const reservation of vault.services.travelReservations.list(ctx, tripId, {}).items) {
    for (const file of reservation.files) {
      files.add(file.id);
    }
  }
  return files;
}

async function travelFileContent(
  vault: Vault,
  ctx: Ctx,
  requestId: string,
  fileId: string,
): Promise<FileContent | null> {
  const trips = vault.services.travelTrips.list(ctx, { limit: 500, sort: 'date' }).items;
  for (const trip of trips) {
    if (trip.cupolaId === null) {
      continue;
    }
    const referenced = trip.coverFileId === fileId || filesOfTrip(vault, ctx, trip.id).has(fileId);
    if (!referenced) {
      continue;
    }
    const members = vault.services.cupolas.members(ctx, trip.cupolaId).items;
    for (const member of members) {
      if (member.userId === ctx.userId) {
        continue;
      }
      try {
        return await vault.services.files.getContent(
          vault.ctx({ userId: member.userId }, requestId),
          fileId,
        );
      } catch (error) {
        if (!(error instanceof NotFoundError) && !(error instanceof ForbiddenError)) {
          throw error;
        }
      }
    }
  }
  return null;
}

export function registerFileRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(uploadRoute, async (c) => {
    const ctx = ctxOf(c, vault);
    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      throw new ValidationError('Não foi possível ler o envio. Use multipart/form-data.');
    }

    const uploads = form.getAll(FILE_FIELD);
    const [file] = uploads;
    if (uploads.length !== 1 || !(file instanceof File)) {
      throw new ValidationError('Envie exatamente um arquivo no campo "file".');
    }
    // `Object.fromEntries` cria propriedade própria para `__proto__`; um objeto literal a descartaria.
    const fields: Record<string, unknown> = Object.fromEntries(
      [...form.entries()].filter(([name]) => name !== FILE_FIELD),
    );
    const parsed = fileUploadFieldsSchema.safeParse(fields);
    if (!parsed.success) {
      throw new RequestValidationError('form', parsed.error.issues);
    }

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
    const ctx = ctxOf(c, vault);
    const id = c.req.valid('param').id;
    let content: FileContent;
    try {
      content = await vault.services.files.getContent(ctx, id);
    } catch (error) {
      if (!(error instanceof NotFoundError) && !(error instanceof ForbiddenError)) {
        throw error;
      }
      const shared = await travelFileContent(vault, ctx, c.get('requestId'), id);
      if (shared === null) {
        throw error;
      }
      content = shared;
    }
    const contentType = content.mime === 'text/plain' ? 'text/plain; charset=utf-8' : content.mime;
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
