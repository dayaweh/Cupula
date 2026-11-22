import { z } from 'zod';
import { agendaOriginSchema, calendarPaletteSchema } from './calendar.ts';
import {
  blockIdSchema,
  cursorSchema,
  idSchema,
  LIMITS,
  pageLimitSchema,
  timestampQuerySchema,
  timestampSchema,
} from './common.ts';
import { financeCategoryKindSchema, positiveCentsSchema } from './finance.ts';
import { taskPrioritySchema } from './tasks.ts';
import { travelReservationTypeSchema, travelStatusSchema } from './travel.ts';

const DAY_MS = 24 * 60 * 60 * 1_000;

export const AGENDA_SOURCE_IDS = [
  'events',
  'tasks',
  'routines',
  'reminders',
  'habits',
  'finance',
  'projects',
  'people',
  'travel',
] as const;
export const agendaSourceIdSchema = z.enum(AGENDA_SOURCE_IDS);
export type AgendaSourceId = z.infer<typeof agendaSourceIdSchema>;

export const AGENDA_ICONS = [
  'calendar-days',
  'square-check',
  'list-checks',
  'alarm-clock',
  'wallet',
  'folder-kanban',
  'users-round',
  'plane',
  'ticket',
  'map-pin',
] as const;
export const agendaIconSchema = z.enum(AGENDA_ICONS);
export type AgendaIconName = z.infer<typeof agendaIconSchema>;

export const AGENDA_KINDS = [
  'event',
  'task',
  'routine',
  'reminder',
  'habit',
  'bill',
  'project',
  'person',
  'trip',
  'trip_reservation',
  'trip_item',
] as const;
export const agendaKindSchema = z.enum(AGENDA_KINDS);
export type AgendaKind = z.infer<typeof agendaKindSchema>;

export const AGENDA_LIMITS = Object.freeze({
  windowDays: LIMITS.agendaWindowDays,
  windowMs: LIMITS.agendaWindowDays * DAY_MS,
  items: LIMITS.agendaItems,
  itemsPerSource: LIMITS.agendaItemsPerSource,
});

const MAX_AGENDA_SOURCE_IDS = LIMITS.agendaSources;

export const AGENDA_MAX_INSTANT = 8_640_000_000_000_000 - 366 * DAY_MS;

export type AgendaRangeBounds =
  | { readonly ok: true; readonly from: number; readonly to: number }
  | { readonly ok: false; readonly reason: 'invalid' | 'window' | 'horizon' };

export function agendaRangeErrorMessage(reason: 'invalid' | 'window' | 'horizon'): string {
  switch (reason) {
    case 'window':
      return `A janela do feed passa de ${String(AGENDA_LIMITS.windowDays)} dias.`;
    case 'horizon':
      return 'O fim do feed passa do limite de data aceito.';
    case 'invalid':
      return 'Intervalo do feed inválido.';
  }
}

export function agendaRangeBounds(from: number, to: number): AgendaRangeBounds {
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    to < 0 ||
    to <= from ||
    from > 8_640_000_000_000_000
  ) {
    return { ok: false, reason: 'invalid' };
  }
  if (to - from > AGENDA_LIMITS.windowMs) {
    return { ok: false, reason: 'window' };
  }
  if (to > AGENDA_MAX_INSTANT) {
    return { ok: false, reason: 'horizon' };
  }
  return { ok: true, from, to };
}

export const agendaOccurrenceMetaSchema = z.object({
  status: z.enum(['open', 'done']).optional(),
  priority: taskPrioritySchema.optional(),
  pageId: idSchema.nullable().optional(),
  blockId: blockIdSchema.nullable().optional(),
  eventId: idSchema.optional(),
  taskId: idSchema.optional(),
  routineId: idSchema.optional(),
  calendarId: idSchema.optional(),
  travelMinutes: z.int().optional(),
  checkedSteps: z.int().optional(),
  totalSteps: z.int().optional(),
  habitId: idSchema.optional(),
  value: z.number().optional(),
  target: z.number().nullable().optional(),
  unit: z.string().max(LIMITS.unit).nullable().optional(),
  done: z.boolean().optional(),
  link: z.string().nullable().optional(),
  billOrigin: z.enum(['recurrence', 'planned', 'statement']).optional(),
  recurrenceId: idSchema.optional(),
  transactionId: idSchema.optional(),
  accountId: idSchema.optional(),
  amountCents: positiveCentsSchema.optional(),
  kind: financeCategoryKindSchema.optional(),
  projectId: idSchema.optional(),
  projectName: z.string().max(LIMITS.projectName).optional(),
  milestoneId: idSchema.optional(),
  projectItem: z.enum(['deadline', 'milestone']).optional(),
  projectPalette: calendarPaletteSchema.optional(),
  origin: agendaOriginSchema.optional(),
  personId: idSchema.optional(),
  personName: z.string().max(LIMITS.peopleName).optional(),
  personItem: z.enum(['birthday', 'date']).optional(),
  age: z.int().min(0).optional(),
  dateId: idSchema.optional(),
  label: z.string().max(LIMITS.personDateLabel).optional(),
  tripId: idSchema.optional(),
  tripName: z.string().max(LIMITS.travelTripName).optional(),
  tripStatus: travelStatusSchema.optional(),
  reservationId: idSchema.optional(),
  reservationType: travelReservationTypeSchema.optional(),
  place: z.string().max(LIMITS.travelReservationPlace).optional(),
  confirmationCode: z.string().max(LIMITS.travelConfirmationCode).optional(),
  itemId: idSchema.optional(),
});
export type AgendaOccurrenceMeta = z.infer<typeof agendaOccurrenceMetaSchema>;

export const agendaOccurrenceSchema = z.object({
  kind: agendaKindSchema,
  id: idSchema,
  occurrenceAt: timestampSchema,
  title: z.string(),
  start: timestampSchema,
  end: timestampSchema,
  allDay: z.boolean(),
  timeZone: z.string(),
  palette: calendarPaletteSchema,
  icon: agendaIconSchema,
  sourceId: z.string().nullable(),
  navigable: z.boolean(),
  meta: agendaOccurrenceMetaSchema,
});
export type AgendaOccurrence = z.infer<typeof agendaOccurrenceSchema>;

export const agendaFeedSchema = z.object({
  items: z.array(agendaOccurrenceSchema).max(AGENDA_LIMITS.items),
  truncated: z.boolean(),
  nextCursor: cursorSchema.nullable(),
});
export type AgendaFeed = z.infer<typeof agendaFeedSchema>;

const agendaSourcesInputSchema = z
  .union([z.string().max(LIMITS.entityType * MAX_AGENDA_SOURCE_IDS), z.array(z.string())])
  .transform((value) => (typeof value === 'string' ? value.split(',') : value))
  .pipe(z.array(agendaSourceIdSchema).min(1).max(MAX_AGENDA_SOURCE_IDS));

function agendaFeedQuery(withTimestamp: z.ZodType<number>) {
  return z
    .strictObject({
      from: withTimestamp,
      to: withTimestamp,
      sources: agendaSourcesInputSchema.optional(),
      cursor: cursorSchema.optional(),
      limit: pageLimitSchema,
    })
    .superRefine((value, ctx) => {
      const bounds = agendaRangeBounds(value.from, value.to);
      if (!bounds.ok) {
        ctx.addIssue({
          code: 'custom',
          path: ['to'],
          message: agendaRangeErrorMessage(bounds.reason),
        });
      }
    });
}

export const agendaFeedQuerySchema = agendaFeedQuery(timestampSchema);
export type AgendaFeedQuery = z.infer<typeof agendaFeedQuerySchema>;

export const agendaFeedQueryInputSchema = agendaFeedQuery(timestampQuerySchema);
export type AgendaFeedQueryInput = z.infer<typeof agendaFeedQueryInputSchema>;

export const agendaSourceSchema = z.object({
  id: agendaSourceIdSchema,
  label: z.string(),
  icon: agendaIconSchema,
  palettes: z.array(calendarPaletteSchema).min(1).max(LIMITS.calendarPalettes),
});
export type AgendaSource = z.infer<typeof agendaSourceSchema>;

export const agendaSourceListSchema = z.object({
  items: z.array(agendaSourceSchema).max(LIMITS.agendaSources),
});
export type AgendaSourceList = z.infer<typeof agendaSourceListSchema>;
