import { z } from 'zod';
import { idSchema, LIMITS, monthSchema } from './common.ts';
import { dreamCountSchema } from './dreams.ts';

const SCORE_MIN = 0;
const SCORE_MAX = 10;

const lifeWheelNoteSchema = z
  .string()
  .max(LIMITS.note, `Use no máximo ${String(LIMITS.note)} caracteres.`)
  .refine(
    (value) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value),
    'Caracteres de controle não são aceitos.',
  );

export const lifeWheelScoreInputSchema = z.strictObject({
  lifeAreaId: idSchema,
  score: z.int().min(SCORE_MIN).max(SCORE_MAX),
  note: lifeWheelNoteSchema.nullable().optional(),
});
export type LifeWheelScoreInput = z.infer<typeof lifeWheelScoreInputSchema>;

export const lifeWheelSaveInputSchema = z.strictObject({
  scores: z
    .array(lifeWheelScoreInputSchema)
    .max(LIMITS.lifeAreas)
    .refine(
      (scores) => new Set(scores.map((score) => score.lifeAreaId)).size === scores.length,
      'Área da vida repetida na avaliação.',
    ),
});
export type LifeWheelSaveInput = z.infer<typeof lifeWheelSaveInputSchema>;

export const lifeWheelScoreSchema = z.object({
  lifeAreaId: idSchema,
  lifeAreaName: z.string(),
  score: z.int().min(SCORE_MIN).max(SCORE_MAX),
  note: z.string().nullable(),
});
export type LifeWheelScore = z.infer<typeof lifeWheelScoreSchema>;

export const lifeWheelMonthSchema = z.object({
  month: monthSchema,
  scores: z.array(lifeWheelScoreSchema).max(LIMITS.lifeAreas),
});
export type LifeWheelMonth = z.infer<typeof lifeWheelMonthSchema>;

export const lifeWheelListSchema = z.object({
  items: z.array(lifeWheelMonthSchema).max(LIMITS.lifeWheelMonths),
});
export type LifeWheelList = z.infer<typeof lifeWheelListSchema>;

export const lifeWheelWithDreamsSchema = lifeWheelListSchema.extend({
  dreamCounts: z.array(dreamCountSchema).max(LIMITS.lifeAreas),
});
export type LifeWheelWithDreams = z.infer<typeof lifeWheelWithDreamsSchema>;

function monthIndex(month: string): number {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
}

export const lifeWheelRangeQuerySchema = z
  .strictObject({
    from: monthSchema,
    to: monthSchema,
  })
  .superRefine((value, ctx) => {
    const span = monthIndex(value.to) - monthIndex(value.from);
    if (span < 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: 'O mês final precisa ser o inicial ou depois.',
      });
    } else if (span + 1 > LIMITS.lifeWheelMonths) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: `A leitura da Roda cobre no máximo ${String(LIMITS.lifeWheelMonths)} meses.`,
      });
    }
  });
export type LifeWheelRangeQuery = z.infer<typeof lifeWheelRangeQuerySchema>;
