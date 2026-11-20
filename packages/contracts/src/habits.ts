import { z } from 'zod';
import {
  daySchema,
  idSchema,
  LIMITS,
  MIN_START_DAY,
  singleLineText,
  timestampSchema,
  timeOfDaySchema,
  WEEKDAY_MAX,
  WEEKDAY_MIN,
} from './common.ts';

export const HABIT_KINDS = ['check', 'quantity'] as const;
export const habitKindSchema = z.enum(HABIT_KINDS);
export type HabitKind = z.infer<typeof habitKindSchema>;

export const HABIT_FREQUENCIES = ['daily', 'weekdays', 'weekly'] as const;
export const habitFrequencySchema = z.enum(HABIT_FREQUENCIES);
export type HabitFrequency = z.infer<typeof habitFrequencySchema>;

export const HABIT_STREAK_UNITS = ['day', 'week'] as const;
export const habitStreakUnitSchema = z.enum(HABIT_STREAK_UNITS);
export type HabitStreakUnit = z.infer<typeof habitStreakUnitSchema>;

export const HABIT_STATS_BUCKETS = ['day', 'week', 'month'] as const;
export const habitStatsBucketSchema = z.enum(HABIT_STATS_BUCKETS);
export type HabitStatsBucket = z.infer<typeof habitStatsBucketSchema>;

export const HABIT_HEATMAP_DAYS = 371;

const MAX_SERIES_POINTS = LIMITS.habitStatsWindowDays + 1;

const MAX_STEP = LIMITS.habitValue * 10;

const revisionSchema = z.int().min(1);

const positionSchema = z.int().min(0).max(100_000);

function decimalPlaces(value: number): number | null {
  const text = String(value);
  if (!/^-?\d+(\.\d+)?$/.test(text)) {
    return null;
  }
  const dot = text.indexOf('.');
  return dot === -1 ? 0 : text.length - dot - 1;
}

function decimalsSchema(decimals: number, max: number) {
  return z
    .number()
    .max(max, `Use no máximo ${String(max)}.`)
    .refine(
      (value) => {
        const places = decimalPlaces(value);
        return places !== null && places <= decimals;
      },
      `Use no máximo ${String(decimals)} casas decimais.`,
    );
}

const habitValueSchema = decimalsSchema(3, LIMITS.habitValue).min(
  0,
  'O valor não pode ser negativo.',
);

const habitTargetSchema = decimalsSchema(3, LIMITS.habitValue).gt(
  0,
  'A meta precisa ser maior que zero.',
);

const habitStepSchema = decimalsSchema(3, MAX_STEP).gt(
  0,
  'O incremento precisa ser maior que zero.',
);

const habitDeltaSchema = decimalsSchema(3, LIMITS.habitValue).min(
  -LIMITS.habitValue,
  `Use no mínimo ${String(-LIMITS.habitValue)}.`,
);

const habitStartDaySchema = daySchema.refine(
  (day) => day >= MIN_START_DAY,
  `O início do hábito não pode ser anterior a ${MIN_START_DAY}.`,
);

const habitTitleSchema = singleLineText(LIMITS.habitTitle);

const habitUnitSchema = singleLineText(LIMITS.unit);

const ICON_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

const GRAPHEME_SEGMENTER = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' });

function isEmoji(value: string): boolean {
  if ([...GRAPHEME_SEGMENTER.segment(value)].length !== 1) {
    return false;
  }
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(value);
}

function isHabitIcon(value: string): boolean {
  if (value.length === 0 || value.length > LIMITS.iconName) {
    return false;
  }
  return ICON_NAME_PATTERN.test(value) || isEmoji(value);
}

const habitIconSchema = z
  .string()
  .refine(isHabitIcon, 'Ícone inválido: use um emoji ou um nome de ícone.');

const daysOfWeekSchema = z
  .array(z.int().min(WEEKDAY_MIN).max(WEEKDAY_MAX))
  .min(1, 'Escolha ao menos um dia.')
  .max(7)
  .refine((days) => new Set(days).size === days.length, 'Dia da semana repetido.');

const timesPerWeekSchema = z.int().min(1).max(7);

interface HabitCrossFields {
  readonly kind?: HabitKind | undefined;
  readonly target?: number | null | undefined;
  readonly unit?: string | null | undefined;
  readonly step?: number | null | undefined;
  readonly frequency?: HabitFrequency | undefined;
  readonly daysOfWeek?: readonly number[] | null | undefined;
  readonly timesPerWeek?: number | null | undefined;
}

function isFilled(value: unknown): boolean {
  return value !== undefined && value !== null;
}

function habitIssues(value: HabitCrossFields, creating: boolean): string[] {
  const issues: string[] = [];

  if (value.kind === 'check') {
    if (isFilled(value.target)) {
      issues.push('Hábito de caixa não tem meta.');
    }
    if (isFilled(value.unit)) {
      issues.push('Hábito de caixa não tem unidade.');
    }
    if (isFilled(value.step)) {
      issues.push('Hábito de caixa não tem incremento.');
    }
  } else if (value.kind === 'quantity' && creating && !isFilled(value.target)) {
    issues.push('Hábito de quantidade exige a meta do dia.');
  }

  if (isFilled(value.target) && isFilled(value.step)) {
    const target = value.target ?? 0;
    const step = value.step ?? 0;
    if (step > target * 10) {
      issues.push('O incremento passa de dez vezes a meta.');
    }
  }

  if (creating || value.frequency !== undefined) {
    if (value.frequency === 'weekdays') {
      if (creating && !isFilled(value.daysOfWeek)) {
        issues.push('Informe ao menos um dia da semana.');
      }
    } else if (isFilled(value.daysOfWeek)) {
      issues.push('Dias da semana só valem para a frequência "dias da semana".');
    }

    if (value.frequency === 'weekly') {
      if (creating && !isFilled(value.timesPerWeek)) {
        issues.push('Informe quantas vezes por semana.');
      }
    } else if (isFilled(value.timesPerWeek)) {
      issues.push('Vezes por semana só vale para a frequência "vezes por semana".');
    }
  }

  return issues;
}

function addIssues(ctx: z.RefinementCtx, issues: readonly string[]): void {
  for (const message of issues) {
    ctx.addIssue({ code: 'custom', message });
  }
}

export const habitSchema = z.object({
  id: idSchema,
  title: z.string(),
  icon: z.string().nullable(),
  lifeAreaId: idSchema.nullable(),
  kind: habitKindSchema,
  target: z.number().nullable(),
  unit: z.string().nullable(),
  step: z.number().nullable(),
  frequency: habitFrequencySchema,
  daysOfWeek: z.array(z.int().min(WEEKDAY_MIN).max(WEEKDAY_MAX)).min(1).max(7).nullable(),
  timesPerWeek: z.int().min(1).max(7).nullable(),
  reminderTime: timeOfDaySchema.nullable(),
  startDay: daySchema,
  archivedAt: timestampSchema.nullable(),
  pageId: idSchema.nullable(),
  position: z.int(),
  revision: z.int(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Habit = z.infer<typeof habitSchema>;

export const habitDetailSchema = habitSchema;
export type HabitDetail = Habit;

export const habitListSchema = z.object({
  items: z.array(habitSchema).max(LIMITS.habits),
});
export type HabitList = z.infer<typeof habitListSchema>;

export const habitWeekProgressSchema = z.object({
  done: z.int().min(0).max(7),
  target: z.int().min(1).max(7),
});
export type HabitWeekProgress = z.infer<typeof habitWeekProgressSchema>;

export const habitTodayItemSchema = z.object({
  habitId: idSchema,
  title: z.string(),
  icon: z.string().nullable(),
  lifeAreaId: idSchema.nullable(),
  kind: habitKindSchema,
  unit: z.string().nullable(),
  step: z.number().nullable(),
  frequency: habitFrequencySchema,
  day: daySchema,
  value: z.number(),
  target: z.number().nullable(),
  done: z.boolean(),
  week: habitWeekProgressSchema,
  position: z.int(),
  revision: z.int(),
});
export type HabitTodayItem = z.infer<typeof habitTodayItemSchema>;

export const habitTodaySchema = z.object({
  day: daySchema,
  items: z.array(habitTodayItemSchema).max(LIMITS.habits),
});
export type HabitToday = z.infer<typeof habitTodaySchema>;

export const habitLogResultSchema = z.object({
  habitId: idSchema,
  day: daySchema,
  value: z.number(),
  target: z.number().nullable(),
  done: z.boolean(),
  week: habitWeekProgressSchema,
});
export type HabitLogResult = z.infer<typeof habitLogResultSchema>;

export const habitHeatDaySchema = z.object({
  day: daySchema,
  value: z.number(),
  level: z.int().min(0).max(4),
});
export type HabitHeatDay = z.infer<typeof habitHeatDaySchema>;

export const habitRateSchema = z.object({
  scheduled: z.int().min(0),
  done: z.int().min(0),
  rate: z.number().min(0).max(1),
});
export type HabitRate = z.infer<typeof habitRateSchema>;

export const habitSeriesPointSchema = z.object({
  key: z.string().max(16),
  from: daySchema,
  to: daySchema,
  value: z.number(),
  scheduled: z.int().min(0),
  done: z.int().min(0),
  rate: z.number().min(0).max(1),
});
export type HabitSeriesPoint = z.infer<typeof habitSeriesPointSchema>;

export const habitPeriodSchema = z.object({
  from: daySchema,
  to: daySchema,
  value: z.number(),
  scheduled: z.int().min(0),
  done: z.int().min(0),
  rate: z.number().min(0).max(1),
});
export type HabitPeriod = z.infer<typeof habitPeriodSchema>;

export const habitComparisonSchema = z.object({
  current: habitPeriodSchema,
  previous: habitPeriodSchema,
  rateDelta: z.number().min(-1).max(1),
  valueDelta: z.number(),
});
export type HabitComparison = z.infer<typeof habitComparisonSchema>;

export const habitStatsRatesSchema = z.object({
  week: habitPeriodSchema,
  month: habitPeriodSchema,
  year: habitPeriodSchema,
});
export type HabitStatsRates = z.infer<typeof habitStatsRatesSchema>;

export const habitStreakSchema = z.object({
  unit: habitStreakUnitSchema,
  current: z.int().min(0),
  best: z.int().min(0),
});
export type HabitStreak = z.infer<typeof habitStreakSchema>;

export const habitStatsSchema = z.object({
  habitId: idSchema,
  from: daySchema,
  to: daySchema,
  bucket: habitStatsBucketSchema,
  heatmap: z.array(habitHeatDaySchema).max(HABIT_HEATMAP_DAYS),
  streak: habitStreakSchema,
  period: habitPeriodSchema,
  rates: habitStatsRatesSchema,
  series: z.array(habitSeriesPointSchema).max(MAX_SERIES_POINTS),
  comparison: habitComparisonSchema.nullable(),
});
export type HabitStats = z.infer<typeof habitStatsSchema>;

export const habitCreateInputSchema = z
  .strictObject({
    title: habitTitleSchema,
    icon: habitIconSchema.nullable().optional(),
    lifeAreaId: idSchema.nullable().optional(),
    kind: habitKindSchema,
    target: habitTargetSchema.nullable().optional(),
    unit: habitUnitSchema.nullable().optional(),
    step: habitStepSchema.nullable().optional(),
    frequency: habitFrequencySchema,
    daysOfWeek: daysOfWeekSchema.nullable().optional(),
    timesPerWeek: timesPerWeekSchema.nullable().optional(),
    reminderTime: timeOfDaySchema.nullable().optional(),
    startDay: habitStartDaySchema.optional(),
    pageId: idSchema.nullable().optional(),
    position: positionSchema.optional(),
  })
  .superRefine((value, ctx) => {
    addIssues(ctx, habitIssues(value, true));
  });
export type HabitCreateInput = z.infer<typeof habitCreateInputSchema>;

export const habitUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    title: habitTitleSchema.optional(),
    icon: habitIconSchema.nullable().optional(),
    lifeAreaId: idSchema.nullable().optional(),
    kind: habitKindSchema.optional(),
    target: habitTargetSchema.nullable().optional(),
    unit: habitUnitSchema.nullable().optional(),
    step: habitStepSchema.nullable().optional(),
    frequency: habitFrequencySchema.optional(),
    daysOfWeek: daysOfWeekSchema.nullable().optional(),
    timesPerWeek: timesPerWeekSchema.nullable().optional(),
    reminderTime: timeOfDaySchema.nullable().optional(),
    startDay: habitStartDaySchema.optional(),
    pageId: idSchema.nullable().optional(),
    position: positionSchema.optional(),
  })
  .superRefine((value, ctx) => {
    const fields: Record<string, unknown> = { ...value };
    delete fields['baseRevision'];
    if (Object.keys(fields).length === 0) {
      ctx.addIssue({ code: 'custom', message: 'Informe ao menos um campo.' });
    }
    addIssues(ctx, habitIssues(value, false));
  });
export type HabitUpdateInput = z.infer<typeof habitUpdateInputSchema>;

export const habitLogInputSchema = z.strictObject({
  value: habitValueSchema,
});
export type HabitLogInput = z.infer<typeof habitLogInputSchema>;

export const habitIncrementInputSchema = z.strictObject({
  delta: habitDeltaSchema,
});
export type HabitIncrementInput = z.infer<typeof habitIncrementInputSchema>;

export const habitOrderInputSchema = z.strictObject({
  ids: z
    .array(idSchema)
    .min(1)
    .max(LIMITS.habits)
    .refine((ids) => new Set(ids).size === ids.length, 'A lista tem hábitos repetidos.'),
});
export type HabitOrderInput = z.infer<typeof habitOrderInputSchema>;

export const habitListQuerySchema = z.strictObject({
  archived: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .transform((value) => value === true || value === 'true' || value === '1')
    .default(false),
});
export type HabitListQuery = z.infer<typeof habitListQuerySchema>;

export const habitTodayQuerySchema = z.strictObject({
  day: daySchema.optional(),
});
export type HabitTodayQuery = z.infer<typeof habitTodayQuerySchema>;

function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00.000Z`);
  const end = Date.parse(`${to}T00:00:00.000Z`);
  return Math.round((end - start) / (24 * 60 * 60 * 1_000));
}

export const habitStatsQuerySchema = z
  .strictObject({
    from: daySchema,
    to: daySchema,
    bucket: habitStatsBucketSchema.default('day'),
  })
  .superRefine((value, ctx) => {
    const span = daysBetween(value.from, value.to);
    if (span < 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: 'O fim da janela precisa ser no mesmo dia do início ou depois.',
      });
    } else if (span > LIMITS.habitStatsWindowDays) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: `A janela de estatística passa de ${String(LIMITS.habitStatsWindowDays)} dias.`,
      });
    }
  });
export type HabitStatsQuery = z.infer<typeof habitStatsQuerySchema>;

export const habitDeleteResultSchema = z.object({ ok: z.literal(true) });
export type HabitDeleteResult = z.infer<typeof habitDeleteResultSchema>;
