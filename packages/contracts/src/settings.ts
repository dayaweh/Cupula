import { z } from 'zod';
import { agendaSourceIdSchema } from './agenda.ts';
import type { AgendaSourceId } from './agenda.ts';
import { passwordInputSchema } from './auth.ts';
import { idSchema, LIMITS, timeOfDaySchema, timeZoneSchema } from './common.ts';
import { dreamRevisitSchema } from './dreams.ts';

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

export const settingsSchema = z.strictObject({
  theme: themeSchema,
  density: densitySchema,
  locale: localeSchema,
  autoLockMinutes: autoLockMinutesSchema,
  backup: backupSettingsSchema,
  calendar: calendarSettingsSchema,
  online: onlineSettingsSchema.default({ enabled: true }),
  dreams: dreamsSettingsSchema.default({ revisit: 'off' }),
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
});
