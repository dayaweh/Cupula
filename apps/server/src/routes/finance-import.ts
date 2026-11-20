import { createRoute } from '@hono/zod-openapi';
import {
  FINANCE_IMPORT_MAX_BYTES,
  financeDeleteResultSchema,
  financeImportBatchSchema,
  financeImportCommitInputSchema,
  financeImportPreviewInputSchema,
  financeImportPreviewSchema,
  idParamsSchema,
} from '@cupula/contracts';
import { PayloadTooLargeError, ValidationError } from '@cupula/domain';
import { ctxOf, sessionOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { RequestValidationError } from '../errors.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

const tags = ['finance'];
const FILE_FIELD = 'file';

const previewRoute = createRoute({
  method: 'post',
  path: '/api/v1/finance/imports/preview',
  tags,
  summary: 'Lê o extrato CSV ou OFX e devolve a prévia (multipart, campo `file`)',
  request: {
    body: {
      required: true,
      content: {
        'multipart/form-data': {
          schema: {
            type: 'object',
            required: [FILE_FIELD, 'accountId', 'format'],
            properties: {
              [FILE_FIELD]: { type: 'string', format: 'binary' },
              accountId: { type: 'string', format: 'uuid' },
              format: { type: 'string', enum: ['csv', 'ofx'] },
              mapping: { type: 'string' },
            },
          },
        },
      },
    },
  },
  responses: {
    200: jsonContent(financeImportPreviewSchema, 'Prévia das linhas do extrato.'),
    default: errorResponse,
  },
});

const commitRoute = createRoute({
  method: 'post',
  path: '/api/v1/finance/imports/commit',
  tags,
  summary: 'Confirma as linhas escolhidas e grava o lote importado',
  request: { body: jsonBody(financeImportCommitInputSchema) },
  responses: {
    201: jsonContent(financeImportBatchSchema, 'Lote importado.'),
    default: errorResponse,
  },
});

const undoRoute = createRoute({
  method: 'delete',
  path: '/api/v1/finance/imports/{id}',
  tags,
  summary: 'Desfaz a importação: apaga o lote e os lançamentos dele (com desfazer)',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(financeDeleteResultSchema, 'Importação desfeita.'),
    default: errorResponse,
  },
});

/**
 * Campos de texto do multipart. `Object.fromEntries` cria propriedade própria para
 * `__proto__`; um objeto literal descartaria o campo em silêncio (SEG-1-13).
 */
function textFieldsOf(form: FormData): Record<string, unknown> {
  return Object.fromEntries([...form.entries()].filter(([name]) => name !== FILE_FIELD));
}

export function registerFinanceImportRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(previewRoute, async (c) => {
    const ctx = ctxOf(c, vault);
    const { sessionId } = sessionOf(c);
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
    if (file.size > FINANCE_IMPORT_MAX_BYTES) {
      throw new PayloadTooLargeError('O arquivo passa do limite de 5 MB.');
    }

    const fields = textFieldsOf(form);
    const mappingText = fields['mapping'];
    let mapping: unknown;
    if (typeof mappingText === 'string' && mappingText.trim().length > 0) {
      try {
        mapping = JSON.parse(mappingText);
      } catch {
        throw new ValidationError('Mapeamento de colunas inválido.');
      }
    }
    const parsed = financeImportPreviewInputSchema.safeParse({
      accountId: fields['accountId'],
      format: fields['format'],
      ...(mapping === undefined ? {} : { mapping }),
    });
    if (!parsed.success) {
      throw new RequestValidationError('form', parsed.error.issues);
    }

    const preview = vault.services.financeImport.preview(
      { ...ctx, sessionId },
      {
        accountId: parsed.data.accountId,
        format: parsed.data.format,
        bytes: new Uint8Array(await file.arrayBuffer()),
        fileName: file.name,
        ...(parsed.data.mapping === undefined ? {} : { mapping: parsed.data.mapping }),
      },
    );
    return c.json(preview, 200);
  });

  app.openapi(commitRoute, (c) =>
    c.json(
      vault.services.financeImport.commit(
        { ...ctxOf(c, vault), sessionId: sessionOf(c).sessionId },
        c.req.valid('json'),
      ),
      201,
    ),
  );

  app.openapi(undoRoute, (c) => {
    vault.services.financeImport.undoBatch(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });
}
