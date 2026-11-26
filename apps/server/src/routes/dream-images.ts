import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  cursorQuerySchema,
  dreamAppPhotoListSchema,
  dreamImagePairSchema,
  dreamImageSearchSchema,
  dreamImageSourceSchema,
  dreamOpenverseImageParamsSchema,
  dreamOpenverseQuerySchema,
} from '@cupula/contracts';
import { DomainError, ValidationError } from '@cupula/domain';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { HttpError } from '../errors.ts';
import { errorResponse, jsonContent } from '../http.ts';

const tags = ['dreams'];

const imageUpload = createRoute({
  method: 'post',
  path: '/api/v1/dreams/images',
  tags,
  summary:
    'Recebe o par reduzido no navegador (multipart: `file`, `thumb`, `scope`, `source`, `openverseId`)',
  request: {
    body: {
      required: true,
      content: {
        'multipart/form-data': {
          schema: {
            type: 'object',
            required: ['file', 'thumb'],
            properties: {
              file: { type: 'string', format: 'binary' },
              thumb: { type: 'string', format: 'binary' },
              scope: { type: 'string' },
              source: { type: 'string', enum: ['upload', 'app', 'openverse'] },
              openverseId: { type: 'string', format: 'uuid' },
            },
          },
        },
      },
    },
  },
  responses: { 201: jsonContent(dreamImagePairSchema, 'Par gravado.'), default: errorResponse },
});

const appPhotos = createRoute({
  method: 'get',
  path: '/api/v1/dreams/images/app-photos',
  tags,
  summary: 'Fotos do app que o usuário pode ler, para copiar',
  request: { query: cursorQuerySchema },
  responses: { 200: jsonContent(dreamAppPhotoListSchema, 'Fotos.'), default: errorResponse },
});

const openverseSearch = createRoute({
  method: 'get',
  path: '/api/v1/dreams/openverse',
  tags,
  summary: 'Busca imagens no Openverse (409 com os recursos online desligados)',
  request: { query: dreamOpenverseQuerySchema },
  responses: { 200: jsonContent(dreamImageSearchSchema, 'Resultados.'), default: errorResponse },
});

const binaryImage = {
  description: 'Imagem raster.',
  content: { 'image/png': { schema: { type: 'string', format: 'binary' } } },
} as const;

const openverseThumb = createRoute({
  method: 'get',
  path: '/api/v1/dreams/openverse/{imageId}/thumb',
  tags,
  summary: 'Repasse da miniatura, só do cache da busca do usuário',
  request: { params: dreamOpenverseImageParamsSchema },
  responses: { 200: binaryImage, default: errorResponse },
});

const openverseImage = createRoute({
  method: 'get',
  path: '/api/v1/dreams/openverse/{imageId}/image',
  tags,
  summary: 'Repasse da original, só do cache da busca do usuário',
  request: { params: dreamOpenverseImageParamsSchema },
  responses: { 200: binaryImage, default: errorResponse },
});

const scopeSchema = z.union([z.literal('personal'), z.uuid()]);

const formFieldsSchema = z.strictObject({
  scope: scopeSchema.optional(),
  source: dreamImageSourceSchema.optional(),
  openverseId: z.uuid().optional(),
});

const IMAGE_CSP = "sandbox; default-src 'none'";
const RATE_LIMITED_MESSAGE = 'O Openverse pediu para tentar de novo em instantes.';
function imageResponse(bytes: Uint8Array, mime: string, fullSize?: boolean): Response {
  const headers: Record<string, string> = {
    'Content-Type': mime,
    'Content-Length': String(bytes.byteLength),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': IMAGE_CSP,
  };
  if (fullSize === false) {
    headers['X-Dream-Image-Full-Size'] = '0';
  }
  return new Response(new Uint8Array(bytes), { status: 200, headers });
}

function externalError(error: unknown): never {
  if (error instanceof DomainError && error.code === 'rate_limited') {
    throw new HttpError(502, 'rate_limited', RATE_LIMITED_MESSAGE);
  }
  throw error;
}

export function registerDreamImageRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(imageUpload, async (c) => {
    const ctx = ctxOf(c, vault);
    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      throw new ValidationError('Não foi possível ler o envio. Use multipart/form-data.');
    }
    const files = form.getAll('file');
    const thumbs = form.getAll('thumb');
    const [file] = files;
    const [thumb] = thumbs;
    if (files.length !== 1 || !(file instanceof File)) {
      throw new ValidationError('Envie exatamente um arquivo no campo "file".');
    }
    if (thumbs.length !== 1 || !(thumb instanceof File)) {
      throw new ValidationError('Envie exatamente uma miniatura no campo "thumb".');
    }
    const fields = Object.fromEntries(
      [...form.entries()].filter(([name]) => name !== 'file' && name !== 'thumb'),
    );
    const parsed = formFieldsSchema.safeParse(fields);
    if (!parsed.success) {
      throw new ValidationError('Campos do envio inválidos.');
    }
    const scope =
      parsed.data.scope === undefined || parsed.data.scope === 'personal'
        ? { cupolaId: null }
        : { cupolaId: parsed.data.scope };
    const pair = await vault.services.dreamImages.upload(
      ctx,
      scope,
      new Uint8Array(await file.arrayBuffer()),
      new Uint8Array(await thumb.arrayBuffer()),
      parsed.data.source ?? 'upload',
      parsed.data.openverseId ?? null,
    );
    return c.json(pair, 201);
  });
  app.openapi(appPhotos, (c) =>
    c.json(vault.services.dreamImages.appPhotos(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(openverseSearch, async (c) => {
    const { q, page } = c.req.valid('query');
    try {
      return c.json(await vault.services.dreamImages.search(ctxOf(c, vault), q, page), 200);
    } catch (error) {
      return externalError(error);
    }
  });
  app.openapi(openverseThumb, async (c) => {
    try {
      const content = await vault.services.dreamImages.proxyThumb(
        ctxOf(c, vault),
        c.req.valid('param').imageId,
      );
      return imageResponse(content.bytes, content.mime);
    } catch (error) {
      return externalError(error);
    }
  });
  app.openapi(openverseImage, async (c) => {
    try {
      const content = await vault.services.dreamImages.proxyImage(
        ctxOf(c, vault),
        c.req.valid('param').imageId,
      );
      return imageResponse(content.bytes, content.mime, content.fullSize);
    } catch (error) {
      return externalError(error);
    }
  });
}
