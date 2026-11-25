import { z } from 'zod';
import {
  daySchema,
  dreamRefSchema,
  idSchema,
  LIMITS,
  MIN_START_DAY,
  singleLineText,
  timestampSchema,
} from './common.ts';

export const GOAL_KINDS = ['numeric', 'boolean', 'milestones'] as const;
export const goalKindSchema = z.enum(GOAL_KINDS);
export type GoalKind = z.infer<typeof goalKindSchema>;

export const GOAL_SOURCES = ['manual', 'habit', 'finance', 'project'] as const;
export const goalSourceSchema = z.enum(GOAL_SOURCES);
export type GoalSource = z.infer<typeof goalSourceSchema>;

export const GOAL_HABIT_METRICS = ['sum', 'days'] as const;
export const goalHabitMetricSchema = z.enum(GOAL_HABIT_METRICS);
export type GoalHabitMetric = z.infer<typeof goalHabitMetricSchema>;

export const GOAL_FINANCE_METRICS = ['balance', 'saved'] as const;
export const goalFinanceMetricSchema = z.enum(GOAL_FINANCE_METRICS);
export type GoalFinanceMetric = z.infer<typeof goalFinanceMetricSchema>;

export const GOAL_FINANCE_ACCOUNTS_MAX = 10;

export const GOAL_STATUSES = ['on_track', 'behind', 'completed', 'no_due'] as const;
export const goalStatusSchema = z.enum(GOAL_STATUSES);
export type GoalStatus = z.infer<typeof goalStatusSchema>;

const revisionSchema = z.int().min(1);

const positionSchema = z.int().min(0).max(100_000);

const goalStartDaySchema = daySchema.refine(
  (day) => day >= MIN_START_DAY,
  `O início da meta não pode ser anterior a ${MIN_START_DAY}.`,
);

function decimalPlaces(value: number): number | null {
  const text = String(value);
  if (!/^-?\d+(\.\d+)?$/.test(text)) {
    return null;
  }
  const dot = text.indexOf('.');
  return dot === -1 ? 0 : text.length - dot - 1;
}

const goalValueSchema = z
  .number()
  .refine(Number.isFinite, 'Número inválido.')
  .min(-LIMITS.goalValue, `Use no mínimo ${String(-LIMITS.goalValue)}.`)
  .max(LIMITS.goalValue, `Use no máximo ${String(LIMITS.goalValue)}.`)
  .refine((value) => {
    const places = decimalPlaces(value);
    return places !== null && places <= 4;
  }, 'Use no máximo 4 casas decimais.');

const goalTitleSchema = singleLineText(LIMITS.goalTitle);

const milestoneTitleSchema = singleLineText(LIMITS.goalMilestoneTitle);

const goalUnitSchema = singleLineText(LIMITS.unit);

function multilineText(max: number) {
  return z
    .string()
    .max(max, `Use no máximo ${String(max)} caracteres.`)
    .refine(
      (value) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value),
      'Caracteres de controle não são aceitos.',
    );
}

const goalDescriptionSchema = multilineText(LIMITS.goalDescription);

const goalNoteSchema = multilineText(LIMITS.note);

const goalFinanceAccountIdsSchema = z
  .array(idSchema)
  .min(1, 'Escolha ao menos uma conta.')
  .max(GOAL_FINANCE_ACCOUNTS_MAX)
  .refine((ids) => new Set(ids).size === ids.length, 'Conta repetida na meta.');

interface GoalCrossFields {
  readonly kind?: GoalKind | undefined;
  readonly unit?: string | null | undefined;
  readonly startValue?: number | null | undefined;
  readonly targetValue?: number | null | undefined;
  readonly source?: GoalSource | undefined;
  readonly habitId?: string | null | undefined;
  readonly habitMetric?: GoalHabitMetric | null | undefined;
  readonly financeMetric?: GoalFinanceMetric | null | undefined;
  readonly financeAccountIds?: readonly string[] | null | undefined;
  readonly projectId?: string | null | undefined;
  readonly startDay?: string | undefined;
  readonly dueDay?: string | null | undefined;
}

function isFilled(value: unknown): boolean {
  return value !== undefined && value !== null;
}

function goalIssues(value: GoalCrossFields, creating: boolean): string[] {
  const issues: string[] = [];

  if (isFilled(value.startValue) && isFilled(value.targetValue)) {
    if ((value.startValue ?? 0) === (value.targetValue ?? 0)) {
      issues.push('O alvo precisa ser diferente do valor inicial.');
    }
  }

  if (value.kind === 'numeric') {
    if (creating) {
      if (!isFilled(value.startValue)) {
        issues.push('Meta numérica exige o valor inicial.');
      }
      if (!isFilled(value.targetValue)) {
        issues.push('Meta numérica exige o valor alvo.');
      }
    }
  } else if (value.kind !== undefined) {
    if (isFilled(value.startValue)) {
      issues.push('Só meta numérica tem valor inicial.');
    }
    if (isFilled(value.targetValue)) {
      issues.push('Só meta numérica tem valor alvo.');
    }
    if (isFilled(value.unit)) {
      issues.push('Só meta numérica tem unidade.');
    }
  }

  const source = value.source ?? (creating ? 'manual' : undefined);
  if (source === 'habit') {
    if (value.kind !== undefined && value.kind !== 'numeric') {
      issues.push('Meta alimentada por hábito só pode ser numérica.');
    }
    if (creating && !isFilled(value.habitId)) {
      issues.push('Meta alimentada por hábito exige o hábito.');
    }
    if (creating && !isFilled(value.habitMetric)) {
      issues.push('Meta alimentada por hábito exige a métrica.');
    }
    if (isFilled(value.financeMetric)) {
      issues.push('Só meta financeira tem métrica de finanças.');
    }
    if (isFilled(value.financeAccountIds)) {
      issues.push('Só meta financeira tem contas ligadas.');
    }
  } else if (source === 'finance') {
    if (value.kind !== undefined && value.kind !== 'numeric') {
      issues.push('Meta financeira só pode ser numérica.');
    }
    if (creating && !isFilled(value.financeMetric)) {
      issues.push('Meta financeira exige a métrica.');
    }
    if (creating && !isFilled(value.financeAccountIds)) {
      issues.push('Meta financeira exige ao menos uma conta.');
    }
    if (isFilled(value.habitId)) {
      issues.push('Só meta alimentada por hábito tem hábito ligado.');
    }
    if (isFilled(value.habitMetric)) {
      issues.push('Só meta alimentada por hábito tem métrica.');
    }
    if (isFilled(value.unit) && value.unit !== 'R$') {
      issues.push('A unidade da meta financeira é "R$".');
    }
  } else if (source === 'manual') {
    if (isFilled(value.habitId)) {
      issues.push('Só meta alimentada por hábito tem hábito ligado.');
    }
    if (isFilled(value.habitMetric)) {
      issues.push('Só meta alimentada por hábito tem métrica.');
    }
    if (isFilled(value.financeMetric)) {
      issues.push('Só meta financeira tem métrica de finanças.');
    }
    if (isFilled(value.financeAccountIds)) {
      issues.push('Só meta financeira tem contas ligadas.');
    }
  } else if (source === 'project') {
    if (value.kind !== undefined && value.kind !== 'numeric') {
      issues.push('Meta de projeto só pode ser numérica.');
    }
    if (creating && !isFilled(value.projectId)) {
      issues.push('Meta de projeto exige o projeto.');
    }
    if (isFilled(value.unit) && value.unit !== 'tarefas') {
      issues.push('A unidade da meta de projeto é "tarefas".');
    }
    if (isFilled(value.habitId)) {
      issues.push('Só meta alimentada por hábito tem hábito ligado.');
    }
    if (isFilled(value.habitMetric)) {
      issues.push('Só meta alimentada por hábito tem métrica.');
    }
    if (isFilled(value.financeMetric)) {
      issues.push('Só meta financeira tem métrica de finanças.');
    }
    if (isFilled(value.financeAccountIds)) {
      issues.push('Só meta financeira tem contas ligadas.');
    }
  }

  if (source !== undefined && source !== 'project' && isFilled(value.projectId)) {
    issues.push('Só meta de projeto tem projeto ligado.');
  }

  if (value.startDay !== undefined && typeof value.dueDay === 'string') {
    if (value.dueDay < value.startDay) {
      issues.push('O prazo precisa ser no mesmo dia do início ou depois.');
    }
  }

  return issues;
}

function addIssues(ctx: z.RefinementCtx, issues: readonly string[]): void {
  for (const message of issues) {
    ctx.addIssue({ code: 'custom', message });
  }
}

export const goalProgressSummarySchema = z.object({
  currentValue: z.number(),
  percent: z.number().min(0).max(100),
  status: goalStatusSchema,
});
export type GoalProgressSummary = z.infer<typeof goalProgressSummarySchema>;

export const goalMilestoneSchema = z.object({
  id: idSchema,
  goalId: idSchema,
  title: z.string(),
  dueDay: daySchema.nullable(),
  doneAt: timestampSchema.nullable(),
  position: z.int(),
});
export type GoalMilestone = z.infer<typeof goalMilestoneSchema>;

export const goalCheckinSchema = z.object({
  id: idSchema,
  goalId: idSchema,
  day: daySchema,
  value: z.number(),
  note: z.string().nullable(),
  createdAt: timestampSchema,
});
export type GoalCheckin = z.infer<typeof goalCheckinSchema>;

export const goalSchema = z.object({
  id: idSchema,
  title: z.string(),
  description: z.string().nullable(),
  lifeAreaId: idSchema.nullable(),
  kind: goalKindSchema,
  unit: z.string().nullable(),
  startValue: z.number().nullable(),
  targetValue: z.number().nullable(),
  source: goalSourceSchema,
  habitId: idSchema.nullable(),
  habitMetric: goalHabitMetricSchema.nullable(),
  financeMetric: goalFinanceMetricSchema.nullable().default(null),
  financeAccountIds: z.array(idSchema).max(GOAL_FINANCE_ACCOUNTS_MAX).default([]),
  projectId: idSchema.nullable().default(null),
  projectRemoved: z.boolean().default(false),
  projectCancelled: z.boolean().default(false),
  startDay: daySchema,
  dueDay: daySchema.nullable(),
  completedAt: timestampSchema.nullable(),
  archivedAt: timestampSchema.nullable(),
  pageId: idSchema.nullable(),
  position: z.int(),
  revision: z.int(),
  habitRemoved: z.boolean(),
  financeAccountWarning: z.boolean().default(false),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  progress: goalProgressSummarySchema,
});
export type Goal = z.infer<typeof goalSchema>;

export const goalDetailSchema = goalSchema.extend({
  milestones: z.array(goalMilestoneSchema).max(LIMITS.goalMilestones),
  checkins: z.array(goalCheckinSchema).max(LIMITS.goalCheckins),
  dream: dreamRefSchema.nullable().optional(),
});
export type GoalDetail = z.infer<typeof goalDetailSchema>;

export const goalListSchema = z.object({
  items: z.array(goalSchema).max(LIMITS.goals),
});
export type GoalList = z.infer<typeof goalListSchema>;

export const goalSeriesPointSchema = z.object({
  day: daySchema,
  value: z.number(),
});
export type GoalSeriesPoint = z.infer<typeof goalSeriesPointSchema>;

export const goalProgressSchema = z.object({
  goalId: idSchema,
  currentValue: z.number(),
  percent: z.number().min(0).max(100),
  status: goalStatusSchema,
  habitRemoved: z.boolean(),
  real: z.array(goalSeriesPointSchema).max(LIMITS.goalCheckins),
  ideal: z.array(goalSeriesPointSchema).max(2),
  projection: goalSeriesPointSchema.nullable(),
});
export type GoalProgress = z.infer<typeof goalProgressSchema>;

export const goalCreateInputSchema = z
  .strictObject({
    title: goalTitleSchema,
    description: goalDescriptionSchema.nullable().optional(),
    lifeAreaId: idSchema.nullable().optional(),
    kind: goalKindSchema,
    unit: goalUnitSchema.nullable().optional(),
    startValue: goalValueSchema.nullable().optional(),
    targetValue: goalValueSchema.nullable().optional(),
    source: goalSourceSchema.optional(),
    habitId: idSchema.nullable().optional(),
    habitMetric: goalHabitMetricSchema.nullable().optional(),
    financeMetric: goalFinanceMetricSchema.nullable().optional(),
    financeAccountIds: goalFinanceAccountIdsSchema.nullable().optional(),
    projectId: idSchema.nullable().optional(),
    startDay: goalStartDaySchema.optional(),
    dueDay: daySchema.nullable().optional(),
    pageId: idSchema.nullable().optional(),
    position: positionSchema.optional(),
  })
  .superRefine((value, ctx) => {
    addIssues(ctx, goalIssues(value, true));
  });
export type GoalCreateInput = z.infer<typeof goalCreateInputSchema>;

export const goalUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    title: goalTitleSchema.optional(),
    description: goalDescriptionSchema.nullable().optional(),
    lifeAreaId: idSchema.nullable().optional(),
    kind: goalKindSchema.optional(),
    unit: goalUnitSchema.nullable().optional(),
    startValue: goalValueSchema.nullable().optional(),
    targetValue: goalValueSchema.nullable().optional(),
    source: goalSourceSchema.optional(),
    habitId: idSchema.nullable().optional(),
    habitMetric: goalHabitMetricSchema.nullable().optional(),
    financeMetric: goalFinanceMetricSchema.nullable().optional(),
    financeAccountIds: goalFinanceAccountIdsSchema.nullable().optional(),
    projectId: idSchema.nullable().optional(),
    startDay: goalStartDaySchema.optional(),
    dueDay: daySchema.nullable().optional(),
    pageId: idSchema.nullable().optional(),
    position: positionSchema.optional(),
  })
  .superRefine((value, ctx) => {
    const fields: Record<string, unknown> = { ...value };
    delete fields['baseRevision'];
    if (Object.keys(fields).length === 0) {
      ctx.addIssue({ code: 'custom', message: 'Informe ao menos um campo.' });
    }
    addIssues(ctx, goalIssues(value, false));
  });
export type GoalUpdateInput = z.infer<typeof goalUpdateInputSchema>;

export const goalCheckinInputSchema = z.strictObject({
  day: daySchema,
  value: goalValueSchema,
  note: goalNoteSchema.nullable().optional(),
});
export type GoalCheckinInput = z.infer<typeof goalCheckinInputSchema>;

export const goalMilestoneCreateInputSchema = z.strictObject({
  title: milestoneTitleSchema,
  dueDay: daySchema.nullable().optional(),
});
export type GoalMilestoneCreateInput = z.infer<typeof goalMilestoneCreateInputSchema>;

export const goalMilestoneUpdateInputSchema = z
  .strictObject({
    title: milestoneTitleSchema.optional(),
    dueDay: daySchema.nullable().optional(),
    done: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Informe ao menos um campo.');
export type GoalMilestoneUpdateInput = z.infer<typeof goalMilestoneUpdateInputSchema>;

export const goalMilestoneOrderInputSchema = z.strictObject({
  ids: z
    .array(idSchema)
    .min(1)
    .max(LIMITS.goalMilestones)
    .refine((ids) => new Set(ids).size === ids.length, 'A lista tem marcos repetidos.'),
});
export type GoalMilestoneOrderInput = z.infer<typeof goalMilestoneOrderInputSchema>;

export const goalOrderInputSchema = z.strictObject({
  ids: z
    .array(idSchema)
    .min(1)
    .max(LIMITS.goals)
    .refine((ids) => new Set(ids).size === ids.length, 'A lista tem metas repetidas.'),
});
export type GoalOrderInput = z.infer<typeof goalOrderInputSchema>;

export const goalListQuerySchema = z.strictObject({
  status: goalStatusSchema.optional(),
  archived: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .transform((value) => value === true || value === 'true' || value === '1')
    .default(false),
});
export type GoalListQuery = z.infer<typeof goalListQuerySchema>;

export const goalDeleteResultSchema = z.object({ ok: z.literal(true) });
export type GoalDeleteResult = z.infer<typeof goalDeleteResultSchema>;
