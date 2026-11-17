import path from 'node:path';
import { and, eq, inArray } from 'drizzle-orm';
import { DEFAULT_SETTINGS, settingsSchema } from '@cupula/contracts';
import type { CalendarSettings, Settings, SettingsPatch } from '@cupula/contracts';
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

const KEYS = ['theme', 'density', 'locale', 'autoLockMinutes', 'backup', 'calendar'] as const;
type SettingKey = (typeof KEYS)[number];

/** Um bloco `calendar` gravado por versão anterior pode ter "habits" em `hiddenSources`. */
function sanitizeStoredCalendar(value: JsonValue): JsonValue {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
  const hidden = value['hiddenSources'];
  if (!Array.isArray(hidden) || !hidden.includes('habits')) return value;
  return {
    ...value,
    hiddenSources: hidden.filter((source) => source !== 'habits'),
  };
}

/** Lê as preferências gravadas e completa com os padrões. Valor gravado inválido é ignorado. */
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
  // O fuso do usuário é uma verdade só, em `users.timezone` (3.6): o bloco de settings
  // reflete a coluna e nunca guarda uma segunda cópia. `null` = padrão do produto.
  const zone = userTimeZone(db, userId);
  result.calendar = { ...result.calendar, timeZone: zone === DEFAULT_TIME_ZONE ? null : zone };
  // `habitsInGrid` é explícito na leitura (fase 4, decisão 14 e REV-4-12): `false` é o padrão
  // e o campo sempre aparece; o schema completa blocos gravados antes da fase 4.
  //
  // Pasta gravada que não passa na regra (banco antigo ou importação adulterada) volta à
  // padrão: o backup nunca sai para um destino que a tela recusaria.
  if (result.backup.dir !== null) {
    try {
      validateBackupDir(result.backup.dir);
    } catch {
      return { ...result, backup: { ...result.backup, dir: null } };
    }
  }
  return result;
}

// Preferências em memória por cofre aberto: a autenticação de cada requisição consulta o
// bloqueio automático e não precisa ir ao banco (REV-0-08). Só `settings.patch` grava
// preferências, e ele invalida a entrada ao terminar, com sucesso ou não.
const settingsCache = new WeakMap<Core, Map<string, Settings>>();

/** `readSettings` com cache por cofre aberto. O objeto devolvido não deve ser alterado. */
export function cachedSettings(core: Core, userId: string): Settings {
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

export const REAUTH_REQUIRED_MESSAGE = 'Confirme a senha mestra para trocar a pasta de backup.';

/**
 * Bloco `calendar` como vai para `settings.value_json` (3.6). O fuso **não** entra: a
 * verdade dele é `users.timezone`, e duplicar aqui recriaria o defeito que a fase 0 apontou.
 */
function storedCalendar(calendar: CalendarSettings): JsonObject {
  return {
    weekStartsOn: calendar.weekStartsOn,
    hiddenSources: [...calendar.hiddenSources],
    defaultCalendarId: calendar.defaultCalendarId,
    timeZone: null,
    // Booleano explícito, como o resto do bloco: a leitura devolve `false` por padrão.
    habitsInGrid: calendar.habitsInGrid,
  };
}

export interface SettingsPatchOptions {
  /**
   * A senha mestra foi conferida nesta mesma requisição (`Vault.updateSettings`). Sem isso,
   * trocar a pasta de backup é recusado.
   */
  readonly reauthenticated?: boolean;
}

export interface SettingsService {
  get(ctx: Ctx): Settings;
  /**
   * Valida a alteração sem gravar e diz se ela exige a senha mestra (troca da pasta de
   * backup). Devolve a alteração com a pasta normalizada.
   */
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

  function applyPatch(ctx: Ctx, current: Settings, input: SettingsPatch): Settings {
    const { backup: backupPatch, calendar: calendarPatch, ...simple } = input;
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
    if (calendarPatch !== undefined) {
      // Fase 4 (REV-4-12): a fonte de hábitos é controlada só por `habitsInGrid`; a visão
      // Agenda sempre a mostra. O contrato já recusa, e o serviço recusa de novo (defesa em
      // profundidade para chamadas diretas do domínio).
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
        // Hábitos na grade: ligado só quando pedido; desligar grava `false` explícito, que é
        // o valor padrão devolvido pela leitura (padrão da fase 4, decisão 14).
        habitsInGrid: calendarPatch.habitsInGrid ?? current.calendar.habitsInGrid,
      };
      if (calendar.defaultCalendarId !== null) {
        assertCalendar(ctx, calendar.defaultCalendarId);
      }
      if (calendar.timeZone !== null) {
        // Defesa em profundidade: o contrato valida a forma (S4); o domínio confere a lista
        // IANA do processo antes de gravar em `users.timezone` (6.2).
        assertSupportedTimeZone(calendar.timeZone);
      }
      // `timeZone` no bloco é **a** forma de editar `users.timezone` (3.6): grava na coluna,
      // e `readSettings` devolve o valor de lá.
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
  }

  function prepare(
    ctx: Ctx,
    input: SettingsPatch,
  ): { patch: SettingsPatch; reauthenticate: boolean } {
    const dir = input.backup?.dir;
    if (input.backup === undefined || dir === undefined) {
      return { patch: input, reauthenticate: false };
    }
    let normalized: string | null = null;
    if (dir !== null) {
      normalized = validateBackupDir(dir);
      // Backup dentro da pasta dos anexos se misturaria com eles e seria copiado para si mesmo.
      const files = path.join(core.dataDir, FILES_DIR);
      const relative = path.relative(files, normalized);
      if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) {
        throw new ValidationError('A pasta de backup não pode ficar dentro da pasta dos anexos.');
      }
    }
    const current = cachedSettings(core, ctx.userId).backup.dir;
    return {
      patch: { ...input, backup: { ...input.backup, dir: normalized } },
      reauthenticate: normalized !== current,
    };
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
      // Uma leitura só: o retrato de antes é o `current`; o de depois é o `next` gravado.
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
              ? 'Pasta de backup alterada (senha mestra confirmada)'
              : 'Preferências alteradas',
            snapshot: () => toJsonObject(written ?? current),
          },
          () => {
            applyPatch(ctx, current, input);
            // A resposta é **exatamente** o que o `GET` seguinte devolve: o fuso por extenso
            // igual ao padrão do produto volta nulo (3.6), não o texto que o cliente mandou.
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
