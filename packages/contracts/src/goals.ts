import { z } from 'zod';
import {
  daySchema,
  idSchema,
  LIMITS,
  MIN_START_DAY,
  singleLineText,
  timestampSchema,
} from './common.ts';

/**
 * Metas (contrato da fase 4, seções 2.6, 3.1, 4.1, 4.3, 5.2 e 6.1).
 *
 * Meta tem tipo (numérica, sim/não ou por marcos) e fonte (manual ou por hábito). Progresso,
 * percentual, ritmo ideal, projeção e status são **cálculo**: só existem na saída (2.6), e a
 * entrada é estrita para que nenhum deles entre pela porta da frente.
 */

export const GOAL_KINDS = ['numeric', 'boolean', 'milestones'] as const;
export const goalKindSchema = z.enum(GOAL_KINDS);
export type GoalKind = z.infer<typeof goalKindSchema>;

/** Fonte do progresso. As fases 5 e 6 acrescentam valores sem mudar o resto (I10). */
export const GOAL_SOURCES = ['manual', 'habit', 'finance', 'project'] as const;
export const goalSourceSchema = z.enum(GOAL_SOURCES);
export type GoalSource = z.infer<typeof goalSourceSchema>;

/** Métrica lida do hábito ligado: soma das quantidades ou dias cumpridos (2.6). */
export const GOAL_HABIT_METRICS = ['sum', 'days'] as const;
export const goalHabitMetricSchema = z.enum(GOAL_HABIT_METRICS);
export type GoalHabitMetric = z.infer<typeof goalHabitMetricSchema>;

/**
 * Métrica lida das contas ligadas (contrato da fase 5, 2.7): saldo somado das contas hoje ou
 * quanto entrou líquido nelas desde o início da meta. A unidade é "R$" fixa e os valores da
 * fonte chegam em centavos; o resto do progresso é o da fase 4.
 */
export const GOAL_FINANCE_METRICS = ['balance', 'saved'] as const;
export const goalFinanceMetricSchema = z.enum(GOAL_FINANCE_METRICS);
export type GoalFinanceMetric = z.infer<typeof goalFinanceMetricSchema>;

/** Contas ligadas a uma meta financeira, no máximo (2.7). */
export const GOAL_FINANCE_ACCOUNTS_MAX = 10;

/** Status calculado na leitura (2.6). */
export const GOAL_STATUSES = ['on_track', 'behind', 'completed', 'no_due'] as const;
export const goalStatusSchema = z.enum(GOAL_STATUSES);
export type GoalStatus = z.infer<typeof goalStatusSchema>;

const revisionSchema = z.int().min(1);

const positionSchema = z.int().min(0).max(100_000);

/**
 * Dia de início da meta com piso (6.1 e SEG-4-01): sem ele, um `start_day` como
 * `0100-01-01` faria a métrica `days` da fonte por hábito percorrer séculos por chamada.
 * O mesmo piso vale para hábito (`MIN_START_DAY`), e o serviço repete a conferência.
 */
const goalStartDaySchema = daySchema.refine(
  (day) => day >= MIN_START_DAY,
  `O início da meta não pode ser anterior a ${MIN_START_DAY}.`,
);

// ---------------------------------------------------------------------------------------
// Números de meta (6.1)
// ---------------------------------------------------------------------------------------

/**
 * Casas decimais de um valor, pela forma mais curta que o motor imprime. Notação
 * exponencial devolve `null` e é recusada, como em `habits.ts`.
 */
function decimalPlaces(value: number): number | null {
  const text = String(value);
  if (!/^-?\d+(\.\d+)?$/.test(text)) {
    return null;
  }
  const dot = text.indexOf('.');
  return dot === -1 ? 0 : text.length - dot - 1;
}

/** Valor de meta: até 4 casas e módulo até 1 000 000 000 (3.1 e 6.1). */
const goalValueSchema = z
  .number()
  .refine(Number.isFinite, 'Número inválido.')
  .min(-LIMITS.goalValue, `Use no mínimo ${String(-LIMITS.goalValue)}.`)
  .max(LIMITS.goalValue, `Use no máximo ${String(LIMITS.goalValue)}.`)
  .refine((value) => {
    const places = decimalPlaces(value);
    return places !== null && places <= 4;
  }, 'Use no máximo 4 casas decimais.');

// ---------------------------------------------------------------------------------------
// Texto (6.1)
// ---------------------------------------------------------------------------------------

const goalTitleSchema = singleLineText(LIMITS.goalTitle);

const milestoneTitleSchema = singleLineText(LIMITS.goalMilestoneTitle);

const goalUnitSchema = singleLineText(LIMITS.unit);

/** Descrição e nota aceitam quebras de linha; o resto dos controles é recusado. */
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

/** Contas ligadas à meta financeira: 1 a 10, sem repetir (2.7 da fase 5). */
const goalFinanceAccountIdsSchema = z
  .array(idSchema)
  .min(1, 'Escolha ao menos uma conta.')
  .max(GOAL_FINANCE_ACCOUNTS_MAX)
  .refine((ids) => new Set(ids).size === ids.length, 'Conta repetida na meta.');

// ---------------------------------------------------------------------------------------
// Regras cruzadas (2.6, 3.1)
// ---------------------------------------------------------------------------------------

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

/**
 * Regras que dependem de mais de um campo. Na criação o estado inteiro é conhecido; na
 * edição só o que veio no patch é conferido, e a coerência com o que já está gravado fica
 * com o serviço (4.3), como nas rotinas.
 */
function goalIssues(value: GoalCrossFields, creating: boolean): string[] {
  const issues: string[] = [];

  // O alvo nunca é igual ao valor inicial, qualquer que seja o tipo (2.6).
  if (isFilled(value.startValue) && isFilled(value.targetValue)) {
    if ((value.startValue ?? 0) === (value.targetValue ?? 0)) {
      issues.push('O alvo precisa ser diferente do valor inicial.');
    }
  }

  // `numeric` exige inicial e alvo na criação; os outros tipos não têm nenhum dos três.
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

  // `habit_id` e `habit_metric` só existem com `source = habit`, que só aceita `numeric`.
  // `finance_metric` e `finance_account_ids` só existem com `source = finance` (2.7 da fase 5).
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
    // A unidade da meta financeira é "R$", fixa (2.7 da fase 5).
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
    // Meta de projeto é numérica, com unidade fixa "tarefas" (2.8 da fase 6).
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

  // O projeto só existe na fonte de projeto (2.8).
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

// ---------------------------------------------------------------------------------------
// Saída
// ---------------------------------------------------------------------------------------

/** Progresso resumido que acompanha a meta nas listas (5.2). */
export const goalProgressSummarySchema = z.object({
  currentValue: z.number(),
  /** De 0 a 100, limitado ao intervalo (2.6). */
  percent: z.number().min(0).max(100),
  status: goalStatusSchema,
});
export type GoalProgressSummary = z.infer<typeof goalProgressSummarySchema>;

export const goalMilestoneSchema = z.object({
  id: idSchema,
  goalId: idSchema,
  title: z.string(),
  /** Data opcional do marco; não é prazo (2.6). */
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

/** Meta como a API devolve, com o progresso resumido (5.2). */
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
  /**
   * Métrica da fonte `finance`; nula nas outras fontes (2.7 da fase 5). O padrão deixa a
   * leitura tolerante a resposta antiga, enquanto o serviço da fase 5 ainda não preenche.
   */
  financeMetric: goalFinanceMetricSchema.nullable().default(null),
  /** Contas da fonte `finance`; lista vazia nas outras fontes (2.7 da fase 5). */
  financeAccountIds: z.array(idSchema).max(GOAL_FINANCE_ACCOUNTS_MAX).default([]),
  /** Projeto da fonte `project`; nulo nas outras fontes (2.8 da fase 6). */
  projectId: idSchema.nullable().default(null),
  /** Verdadeiro quando o projeto ligado foi removido ou saiu do acesso (2.8). */
  projectRemoved: z.boolean().default(false),
  /** Verdadeiro quando o projeto foi cancelado e a meta congelou no `closed_at` (2.8). */
  projectCancelled: z.boolean().default(false),
  startDay: daySchema,
  dueDay: daySchema.nullable(),
  completedAt: timestampSchema.nullable(),
  archivedAt: timestampSchema.nullable(),
  pageId: idSchema.nullable(),
  position: z.int(),
  revision: z.int(),
  /**
   * Verdadeiro quando a fonte é um hábito removido logicamente: a meta continua valendo
   * só com os registros até a exclusão e a tela oferece "converter para manual" (4.3).
   */
  habitRemoved: z.boolean(),
  /**
   * Verdadeiro quando alguma conta ligada à fonte `finance` foi removida ou arquivada: a tela
   * mostra o aviso, como no "hábito removido" (2.7 da fase 5). Falso nas outras fontes. O
   * padrão mantém a leitura de resposta antiga válida até o serviço da fase 5 preencher.
   */
  financeAccountWarning: z.boolean().default(false),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  progress: goalProgressSummarySchema,
});
export type Goal = z.infer<typeof goalSchema>;

/** `GET /goals/:id`: a meta com marcos e registros (5.2). */
export const goalDetailSchema = goalSchema.extend({
  milestones: z.array(goalMilestoneSchema).max(LIMITS.goalMilestones),
  checkins: z.array(goalCheckinSchema).max(LIMITS.goalCheckins),
});
export type GoalDetail = z.infer<typeof goalDetailSchema>;

/** `GET /goals`: lista curta, sem paginação; o serviço recusa acima do teto (6.3). */
export const goalListSchema = z.object({
  items: z.array(goalSchema).max(LIMITS.goals),
});
export type GoalList = z.infer<typeof goalListSchema>;

/** Um ponto da série do gráfico (4.1). */
export const goalSeriesPointSchema = z.object({
  day: daySchema,
  value: z.number(),
});
export type GoalSeriesPoint = z.infer<typeof goalSeriesPointSchema>;

/** `GET /goals/:id/progress`: série real, reta ideal, projeção e status (4.1 e 5.2). */
export const goalProgressSchema = z.object({
  goalId: idSchema,
  currentValue: z.number(),
  percent: z.number().min(0).max(100),
  status: goalStatusSchema,
  /** Verdadeiro quando a meta lê um hábito removido logicamente (4.3). */
  habitRemoved: z.boolean(),
  /** Série real: check-ins, ou a métrica do hábito, um ponto por dia. */
  real: z.array(goalSeriesPointSchema).max(LIMITS.goalCheckins),
  /** Reta ideal de `start_value` em `start_day` até `target_value` em `due_day`. */
  ideal: z.array(goalSeriesPointSchema).max(2),
  /** Data de chegada projetada; nula quando não há velocidade positiva (2.6). */
  projection: goalSeriesPointSchema.nullable(),
});
export type GoalProgress = z.infer<typeof goalProgressSchema>;

// ---------------------------------------------------------------------------------------
// Entrada
// ---------------------------------------------------------------------------------------

export const goalCreateInputSchema = z
  .strictObject({
    title: goalTitleSchema,
    description: goalDescriptionSchema.nullable().optional(),
    lifeAreaId: idSchema.nullable().optional(),
    kind: goalKindSchema,
    unit: goalUnitSchema.nullable().optional(),
    startValue: goalValueSchema.nullable().optional(),
    targetValue: goalValueSchema.nullable().optional(),
    /** Padrão `manual` (2.6). */
    source: goalSourceSchema.optional(),
    habitId: idSchema.nullable().optional(),
    habitMetric: goalHabitMetricSchema.nullable().optional(),
    /** Só com `source = finance`, que só aceita `numeric` (2.7 da fase 5). */
    financeMetric: goalFinanceMetricSchema.nullable().optional(),
    financeAccountIds: goalFinanceAccountIdsSchema.nullable().optional(),
    /** Só com `source = project`, obrigatório na criação (2.8 da fase 6). */
    projectId: idSchema.nullable().optional(),
    /** Primeiro dia da meta; o servidor usa hoje quando ausente (2.2). */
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

/** `POST /goals/:id/checkins`: registro manual de progresso (2.6). */
export const goalCheckinInputSchema = z.strictObject({
  day: daySchema,
  value: goalValueSchema,
  note: goalNoteSchema.nullable().optional(),
});
export type GoalCheckinInput = z.infer<typeof goalCheckinInputSchema>;

/** `POST /goals/:id/milestones`: marco com data opcional (2.6). */
export const goalMilestoneCreateInputSchema = z.strictObject({
  title: milestoneTitleSchema,
  dueDay: daySchema.nullable().optional(),
});
export type GoalMilestoneCreateInput = z.infer<typeof goalMilestoneCreateInputSchema>;

/** `PATCH /goals/:id/milestones/:milestoneId`: título, data ou conclusão do marco. */
export const goalMilestoneUpdateInputSchema = z
  .strictObject({
    title: milestoneTitleSchema.optional(),
    dueDay: daySchema.nullable().optional(),
    done: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Informe ao menos um campo.');
export type GoalMilestoneUpdateInput = z.infer<typeof goalMilestoneUpdateInputSchema>;

/** `PUT /goals/:id/milestones/order`: os marcos da meta, na nova ordem. */
export const goalMilestoneOrderInputSchema = z.strictObject({
  ids: z
    .array(idSchema)
    .min(1)
    .max(LIMITS.goalMilestones)
    .refine((ids) => new Set(ids).size === ids.length, 'A lista tem marcos repetidos.'),
});
export type GoalMilestoneOrderInput = z.infer<typeof goalMilestoneOrderInputSchema>;

/** `PUT /goals/order`: todas as metas vivas, na nova ordem, cada uma uma vez. */
export const goalOrderInputSchema = z.strictObject({
  ids: z
    .array(idSchema)
    .min(1)
    .max(LIMITS.goals)
    .refine((ids) => new Set(ids).size === ids.length, 'A lista tem metas repetidas.'),
});
export type GoalOrderInput = z.infer<typeof goalOrderInputSchema>;

/** `GET /goals?status=&archived=`: filtro por status e inclusão das arquivadas (5.2). */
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
