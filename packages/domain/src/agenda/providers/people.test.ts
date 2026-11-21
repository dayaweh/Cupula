import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newId, people, personDates, personNameKey, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { dayStartMs, zonedDateTimeToInstant } from '../../calendar-time.ts';
import { Core } from '../../core.ts';
import { silentLogger, userCtx } from '../../ctx.ts';
import type { Ctx } from '../../ctx.ts';
import { createRegistry } from '../../entities.ts';
import { createRecurrenceWork } from '../../recurrence.ts';
import { cleanup, openVault, rawHandle } from '../../test-helpers.ts';
import type { OpenVault } from '../../test-helpers.ts';
import type { AgendaBudget, AgendaRange } from '../registry.ts';
import { createPeopleProvider } from './people.ts';

const TZ = 'America/Sao_Paulo';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'arquivos-provedor-pessoas')),
    filesKey: Buffer.alloc(32, 13),
    dbKey: Buffer.alloc(32, 14),
    logger: silentLogger,
    now: env.clock.now,
  });
});

afterEach(() => {
  handle.close();
  cleanup();
});

function range(from: string, to: string): AgendaRange {
  return {
    from: zonedDateTimeToInstant(from, '00:00', TZ),
    to: zonedDateTimeToInstant(to, '00:00', TZ),
  };
}

function expand(who: Ctx = ctx, from = '2027-11-01', to = '2027-12-01', limit = 100) {
  const budget: AgendaBudget = { limit, remaining: limit, work: createRecurrenceWork(100) };
  return createPeopleProvider(core).expand(who, range(from, to), budget);
}

function addPerson(input: {
  readonly name: string;
  readonly birthMonth?: number;
  readonly birthDay?: number;
  readonly birthYear?: number;
  readonly userId?: string;
}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(people)
    .values({
      id,
      userId: input.userId ?? ctx.userId,
      createdAt: now,
      updatedAt: now,
      name: input.name,
      nameKey: personNameKey(input.name),
      birthMonth: input.birthMonth ?? null,
      birthDay: input.birthDay ?? null,
      birthYear: input.birthYear ?? null,
    })
    .run();
  return id;
}

function addDate(input: {
  readonly personId: string;
  readonly label: string;
  readonly month: number;
  readonly day: number;
  readonly year?: number | null;
  readonly yearly: boolean;
}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(personDates)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      personId: input.personId,
      label: input.label,
      month: input.month,
      day: input.day,
      year: input.year ?? null,
      yearly: input.yearly,
    })
    .run();
  return id;
}

describe('provedor "Pessoas" do feed (2.5 e I1)', () => {
  it('devolve o aniversário como marcador de dia inteiro, magenta e com a idade no título', () => {
    const helena = addPerson({
      name: 'Helena Prado',
      birthMonth: 11,
      birthDay: 12,
      birthYear: 1992,
    });

    expect(expand()).toEqual([
      {
        kind: 'person',
        id: helena,
        occurrenceAt: dayStartMs('2027-11-12', TZ),
        title: 'Helena Prado · 35 anos',
        start: dayStartMs('2027-11-12', TZ),
        end: dayStartMs('2027-11-13', TZ),
        allDay: true,
        timeZone: TZ,
        palette: 'magenta',
        icon: 'users-round',
        sourceId: null,
        navigable: true,
        meta: {
          personId: helena,
          personName: 'Helena Prado',
          personItem: 'birthday',
          age: 35,
        },
      },
    ]);
  });

  it('lembra 29/02 em 28/02 no ano não bissexto, em 29/02 no bissexto e omite a idade sem ano', () => {
    const bia = addPerson({ name: 'Bia Nunes', birthMonth: 2, birthDay: 29, birthYear: 1996 });
    const tomas = addPerson({ name: 'Tomás Reis', birthMonth: 2, birthDay: 29 });

    const nonLeap = expand(ctx, '2027-02-01', '2027-03-01');
    expect(nonLeap).toHaveLength(2);
    expect(nonLeap).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: bia,
          title: 'Bia Nunes · 31 anos',
          occurrenceAt: dayStartMs('2027-02-28', TZ),
          start: dayStartMs('2027-02-28', TZ),
          end: dayStartMs('2027-03-01', TZ),
          meta: { personId: bia, personName: 'Bia Nunes', personItem: 'birthday', age: 31 },
        }),
        expect.objectContaining({
          id: tomas,
          title: 'Tomás Reis',
          occurrenceAt: dayStartMs('2027-02-28', TZ),
          meta: { personId: tomas, personName: 'Tomás Reis', personItem: 'birthday' },
        }),
      ]),
    );

    const leap = expand(ctx, '2028-02-01', '2028-03-01');
    expect(leap).toHaveLength(2);
    expect(leap).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: bia,
          title: 'Bia Nunes · 32 anos',
          occurrenceAt: dayStartMs('2028-02-29', TZ),
          end: dayStartMs('2028-03-01', TZ),
        }),
        expect.objectContaining({
          id: tomas,
          title: 'Tomás Reis',
          occurrenceAt: dayStartMs('2028-02-29', TZ),
        }),
      ]),
    );
  });

  it('devolve a data anual e a única no dia dela, com o rótulo e a pessoa no título', () => {
    const helena = addPerson({ name: 'Helena Prado' });
    const casamento = addDate({
      personId: helena,
      label: 'Casamento',
      month: 5,
      day: 3,
      year: 2018,
      yearly: true,
    });
    const formatura = addDate({
      personId: helena,
      label: 'Formatura',
      month: 11,
      day: 20,
      year: 2027,
      yearly: false,
    });
    addDate({
      personId: helena,
      label: 'Viagem',
      month: 11,
      day: 20,
      year: 2026,
      yearly: false,
    });

    expect(expand(ctx, '2027-05-01', '2027-06-01')).toEqual([
      {
        kind: 'person',
        id: casamento,
        occurrenceAt: dayStartMs('2027-05-03', TZ),
        title: 'Helena Prado · Casamento',
        start: dayStartMs('2027-05-03', TZ),
        end: dayStartMs('2027-05-04', TZ),
        allDay: true,
        timeZone: TZ,
        palette: 'magenta',
        icon: 'users-round',
        sourceId: null,
        navigable: true,
        meta: {
          personId: helena,
          personName: 'Helena Prado',
          personItem: 'date',
          dateId: casamento,
          label: 'Casamento',
        },
      },
    ]);

    expect(expand(ctx, '2027-11-01', '2027-12-01').map((item) => item.meta)).toEqual([
      {
        personId: helena,
        personName: 'Helena Prado',
        personItem: 'date',
        dateId: formatura,
        label: 'Formatura',
      },
    ]);
  });

  it('respeita a janela, o orçamento da fonte e o dono da pessoa', () => {
    const helena = addPerson({
      name: 'Helena Prado',
      birthMonth: 11,
      birthDay: 12,
      birthYear: 1992,
    });
    const tomas = addPerson({ name: 'Tomás Reis', birthMonth: 11, birthDay: 20 });

    expect(expand(ctx, '2027-03-01', '2027-04-01')).toEqual([]);
    expect(expand(ctx, '2027-11-12', '2027-11-13').map((item) => item.id)).toEqual([helena]);
    expect(expand(ctx, '2027-11-01', '2027-12-01', 0)).toEqual([]);
    expect(expand(ctx, '2027-11-01', '2027-12-01', 1)).toHaveLength(2);

    const strangerId = newId();
    handle.db
      .insert(users)
      .values({ id: strangerId, displayName: 'Outra pessoa', createdAt: 1, updatedAt: 1 })
      .run();
    const strangerCtx = userCtx(strangerId, 'req-teste', env.clock.now);

    expect(expand(ctx).map((item) => item.id)).toEqual([helena, tomas]);
    expect(expand(strangerCtx)).toEqual([]);
  });
});
