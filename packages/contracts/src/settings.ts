import { z } from 'zod';
import { agendaSourceIdSchema } from './agenda.ts';
import type { AgendaSourceId } from './agenda.ts';
import { passwordInputSchema } from './auth.ts';
import { idSchema, LIMITS, timeOfDaySchema, timeZoneSchema } from './common.ts';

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
  /**
   * Pasta raiz dos backups (caminho absoluto local); nulo usa `data/backups`. Aqui só o
   * tamanho e os caracteres; a regra do caminho (unidade, sem rede, sem `..`) é do domínio.
   */
  dir: z
    .string()
    .min(1)
    .max(LIMITS.path)
    .regex(/^[^\p{Cc}\p{Cf}]+$/u, 'A pasta tem caracteres de controle.')
    .nullable(),
};

export const backupSettingsSchema = z.strictObject(backupFields);
export type BackupSettings = z.infer<typeof backupSettingsSchema>;

/**
 * Preferências do calendário (fase 2, 3.6). `weekStartsOn` começa em 0 (domingo, decisão 11
 * do dono); `timeZone` é a **única** forma de editar `users.timezone` e é nulo quando o
 * usuário não trocou o padrão do produto.
 */
const weekStartsOnSchema = z.int().min(0).max(6);
/**
 * Fontes que a barra lateral do calendário pode esconder. "Hábitos" **não** entra: a fonte
 * tem um controle próprio (`habitsInGrid`, decisão 14), que só vale para a grade — a visão
 * Agenda sempre mostra o hábito. Aceitar as duas formas daria dois caminhos contraditórios
 * para "esconder hábitos" (REV-4-12).
 */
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
  /**
   * Hábitos na grade de mês/semana/dia (fase 4, decisão 14, pergunta 1). Fora da grade por
   * padrão; a visão Agenda (lista) e a Agenda de hoje mostram sempre. É preferência própria,
   * **não** `hiddenSources`: a fonte de hábitos só é controlada por este campo, e a Agenda
   * sempre a mostra (REV-4-12).
   *
   * O campo é **explícito**: a leitura sempre traz o booleano (`false` por padrão), como o
   * resto do bloco. Blocos gravados antes da fase 4, sem o campo, continuam legíveis porque
   * ele tem padrão `false` no schema.
   */
  habitsInGrid: z.boolean().default(false),
};

export const calendarSettingsSchema = z.strictObject(calendarFields);
export type CalendarSettings = z.infer<typeof calendarSettingsSchema>;

export const settingsSchema = z.strictObject({
  theme: themeSchema,
  density: densitySchema,
  locale: localeSchema,
  autoLockMinutes: autoLockMinutesSchema,
  backup: backupSettingsSchema,
  calendar: calendarSettingsSchema,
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
  /** Senha mestra: obrigatória quando a alteração troca a pasta de backup. */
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
    // Lista vazia: nada escondido. A fonte "Finanças" nasce **ligada** (fase 5, decisão 15 e
    // QA-5-06): vencimentos aparecem na Agenda, na Agenda de hoje e na grade, e a barra
    // lateral serve para esconder. Só "Hábitos" tem padrão próprio, fora da grade
    // (`habitsInGrid`, fase 4, decisão 14).
    hiddenSources: Object.freeze<AgendaSourceId[]>([]),
    defaultCalendarId: null,
    timeZone: null,
    // Desligado por padrão: hábito só entra na grade se a pessoa ligar "Hábitos" na barra
    // lateral do calendário (fase 4, decisão 14).
    habitsInGrid: false,
  }),
});
