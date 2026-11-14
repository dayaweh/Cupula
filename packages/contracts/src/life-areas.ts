import { z } from 'zod';
import { colorSchema, idSchema, LIMITS, singleLineText, timestampSchema } from './common.ts';

const nameSchema = singleLineText(LIMITS.name);
const iconSchema = z
  .string()
  .max(64)
  .regex(/^[a-z0-9][a-z0-9-]*$/, 'Ícone inválido.');
const positionSchema = z.int().min(0).max(100_000);

export const lifeAreaCreateInputSchema = z.strictObject({
  name: nameSchema,
  color: colorSchema.nullable().optional(),
  icon: iconSchema.nullable().optional(),
  position: positionSchema.optional(),
});
export type LifeAreaCreateInput = z.infer<typeof lifeAreaCreateInputSchema>;

export const lifeAreaUpdateInputSchema = z
  .strictObject({
    name: nameSchema.optional(),
    color: colorSchema.nullable().optional(),
    icon: iconSchema.nullable().optional(),
    position: positionSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Informe ao menos um campo.');
export type LifeAreaUpdateInput = z.infer<typeof lifeAreaUpdateInputSchema>;

/** `PUT /life-areas/order`: todas as áreas vivas, na nova ordem, cada uma uma vez. */
export const lifeAreaOrderInputSchema = z.strictObject({
  ids: z
    .array(idSchema)
    .min(1)
    .max(LIMITS.lifeAreas)
    .refine((ids) => new Set(ids).size === ids.length, 'A lista tem áreas repetidas.'),
});
export type LifeAreaOrderInput = z.infer<typeof lifeAreaOrderInputSchema>;

export const lifeAreaSchema = z.object({
  id: idSchema,
  name: z.string(),
  color: z.string().nullable(),
  icon: z.string().nullable(),
  position: z.int(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type LifeArea = z.infer<typeof lifeAreaSchema>;

/** `GET /life-areas`: todas as áreas, sem paginação. Teto: `LIMITS.lifeAreas` por usuário. */
export const lifeAreaListSchema = z.object({
  items: z.array(lifeAreaSchema).max(LIMITS.lifeAreas),
});
export type LifeAreaList = z.infer<typeof lifeAreaListSchema>;
