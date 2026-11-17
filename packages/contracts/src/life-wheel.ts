import { z } from 'zod';
import { idSchema, LIMITS, monthSchema } from './common.ts';

/**
 * Roda da Vida (contrato da fase 4, seções 2.7, 3.1, 4.4 e 5.3).
 *
 * Usa as áreas da vida do usuário, na ordem delas, com uma avaliação por mês (`AAAA-MM`):
 * nota inteira de 0 a 10 e uma nota de texto opcional por área. O histórico guarda o
 * `life_area_id`, então a área apagada continua aparecendo com o nome que tinha (2.7).
 */

const SCORE_MIN = 0;
const SCORE_MAX = 10;

/** Nota de texto por área: até 500 caracteres, sem os controles que não são quebra de linha. */
const lifeWheelNoteSchema = z
  .string()
  .max(LIMITS.note, `Use no máximo ${String(LIMITS.note)} caracteres.`)
  .refine(
    (value) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value),
    'Caracteres de controle não são aceitos.',
  );

/**
 * Uma nota da Roda na escrita: área, nota inteira de 0 a 10 e nota de texto opcional
 * (2.7). O `PUT` só aceita as notas, nunca o mês — ele vem no caminho.
 */
export const lifeWheelScoreInputSchema = z.strictObject({
  lifeAreaId: idSchema,
  score: z.int().min(SCORE_MIN).max(SCORE_MAX),
  note: lifeWheelNoteSchema.nullable().optional(),
});
export type LifeWheelScoreInput = z.infer<typeof lifeWheelScoreInputSchema>;

/**
 * `PUT /life-wheel/:month`: substitui o mês inteiro numa transação (4.4). Lista vazia é
 * válida e apaga as notas do mês, como apagar uma avaliação pela tela.
 */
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

/** Uma nota da Roda como a API devolve. */
export const lifeWheelScoreSchema = z.object({
  lifeAreaId: idSchema,
  /** Nome atual da área; a área apagada continua no histórico com este nome (2.7). */
  lifeAreaName: z.string(),
  score: z.int().min(SCORE_MIN).max(SCORE_MAX),
  note: z.string().nullable(),
});
export type LifeWheelScore = z.infer<typeof lifeWheelScoreSchema>;

/** `GET /life-wheel?from=&to=`: uma avaliação por mês, com as notas na ordem das áreas. */
export const lifeWheelMonthSchema = z.object({
  month: monthSchema,
  scores: z.array(lifeWheelScoreSchema).max(LIMITS.lifeAreas),
});
export type LifeWheelMonth = z.infer<typeof lifeWheelMonthSchema>;

/** Resposta da leitura por intervalo: no máximo 24 meses por chamada (6.3). */
export const lifeWheelListSchema = z.object({
  items: z.array(lifeWheelMonthSchema).max(LIMITS.lifeWheelMonths),
});
export type LifeWheelList = z.infer<typeof lifeWheelListSchema>;

/** Índice absoluto do mês, para medir a distância entre dois `AAAA-MM` sem `Date`. */
function monthIndex(month: string): number {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
}

/**
 * `GET /life-wheel?from=&to=`: intervalo obrigatório, do mais antigo ao mais novo, com no
 * máximo 24 meses (4.4 e 6.3).
 */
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
