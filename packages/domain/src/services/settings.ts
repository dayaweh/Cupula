import path from 'node:path';
import { and, eq, inArray } from 'drizzle-orm';
import { DEFAULT_SETTINGS, settingsSchema } from '@cupula/contracts';
import type { Settings, SettingsPatch } from '@cupula/contracts';
import { jobs, notDeleted, scoped, settings, touch, users } from '@cupula/db';
import type { CupulaDatabase, JsonValue } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ValidationError } from '../errors.ts';
import { toJsonObject } from '../registry.ts';
import { nextTimeOfDay } from '../time.ts';

export const BACKUP_JOB_KIND = 'backup.daily';

const KEYS = ['theme', 'density', 'locale', 'autoLockMinutes', 'backup'] as const;
type SettingKey = (typeof KEYS)[number];

/** Lê as preferências gravadas e completa com os padrões. Valor gravado inválido é ignorado. */
export function readSettings(db: CupulaDatabase, userId: string): Settings {
  const rows = db
    .select({ key: settings.key, value: settings.valueJson })
    .from(settings)
    .where(scoped(settings, userId))
    .all();
  const stored: Record<string, JsonValue> = {};
  for (const row of rows) {
    stored[row.key] = row.value;
  }
  const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const key of KEYS) {
    const candidate = { ...merged, [key]: stored[key] };
    if (Object.hasOwn(stored, key) && settingsSchema.safeParse(candidate).success) {
      merged[key] = stored[key];
    }
  }
  return settingsSchema.parse(merged);
}

export function userTimeZone(db: CupulaDatabase, userId: string): string {
  const row = db
    .select({ timezone: users.timezone })
    .from(users)
    .where(and(eq(users.id, userId), notDeleted(users)))
    .get();
  return row?.timezone ?? 'UTC';
}

export interface SettingsService {
  get(ctx: Ctx): Settings;
  patch(ctx: Ctx, input: SettingsPatch): Settings;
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

  return {
    get(ctx) {
      return readSettings(core.db, ctx.userId);
    },

    patch(ctx, input) {
      if (typeof input.backup?.dir === 'string' && !path.isAbsolute(input.backup.dir)) {
        throw new ValidationError('A pasta de backup precisa ser um caminho absoluto.');
      }
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'settings',
          entityId: ctx.userId,
          summary: 'Preferências alteradas',
          snapshot: () => toJsonObject(readSettings(core.db, ctx.userId)),
        },
        () => {
          const current = readSettings(core.db, ctx.userId);
          const { backup: backupPatch, ...simple } = input;
          const next: Settings = { ...current };
          if (simple.theme !== undefined) next.theme = simple.theme;
          if (simple.density !== undefined) next.density = simple.density;
          if (simple.locale !== undefined) next.locale = simple.locale;
          if (simple.autoLockMinutes !== undefined) next.autoLockMinutes = simple.autoLockMinutes;
          if (backupPatch !== undefined) {
            next.backup = {
              enabled: backupPatch.enabled ?? current.backup.enabled,
              time: backupPatch.time ?? current.backup.time,
              keep: backupPatch.keep ?? current.backup.keep,
              dir: backupPatch.dir === undefined ? current.backup.dir : backupPatch.dir,
            };
          }
          for (const key of KEYS) {
            if (JSON.stringify(next[key]) !== JSON.stringify(current[key])) {
              writeKey(ctx, key, next[key]);
            }
          }
          if (next.backup.time !== current.backup.time) {
            // A tarefa já agendada guardou a hora antiga; sem isto a mudança só valeria
            // depois do próximo backup.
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
        },
      );
    },
  };
}
