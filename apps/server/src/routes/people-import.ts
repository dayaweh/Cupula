import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  idParamsSchema,
  PEOPLE_IMPORT_MAX_BYTES,
  peopleExportQuerySchema,
  peopleImportBatchSchema,
  peopleImportCommitInputSchema,
  peopleImportPreviewSchema,
} from '@cupula/contracts';
import { PayloadTooLargeError, ValidationError } from '@cupula/domain';
import { ctxOf, sessionOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';
import { USER_CONTENT_CSP } from './files.ts';

const tags = ['people'];
const FILE_FIELD = 'file';

const importPreview = createRoute({
  method: 'post',
  path: '/api/v1/people/imports/preview',
  tags,
  summary: 'Lê o vCard em memória e devolve a prévia com duplicados e foto (multipart, `file`)',
  request: {
    body: {
      required: true,
      content: {
        'multipart/form-data': {
          schema: {
            type: 'object',
            required: [FILE_FIELD],
            properties: { [FILE_FIELD]: { type: 'string', format: 'binary' } },
          },
        },
      },
    },
  },
  responses: {
    200: jsonContent(peopleImportPreviewSchema, 'Prévia dos cartões do vCard.'),
    default: errorResponse,
  },
});

const importCommit = createRoute({
  method: 'post',
  path: '/api/v1/people/imports',
  tags,
  summary: 'Confirma os cartões escolhidos e grava o lote com as pessoas',
  request: { body: jsonBody(peopleImportCommitInputSchema) },
  responses: {
    201: jsonContent(peopleImportBatchSchema, 'Lote importado.'),
    default: errorResponse,
  },
});

const importUndo = createRoute({
  method: 'delete',
  path: '/api/v1/people/imports/{id}',
  tags,
  summary: 'Desfaz o lote: apaga as pessoas dele com desfazer',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(z.object({ ok: z.literal(true) }), 'Lote desfeito.'),
    default: errorResponse,
  },
});

const exportVCard = createRoute({
  method: 'get',
  path: '/api/v1/people/export.vcf',
  tags,
  summary: 'Exporta as pessoas em vCard 3.0 como download',
  request: { query: peopleExportQuerySchema },
  responses: {
    200: {
      description: 'vCard 3.0 em UTF-8, como download.',
      content: { 'text/vcard': { schema: { type: 'string' } } },
    },
    default: errorResponse,
  },
});

export function registerPeopleImportRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(importPreview, async (c) => {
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
    if (file.size > PEOPLE_IMPORT_MAX_BYTES) {
      throw new PayloadTooLargeError('O arquivo passa do limite de 10 MiB.');
    }
    const preview = vault.services.personImport.preview(
      { ...ctx, sessionId: sessionOf(c).sessionId },
      { bytes: new Uint8Array(await file.arrayBuffer()), fileName: file.name },
    );
    return c.json(preview, 200);
  });

  app.openapi(importCommit, async (c) =>
    c.json(
      await vault.services.personImport.commit(
        { ...ctxOf(c, vault), sessionId: sessionOf(c).sessionId },
        c.req.valid('json'),
      ),
      201,
    ),
  );

  app.openapi(importUndo, async (c) => {
    await vault.services.personImport.undoBatch(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });

  app.openapi(exportVCard, async (c) => {
    const exported = await vault.services.personImport.exportVCard(
      ctxOf(c, vault),
      c.req.valid('query'),
    );
    return new Response(exported.content, {
      status: 200,
      headers: {
        'Content-Type': 'text/vcard; charset=utf-8',
        'Content-Disposition': `attachment; filename="${exported.fileName}"`,
        'Content-Security-Policy': USER_CONTENT_CSP,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    });
  });
}
