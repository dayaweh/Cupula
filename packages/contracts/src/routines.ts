import { z } from 'zod';
import {
  daySchema,
  idSchema,
  LIMITS,
  singleLineText,
  timestampSchema,
  timeOfDaySchema,
} from './common.ts';

/**
 * Rotinas (contrato da fase 2, seções 2.5, 3.1, 4.5 e 5.4).
 *
 * Rotina é ritual do dia, não evento nem hábito: horário, dias da semana, passos e uma
 * marcação por passo e por dia (`AAAA-MM-DD` no fuso do usuário). Não tem `rrule`, não
 * tem exceção por ocorrência e não vai ao Google.
 */

const revisionSchema = z.int().min(1);

/** Dias da semana: 0 = domingo. O banco guarda `1,2,3`; a API expõe lista de inteiros. */
const daysOfWeekSchema = z
  .array(z.int().min(0).max(6))
  .min(1, 'Escolha ao menos um dia.')
  .max(7)
  .refine((days) => new Set(days).size === days.length, 'Dia da semana repetido.');

const routineDurationSchema = z
  .int()
  .min(LIMITS.routineDurationMinutesMin)
  .max(LIMITS.routineDurationMinutesMax);

const stepDurationSchema = z.int().min(1).max(LIMITS.routineDurationMinutesMax);

const reminderOffsetSchema = z.int().min(0).max(LIMITS.routineReminderMinutes);

const routineIconSchema = z
  .string()
  .max(64)
  .refine((value) => !/\p{Cc}/u.test(value), 'Caracteres de controle não são aceitos.');

export const routineStepSchema = z.object({
  id: idSchema,
  routineId: idSchema,
  title: z.string(),
  durationMinutes: z.int().nullable(),
  position: z.int(),
});
export type RoutineStep = z.infer<typeof routineStepSchema>;

export const routineSummarySchema = z.object({
  id: idSchema,
  title: z.string(),
  icon: z.string().nullable(),
  startTime: timeOfDaySchema,
  durationMinutes: z.int(),
  daysOfWeek: z.array(z.int().min(0).max(6)).min(1).max(7),
  reminderOffsetMinutes: z.int().nullable(),
  isActive: z.boolean(),
  pageId: idSchema.nullable(),
  position: z.int(),
  revision: z.int(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type RoutineSummary = z.infer<typeof routineSummarySchema>;

export const routineDetailSchema = routineSummarySchema.extend({
  steps: z.array(routineStepSchema).max(LIMITS.routineSteps),
});
export type RoutineDetail = z.infer<typeof routineDetailSchema>;

/** `GET /routines`: lista curta, sem paginação, com os passos de cada rotina. */
export const routineListSchema = z.object({
  items: z.array(routineDetailSchema).max(LIMITS.routines),
});
export type RoutineList = z.infer<typeof routineListSchema>;

/** Estado de um passo em um dia. */
export const routineDayStepSchema = z.object({
  stepId: idSchema,
  title: z.string(),
  durationMinutes: z.int().nullable(),
  position: z.int(),
  checked: z.boolean(),
  /** Instante da marcação; nulo quando o passo está sem marcar. */
  checkedAt: timestampSchema.nullable(),
});
export type RoutineDayStep = z.infer<typeof routineDayStepSchema>;

/** `GET /routines/today` e `POST /routines/:id/check`: a rotina com o estado do dia. */
export const routineDayStatusSchema = z.object({
  routineId: idSchema,
  title: z.string(),
  icon: z.string().nullable(),
  day: daySchema,
  startTime: timeOfDaySchema,
  durationMinutes: z.int(),
  total: z.int().min(0),
  checked: z.int().min(0),
  done: z.boolean(),
  steps: z.array(routineDayStepSchema).max(LIMITS.routineSteps),
});
export type RoutineDayStatus = z.infer<typeof routineDayStatusSchema>;

export const routineDayListSchema = z.object({
  items: z.array(routineDayStatusSchema).max(LIMITS.routines),
});
export type RoutineDayList = z.infer<typeof routineDayListSchema>;

export const routineCreateInputSchema = z.strictObject({
  title: singleLineText(LIMITS.routineTitle),
  icon: routineIconSchema.nullable().optional(),
  startTime: timeOfDaySchema,
  durationMinutes: routineDurationSchema.optional(),
  daysOfWeek: daysOfWeekSchema,
  /** Nulo = sem lembrete (2.11). */
  reminderOffsetMinutes: reminderOffsetSchema.nullable().optional(),
  isActive: z.boolean().optional(),
  pageId: idSchema.nullable().optional(),
  position: z.int().min(0).max(100_000).optional(),
});
export type RoutineCreateInput = z.infer<typeof routineCreateInputSchema>;

export const routineUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    title: singleLineText(LIMITS.routineTitle).optional(),
    icon: routineIconSchema.nullable().optional(),
    startTime: timeOfDaySchema.optional(),
    durationMinutes: routineDurationSchema.optional(),
    daysOfWeek: daysOfWeekSchema.optional(),
    reminderOffsetMinutes: reminderOffsetSchema.nullable().optional(),
    isActive: z.boolean().optional(),
    pageId: idSchema.nullable().optional(),
    position: z.int().min(0).max(100_000).optional(),
  })
  .refine((value) => {
    const fields: Record<string, unknown> = { ...value };
    delete fields.baseRevision;
    return Object.keys(fields).length > 0;
  }, 'Informe ao menos um campo.');
export type RoutineUpdateInput = z.infer<typeof routineUpdateInputSchema>;

const routineStepInputSchema = z.strictObject({
  /** Passo existente; ausente cria um passo novo. */
  id: idSchema.optional(),
  title: singleLineText(LIMITS.routineStepTitle),
  durationMinutes: stepDurationSchema.nullable().optional(),
});

/** `PUT /routines/:id/steps`: a lista completa, na ordem final (4.5). */
export const routineStepsInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    steps: z.array(routineStepInputSchema).max(LIMITS.routineSteps),
  })
  .refine((value) => {
    const ids = value.steps.flatMap((step) => (step.id === undefined ? [] : [step.id]));
    return new Set(ids).size === ids.length;
  }, 'Passo repetido na lista.');
export type RoutineStepsInput = z.infer<typeof routineStepsInputSchema>;

export const routineCheckInputSchema = z.strictObject({
  stepId: idSchema,
  day: daySchema,
  checked: z.boolean(),
});
export type RoutineCheckInput = z.infer<typeof routineCheckInputSchema>;

export const routineDeleteResultSchema = z.object({ ok: z.literal(true) });
export type RoutineDeleteResult = z.infer<typeof routineDeleteResultSchema>;
