import path from 'node:path';
import { and, eq, inArray } from 'drizzle-orm';
import {
  DEFAULT_SETTINGS,
  MCP_MODULES,
  normalizeHomeCards,
  reviewQuestionsSchema,
  settingsSchema,
  yearSettingsSchema,
} from '@cupula/contracts';
import type {
  AiModules,
  CalendarSettings,
  ReviewQuestion,
  Settings,
  SettingsPatch,
  YearSettings,
  YearTitlesPatch,
} from '@cupula/contracts';
import { calendars, jobs, notDeleted, scoped, settings, touch, users } from '@cupula/db';
import type { CupulaDatabase, JsonObject, JsonValue } from '@cupula/db';
import { DEFAULT_TIME_ZONE, assertSupportedTimeZone } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { validateBackupDir } from '../backup-dir.ts';
import { ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { FILES_DIR } from '../paths.ts';
import { toJsonObject } from '../registry.ts';
import { nextTimeOfDay } from '../time.ts';

export const BACKUP_JOB_KIND = 'backup.daily';

export const DREAMS_LAST_VISIT_KEY = 'dreams.lastVisitAt';

const KEYS = [
  'theme',
  'density',
  'locale',
  'autoLockMinutes',
  'backup',
  'calendar',
  'online',
  'dreams',
  'home',
  'journal',
  'review',
  'quotes',
  'weather',
  'year',
  'ai',
] as const;
type SettingKey = (typeof KEYS)[number];

function sanitizeStoredCalendar(value: JsonValue): JsonValue {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
  const hidden = value['hiddenSources'];
  if (!Array.isArray(hidden) || !hidden.includes('habits')) return value;
  return {
    ...value,
    hiddenSources: hidden.filter((source) => source !== 'habits'),
  };
}

export function readSettings(db: CupulaDatabase, userId: string): Settings {
  const rows = db
    .select({ key: settings.key, value: settings.valueJson })
    .from(settings)
    .where(scoped(settings, userId))
    .all();
  const stored: Record<string, JsonValue> = {};
  for (const row of rows) {
    stored[row.key] = row.key === 'calendar' ? sanitizeStoredCalendar(row.value) : row.value;
  }
  const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const key of KEYS) {
    const candidate = { ...merged, [key]: stored[key] };
    if (Object.hasOwn(stored, key) && settingsSchema.safeParse(candidate).success) {
      merged[key] = stored[key];
    }
  }
  const result = settingsSchema.parse(merged);
  const zone = userTimeZone(db, userId);
  result.calendar = { ...result.calendar, timeZone: zone === DEFAULT_TIME_ZONE ? null : zone };
  if (result.backup.dir !== null) {
    try {
      validateBackupDir(result.backup.dir);
    } catch {
      return { ...result, backup: { ...result.backup, dir: null } };
    }
  }
  return result;
}

export type DeepReadonly<T> = T extends
  string | number | boolean | bigint | symbol | null | undefined | ((...args: never[]) => unknown)
  ? T
  : T extends readonly (infer U)[]
    ? readonly DeepReadonly<U>[]
    : { readonly [K in keyof T]: DeepReadonly<T[K]> };

const settingsCache = new WeakMap<Core, Map<string, DeepReadonly<Settings>>>();

export function cachedSettings(core: Core, userId: string): DeepReadonly<Settings> {
  let perUser = settingsCache.get(core);
  if (perUser === undefined) {
    perUser = new Map();
    settingsCache.set(core, perUser);
  }
  const hit = perUser.get(userId);
  if (hit !== undefined) {
    return hit;
  }
  const fresh = readSettings(core.db, userId);
  perUser.set(userId, fresh);
  return fresh;
}

function invalidateSettings(core: Core, userId: string): void {
  settingsCache.get(core)?.delete(userId);
}

export function userTimeZone(db: CupulaDatabase, userId: string): string {
  const row = db
    .select({ timezone: users.timezone })
    .from(users)
    .where(and(eq(users.id, userId), notDeleted(users)))
    .get();
  return row?.timezone ?? 'UTC';
}

export const REAUTH_REQUIRED_MESSAGE = 'Confirme a senha mestra para esta mudança.';

const SENSITIVE_AI_MODULES = ['finance', 'people', 'journal'] as const;

function aiPatchNeedsPassword(
  current: DeepReadonly<Settings>['ai'],
  patch: SettingsPatch['ai'],
): boolean {
  if (patch === undefined) {
    return false;
  }
  if (patch.enabled === true && !current.enabled) {
    return true;
  }
  const modules = patch.modules;
  if (modules === undefined) {
    return false;
  }
  return SENSITIVE_AI_MODULES.some(
    (module) => modules[module] === true && !current.modules[module],
  );
}

function storedCalendar(calendar: CalendarSettings): JsonObject {
  return {
    weekStartsOn: calendar.weekStartsOn,
    hiddenSources: [...calendar.hiddenSources],
    defaultCalendarId: calendar.defaultCalendarId,
    timeZone: null,
    habitsInGrid: calendar.habitsInGrid,
  };
}

function parseReviewQuestions(questions: readonly ReviewQuestion[]): readonly ReviewQuestion[] {
  const parsed = reviewQuestionsSchema.safeParse(questions);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'Perguntas inválidas.');
  }
  return parsed.data;
}

function mergeYearTitles(
  current: DeepReadonly<YearSettings>,
  patch: YearTitlesPatch,
): YearSettings {
  const merged: Record<string, string | null> = { ...current.titles };
  for (const [year, text] of Object.entries(patch)) {
    merged[year] = text;
  }
  const titles = Object.fromEntries(
    Object.entries(merged).filter((entry): entry is [string, string] => entry[1] !== null),
  );
  const parsed = yearSettingsSchema.safeParse({ titles });
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'Frase do ano inválida.');
  }
  return parsed.data;
}

export interface SettingsPatchOptions {
  readonly reauthenticated?: boolean;
}

export interface SettingsService {
  get(ctx: Ctx): DeepReadonly<Settings>;
  prepare(ctx: Ctx, input: SettingsPatch): { patch: SettingsPatch; reauthenticate: boolean };
  patch(ctx: Ctx, input: SettingsPatch, options?: SettingsPatchOptions): Settings;
}

export function createSettingsService(core: Core): SettingsService {
  function writeKey(ctx: Ctx, key: SettingKey, value: JsonValue): void {
    const now = ctx.now();
    const existing = core.db
      .select({ id: settings.id })
      .from(settings)
      .where(and(scoped(settings, ctx.userId), eq(settings.key, key)))
      .get();
    if (existing === undefined) {
      core.db
        .insert(settings)
        .values({ userId: ctx.userId, createdAt: now, updatedAt: now, key, valueJson: value })
        .run();
    } else {
      core.db
        .update(settings)
        .set({ valueJson: value, ...touch(now) })
        .where(and(scoped(settings, ctx.userId), eq(settings.id, existing.id)))
        .run();
    }
  }

  function assertCalendar(ctx: Ctx, calendarId: string): void {
    const row = core.db
      .select({ id: calendars.id })
      .from(calendars)
      .where(and(scoped(calendars, ctx.userId), eq(calendars.id, calendarId)))
      .get();
    if (row === undefined) {
      throw new NotFoundError('Calendário não encontrado.');
    }
  }

  function applyPatch(ctx: Ctx, current: DeepReadonly<Settings>, input: SettingsPatch): Settings {
    const {
      backup: backupPatch,
      calendar: calendarPatch,
      online: onlinePatch,
      dreams: dreamsPatch,
      home: homePatch,
      journal: journalPatch,
      review: reviewPatch,
      quotes: quotesPatch,
      weather: weatherPatch,
      year: yearPatch,
      ai: aiPatch,
      ...simple
    } = input;
    const next: Settings = { ...current };
    if (aiPatch !== undefined) {
      const modules: AiModules = { ...current.ai.modules };
      for (const module of MCP_MODULES) {
        const value = aiPatch.modules?.[module];
        if (value !== undefined) {
          modules[module] = value;
        }
      }
      next.ai = {
        enabled: aiPatch.enabled ?? current.ai.enabled,
        modules,
      };
    }
    if (simple.theme !== undefined) next.theme = simple.theme;
    if (simple.density !== undefined) next.density = simple.density;
    if (simple.locale !== undefined) next.locale = simple.locale;
    if (simple.autoLockMinutes !== undefined) next.autoLockMinutes = simple.autoLockMinutes;
    if (onlinePatch !== undefined) {
      next.online = { enabled: onlinePatch.enabled };
    }
    if (dreamsPatch !== undefined) {
      next.dreams = { revisit: dreamsPatch.revisit ?? current.dreams.revisit };
    }
    if (homePatch !== undefined) {
      next.home = { cards: normalizeHomeCards(homePatch.cards) };
    }
    if (journalPatch !== undefined) {
      next.journal = {
        reminder: {
          enabled: journalPatch.reminder.enabled,
          time: journalPatch.reminder.time,
        },
      };
    }
    if (reviewPatch !== undefined) {
      const reminder = reviewPatch.reminder;
      const questions =
        reviewPatch.questions === undefined
          ? current.review.questions
          : parseReviewQuestions(reviewPatch.questions);
      next.review = {
        reminder: {
          enabled: reminder?.enabled ?? current.review.reminder.enabled,
          weekday: reminder?.weekday ?? current.review.reminder.weekday,
          time: reminder?.time ?? current.review.reminder.time,
        },
        questions,
      };
    }
    if (quotesPatch !== undefined) {
      next.quotes = { builtIn: quotesPatch.builtIn };
    }
    if (weatherPatch !== undefined) {
      next.weather = {
        city: weatherPatch.city,
      };
    }
    if (yearPatch !== undefined) {
      next.year = mergeYearTitles(current.year, yearPatch.titles);
    }
    if (backupPatch !== undefined) {
      next.backup = {
        enabled: backupPatch.enabled ?? current.backup.enabled,
        time: backupPatch.time ?? current.backup.time,
        keep: backupPatch.keep ?? current.backup.keep,
        dir: backupPatch.dir === undefined ? current.backup.dir : backupPatch.dir,
      };
    }
    if (calendarPatch !== undefined) {
      if (calendarPatch.hiddenSources?.includes('habits') === true) {
        throw new ValidationError(
          'Hábitos na grade são controlados por habitsInGrid, e a visão Agenda sempre os mostra.',
        );
      }
      const calendar: CalendarSettings = {
        weekStartsOn: calendarPatch.weekStartsOn ?? current.calendar.weekStartsOn,
        hiddenSources: calendarPatch.hiddenSources ?? current.calendar.hiddenSources,
        defaultCalendarId:
          calendarPatch.defaultCalendarId === undefined
            ? current.calendar.defaultCalendarId
            : calendarPatch.defaultCalendarId,
        timeZone:
          calendarPatch.timeZone === undefined ? current.calendar.timeZone : calendarPatch.timeZone,
        habitsInGrid: calendarPatch.habitsInGrid ?? current.calendar.habitsInGrid,
      };
      if (calendar.defaultCalendarId !== null) {
        assertCalendar(ctx, calendar.defaultCalendarId);
      }
      if (calendar.timeZone !== null) {
        assertSupportedTimeZone(calendar.timeZone);
      }
      if (calendar.timeZone !== current.calendar.timeZone) {
        const now = ctx.now();
        core.db
          .update(users)
          .set({ timezone: calendar.timeZone ?? DEFAULT_TIME_ZONE, ...touch(now) })
          .where(and(eq(users.id, ctx.userId), notDeleted(users)))
          .run();
      }
      next.calendar = calendar;
    }
    for (const key of KEYS) {
      if (key === 'calendar') {
        if (
          JSON.stringify(storedCalendar(next.calendar)) !==
          JSON.stringify(storedCalendar(current.calendar))
        ) {
          writeKey(ctx, key, storedCalendar(next.calendar));
        }
        continue;
      }
      if (JSON.stringify(next[key]) !== JSON.stringify(current[key])) {
        writeKey(ctx, key, next[key] as unknown as JsonValue);
      }
    }
    if (next.backup.time !== current.backup.time) {
      const now = ctx.now();
      core.db
        .update(jobs)
        .set({
          runAt: nextTimeOfDay(now, next.backup.time, userTimeZone(core.db, ctx.userId)),
          ...touch(now),
        })
        .where(
          and(
            scoped(jobs, ctx.userId),
            eq(jobs.kind, BACKUP_JOB_KIND),
            inArray(jobs.status, ['pending', 'failed']),
          ),
        )
        .run();
    }
    return next;
  }

  function prepare(
    ctx: Ctx,
    input: SettingsPatch,
  ): { patch: SettingsPatch; reauthenticate: boolean } {
    const current = cachedSettings(core, ctx.userId);
    let patch = input;
    let reauthenticate = aiPatchNeedsPassword(current.ai, input.ai);
    const dir = input.backup?.dir;
    if (input.backup !== undefined && dir !== undefined) {
      let normalized: string | null = null;
      if (dir !== null) {
        normalized = validateBackupDir(dir);
        const files = path.join(core.dataDir, FILES_DIR);
        const relative = path.relative(files, normalized);
        if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) {
          throw new ValidationError('A pasta de backup não pode ficar dentro da pasta dos anexos.');
        }
      }
      patch = { ...input, backup: { ...input.backup, dir: normalized } };
      reauthenticate ||= normalized !== current.backup.dir;
    }
    return { patch, reauthenticate };
  }

  return {
    get(ctx) {
      return cachedSettings(core, ctx.userId);
    },

    prepare(ctx, input) {
      return prepare(ctx, input);
    },

    patch(ctx, raw, options = {}) {
      const { patch: input, reauthenticate } = prepare(ctx, raw);
      if (reauthenticate && options.reauthenticated !== true) {
        throw new ForbiddenError(REAUTH_REQUIRED_MESSAGE);
      }
      const current = cachedSettings(core, ctx.userId);
      let written: Settings | undefined;
      try {
        return core.mutate(
          ctx,
          {
            action: 'update',
            entityType: 'settings',
            entityId: ctx.userId,
            summary: reauthenticate
              ? 'Preferências alteradas (senha mestra confirmada)'
              : 'Preferências alteradas',
            snapshot: () => toJsonObject(written ?? current),
          },
          () => {
            applyPatch(ctx, current, input);
            written = readSettings(core.db, ctx.userId);
            return written;
          },
        );
      } finally {
        invalidateSettings(core, ctx.userId);
      }
    },
  };
}
