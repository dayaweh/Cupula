import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  cursorQuerySchema,
  eventSummarySchema,
  peopleListQuerySchema,
  peopleListSchema,
  peopleOverviewSchema,
  personBirthdayMonthSchema,
  personCadenceInputSchema,
  personCreateInputSchema,
  personDateInputSchema,
  personDateListSchema,
  personDateParamsSchema,
  personDateSchema,
  personDateUpdateInputSchema,
  personDeleteResultSchema,
  personDetailSchema,
  personEventsQueryInputSchema,
  personIdParamsSchema,
  personImpactSchema,
  personInteractionCreateInputSchema,
  personInteractionListSchema,
  personInteractionParamsSchema,
  personInteractionSchema,
  personInteractionUpdateInputSchema,
  personMentionTargetSchema,
  personMentionTargetsQuerySchema,
  personNoteInputSchema,
  personNotesListSchema,
  personSnoozeInputSchema,
  personTaskPageSchema,
  personTasksQuerySchema,
  travelTripRefSchema,
  personUpdateInputSchema,
  PERSON_PHOTO_MAX_BYTES,
  PERSON_MENTION_TARGETS_LIMIT,
} from '@cupula/contracts';
import { PayloadTooLargeError, ValidationError } from '@cupula/domain';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { RequestValidationError } from '../errors.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

const tags = ['people'];
const FILE_FIELD = 'file';

const personBirthdayQuerySchema = z.strictObject({
  month: z.coerce.number().int().min(1).max(12),
});

const personPhotoQuerySchema = z.strictObject({
  baseRevision: z.coerce.number().int().min(1),
});

const personPhotoFormSchema = z.strictObject({
  baseRevision: z.coerce.number().int().min(1),
});

const personMentionTargetsQuery = z.strictObject({
  q: personMentionTargetsQuerySchema.shape.q,
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PERSON_MENTION_TARGETS_LIMIT)
    .default(PERSON_MENTION_TARGETS_LIMIT),
});

const personMentionTargetListSchema = z.object({
  items: z.array(personMentionTargetSchema).max(PERSON_MENTION_TARGETS_LIMIT),
});

const personEventListSchema = z.object({ items: z.array(eventSummarySchema) });

const personTripsListSchema = z.object({
  items: z.array(travelTripRefSchema).max(500),
});

const peopleList = createRoute({
  method: 'get',
  path: '/api/v1/people',
  tags,
  summary: 'Lista pessoas com busca, filtros de círculo, tag, área e cadência, e cursor',
  request: { query: peopleListQuerySchema },
  responses: { 200: jsonContent(peopleListSchema, 'Pessoas.'), default: errorResponse },
});

const personCreate = createRoute({
  method: 'post',
  path: '/api/v1/people',
  tags,
  summary: 'Cria a pessoa com listas, círculos, tags, área e nota ligada',
  request: { body: jsonBody(personCreateInputSchema) },
  responses: {
    201: jsonContent(personDetailSchema, 'Pessoa criada.'),
    default: errorResponse,
  },
});

const peopleOverview = createRoute({
  method: 'get',
  path: '/api/v1/people/overview',
  tags,
  summary: 'Cartão da Início: até três aniversários de 30 dias e três pessoas a contatar',
  responses: {
    200: jsonContent(peopleOverviewSchema, 'Cartão da Início.'),
    default: errorResponse,
  },
});

const peopleToContact = createRoute({
  method: 'get',
  path: '/api/v1/people/to-contact',
  tags,
  summary: 'Visão "A contatar": só quem tem cadência ligada e venceu, da mais atrasada',
  responses: { 200: jsonContent(peopleListSchema, 'Pessoas a contatar.'), default: errorResponse },
});

const peopleBirthdays = createRoute({
  method: 'get',
  path: '/api/v1/people/birthdays',
  tags,
  summary: 'Visão "Aniversários": aniversariantes do mês pedido',
  request: { query: personBirthdayQuerySchema },
  responses: {
    200: jsonContent(personBirthdayMonthSchema, 'Aniversariantes do mês.'),
    default: errorResponse,
  },
});

const peopleMentionTargets = createRoute({
  method: 'get',
  path: '/api/v1/people/mention-targets',
  tags,
  summary: 'Autocomplete da menção `@`: nome, apelido e foto (no máximo oito)',
  request: { query: personMentionTargetsQuery },
  responses: {
    200: jsonContent(personMentionTargetListSchema, 'Alvos da menção.'),
    default: errorResponse,
  },
});

const personGet = createRoute({
  method: 'get',
  path: '/api/v1/people/{id}',
  tags,
  summary: 'Detalhe da pessoa, com listas, nota, cadência, contadores e recentes',
  request: { params: personIdParamsSchema },
  responses: { 200: jsonContent(personDetailSchema, 'Pessoa.'), default: errorResponse },
});

const personUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/people/{id}',
  tags,
  summary: 'Edita a pessoa com revisão otimista; as listas substituem o conjunto',
  request: { params: personIdParamsSchema, body: jsonBody(personUpdateInputSchema) },
  responses: { 200: jsonContent(personDetailSchema, 'Pessoa alterada.'), default: errorResponse },
});

const personDelete = createRoute({
  method: 'delete',
  path: '/api/v1/people/{id}',
  tags,
  summary: 'Exclui a pessoa logicamente com desfazer e devolve o impacto',
  request: { params: personIdParamsSchema },
  responses: {
    200: jsonContent(personDeleteResultSchema, 'Pessoa excluída.'),
    default: errorResponse,
  },
});

const personImpact = createRoute({
  method: 'get',
  path: '/api/v1/people/{id}/impact',
  tags,
  summary: 'Contadores do diálogo de exclusão (menções, notas, eventos, tarefas, interações)',
  request: { params: personIdParamsSchema },
  responses: {
    200: jsonContent(personImpactSchema, 'Impacto da exclusão.'),
    default: errorResponse,
  },
});

const personTasks = createRoute({
  method: 'get',
  path: '/api/v1/people/{id}/tasks',
  tags,
  summary: 'Tarefas ligadas à pessoa, com o título do pai na subtarefa',
  request: { params: personIdParamsSchema, query: personTasksQuerySchema },
  responses: {
    200: jsonContent(personTaskPageSchema, 'Tarefas da pessoa.'),
    default: errorResponse,
  },
});

const personTrips = createRoute({
  method: 'get',
  path: '/api/v1/people/{id}/trips',
  tags,
  summary: 'Viagens do próprio dono em que a pessoa é companheira',
  request: { params: personIdParamsSchema },
  responses: {
    200: jsonContent(personTripsListSchema, 'Viagens da pessoa.'),
    default: errorResponse,
  },
});

const personEvents = createRoute({
  method: 'get',
  path: '/api/v1/people/{id}/events',
  tags,
  summary: 'Eventos ligados à pessoa numa janela de até 62 dias',
  request: { params: personIdParamsSchema, query: personEventsQueryInputSchema },
  responses: {
    200: jsonContent(personEventListSchema, 'Eventos da pessoa.'),
    default: errorResponse,
  },
});

const personNotes = createRoute({
  method: 'get',
  path: '/api/v1/people/{id}/notes',
  tags,
  summary: 'Notas pessoais vivas que mencionam a pessoa, por atualização',
  request: { params: personIdParamsSchema, query: cursorQuerySchema },
  responses: {
    200: jsonContent(personNotesListSchema, 'Notas e menções.'),
    default: errorResponse,
  },
});

const personInteractions = createRoute({
  method: 'get',
  path: '/api/v1/people/{id}/interactions',
  tags,
  summary: 'Interações manuais e encontros derivados, em ordem decrescente',
  request: { params: personIdParamsSchema, query: cursorQuerySchema },
  responses: {
    200: jsonContent(personInteractionListSchema, 'Interações.'),
    default: errorResponse,
  },
});

const personInteractionCreate = createRoute({
  method: 'post',
  path: '/api/v1/people/{id}/interactions',
  tags,
  summary: 'Registra uma interação (tipo, data até hoje e nota curta)',
  request: { params: personIdParamsSchema, body: jsonBody(personInteractionCreateInputSchema) },
  responses: {
    201: jsonContent(personInteractionSchema, 'Interação criada.'),
    default: errorResponse,
  },
});

const personInteractionUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/people/{id}/interactions/{interactionId}',
  tags,
  summary: 'Edita a interação com revisão otimista',
  request: {
    params: personInteractionParamsSchema,
    body: jsonBody(personInteractionUpdateInputSchema),
  },
  responses: {
    200: jsonContent(personInteractionSchema, 'Interação alterada.'),
    default: errorResponse,
  },
});

const personInteractionDelete = createRoute({
  method: 'delete',
  path: '/api/v1/people/{id}/interactions/{interactionId}',
  tags,
  summary: 'Apaga a interação com desfazer',
  request: { params: personInteractionParamsSchema },
  responses: {
    200: jsonContent(z.object({ ok: z.literal(true) }), 'Interação apagada.'),
    default: errorResponse,
  },
});

const personContact = createRoute({
  method: 'post',
  path: '/api/v1/people/{id}/contact',
  tags,
  summary: 'Falei com ela: cria a interação de hoje e zera o prazo',
  request: { params: personIdParamsSchema },
  responses: { 200: jsonContent(personDetailSchema, 'Pessoa contactada.'), default: errorResponse },
});

const personSnooze = createRoute({
  method: 'post',
  path: '/api/v1/people/{id}/snooze',
  tags,
  summary: 'Adia o prazo da cadência em 1, 3 ou 7 dias',
  request: { params: personIdParamsSchema, body: jsonBody(personSnoozeInputSchema) },
  responses: { 200: jsonContent(personDetailSchema, 'Prazo adiado.'), default: errorResponse },
});

const personCadence = createRoute({
  method: 'put',
  path: '/api/v1/people/{id}/cadence',
  tags,
  summary: 'Liga (falar a cada N dias) ou desliga a cadência',
  request: { params: personIdParamsSchema, body: jsonBody(personCadenceInputSchema) },
  responses: { 200: jsonContent(personDetailSchema, 'Cadência alterada.'), default: errorResponse },
});

const personNote = createRoute({
  method: 'put',
  path: '/api/v1/people/{id}/note',
  tags,
  summary: 'Liga a nota pessoal livre à pessoa, ou desliga com `pageId: null`',
  request: { params: personIdParamsSchema, body: jsonBody(personNoteInputSchema) },
  responses: { 200: jsonContent(personDetailSchema, 'Nota ligada.'), default: errorResponse },
});

const personDates = createRoute({
  method: 'get',
  path: '/api/v1/people/{id}/dates',
  tags,
  summary: 'Datas personalizadas da pessoa',
  request: { params: personIdParamsSchema },
  responses: { 200: jsonContent(personDateListSchema, 'Datas.'), default: errorResponse },
});

const personDateCreate = createRoute({
  method: 'post',
  path: '/api/v1/people/{id}/dates',
  tags,
  summary: 'Cria uma data anual ou única',
  request: { params: personIdParamsSchema, body: jsonBody(personDateInputSchema) },
  responses: { 201: jsonContent(personDateSchema, 'Data criada.'), default: errorResponse },
});

const personDateUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/people/{id}/dates/{dateId}',
  tags,
  summary: 'Edita a data com revisão otimista',
  request: { params: personDateParamsSchema, body: jsonBody(personDateUpdateInputSchema) },
  responses: { 200: jsonContent(personDateSchema, 'Data alterada.'), default: errorResponse },
});

const personDateDelete = createRoute({
  method: 'delete',
  path: '/api/v1/people/{id}/dates/{dateId}',
  tags,
  summary: 'Apaga a data com desfazer',
  request: { params: personDateParamsSchema },
  responses: {
    200: jsonContent(z.object({ ok: z.literal(true) }), 'Data apagada.'),
    default: errorResponse,
  },
});

const personPhotoSet = createRoute({
  method: 'put',
  path: '/api/v1/people/{id}/photo',
  tags,
  summary:
    'Troca a foto (multipart, campo `file` e `baseRevision`); exige raster quadrado até 512 px',
  request: {
    params: personIdParamsSchema,
    body: {
      required: true,
      content: {
        'multipart/form-data': {
          schema: {
            type: 'object',
            required: [FILE_FIELD, 'baseRevision'],
            properties: {
              [FILE_FIELD]: { type: 'string', format: 'binary' },
              baseRevision: { type: 'string' },
            },
          },
        },
      },
    },
  },
  responses: {
    200: jsonContent(personDetailSchema, 'Pessoa com a foto nova.'),
    default: errorResponse,
  },
});

const personPhotoDelete = createRoute({
  method: 'delete',
  path: '/api/v1/people/{id}/photo',
  tags,
  summary: 'Apaga a foto com desfazer (`baseRevision` na consulta)',
  request: { params: personIdParamsSchema, query: personPhotoQuerySchema },
  responses: { 200: jsonContent(personDetailSchema, 'Pessoa sem a foto.'), default: errorResponse },
});

function formFieldsOf(form: FormData): Record<string, unknown> {
  return Object.fromEntries([...form.entries()].filter(([name]) => name !== FILE_FIELD));
}

export function registerPeopleRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(peopleList, (c) =>
    c.json(vault.services.people.list(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(personCreate, (c) =>
    c.json(vault.services.people.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  app.openapi(peopleOverview, (c) => c.json(vault.services.people.overview(ctxOf(c, vault)), 200));
  app.openapi(peopleToContact, (c) =>
    c.json(vault.services.people.toContact(ctxOf(c, vault)), 200),
  );
  app.openapi(peopleBirthdays, (c) =>
    c.json(vault.services.people.birthdays(ctxOf(c, vault), c.req.valid('query').month), 200),
  );
  app.openapi(peopleMentionTargets, (c) => {
    const { q, limit } = c.req.valid('query');
    return c.json({ items: vault.services.people.mentionTargets(ctxOf(c, vault), q, limit) }, 200);
  });

  app.openapi(personGet, (c) =>
    c.json(vault.services.people.get(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(personUpdate, (c) => {
    const { baseRevision, ...patch } = c.req.valid('json');
    return c.json(
      vault.services.people.update(ctxOf(c, vault), c.req.valid('param').id, baseRevision, patch),
      200,
    );
  });
  app.openapi(personDelete, (c) =>
    c.json(vault.services.people.remove(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(personImpact, (c) =>
    c.json(vault.services.people.impact(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(personTrips, (c) =>
    c.json(vault.services.people.trips(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(personTasks, (c) =>
    c.json(
      vault.services.people.tasks(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('query')),
      200,
    ),
  );
  app.openapi(personEvents, (c) => {
    const { from, to } = c.req.valid('query');
    return c.json(
      vault.services.people.events(ctxOf(c, vault), c.req.valid('param').id, { from, to }),
      200,
    );
  });
  app.openapi(personNotes, (c) => {
    const { cursor, limit } = c.req.valid('query');
    return c.json(
      vault.services.people.notes(ctxOf(c, vault), c.req.valid('param').id, {
        ...(cursor === undefined ? {} : { cursor }),
        limit,
      }),
      200,
    );
  });

  app.openapi(personInteractions, (c) => {
    const { cursor, limit } = c.req.valid('query');
    return c.json(
      vault.services.people.interactions(ctxOf(c, vault), c.req.valid('param').id, {
        ...(cursor === undefined ? {} : { cursor }),
        limit,
      }),
      200,
    );
  });
  app.openapi(personInteractionCreate, (c) =>
    c.json(
      vault.services.people.addInteraction(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      201,
    ),
  );
  app.openapi(personInteractionUpdate, (c) => {
    const { baseRevision, kind, occurredOn, summary } = c.req.valid('json');
    const { id, interactionId } = c.req.valid('param');
    return c.json(
      vault.services.people.updateInteraction(ctxOf(c, vault), id, interactionId, baseRevision, {
        ...(kind === undefined ? {} : { kind }),
        ...(occurredOn === undefined ? {} : { occurredOn }),
        ...(summary === undefined ? {} : { summary }),
      }),
      200,
    );
  });
  app.openapi(personInteractionDelete, (c) => {
    const { id, interactionId } = c.req.valid('param');
    vault.services.people.removeInteraction(ctxOf(c, vault), id, interactionId);
    return c.json(OK, 200);
  });

  app.openapi(personContact, (c) =>
    c.json(vault.services.people.markContacted(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(personSnooze, (c) =>
    c.json(
      vault.services.people.snooze(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json').days,
      ),
      200,
    ),
  );
  app.openapi(personCadence, (c) => {
    const { everyDays, baseRevision } = c.req.valid('json');
    return c.json(
      vault.services.people.setCadence(
        ctxOf(c, vault),
        c.req.valid('param').id,
        everyDays,
        baseRevision,
      ),
      200,
    );
  });
  app.openapi(personNote, (c) => {
    const { pageId, baseRevision } = c.req.valid('json');
    return c.json(
      vault.services.people.linkNote(
        ctxOf(c, vault),
        c.req.valid('param').id,
        pageId,
        baseRevision,
      ),
      200,
    );
  });

  app.openapi(personDates, (c) =>
    c.json(vault.services.people.dates(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(personDateCreate, (c) =>
    c.json(
      vault.services.people.addDate(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('json')),
      201,
    ),
  );
  app.openapi(personDateUpdate, (c) => {
    const { baseRevision, label, month, day, year, yearly } = c.req.valid('json');
    const { id, dateId } = c.req.valid('param');
    return c.json(
      vault.services.people.updateDate(ctxOf(c, vault), id, dateId, baseRevision, {
        ...(label === undefined ? {} : { label }),
        ...(month === undefined ? {} : { month }),
        ...(day === undefined ? {} : { day }),
        ...(year === undefined ? {} : { year }),
        ...(yearly === undefined ? {} : { yearly }),
      }),
      200,
    );
  });
  app.openapi(personDateDelete, (c) => {
    const { id, dateId } = c.req.valid('param');
    vault.services.people.removeDate(ctxOf(c, vault), id, dateId);
    return c.json(OK, 200);
  });

  app.openapi(personPhotoSet, async (c) => {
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
    if (file.size > PERSON_PHOTO_MAX_BYTES) {
      throw new PayloadTooLargeError('A foto passa do limite de 5 MiB.');
    }
    const parsed = personPhotoFormSchema.safeParse(formFieldsOf(form));
    if (!parsed.success) {
      throw new RequestValidationError('form', parsed.error.issues);
    }
    return c.json(
      await vault.services.people.setPhoto(
        ctx,
        c.req.valid('param').id,
        new Uint8Array(await file.arrayBuffer()),
        file.name,
        parsed.data.baseRevision,
      ),
      200,
    );
  });
  app.openapi(personPhotoDelete, (c) =>
    c.json(
      vault.services.people.removePhoto(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('query').baseRevision,
      ),
      200,
    ),
  );
}
