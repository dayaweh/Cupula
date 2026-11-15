import { z } from 'zod';
import { idSchema, LIMITS, singleLineText, timestampSchema } from './common.ts';

/**
 * Calendários locais do usuário (contrato da fase 2, seções 2.3, 3.1 e 5.2).
 *
 * `palette` é uma enumeração de oito nomes do design system, nunca `#RRGGBB`: o front
 * aplica `data-area="<paleta>"` sobre os tokens `--area-*` já existentes (2.3).
 */

export const CALENDAR_PALETTES = [
  'blue',
  'amber',
  'orange',
  'green',
  'violet',
  'red',
  'teal',
  'magenta',
] as const;
export type CalendarPalette = (typeof CALENDAR_PALETTES)[number];

export const calendarPaletteSchema = z.enum(CALENDAR_PALETTES);

/** Quem manda no registro: o app (`local`) ou o Google (fase 3, 2.15). */
export const AGENDA_ORIGINS = ['local', 'google'] as const;
export type AgendaOrigin = (typeof AGENDA_ORIGINS)[number];
export const agendaOriginSchema = z.enum(AGENDA_ORIGINS);

const calendarNameSchema = singleLineText(LIMITS.calendarName);

export const calendarCreateInputSchema = z.strictObject({
  name: calendarNameSchema,
  palette: calendarPaletteSchema,
  /** No máximo um calendário padrão por usuário; o serviço desmarca o anterior. */
  isDefault: z.boolean().optional(),
});
export type CalendarCreateInput = z.infer<typeof calendarCreateInputSchema>;

export const calendarUpdateInputSchema = z
  .strictObject({
    name: calendarNameSchema.optional(),
    palette: calendarPaletteSchema.optional(),
    isVisible: z.boolean().optional(),
    isDefault: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Informe ao menos um campo.');
export type CalendarUpdateInput = z.infer<typeof calendarUpdateInputSchema>;

/** `PUT /calendars/order`: todos os calendários vivos, na nova ordem, cada um uma vez. */
export const calendarOrderInputSchema = z.strictObject({
  ids: z
    .array(idSchema)
    .min(1)
    .max(LIMITS.calendars)
    .refine((ids) => new Set(ids).size === ids.length, 'A lista tem calendários repetidos.'),
});
export type CalendarOrderInput = z.infer<typeof calendarOrderInputSchema>;

/** Calendário como a API devolve (`CalendarSummary`, 5.2). */
export const calendarSchema = z.object({
  id: idSchema,
  name: z.string(),
  palette: calendarPaletteSchema,
  position: z.int(),
  isVisible: z.boolean(),
  isDefault: z.boolean(),
  origin: agendaOriginSchema,
  /** Preenchido só depois da fase 3. */
  googleCalendarId: z.string().nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Calendar = z.infer<typeof calendarSchema>;
export type CalendarSummary = Calendar;

/** `GET /calendars`: lista curta, sem paginação; o serviço recusa acima do teto. */
export const calendarListSchema = z.object({
  items: z.array(calendarSchema).max(LIMITS.calendars),
});
export type CalendarList = z.infer<typeof calendarListSchema>;

/** `DELETE /calendars/:id`: quantos eventos vivos há (o serviço recusa acima de zero). */
export const calendarDeleteResultSchema = z.object({
  ok: z.literal(true),
  events: z.int().min(0),
});
export type CalendarDeleteResult = z.infer<typeof calendarDeleteResultSchema>;
