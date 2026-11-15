import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { settings as settingsTable } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { NotFoundError, ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createCalendarsService } from './calendars.ts';
import { createSettingsService, userTimeZone } from './settings.ts';
import type { SettingsService } from './settings.ts';

/**
 * Preferências do calendário (contrato da fase 2, seção 3.6): bloco `calendar` persistido e
 * fuso gravado em `users.timezone`, que é a única verdade (fecha o QA-0-04).
 */

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let settings: SettingsService;
let calendarId: string;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-settings-teste')),
    filesKey: Buffer.alloc(32, 11),
    dbKey: Buffer.alloc(32, 12),
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    now: env.clock.now,
  });
  settings = createSettingsService(core);
  calendarId = createCalendarsService(core).ensureDefault(ctx).id;
});

afterEach(() => {
  handle.close();
  cleanup();
});

describe('preferências do calendário (3.6)', () => {
  it('persiste weekStartsOn, hiddenSources e defaultCalendarId', () => {
    const patched = settings.patch(ctx, {
      calendar: {
        weekStartsOn: 1,
        hiddenSources: ['tasks', 'routines'],
        defaultCalendarId: calendarId,
      },
    });
    expect(patched.calendar).toEqual({
      weekStartsOn: 1,
      hiddenSources: ['tasks', 'routines'],
      defaultCalendarId: calendarId,
      timeZone: null,
    });
    // Lido de novo do banco, não do cache da chamada.
    expect(settings.get(ctx).calendar).toEqual(patched.calendar);

    // Alteração parcial mantém o resto.
    expect(settings.patch(ctx, { calendar: { weekStartsOn: 0 } }).calendar).toMatchObject({
      weekStartsOn: 0,
      hiddenSources: ['tasks', 'routines'],
      defaultCalendarId: calendarId,
    });
  });

  it('grava o fuso em users.timezone e lê de lá, sem duplicar em value_json', () => {
    expect(settings.get(ctx).calendar.timeZone).toBeNull();
    expect(userTimeZone(core.db, ctx.userId)).toBe('America/Sao_Paulo');

    settings.patch(ctx, { calendar: { timeZone: 'Europe/Lisbon', weekStartsOn: 2 } });
    expect(settings.get(ctx).calendar.timeZone).toBe('Europe/Lisbon');
    expect(userTimeZone(core.db, ctx.userId)).toBe('Europe/Lisbon');

    // O bloco gravado não carrega uma segunda cópia do fuso (3.6).
    const stored = core.db
      .select()
      .from(settingsTable)
      .where(and(eq(settingsTable.userId, ctx.userId), eq(settingsTable.key, 'calendar')))
      .get();
    expect(stored?.valueJson).toMatchObject({ timeZone: null, weekStartsOn: 2 });

    settings.patch(ctx, { calendar: { timeZone: null } });
    expect(settings.get(ctx).calendar.timeZone).toBeNull();
    expect(userTimeZone(core.db, ctx.userId)).toBe('America/Sao_Paulo');
  });

  it('recusa calendário que não é do usuário e fuso fora da lista IANA', () => {
    expect(() =>
      settings.patch(ctx, {
        calendar: { defaultCalendarId: '0190a3b4-0000-7000-8000-000000000001' },
      }),
    ).toThrow(NotFoundError);
    for (const timeZone of ['../../etc/passwd', 'Foo/Bar', '+05:00']) {
      expect(() => settings.patch(ctx, { calendar: { timeZone } })).toThrow(ValidationError);
    }
    // Fuso recusado não muda a coluna.
    expect(userTimeZone(core.db, ctx.userId)).toBe('America/Sao_Paulo');
  });
});
