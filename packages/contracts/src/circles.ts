import { z } from 'zod';
import { CALENDAR_PALETTES, calendarPaletteSchema } from './calendar.ts';
import { idSchema, LIMITS, singleLineText } from './common.ts';

export const CIRCLE_PALETTES = CALENDAR_PALETTES;
export const circlePaletteSchema = calendarPaletteSchema;
export type CirclePalette = (typeof CIRCLE_PALETTES)[number];

const revisionSchema = z.int().min(1);

const circleNameSchema = singleLineText(LIMITS.personCircleName);

export const circleSchema = z.object({
  id: idSchema,
  name: z.string(),
  palette: circlePaletteSchema,
  position: z.int(),
  personCount: z.int().min(0),
  revision: z.int(),
});
export type Circle = z.infer<typeof circleSchema>;

export const circleListSchema = z.object({
  items: z.array(circleSchema).max(LIMITS.circles),
});
export type CircleList = z.infer<typeof circleListSchema>;

export const circleCreateInputSchema = z.strictObject({
  name: circleNameSchema,
  palette: circlePaletteSchema,
});
export type CircleCreateInput = z.infer<typeof circleCreateInputSchema>;

export const circleUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    name: circleNameSchema.optional(),
    palette: circlePaletteSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 1, 'Informe ao menos um campo.');
export type CircleUpdateInput = z.infer<typeof circleUpdateInputSchema>;

export const circleOrderInputSchema = z.strictObject({
  ids: z
    .array(idSchema)
    .min(1)
    .max(LIMITS.circles)
    .refine((ids) => new Set(ids).size === ids.length, 'A lista tem círculos repetidos.'),
});
export type CircleOrderInput = z.infer<typeof circleOrderInputSchema>;

export const circleDeleteResultSchema = z.object({
  ok: z.literal(true),
  personCount: z.int().min(0),
});
export type CircleDeleteResult = z.infer<typeof circleDeleteResultSchema>;
