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
      habitsInGrid: false,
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

  /*
   * QA-5-06 e decisão 15: a fonte "Finanças" nasce **ligada** — `hiddenSources` vazio é o
   * padrão de cofre novo. Só "Hábitos" tem padrão próprio, fora da grade (`habitsInGrid`,
   * decisão 14). Quem desliga Finanças grava a escolha e continua desligado.
   */
  it('cofre novo começa com "Finanças" visível e preserva quem desligou (QA-5-06)', () => {
    const initial = settings.get(ctx).calendar;
    expect(initial.hiddenSources).toEqual([]);
    expect(initial.habitsInGrid).toBe(false);

    settings.patch(ctx, { calendar: { hiddenSources: ['finance'] } });
    expect(settings.get(ctx).calendar).toMatchObject({
      hiddenSources: ['finance'],
      habitsInGrid: false,
    });

    settings.patch(ctx, { calendar: { hiddenSources: [] } });
    expect(settings.get(ctx).calendar.hiddenSources).toEqual([]);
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

  it('PATCH com o fuso padrão e o GET seguinte concordam (nulo = padrão do produto)', () => {
    // Regra única da 3.6: o fuso igual ao padrão é relatado como nulo, tanto no PATCH
    // quanto no GET. Antes, o PATCH devolvia o texto e o GET devolvia nulo.
    const patched = settings.patch(ctx, { calendar: { timeZone: 'America/Sao_Paulo' } });
    expect(patched.calendar.timeZone).toBeNull();
    expect(settings.get(ctx).calendar).toEqual(patched.calendar);
    expect(userTimeZone(core.db, ctx.userId)).toBe('America/Sao_Paulo');

    // Fuso diferente continua indo e voltando por extenso.
    const lisbon = settings.patch(ctx, { calendar: { timeZone: 'Europe/Lisbon' } });
    expect(lisbon.calendar.timeZone).toBe('Europe/Lisbon');
    expect(settings.get(ctx).calendar).toEqual(lisbon.calendar);

    // E voltar ao padrão pelo nome devolve nulo de novo, sem deixar cópia em value_json.
    const back = settings.patch(ctx, {
      calendar: { timeZone: 'America/Sao_Paulo', weekStartsOn: 3 },
    });
    expect(back.calendar.timeZone).toBeNull();
    expect(settings.get(ctx).calendar).toEqual(back.calendar);
    const stored = core.db
      .select()
      .from(settingsTable)
      .where(and(eq(settingsTable.userId, ctx.userId), eq(settingsTable.key, 'calendar')))
      .get();
    expect(stored?.valueJson).toMatchObject({ timeZone: null });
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

  it('hábitos na grade: explícito, desligado por padrão, ligado persiste e desligar volta a false', () => {
    // Padrão da fase 4 (decisão 14, pergunta 1 e REV-4-12): hábito fora da grade e o campo
    // **sempre presente** na leitura, como o resto do bloco.
    expect(settings.get(ctx).calendar.habitsInGrid).toBe(false);
    expect(settings.get(ctx).calendar).toHaveProperty('habitsInGrid', false);

    const on = settings.patch(ctx, { calendar: { habitsInGrid: true } });
    expect(on.calendar.habitsInGrid).toBe(true);
    // Lido de novo do banco, não do cache da chamada.
    expect(settings.get(ctx).calendar.habitsInGrid).toBe(true);

    // Alterar outro campo do bloco não desliga a fonte.
    expect(settings.patch(ctx, { calendar: { weekStartsOn: 1 } }).calendar.habitsInGrid).toBe(true);

    // Desligar é explícito: o banco guarda `false` e a leitura devolve `false`.
    const off = settings.patch(ctx, { calendar: { habitsInGrid: false } });
    expect(off.calendar.habitsInGrid).toBe(false);
    expect(settings.get(ctx).calendar.habitsInGrid).toBe(false);
    const stored = core.db
      .select()
      .from(settingsTable)
      .where(and(eq(settingsTable.userId, ctx.userId), eq(settingsTable.key, 'calendar')))
      .get();
    expect(stored?.valueJson).toMatchObject({ habitsInGrid: false, weekStartsOn: 1 });
  });

  it('recusa "habits" em hiddenSources e limpa o bloco antigo que o tinha', () => {
    // REV-4-12: um controle só para a fonte de hábitos — `habitsInGrid`. A Agenda mostra
    // sempre, então `hiddenSources` não aceita a fonte.
    expect(() => settings.patch(ctx, { calendar: { hiddenSources: ['habits'] } })).toThrow(
      ValidationError,
    );
    expect(settings.get(ctx).calendar.hiddenSources).toEqual([]);

    // Bloco gravado por versão anterior com a fonte: a leitura ignora a entrada em vez de
    // descartar as demais preferências do calendário.
    settings.patch(ctx, { calendar: { weekStartsOn: 4 } });
    const now = env.clock.now();
    core.db
      .update(settingsTable)
      .set({
        valueJson: {
          weekStartsOn: 4,
          hiddenSources: ['tasks', 'habits'],
          defaultCalendarId: null,
          timeZone: null,
        },
        updatedAt: now,
      })
      .where(and(eq(settingsTable.userId, ctx.userId), eq(settingsTable.key, 'calendar')))
      .run();
    settings.patch(ctx, { theme: 'light' });
    expect(settings.get(ctx).calendar).toMatchObject({
      weekStartsOn: 4,
      hiddenSources: ['tasks'],
      habitsInGrid: false,
    });
  });

  it('bloco do calendário gravado antes da fase 4 continua legível', () => {
    // Forma antiga, sem `habitsInGrid`: a leitura completa com os padrões sem perder o resto.
    const now = env.clock.now();
    core.db
      .insert(settingsTable)
      .values({
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        key: 'calendar',
        valueJson: {
          weekStartsOn: 3,
          hiddenSources: ['routines'],
          defaultCalendarId: null,
          timeZone: null,
        },
      })
      .run();
    // O cache foi preenchido antes da escrita direta: força uma leitura nova pelo serviço.
    settings.patch(ctx, { theme: 'dark' });
    expect(settings.get(ctx).calendar).toMatchObject({
      weekStartsOn: 3,
      hiddenSources: ['routines'],
      defaultCalendarId: null,
      timeZone: null,
      habitsInGrid: false,
    });
  });
});
