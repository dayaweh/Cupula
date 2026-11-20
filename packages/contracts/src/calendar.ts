import { z } from 'zod';
import { idSchema, LIMITS, singleLineText, timestampSchema } from './common.ts';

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

export const AGENDA_ORIGINS = ['local', 'google'] as const;
export type AgendaOrigin = (typeof AGENDA_ORIGINS)[number];
export const agendaOriginSchema = z.enum(AGENDA_ORIGINS);

const calendarNameSchema = singleLineText(LIMITS.calendarName);

export const calendarCreateInputSchema = z.strictObject({
  name: calendarNameSchema,
  palette: calendarPaletteSchema,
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

export const calendarOrderInputSchema = z.strictObject({
  ids: z
    .array(idSchema)
    .min(1)
    .max(LIMITS.calendars)
    .refine((ids) => new Set(ids).size === ids.length, 'A lista tem calendários repetidos.'),
});
export type CalendarOrderInput = z.infer<typeof calendarOrderInputSchema>;

export const calendarSchema = z.object({
  id: idSchema,
  name: z.string(),
  palette: calendarPaletteSchema,
  position: z.int(),
  isVisible: z.boolean(),
  isDefault: z.boolean(),
  origin: agendaOriginSchema,
  googleCalendarId: z.string().nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Calendar = z.infer<typeof calendarSchema>;
export type CalendarSummary = Calendar;

export const calendarListSchema = z.object({
  items: z.array(calendarSchema).max(LIMITS.calendars),
});
export type CalendarList = z.infer<typeof calendarListSchema>;

export const calendarDeleteResultSchema = z.object({
  ok: z.literal(true),
  events: z.int().min(0),
});
export type CalendarDeleteResult = z.infer<typeof calendarDeleteResultSchema>;
