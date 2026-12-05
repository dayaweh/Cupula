import { z } from 'zod';
import { agendaSourceIdSchema } from './agenda.ts';
import type { AgendaSourceId } from './agenda.ts';
import { passwordInputSchema } from './auth.ts';
import { idSchema, LIMITS, timeOfDaySchema, timeZoneSchema } from './common.ts';
import { dreamRevisitSchema } from './dreams.ts';
import {
  DEFAULT_REVIEW_QUESTIONS,
  homeSettingsSchema,
  reviewQuestionsSchema,
  weatherPlaceSchema,
  type HomeSettings,
} from './today.ts';

export const THEMES = ['light', 'dark', 'system'] as const;
export const DENSITIES = ['comfortable', 'compact'] as const;

export const AUTO_LOCK_MINUTES_MIN = 1;
export const AUTO_LOCK_MINUTES_MAX = 24 * 60;
export const BACKUP_KEEP_MIN = 1;
export const BACKUP_KEEP_MAX = 365;

export const themeSchema = z.enum(THEMES);
export const densitySchema = z.enum(DENSITIES);
export const localeSchema = z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/, 'Idioma inválido.');
export const autoLockMinutesSchema = z.int().min(AUTO_LOCK_MINUTES_MIN).max(AUTO_LOCK_MINUTES_MAX);

const backupFields = {
  enabled: z.boolean(),
  time: timeOfDaySchema,
  keep: z.int().min(BACKUP_KEEP_MIN).max(BACKUP_KEEP_MAX),
  dir: z
    .string()
    .min(1)
    .max(LIMITS.path)
    .regex(/^[^\p{Cc}\p{Cf}]+$/u, 'A pasta tem caracteres de controle.')
    .nullable(),
};

export const backupSettingsSchema = z.strictObject(backupFields);
export type BackupSettings = z.infer<typeof backupSettingsSchema>;

const weekStartsOnSchema = z.int().min(0).max(6);
const hiddenSourcesSchema = z
  .array(agendaSourceIdSchema)
  .max(LIMITS.agendaSources)
  .refine((sources) => new Set(sources).size === sources.length, 'Fonte repetida.')
  .refine(
    (sources) => !sources.includes('habits'),
    'Hábitos na grade são controlados por habitsInGrid, e a visão Agenda sempre os mostra.',
  )
  .readonly();

const calendarFields = {
  weekStartsOn: weekStartsOnSchema,
  hiddenSources: hiddenSourcesSchema,
  defaultCalendarId: idSchema.nullable(),
  timeZone: timeZoneSchema.nullable(),
  habitsInGrid: z.boolean().default(false),
};

export const calendarSettingsSchema = z.strictObject(calendarFields);
export type CalendarSettings = z.infer<typeof calendarSettingsSchema>;

export const onlineSettingsSchema = z.strictObject({
  enabled: z.boolean(),
});
export type OnlineSettings = z.infer<typeof onlineSettingsSchema>;

export const dreamsSettingsSchema = z.strictObject({
  revisit: dreamRevisitSchema.default('off'),
});
export type DreamsSettings = z.infer<typeof dreamsSettingsSchema>;

export const journalSettingsSchema = z.strictObject({
  reminder: z.strictObject({
    enabled: z.boolean(),
    time: timeOfDaySchema,
  }),
});
export type JournalSettings = z.infer<typeof journalSettingsSchema>;

const reviewReminderSchema = z.strictObject({
  enabled: z.boolean(),
  weekday: weekStartsOnSchema,
  time: timeOfDaySchema,
});

export const reviewSettingsSchema = z.strictObject({
  reminder: reviewReminderSchema,
  questions: reviewQuestionsSchema,
});
export type ReviewSettings = z.infer<typeof reviewSettingsSchema>;

export const quotesSettingsSchema = z.strictObject({
  builtIn: z.boolean(),
});
export type QuotesSettings = z.infer<typeof quotesSettingsSchema>;

export const weatherSettingsSchema = z.strictObject({
  city: weatherPlaceSchema.nullable(),
});
export type WeatherSettings = z.infer<typeof weatherSettingsSchema>;

const aiModuleFields = {
  notes: z.boolean(),
  projects: z.boolean(),
  agenda: z.boolean(),
  goals: z.boolean(),
  finance: z.boolean(),
  people: z.boolean(),
  travel: z.boolean(),
  dreams: z.boolean(),
  journal: z.boolean(),
};

export const aiModulesSchema = z.strictObject(aiModuleFields);
export type AiModules = z.infer<typeof aiModulesSchema>;

export const aiSettingsSchema = z.strictObject({
  enabled: z.boolean(),
  modules: aiModulesSchema,
});
export type AiSettings = z.infer<typeof aiSettingsSchema>;

const aiModulesPatchSchema = z
  .strictObject({
    notes: z.boolean().optional(),
    projects: z.boolean().optional(),
    agenda: z.boolean().optional(),
    goals: z.boolean().optional(),
    finance: z.boolean().optional(),
    people: z.boolean().optional(),
    travel: z.boolean().optional(),
    dreams: z.boolean().optional(),
    journal: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Informe ao menos um módulo.');

const DEFAULT_JOURNAL_SETTINGS: JournalSettings = Object.freeze({
  reminder: Object.freeze({ enabled: false, time: '21:00' }),
});

export const MIN_YEAR_TITLE = 2000;
export const YEAR_TITLES_MAX = 50;
export const YEAR_TITLE_MAX_LENGTH = 120;

const yearTitleTextSchema = z
  .string()
  .trim()
  .min(1, 'Escreva a frase do ano.')
  .max(YEAR_TITLE_MAX_LENGTH, `Use no máximo ${YEAR_TITLE_MAX_LENGTH} caracteres.`);

const yearTitleKeySchema = z
  .string()
  .regex(/^\d{4}$/, 'Ano inválido.')
  .refine((key) => {
    const year = Number(key);
    return year >= MIN_YEAR_TITLE && year <= new Date().getFullYear() + 1;
  }, 'Ano fora do intervalo.');

export const yearTitlesSchema = z
  .record(yearTitleKeySchema, yearTitleTextSchema)
  .refine(
    (titles) => Object.keys(titles).length <= YEAR_TITLES_MAX,
    `Use no máximo ${YEAR_TITLES_MAX} anos.`,
  );
export type YearTitles = z.infer<typeof yearTitlesSchema>;

export const yearSettingsSchema = z.strictObject({ titles: yearTitlesSchema });
export type YearSettings = z.infer<typeof yearSettingsSchema>;

export const yearTitlesPatchSchema = z
  .record(yearTitleKeySchema, yearTitleTextSchema.nullable())
  .refine(
    (titles) => Object.keys(titles).length <= YEAR_TITLES_MAX,
    `Use no máximo ${YEAR_TITLES_MAX} anos.`,
  );
export type YearTitlesPatch = z.infer<typeof yearTitlesPatchSchema>;

export const yearSettingsPatchSchema = z.strictObject({ titles: yearTitlesPatchSchema });

const DEFAULT_YEAR_SETTINGS: YearSettings = Object.freeze({ titles: Object.freeze({}) });
const DEFAULT_REVIEW_SETTINGS: ReviewSettings = Object.freeze({
  reminder: Object.freeze({ enabled: true, weekday: 0, time: '18:00' }),
  questions: DEFAULT_REVIEW_QUESTIONS,
});

const DEFAULT_QUOTES_SETTINGS: QuotesSettings = Object.freeze({ builtIn: true });

const DEFAULT_WEATHER_SETTINGS: WeatherSettings = Object.freeze({ city: null });

const DEFAULT_AI_SETTINGS: AiSettings = Object.freeze({
  enabled: false,
  modules: Object.freeze({
    notes: true,
    projects: true,
    agenda: true,
    goals: true,
    finance: false,
    people: false,
    travel: true,
    dreams: true,
    journal: false,
  }),
});

const DEFAULT_HOME_SETTINGS: HomeSettings = {
  cards: [
    { id: 'capture', visible: true },
    { id: 'journal', visible: true },
    { id: 'agenda', visible: true },
    { id: 'tasks', visible: true },
    { id: 'focus', visible: true },
    { id: 'habits', visible: true },
    { id: 'finance', visible: true },
    { id: 'goals', visible: true },
    { id: 'projects', visible: true },
    { id: 'people', visible: true },
    { id: 'trip', visible: true },
    { id: 'dream', visible: true },
    { id: 'weather', visible: true },
    { id: 'quote', visible: true },
    { id: 'reminders', visible: true },
  ],
};

export const settingsSchema = z.strictObject({
  theme: themeSchema,
  density: densitySchema,
  locale: localeSchema,
  autoLockMinutes: autoLockMinutesSchema,
  backup: backupSettingsSchema,
  calendar: calendarSettingsSchema,
  online: onlineSettingsSchema.default({ enabled: true }),
  dreams: dreamsSettingsSchema.default({ revisit: 'off' }),
  home: homeSettingsSchema.default(DEFAULT_HOME_SETTINGS),
  journal: journalSettingsSchema.default(DEFAULT_JOURNAL_SETTINGS),
  review: reviewSettingsSchema.default(DEFAULT_REVIEW_SETTINGS),
  quotes: quotesSettingsSchema.default(DEFAULT_QUOTES_SETTINGS),
  weather: weatherSettingsSchema.default(DEFAULT_WEATHER_SETTINGS),
  ai: aiSettingsSchema.default(DEFAULT_AI_SETTINGS),
  year: yearSettingsSchema.default(DEFAULT_YEAR_SETTINGS),
});
export type Settings = z.infer<typeof settingsSchema>;

export const settingsPatchSchema = z.strictObject({
  theme: themeSchema.optional(),
  density: densitySchema.optional(),
  locale: localeSchema.optional(),
  autoLockMinutes: autoLockMinutesSchema.optional(),
  backup: z
    .strictObject({
      enabled: backupFields.enabled.optional(),
      time: backupFields.time.optional(),
      keep: backupFields.keep.optional(),
      dir: backupFields.dir.optional(),
    })
    .optional(),
  calendar: z
    .strictObject({
      weekStartsOn: calendarFields.weekStartsOn.optional(),
      hiddenSources: calendarFields.hiddenSources.optional(),
      defaultCalendarId: calendarFields.defaultCalendarId.optional(),
      timeZone: calendarFields.timeZone.optional(),
      habitsInGrid: z.boolean().optional(),
    })
    .optional(),
  online: z
    .strictObject({
      enabled: z.boolean(),
    })
    .optional(),
  dreams: z
    .strictObject({
      revisit: dreamRevisitSchema.optional(),
    })
    .optional(),
  home: homeSettingsSchema.optional(),
  journal: journalSettingsSchema.optional(),
  review: z
    .strictObject({
      reminder: reviewReminderSchema.optional(),
      questions: reviewQuestionsSchema.optional(),
    })
    .refine((value) => Object.keys(value).length > 0, 'Informe ao menos um campo.')
    .optional(),
  quotes: quotesSettingsSchema.optional(),
  weather: weatherSettingsSchema.optional(),
  ai: z
    .strictObject({
      enabled: z.boolean().optional(),
      modules: aiModulesPatchSchema.optional(),
    })
    .refine(
      (value) => value.enabled !== undefined || value.modules !== undefined,
      'Informe ao menos um campo.',
    )
    .optional(),
  year: yearSettingsPatchSchema.optional(),
  password: passwordInputSchema.optional(),
});
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

export const DEFAULT_SETTINGS: Settings = Object.freeze({
  theme: 'system',
  density: 'comfortable',
  locale: 'pt-BR',
  autoLockMinutes: 15,
  backup: Object.freeze({ enabled: true, time: '03:00', keep: 14, dir: null }),
  calendar: Object.freeze({
    weekStartsOn: 0,
    hiddenSources: Object.freeze<AgendaSourceId[]>([]),
    defaultCalendarId: null,
    timeZone: null,
    habitsInGrid: false,
  }),
  online: Object.freeze({ enabled: true }),
  dreams: Object.freeze({ revisit: 'off' }),
  home: DEFAULT_HOME_SETTINGS,
  journal: DEFAULT_JOURNAL_SETTINGS,
  review: DEFAULT_REVIEW_SETTINGS,
  quotes: DEFAULT_QUOTES_SETTINGS,
  weather: DEFAULT_WEATHER_SETTINGS,
  ai: DEFAULT_AI_SETTINGS,
  year: DEFAULT_YEAR_SETTINGS,
});
