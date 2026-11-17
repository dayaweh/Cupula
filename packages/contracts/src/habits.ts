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

/**
 * Hábitos (contrato da fase 4, seções 2.1 a 2.5, 2.9, 3.1, 4.2, 5.1 e 6.1).
 *
 * Hábito é modelo próprio (ADR 0010), com uma linha por dia em `habit_logs` e o valor do
 * dia já somado. O dia é texto local `AAAA-MM-DD` (2.2), não instante. A entrada nunca traz
 * campo calculado: sequência, calor, taxa, percentual e `revision` existem só na saída.
 */

export const HABIT_KINDS = ['check', 'quantity'] as const;
export const habitKindSchema = z.enum(HABIT_KINDS);
export type HabitKind = z.infer<typeof habitKindSchema>;

export const HABIT_FREQUENCIES = ['daily', 'weekdays', 'weekly'] as const;
export const habitFrequencySchema = z.enum(HABIT_FREQUENCIES);
export type HabitFrequency = z.infer<typeof habitFrequencySchema>;

/** Unidade da sequência e do recorde (2.5): dia em `daily`/`weekdays`, semana em `weekly`. */
export const HABIT_STREAK_UNITS = ['day', 'week'] as const;
export const habitStreakUnitSchema = z.enum(HABIT_STREAK_UNITS);
export type HabitStreakUnit = z.infer<typeof habitStreakUnitSchema>;

/** Balde da série de estatística (4.1). */
export const HABIT_STATS_BUCKETS = ['day', 'week', 'month'] as const;
export const habitStatsBucketSchema = z.enum(HABIT_STATS_BUCKETS);
export type HabitStatsBucket = z.infer<typeof habitStatsBucketSchema>;

/** Calor de 12 meses: 53 semanas cheias (4.1). */
export const HABIT_HEATMAP_DAYS = 371;

/** Um ponto por dia da janela, no máximo (6.3). */
const MAX_SERIES_POINTS = LIMITS.habitStatsWindowDays + 1;

/** Incremento acima de dez vezes a meta é recusado (3.1); o teto absoluto segue a meta. */
const MAX_STEP = LIMITS.habitValue * 10;

const revisionSchema = z.int().min(1);

const positionSchema = z.int().min(0).max(100_000);

// ---------------------------------------------------------------------------------------
// Números (6.1)
// ---------------------------------------------------------------------------------------

/**
 * Casas decimais de um valor, pela forma mais curta que o motor imprime. Notação
 * exponencial (`1e-7`) devolve `null` e é recusada: o contrato só aceita decimal escrito.
 */
function decimalPlaces(value: number): number | null {
  const text = String(value);
  if (!/^-?\d+(\.\d+)?$/.test(text)) {
    return null;
  }
  const dot = text.indexOf('.');
  return dot === -1 ? 0 : text.length - dot - 1;
}

/**
 * Número finito com teto de casas decimais (6.1). O intervalo fica para quem usa, porque o
 * mínimo muda de campo para campo. O `refine` é redundante no zod 4 — `z.number()` já
 * recusa `NaN` e `Infinity` —, mas deixa a regra escrita onde o revisor procura por ela.
 */
function decimalsSchema(decimals: number, max: number) {
  return z
    .number()
    .refine(Number.isFinite, 'Número inválido.')
    .max(max, `Use no máximo ${String(max)}.`)
    .refine(
      (value) => {
        const places = decimalPlaces(value);
        return places !== null && places <= decimals;
      },
      `Use no máximo ${String(decimals)} casas decimais.`,
    );
}

/** Valor do dia: até 3 casas, de 0 a 1 000 000 (2.3 e 6.1). */
const habitValueSchema = decimalsSchema(3, LIMITS.habitValue).min(
  0,
  'O valor não pode ser negativo.',
);

/** Meta diária de um hábito de quantidade: > 0, até 1 000 000 (3.1). */
const habitTargetSchema = decimalsSchema(3, LIMITS.habitValue).gt(
  0,
  'A meta precisa ser maior que zero.',
);

/** Incremento do toque: > 0 e, no máximo, dez vezes a meta (3.1). */
const habitStepSchema = decimalsSchema(3, MAX_STEP).gt(
  0,
  'O incremento precisa ser maior que zero.',
);

/** Incremento de um registro: pode ser negativo (botão −, 4.2), em módulo até 1 000 000. */
const habitDeltaSchema = decimalsSchema(3, LIMITS.habitValue).min(
  -LIMITS.habitValue,
  `Use no mínimo ${String(-LIMITS.habitValue)}.`,
);

/**
 * Valor de um hábito de caixa: só 0 (não feito) ou 1 (feito), 2.3 e REV-4-09. O corpo do
 * `PUT /habits/:id/logs/:day` é genérico porque a rota não conhece o tipo antes de ler o
 * hábito, então o serviço aplica esta regra sempre; o schema fechado fica aqui para cliente
 * gerado, importação e teste de contrato.
 */
export const habitCheckValueSchema = z.union([z.literal(0), z.literal(1)]);

// ---------------------------------------------------------------------------------------
// Dia de início (SEG-4-01)
// ---------------------------------------------------------------------------------------

/**
 * Piso do dia de início do hábito (`MIN_START_DAY`): sem ele, um `start_day` como
 * `0100-01-01` faria a sequência, o recorde e a métrica `days` das metas varrerem ~700 mil
 * dias por chamada. O piso vale para todo histórico real do produto, e a leitura continua
 * aceitando qualquer dia (dado antigo não deixa de abrir).
 */
const habitStartDaySchema = daySchema.refine(
  (day) => day >= MIN_START_DAY,
  `O início do hábito não pode ser anterior a ${MIN_START_DAY}.`,
);

// ---------------------------------------------------------------------------------------
// Texto e ícone (6.1)
// ---------------------------------------------------------------------------------------

const habitTitleSchema = singleLineText(LIMITS.habitTitle);

const habitUnitSchema = singleLineText(LIMITS.unit);

/** Nome de ícone do design system: minúsculas, dígitos e hífen. */
const ICON_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

const GRAPHEME_SEGMENTER = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' });

/** Emoji é um grafema pictográfico; qualquer coisa com vários grafemas não é ícone. */
function isEmoji(value: string): boolean {
  if ([...GRAPHEME_SEGMENTER.segment(value)].length !== 1) {
    return false;
  }
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(value);
}

/**
 * Ícone do hábito: um emoji (um grafema) ou um nome de ícone do design system, nunca URL
 * nem marcação (6.1). O teto conta unidades de texto, e o grafema composto tem até onze.
 */
function isHabitIcon(value: string): boolean {
  if (value.length === 0 || value.length > LIMITS.iconName) {
    return false;
  }
  return ICON_NAME_PATTERN.test(value) || isEmoji(value);
}

const habitIconSchema = z
  .string()
  .refine(isHabitIcon, 'Ícone inválido: use um emoji ou um nome de ícone.');

// ---------------------------------------------------------------------------------------
// Agenda semanal do hábito (2.4)
// ---------------------------------------------------------------------------------------

const daysOfWeekSchema = z
  .array(z.int().min(WEEKDAY_MIN).max(WEEKDAY_MAX))
  .min(1, 'Escolha ao menos um dia.')
  .max(7)
  .refine((days) => new Set(days).size === days.length, 'Dia da semana repetido.');

const timesPerWeekSchema = z.int().min(1).max(7);

// ---------------------------------------------------------------------------------------
// Regras cruzadas (2.4, 2.6 e 3.1)
// ---------------------------------------------------------------------------------------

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

/**
 * Regras que dependem de mais de um campo. Na criação o estado inteiro é conhecido; na
 * edição só o que veio no patch é conferido — a coerência com o que já está gravado é do
 * serviço, que vê o hábito inteiro (4.2).
 */
function habitIssues(value: HabitCrossFields, creating: boolean): string[] {
  const issues: string[] = [];

  // Caixa não tem meta, unidade nem incremento; quantidade exige a meta (2.3 e 3.1).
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

  // `days_of_week` só vale em `weekdays` e `times_per_week` só em `weekly` (2.4).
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

// ---------------------------------------------------------------------------------------
// Saída
// ---------------------------------------------------------------------------------------

/** Hábito como a API devolve. */
export const habitSchema = z.object({
  id: idSchema,
  title: z.string(),
  icon: z.string().nullable(),
  lifeAreaId: idSchema.nullable(),
  kind: habitKindSchema,
  /** Meta do dia; nula em hábito de caixa (2.3). */
  target: z.number().nullable(),
  unit: z.string().nullable(),
  /** Incremento do toque; o padrão é a própria meta (3.1). */
  step: z.number().nullable(),
  frequency: habitFrequencySchema,
  /** Preenchido só em `weekdays`, com os dias marcados (0 = domingo). */
  daysOfWeek: z.array(z.int().min(WEEKDAY_MIN).max(WEEKDAY_MAX)).min(1).max(7).nullable(),
  /** Preenchido só em `weekly`, de 1 a 7. */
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

/** `GET /habits/:id`: o hábito não tem filhos, então o detalhe é o próprio hábito. */
export const habitDetailSchema = habitSchema;
export type HabitDetail = Habit;

/** `GET /habits`: lista curta, sem paginação; o serviço recusa acima do teto (6.3). */
export const habitListSchema = z.object({
  items: z.array(habitSchema).max(LIMITS.habits),
});
export type HabitList = z.infer<typeof habitListSchema>;

/** Progresso da semana corrente (2.5): dias cumpridos e a meta da semana. */
export const habitWeekProgressSchema = z.object({
  done: z.int().min(0).max(7),
  target: z.int().min(1).max(7),
});
export type HabitWeekProgress = z.infer<typeof habitWeekProgressSchema>;

/** Item de `GET /habits/today`: o hábito agendado no dia com o estado do dia. */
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
  /** Soma do dia; 0 quando não há linha (2.3). */
  value: z.number(),
  /** Meta do dia; nula em hábito de caixa. */
  target: z.number().nullable(),
  done: z.boolean(),
  week: habitWeekProgressSchema,
  position: z.int(),
  revision: z.int(),
});
export type HabitTodayItem = z.infer<typeof habitTodayItemSchema>;

/** `GET /habits/today` (5.1): os hábitos agendados no dia, na ordem da lista. */
export const habitTodaySchema = z.object({
  day: daySchema,
  items: z.array(habitTodayItemSchema).max(LIMITS.habits),
});
export type HabitToday = z.infer<typeof habitTodaySchema>;

/** Resposta das rotas de registro do dia (`PUT`, `increment` e `DELETE`, 5.1). */
export const habitLogResultSchema = z.object({
  habitId: idSchema,
  day: daySchema,
  value: z.number(),
  target: z.number().nullable(),
  done: z.boolean(),
  week: habitWeekProgressSchema,
});
export type HabitLogResult = z.infer<typeof habitLogResultSchema>;

/** Um dia do calendário de calor (4.1): nível 0 sem registro, 4 cumprido. */
export const habitHeatDaySchema = z.object({
  day: daySchema,
  value: z.number(),
  level: z.int().min(0).max(4),
});
export type HabitHeatDay = z.infer<typeof habitHeatDaySchema>;

/** Taxa de cumprimento de um período: cumpridos ÷ agendados, de 0 a 1 (2.5). */
export const habitRateSchema = z.object({
  scheduled: z.int().min(0),
  done: z.int().min(0),
  rate: z.number().min(0).max(1),
});
export type HabitRate = z.infer<typeof habitRateSchema>;

/** Ponto da série por `day`, `week` ou `month` (4.1). */
export const habitSeriesPointSchema = z.object({
  /** Chave estável do balde: `2026-11-17`, `2026-W47` ou `2026-11`. */
  key: z.string().max(16),
  from: daySchema,
  to: daySchema,
  value: z.number(),
  scheduled: z.int().min(0),
  done: z.int().min(0),
  rate: z.number().min(0).max(1),
});
export type HabitSeriesPoint = z.infer<typeof habitSeriesPointSchema>;

/** Um período fechado de estatística, com o valor somado e a taxa. */
export const habitPeriodSchema = z.object({
  from: daySchema,
  to: daySchema,
  value: z.number(),
  scheduled: z.int().min(0),
  done: z.int().min(0),
  rate: z.number().min(0).max(1),
});
export type HabitPeriod = z.infer<typeof habitPeriodSchema>;

/** Comparação entre o período pedido e o anterior de mesmo tamanho (4.1). */
export const habitComparisonSchema = z.object({
  current: habitPeriodSchema,
  previous: habitPeriodSchema,
  rateDelta: z.number().min(-1).max(1),
  valueDelta: z.number(),
});
export type HabitComparison = z.infer<typeof habitComparisonSchema>;

/**
 * Taxas de **semana, mês e ano** do fim da janela consultada (2.5 e 5.1) — como a tela pede
 * `to = hoje`, são as janelas correntes —, no fuso e no `weekStartsOn` do usuário. O servidor
 * calcula com `completionRate`, a regra única; a tela só exibe. Em `weekly` a fórmula é por
 * semana (Σ min(cumpridos, meta) ÷ Σ meta), então somar os pontos diários não daria o mesmo
 * número.
 */
export const habitStatsRatesSchema = z.object({
  week: habitPeriodSchema,
  month: habitPeriodSchema,
  year: habitPeriodSchema,
});
export type HabitStatsRates = z.infer<typeof habitStatsRatesSchema>;

/** Sequência atual e recorde, na unidade da frequência (2.5). */
export const habitStreakSchema = z.object({
  unit: habitStreakUnitSchema,
  current: z.int().min(0),
  best: z.int().min(0),
});
export type HabitStreak = z.infer<typeof habitStreakSchema>;

/** `GET /habits/:id/stats`: calor, sequências, taxas, série e comparação (5.1). */
export const habitStatsSchema = z.object({
  habitId: idSchema,
  from: daySchema,
  to: daySchema,
  bucket: habitStatsBucketSchema,
  /** Calor de 12 meses, do mais antigo ao mais recente (4.1). */
  heatmap: z.array(habitHeatDaySchema).max(HABIT_HEATMAP_DAYS),
  streak: habitStreakSchema,
  /** Taxa do período consultado (2.5). */
  period: habitPeriodSchema,
  /** Taxas da semana, do mês e do ano do fim da janela consultada (na tela, até hoje) — 2.5. */
  rates: habitStatsRatesSchema,
  series: z.array(habitSeriesPointSchema).max(MAX_SERIES_POINTS),
  /** Nula quando não há período anterior completo para comparar. */
  comparison: habitComparisonSchema.nullable(),
});
export type HabitStats = z.infer<typeof habitStatsSchema>;

// ---------------------------------------------------------------------------------------
// Entrada
// ---------------------------------------------------------------------------------------

export const habitCreateInputSchema = z
  .strictObject({
    title: habitTitleSchema,
    icon: habitIconSchema.nullable().optional(),
    lifeAreaId: idSchema.nullable().optional(),
    kind: habitKindSchema,
    /** Obrigatória em `quantity`; proibida em `check` (2.3). */
    target: habitTargetSchema.nullable().optional(),
    unit: habitUnitSchema.nullable().optional(),
    step: habitStepSchema.nullable().optional(),
    frequency: habitFrequencySchema,
    daysOfWeek: daysOfWeekSchema.nullable().optional(),
    timesPerWeek: timesPerWeekSchema.nullable().optional(),
    /** Horário do lembrete no sino, `HH:MM` (2.9). */
    reminderTime: timeOfDaySchema.nullable().optional(),
    /** Primeiro dia do hábito; o servidor usa hoje quando ausente (2.2). */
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

/** `PUT /habits/:id/logs/:day`: define o valor absoluto do dia (2.3). */
export const habitLogInputSchema = z.strictObject({
  value: habitValueSchema,
});
export type HabitLogInput = z.infer<typeof habitLogInputSchema>;

/**
 * Corpo de `PUT /habits/:id/logs/:day` de um hábito de **caixa** (REV-4-09): só 0 ou 1.
 * A rota usa o schema genérico porque o tipo só é conhecido depois de ler o hábito; o
 * serviço aplica este limite em toda escrita. Vale para cliente gerado e importação.
 */
export const habitCheckLogInputSchema = z.strictObject({
  value: habitCheckValueSchema,
});
export type HabitCheckLogInput = z.infer<typeof habitCheckLogInputSchema>;

/**
 * `POST /habits/:id/logs/:day/increment`: soma no banco; `delta` pode ser negativo. Em
 * hábito de caixa o incremento é interruptor: positivo marca o dia (1), negativo desmarca
 * (0), zero não muda (REV-4-09; o serviço aplica, o corpo não conhece o tipo).
 */
export const habitIncrementInputSchema = z.strictObject({
  delta: habitDeltaSchema,
});
export type HabitIncrementInput = z.infer<typeof habitIncrementInputSchema>;

/** `PUT /habits/order`: todos os hábitos vivos, na nova ordem, cada um uma vez. */
export const habitOrderInputSchema = z.strictObject({
  ids: z
    .array(idSchema)
    .min(1)
    .max(LIMITS.habits)
    .refine((ids) => new Set(ids).size === ids.length, 'A lista tem hábitos repetidos.'),
});
export type HabitOrderInput = z.infer<typeof habitOrderInputSchema>;

/** `GET /habits?archived=`: `archived` inclui os arquivados na lista (5.1). */
export const habitListQuerySchema = z.strictObject({
  archived: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .transform((value) => value === true || value === 'true' || value === '1')
    .default(false),
});
export type HabitListQuery = z.infer<typeof habitListQuerySchema>;

/** `GET /habits/today?day=`: dia ausente = hoje no fuso do usuário (2.2). */
export const habitTodayQuerySchema = z.strictObject({
  day: daySchema.optional(),
});
export type HabitTodayQuery = z.infer<typeof habitTodayQuerySchema>;

function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00.000Z`);
  const end = Date.parse(`${to}T00:00:00.000Z`);
  return Math.round((end - start) / (24 * 60 * 60 * 1_000));
}

/**
 * `GET /habits/:id/stats?from=&to=&bucket=` (5.1): intervalo obrigatório, no máximo três
 * anos (6.3), com a série agrupada por dia, semana ou mês.
 */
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
