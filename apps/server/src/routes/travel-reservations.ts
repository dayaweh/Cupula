import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  MAX_FILE_BYTES,
  okSchema,
  travelReservationCreateInputSchema,
  travelReservationListQuerySchema,
  travelReservationListSchema,
  travelReservationPaidAccountInputSchema,
  travelReservationParamsSchema,
  travelReservationSchema,
  travelReservationUpdateInputSchema,
} from '@cupula/contracts';
import { PayloadTooLargeError, ValidationError } from '@cupula/domain';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent } from '../http.ts';

const tags = ['travel'];
const FILE_FIELD = 'file';

const travelTripParams = z.strictObject({ id: z.uuid() });

const reservationList = createRoute({
  method: 'get',
  path: '/api/v1/travel/trips/{id}/reservations',
  tags,
  summary: 'Reservas da viagem, em ordem de início',
  request: { params: travelTripParams, query: travelReservationListQuerySchema },
  responses: { 200: jsonContent(travelReservationListSchema, 'Reservas.'), default: errorResponse },
});

const reservationCreate = createRoute({
  method: 'post',
  path: '/api/v1/travel/trips/{id}/reservations',
  tags,
  summary: 'Cria a reserva com os campos comuns e os próprios do tipo',
  request: { params: travelTripParams, body: jsonBody(travelReservationCreateInputSchema) },
  responses: {
    201: jsonContent(travelReservationSchema, 'Reserva criada.'),
    default: errorResponse,
  },
});

const reservationGet = createRoute({
  method: 'get',
  path: '/api/v1/travel/trips/{id}/reservations/{reservationId}',
  tags,
  summary: 'Detalhe da reserva com anexos e gasto',
  request: { params: travelReservationParamsSchema },
  responses: { 200: jsonContent(travelReservationSchema, 'Reserva.'), default: errorResponse },
});

const reservationUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/travel/trips/{id}/reservations/{reservationId}',
  tags,
  summary: 'Edita a reserva com revisão otimista',
  request: {
    params: travelReservationParamsSchema,
    body: jsonBody(travelReservationUpdateInputSchema),
  },
  responses: {
    200: jsonContent(travelReservationSchema, 'Reserva alterada.'),
    default: errorResponse,
  },
});

const reservationDelete = createRoute({
  method: 'delete',
  path: '/api/v1/travel/trips/{id}/reservations/{reservationId}',
  tags,
  summary: 'Apaga a reserva sem apagar o gasto',
  request: { params: travelReservationParamsSchema },
  responses: { 200: jsonContent(okSchema, 'Reserva apagada.'), default: errorResponse },
});

const reservationPaid = createRoute({
  method: 'put',
  path: '/api/v1/travel/trips/{id}/reservations/{reservationId}/paid',
  tags,
  summary: 'Marca como paga (cria o gasto e o lançamento) ou desmarca',
  request: {
    params: travelReservationParamsSchema,
    body: jsonBody(travelReservationPaidAccountInputSchema),
  },
  responses: { 200: jsonContent(travelReservationSchema, 'Reserva paga.'), default: errorResponse },
});

const reservationFileUpload = createRoute({
  method: 'post',
  path: '/api/v1/travel/trips/{id}/reservations/{reservationId}/files',
  tags,
  summary: 'Envia um anexo cifrado (multipart, campo `file`), até 5 por reserva',
  request: {
    params: travelReservationParamsSchema,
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
    201: jsonContent(travelReservationSchema, 'Reserva com o anexo.'),
    default: errorResponse,
  },
});

const reservationFileDelete = createRoute({
  method: 'delete',
  path: '/api/v1/travel/trips/{id}/reservations/{reservationId}/files/{fileId}',
  tags,
  summary: 'Apaga o anexo com desfazer',
  request: { params: travelReservationParamsSchema.extend({ fileId: z.uuid() }) },
  responses: {
    200: jsonContent(travelReservationSchema, 'Reserva sem o anexo.'),
    default: errorResponse,
  },
});

export function registerTravelReservationRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(reservationList, (c) =>
    c.json(
      vault.services.travelReservations.list(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('query'),
      ),
      200,
    ),
  );
  app.openapi(reservationCreate, (c) =>
    c.json(
      vault.services.travelReservations.create(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      201,
    ),
  );
  app.openapi(reservationGet, (c) => {
    const { id, reservationId } = c.req.valid('param');
    return c.json(vault.services.travelReservations.get(ctxOf(c, vault), id, reservationId), 200);
  });
  app.openapi(reservationUpdate, (c) => {
    const { baseRevision, ...patch } = c.req.valid('json');
    const { id, reservationId } = c.req.valid('param');
    return c.json(
      vault.services.travelReservations.update(
        ctxOf(c, vault),
        id,
        reservationId,
        baseRevision,
        patch,
      ),
      200,
    );
  });
  app.openapi(reservationDelete, (c) => {
    const { id, reservationId } = c.req.valid('param');
    vault.services.travelReservations.remove(ctxOf(c, vault), id, reservationId);
    return c.json(okSchema.parse({ ok: true }), 200);
  });
  app.openapi(reservationPaid, async (c) => {
    const { id, reservationId } = c.req.valid('param');
    const { paid, baseRevision, accountId } = c.req.valid('json');
    return c.json(
      await vault.services.travelReservations.setPaid(
        ctxOf(c, vault),
        id,
        reservationId,
        paid,
        baseRevision,
        accountId ?? null,
      ),
      200,
    );
  });
  app.openapi(reservationFileUpload, async (c) => {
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
    if (file.size > MAX_FILE_BYTES) {
      throw new PayloadTooLargeError('O arquivo passa do limite de 50 MiB.');
    }
    const { id, reservationId } = c.req.valid('param');
    await vault.services.travelReservations.addFile(
      ctx,
      id,
      reservationId,
      new Uint8Array(await file.arrayBuffer()),
      file.name,
    );
    return c.json(vault.services.travelReservations.get(ctx, id, reservationId), 201);
  });
  app.openapi(reservationFileDelete, (c) => {
    const ctx = ctxOf(c, vault);
    const { id, reservationId, fileId } = c.req.valid('param');
    vault.services.travelReservations.removeFile(ctx, id, reservationId, fileId);
    return c.json(vault.services.travelReservations.get(ctx, id, reservationId), 200);
  });
}
