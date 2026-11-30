import { z } from 'zod';
import { agendaOccurrenceSchema } from './agenda.ts';
import {
  daySchema,
  idSchema,
  LIMITS,
  monthSchema,
  personRefSchema,
  timestampSchema,
  timeZoneSchema,
} from './common.ts';
import { dreamStatusSchema } from './dreams.ts';
import {
  centsSchema,
  financeBudgetMonthItemSchema,
  financeOverviewBillSchema,
  financeTopExpenseSchema,
  nonNegativeAggregateCentsSchema,
  nonNegativeCentsSchema,
} from './finance.ts';
import { goalListSchema, goalStatusSchema } from './goals.ts';
import { cupolaRoleSchema } from './cupolas.ts';
import { lifeAreaSchema } from './life-areas.ts';
import { isWeekStart, taskSummarySchema } from './tasks.ts';
import { travelStatusSchema } from './travel.ts';

export const HOME_CARD_IDS = [
  'capture',
  'journal',
  'agenda',
  'tasks',
  'focus',
  'habits',
  'finance',
  'goals',
  'projects',
  'people',
  'trip',
  'dream',
  'weather',
  'quote',
  'reminders',
] as const;
export type HomeCardId = (typeof HOME_CARD_IDS)[number];

export const homeCardIdSchema = z.enum(HOME_CARD_IDS);
export type HomeCard = { id: HomeCardId; visible: boolean };

export const homeCardSchema: z.ZodType<HomeCard> = z.object({
  id: homeCardIdSchema,
  visible: z.boolean(),
});

const storedHomeCardSchema = z.object({
  id: z.string(),
  visible: z.boolean().default(true),
});

export function normalizeHomeCards(
  stored: readonly { id: string; visible?: boolean }[] | null | undefined,
): readonly HomeCard[] {
  const seen = new Set<HomeCardId>();
  const cards: HomeCard[] = [];
  for (const card of stored ?? []) {
    if (
      !(HOME_CARD_IDS as readonly string[]).includes(card.id) ||
      seen.has(card.id as HomeCardId)
    ) {
      continue;
    }
    const id = card.id as HomeCardId;
    seen.add(id);
    cards.push({ id, visible: card.visible !== false });
  }
  for (const id of HOME_CARD_IDS) {
    if (!seen.has(id)) {
      cards.push({ id, visible: true });
    }
  }
  return cards;
}

export const homeSettingsSchema = z
  .object({
    cards: z.array(storedHomeCardSchema),
  })
  .transform((value) => ({ cards: normalizeHomeCards(value.cards) }));
export type HomeSettings = z.infer<typeof homeSettingsSchema>;

export const homeFinanceSchema = z.object({
  month: monthSchema,
  spentCents: nonNegativeAggregateCentsSchema,
  budgetCents: nonNegativeAggregateCentsSchema,
  categories: z.array(financeBudgetMonthItemSchema).max(3),
  upcoming: z.array(financeOverviewBillSchema).max(3),
});
export type HomeFinance = z.infer<typeof homeFinanceSchema>;

export const homeGoalsSchema = goalListSchema;
export type HomeGoals = z.infer<typeof homeGoalsSchema>;

export const MOODS = [1, 2, 3, 4, 5] as const;
export type Mood = (typeof MOODS)[number];

export const moodSchema = z.int().min(1).max(5);
export const journalHighlightSchema = z.string().max(LIMITS.journalHighlight);

export const journalDaySchema = z.object({
  day: daySchema,
  pageId: idSchema.nullable(),
  mood: moodSchema.nullable(),
  starred: z.boolean(),
  highlight: journalHighlightSchema.nullable(),
});
export type JournalDay = z.infer<typeof journalDaySchema>;

export const journalDayUpdateInputSchema = z.strictObject({
  mood: moodSchema.nullable().optional(),
  starred: z.boolean().optional(),
  highlight: journalHighlightSchema.nullable().optional(),
});
export type JournalDayUpdateInput = z.infer<typeof journalDayUpdateInputSchema>;

const journalTaskRefSchema = z.object({
  id: idSchema,
  title: z.string(),
});

const journalHabitRefSchema = z.object({
  id: idSchema,
  title: z.string(),
});

const journalTripEventSchema = z.object({
  id: idSchema,
  name: z.string(),
  kind: z.enum(['start', 'end']),
});

const journalDreamRefSchema = z.object({
  id: idSchema,
  title: z.string(),
});

export const journalDaySummarySchema = z.object({
  day: daySchema,
  events: z.array(agendaOccurrenceSchema),
  tasksDone: z.array(journalTaskRefSchema),
  habitsDone: z.array(journalHabitRefSchema),
  finance: z.object({
    totalCents: nonNegativeCentsSchema,
    topExpenses: z.array(financeTopExpenseSchema).max(5),
  }),
  trips: z.array(journalTripEventSchema),
  dreams: z.array(journalDreamRefSchema),
});
export type JournalDaySummary = z.infer<typeof journalDaySummarySchema>;

export const weekStartSchema = daySchema.refine(isWeekStart, 'A semana começa numa segunda-feira.');

export const REVIEW_STATUSES = ['done', 'skipped'] as const;
export const reviewStatusSchema = z.enum(REVIEW_STATUSES);
export type ReviewStatus = z.infer<typeof reviewStatusSchema>;

export const reviewAnswerSchema = z.string().max(LIMITS.reviewAnswer);
export const reviewHighlightSchema = z.string().max(LIMITS.reviewHighlight);

export const reviewQuestionSchema = z.strictObject({
  id: z
    .string()
    .max(LIMITS.entityType)
    .regex(/^[a-z][a-z0-9_]*$/, 'Identificador de pergunta inválido.'),
  text: z
    .string()
    .trim()
    .min(1, 'Escreva a pergunta.')
    .max(LIMITS.reviewQuestion, `Use no máximo ${LIMITS.reviewQuestion} caracteres.`),
});
export type ReviewQuestion = z.infer<typeof reviewQuestionSchema>;

export const DEFAULT_REVIEW_QUESTIONS: ReviewQuestion[] = [
  { id: 'good', text: 'O que foi bom?' },
  { id: 'blocked', text: 'O que travou?' },
  { id: 'learning', text: 'Aprendizado' },
  { id: 'highlight', text: 'Destaque da semana' },
];

export const reviewQuestionsSchema = z
  .array(reviewQuestionSchema)
  .min(1, 'Informe ao menos uma pergunta.')
  .max(LIMITS.reviewQuestions, `Use no máximo ${LIMITS.reviewQuestions} perguntas.`)
  .refine(
    (questions) => new Set(questions.map((question) => question.id)).size === questions.length,
    'Pergunta repetida.',
  )
  .refine(
    (questions) => questions.some((question) => question.id === 'highlight'),
    'A pergunta "Destaque da semana" não pode ser apagada.',
  )
  .readonly();
export type ReviewQuestions = z.infer<typeof reviewQuestionsSchema>;

export const weeklyReviewSchema = z.object({
  weekStart: weekStartSchema,
  status: reviewStatusSchema,
  pageId: idSchema.nullable(),
  answers: z.record(z.string(), reviewAnswerSchema),
  highlight: reviewHighlightSchema.nullable(),
  completedAt: timestampSchema.nullable(),
  revision: z.int().min(1),
});
export type WeeklyReview = z.infer<typeof weeklyReviewSchema>;

export const reviewCompleteInputSchema = z.strictObject({
  answers: z.record(z.string(), reviewAnswerSchema),
  keepFocus: z.array(idSchema).max(LIMITS.focusPerWeek).default([]),
  newFocus: z.array(idSchema).max(LIMITS.focusPerWeek).default([]),
});
export type ReviewCompleteInput = z.infer<typeof reviewCompleteInputSchema>;

export const focusSchema = taskSummarySchema.extend({
  weekStart: weekStartSchema,
  myRole: cupolaRoleSchema.nullable(),
});
export type Focus = z.infer<typeof focusSchema>;

export const focusListSchema = z.object({
  items: z.array(focusSchema),
  count: z.int().min(0),
});
export type FocusList = z.infer<typeof focusListSchema>;

export const focusMarkInputSchema = z.strictObject({ weekStart: weekStartSchema });
export type FocusMarkInput = z.infer<typeof focusMarkInputSchema>;

export const focusQuerySchema = z.strictObject({ weekStart: weekStartSchema.optional() });
export type FocusQuery = z.infer<typeof focusQuerySchema>;

export const reviewMoodPointSchema = z.number().min(1).max(5).nullable();
export type ReviewMoodPoint = z.infer<typeof reviewMoodPointSchema>;

export const reviewPreviousSchema = z
  .object({
    tasksDone: z.int().min(0),
    tasksOverdue: z.int().min(0),
    habitMarks: z.int().min(0),
    events: z.int().min(0),
    weekSpentCents: nonNegativeCentsSchema,
  })
  .nullable();
export type ReviewPrevious = z.infer<typeof reviewPreviousSchema>;

export const reviewSummarySchema = z.object({
  weekStart: weekStartSchema,
  weekEnd: daySchema,
  numbers: z.object({
    tasksDone: z.int().min(0),
    tasksOverdue: z.int().min(0),
    habitMarks: z.int().min(0),
    habitExpected: z.int().min(0),
    events: z.int().min(0),
    moodAverage: z.number().min(1).max(5).nullable(),
  }),
  previous: reviewPreviousSchema,
  mood: z.array(reviewMoodPointSchema).length(7),
  money: z.object({
    weekSpentCents: nonNegativeCentsSchema,
    monthSpentCents: nonNegativeCentsSchema,
    monthBudgetCents: nonNegativeCentsSchema.nullable(),
    topExpenses: z.array(financeTopExpenseSchema).max(3),
  }),
  goals: z.array(
    z.object({
      id: idSchema,
      title: z.string(),
      percent: z.number().min(0).max(100),
    }),
  ),
  dreams: z.array(
    z.object({
      id: idSchema,
      title: z.string(),
      status: dreamStatusSchema,
    }),
  ),
  trips: z.array(
    z.object({
      id: idSchema,
      name: z.string(),
      moment: z.enum(['started', 'ended', 'soon']),
    }),
  ),
  focusLeft: z.array(focusSchema),
});
export type ReviewSummary = z.infer<typeof reviewSummarySchema>;

export const MIN_YEAR = 2000;

export const yearSummarySchema = z.object({
  year: z.int().min(MIN_YEAR),
  from: daySchema,
  to: daySchema,
  areas: z.array(
    z.object({
      lifeAreaId: idSchema,
      lifeAreaName: z.string(),
      tasksDone: z.int().min(0),
      goalsDone: z.int().min(0),
      habitDays: z.int().min(0),
      dreamsRealized: z.int().min(0),
      tripsDone: z.int().min(0),
      projectsClosed: z.int().min(0),
      wheelAverage: z.number().min(0).max(10).nullable(),
    }),
  ),
  dreams: z.array(
    z.object({
      id: idSchema,
      title: z.string(),
      day: daySchema,
      imageFileId: idSchema.nullable(),
    }),
  ),
  trips: z.array(
    z.object({
      id: idSchema,
      name: z.string(),
      startDay: daySchema.nullable(),
      endDay: daySchema.nullable(),
      coverFileId: idSchema.nullable(),
    }),
  ),
  goals: z.array(
    z.object({
      id: idSchema,
      title: z.string(),
      day: daySchema,
    }),
  ),
  habitStreaks: z
    .array(
      z.object({
        habitId: idSchema,
        title: z.string(),
        days: z.int().min(1),
      }),
    )
    .max(3),
  finance: z.object({
    incomeCents: nonNegativeCentsSchema,
    expenseCents: nonNegativeCentsSchema,
    balanceCents: centsSchema,
    topCategories: z
      .array(
        z.object({
          categoryId: idSchema.nullable(),
          name: z.string(),
          amountCents: nonNegativeCentsSchema,
        }),
      )
      .max(3),
  }),
  mood: z.object({
    monthly: z.array(reviewMoodPointSchema).length(12),
    distribution: z
      .array(
        z.object({
          mood: z.int().min(1).max(5),
          count: z.int().min(0),
        }),
      )
      .length(5),
  }),
  notes: z.object({
    written: z.int().min(0),
    journalDays: z.int().min(0),
    reviews: z.int().min(0),
  }),
  highlights: z.array(
    z.object({
      day: daySchema,
      text: reviewHighlightSchema,
    }),
  ),
});
export type YearSummary = z.infer<typeof yearSummarySchema>;

export const lifeAreaPanelSchema = z.object({
  area: lifeAreaSchema,
  projects: z
    .array(
      z.object({
        id: idSchema,
        name: z.string(),
        status: z.string(),
        percent: z.int().min(0).max(100),
      }),
    )
    .max(LIMITS.projects),
  tasks: z.object({
    items: z.array(taskSummarySchema).max(20),
    doneLast30: z.int().min(0),
  }),
  goals: z.array(
    z.object({
      id: idSchema,
      title: z.string(),
      percent: z.number().min(0).max(100),
      status: goalStatusSchema,
    }),
  ),
  habits: z.array(
    z.object({
      id: idSchema,
      title: z.string(),
      icon: z.string().nullable(),
    }),
  ),
  dreams: z.array(
    z.object({
      id: idSchema,
      title: z.string(),
      status: dreamStatusSchema,
    }),
  ),
  trips: z.array(
    z.object({
      id: idSchema,
      name: z.string(),
      status: travelStatusSchema,
    }),
  ),
  people: z.array(personRefSchema),
  notes: z
    .array(
      z.object({
        id: idSchema,
        title: z.string(),
        updatedAt: timestampSchema,
      }),
    )
    .max(20),
  wheel: z
    .array(
      z.object({
        month: monthSchema,
        score: z.int().min(0).max(10),
      }),
    )
    .max(12),
});
export type LifeAreaPanel = z.infer<typeof lifeAreaPanelSchema>;

export const WEATHER_CONDITIONS = [
  'clear',
  'partly_cloudy',
  'cloudy',
  'fog',
  'drizzle',
  'rain',
  'snow',
  'showers',
  'thunderstorm',
] as const;
export const weatherConditionSchema = z.enum(WEATHER_CONDITIONS);
export type WeatherCondition = z.infer<typeof weatherConditionSchema>;

export const weatherPlaceSchema = z.object({
  name: z.string().trim().min(1).max(120),
  admin: z.string().trim().max(120).nullable(),
  country: z.string().trim().min(1).max(80),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  timeZone: timeZoneSchema,
});
export type WeatherPlace = z.infer<typeof weatherPlaceSchema>;

export const weatherDaySchema = z.object({
  day: daySchema,
  condition: weatherConditionSchema,
  minC: z.number(),
  maxC: z.number(),
});
export type WeatherDay = z.infer<typeof weatherDaySchema>;

export const weatherSchema = z.object({
  city: weatherPlaceSchema,
  current: z.object({
    temperatureC: z.number(),
    condition: weatherConditionSchema,
  }),
  days: z.array(weatherDaySchema).min(1).max(4),
  stale: z.boolean(),
  fetchedAt: timestampSchema,
});
export type Weather = z.infer<typeof weatherSchema>;

export const quoteSchema = z.object({
  id: idSchema,
  text: z.string().trim().min(1).max(LIMITS.quoteText),
  author: z.string().trim().max(LIMITS.quoteAuthor).nullable(),
  position: z.int().min(0),
});
export type Quote = z.infer<typeof quoteSchema>;

export const quoteCreateInputSchema = z.strictObject({
  text: z.string().trim().min(1).max(LIMITS.quoteText),
  author: z.string().trim().max(LIMITS.quoteAuthor).nullable().optional(),
});
export type QuoteCreateInput = z.infer<typeof quoteCreateInputSchema>;

export const quoteUpdateInputSchema = z
  .strictObject({
    text: z.string().trim().min(1).max(LIMITS.quoteText).optional(),
    author: z.string().trim().max(LIMITS.quoteAuthor).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Informe ao menos um campo.');
export type QuoteUpdateInput = z.infer<typeof quoteUpdateInputSchema>;

export const quoteOrderInputSchema = z.strictObject({
  ids: z
    .array(idSchema)
    .min(1)
    .max(LIMITS.quotes)
    .refine((ids) => new Set(ids).size === ids.length, 'A lista tem frases repetidas.'),
});
export type QuoteOrderInput = z.infer<typeof quoteOrderInputSchema>;

export const quoteListSchema = z.object({
  items: z.array(quoteSchema).max(LIMITS.quotes),
});
export type QuoteList = z.infer<typeof quoteListSchema>;
