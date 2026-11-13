import { z } from 'zod';
import { LIMITS, timeOfDaySchema } from './common.ts';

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
  /** Hora local do backup diário, `HH:MM`. */
  time: timeOfDaySchema,
  /** Quantos backups automáticos manter. */
  keep: z.int().min(BACKUP_KEEP_MIN).max(BACKUP_KEEP_MAX),
  /** Pasta raiz dos backups (caminho absoluto); nulo usa `data/backups`. */
  dir: z.string().min(1).max(LIMITS.path).nullable(),
};

export const backupSettingsSchema = z.strictObject(backupFields);
export type BackupSettings = z.infer<typeof backupSettingsSchema>;

export const settingsSchema = z.strictObject({
  theme: themeSchema,
  density: densitySchema,
  locale: localeSchema,
  autoLockMinutes: autoLockMinutesSchema,
  backup: backupSettingsSchema,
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
});
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

export const DEFAULT_SETTINGS: Settings = Object.freeze({
  theme: 'system',
  density: 'comfortable',
  locale: 'pt-BR',
  autoLockMinutes: 15,
  backup: Object.freeze({ enabled: true, time: '03:00', keep: 14, dir: null }),
});
