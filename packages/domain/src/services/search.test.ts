import { afterEach, describe, expect, it } from 'vitest';
import { zonedDateTimeToInstant, formatDay } from '../calendar-time.ts';
import type { Ctx } from '../ctx.ts';
import { cleanup, openVault, rawHandle, START } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';

const TZ = 'America/Sao_Paulo';
const TODAY = formatDay(START, TZ);

function at(day: string, time: string): number {
  return zonedDateTimeToInstant(day, time, TZ);
}

function dayOf(env: OpenVault, ctx: Ctx, term: string): string | null {
  const hit = env.vault.services.search.query(ctx, { q: term, limit: 10 }).items[0];
  if (hit === undefined) throw new Error(`Busca sem resultado para ${term}`);
  return hit.day;
}

let env: OpenVault | undefined;

afterEach(() => {
  cleanup();
  env = undefined;
});

describe('busca: próximo dia da ocorrência', () => {
  it('evento único mostra o dia do próprio evento', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const calendarId = env.vault.services.calendars.ensureDefault(ctx).id;
    env.vault.services.events.create(ctx, {
      calendarId,
      title: 'Consulta com dentista',
      allDay: false,
      startAt: at('2027-01-20', '09:00'),
      endAt: at('2027-01-20', '10:00'),
      timeZone: TZ,
    });

    expect(dayOf(env, ctx, 'dentista')).toBe('2027-01-20');
  });

  it('evento que já passou e não repete não inventa dia', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const calendarId = env.vault.services.calendars.ensureDefault(ctx).id;
    env.vault.services.events.create(ctx, {
      calendarId,
      title: 'Reunião encerrada',
      allDay: false,
      startAt: at('2027-01-10', '09:00'),
      endAt: at('2027-01-10', '10:00'),
      timeZone: TZ,
    });

    expect(dayOf(env, ctx, 'encerrada')).toBeNull();
  });

  it('série semanal mostra a próxima ocorrência, não o início da série', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const calendarId = env.vault.services.calendars.ensureDefault(ctx).id;
    env.vault.services.events.create(ctx, {
      calendarId,
      title: 'Aula de violão',
      allDay: false,
      startAt: at('2026-12-07', '19:00'),
      endAt: at('2026-12-07', '20:00'),
      timeZone: TZ,
      rrule: 'FREQ=WEEKLY;BYDAY=MO',
    });

    expect(TODAY).toBe('2027-01-15');
    expect(dayOf(env, ctx, 'violão')).toBe('2027-01-18');
  });

  it('ocorrência movida pela exceção leva o dia novo', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const calendarId = env.vault.services.calendars.ensureDefault(ctx).id;
    const event = env.vault.services.events.create(ctx, {
      calendarId,
      title: 'Reunião de planejamento',
      allDay: false,
      startAt: at('2027-01-18', '09:00'),
      endAt: at('2027-01-18', '10:00'),
      timeZone: TZ,
      rrule: 'FREQ=WEEKLY;BYDAY=MO',
    });
    env.vault.services.events.move(ctx, event.id, {
      baseRevision: 1,
      scope: 'this',
      occurrence: at('2027-01-18', '09:00'),
      start: at('2027-01-19', '11:00'),
      end: at('2027-01-19', '12:00'),
    });

    expect(dayOf(env, ctx, 'planejamento')).toBe('2027-01-19');
  });

  it('rotina mostra o próximo dia em que ela acontece, e some quando inativa', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const routine = env.vault.services.routines.create(ctx, {
      title: 'Rotina da manhã',
      startTime: '07:00',
      daysOfWeek: [1],
    });

    expect(dayOf(env, ctx, 'manhã')).toBe('2027-01-18');

    env.vault.services.routines.update(ctx, routine.id, {
      baseRevision: routine.revision,
      isActive: false,
    });
    expect(dayOf(env, ctx, 'manhã')).toBeNull();
  });

  it('tarefa não tem dia de ocorrência e não ganha data inventada', async () => {
    env = await openVault();
    const ctx = env.ctx;
    env.vault.services.tasks.create(ctx, {
      title: 'Pagar a conta de luz',
      dueDate: '2027-01-20',
    });

    expect(dayOf(env, ctx, 'luz')).toBeNull();
  });
});

describe('busca: hábito e meta (I6)', () => {
  function hits(term: string) {
    if (env === undefined) throw new Error('cofre ausente');
    return env.vault.services.search.query(env.ctx, { q: term, limit: 10 }).items;
  }

  it('acha hábito pelo título e meta pelo título e pela descrição', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const habit = env.vault.services.habits.create(ctx, {
      title: 'Beber água',
      kind: 'quantity',
      target: 3,
      unit: 'L',
      frequency: 'daily',
    });
    const goal = env.vault.services.goals.create(ctx, {
      title: 'Ler mais',
      description: '600 páginas até março',
      kind: 'boolean',
    });

    expect(hits('agua')).toEqual([
      expect.objectContaining({
        entityType: 'habit',
        entityId: habit.id,
        title: 'Beber água',
        day: null,
      }),
    ]);
    expect(hits('ler')).toEqual([
      expect.objectContaining({ entityType: 'goal', entityId: goal.id, title: 'Ler mais' }),
    ]);
    expect(hits('paginas')).toEqual([
      expect.objectContaining({ entityType: 'goal', entityId: goal.id, title: 'Ler mais' }),
    ]);
    expect(hits('marco')[0]).toMatchObject({ entityType: 'goal', entityId: goal.id, day: null });
  });

  it('editar o título troca o documento, e apagar e desfazer acompanham', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const { activity, habits } = env.vault.services;
    const habit = habits.create(ctx, {
      title: 'Beber água',
      kind: 'check',
      frequency: 'daily',
    });

    habits.update(ctx, habit.id, { baseRevision: habit.revision, title: 'Hidratar' });
    expect(hits('agua')).toEqual([]);
    expect(hits('hidratar')[0]).toMatchObject({ entityType: 'habit', entityId: habit.id });

    habits.remove(ctx, habit.id);
    expect(hits('hidratar')).toEqual([]);

    const removal = activity
      .list(ctx, { limit: 20, entityType: 'habit', entityId: habit.id })
      .items.find((entry) => entry.action === 'delete');
    activity.undo(ctx, removal?.id ?? '');
    expect(hits('hidratar')[0]).toMatchObject({ entityType: 'habit', entityId: habit.id });
  });

  it('meta removida sai do índice e volta com o desfazer', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const { activity, goals } = env.vault.services;
    const goal = goals.create(ctx, {
      title: 'Juntar para a viagem',
      description: 'passagens e hospedagem',
      kind: 'boolean',
    });

    expect(hits('viagem')[0]).toMatchObject({ entityType: 'goal', entityId: goal.id });
    goals.remove(ctx, goal.id);
    expect(hits('viagem')).toEqual([]);

    const removal = activity
      .list(ctx, { limit: 20, entityType: 'goal_delete', entityId: goal.id })
      .items.find((entry) => entry.action === 'delete');
    activity.undo(ctx, removal?.id ?? '');
    expect(hits('viagem')[0]).toMatchObject({ entityType: 'goal', entityId: goal.id });
  });
});

describe('busca: finanças (I5)', () => {
  function hits(term: string) {
    if (env === undefined) throw new Error('cofre ausente');
    return env.vault.services.search.query(env.ctx, { q: term, limit: 10 }).items;
  }

  it('acha conta, lançamento (descrição e nota) e recorrência', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const { financeAccounts, financeCategories, financeTransactions, financeRecurrences } =
      env.vault.services;
    const account = financeAccounts.create(ctx, {
      name: 'Cofre Azul',
      kind: 'checking',
      openingBalanceCents: 0,
      openingDay: '2026-01-01',
    });
    const category = financeCategories.create(ctx, { name: 'Padaria', kind: 'expense' });
    const transaction = financeTransactions.create(ctx, {
      kind: 'expense',
      day: TODAY,
      amountCents: 1_250,
      accountId: account.id,
      categoryId: category.id,
      description: 'Pão de queijo',
      note: 'Café da manhã na esquina',
    });
    const recurrence = financeRecurrences.create(ctx, {
      kind: 'expense',
      amountCents: 150_000,
      accountId: account.id,
      categoryId: category.id,
      description: 'Aluguel do apê',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
      startDay: TODAY,
    });

    expect(hits('cofre')).toEqual([
      expect.objectContaining({
        entityType: 'finance_account',
        entityId: account.id,
        title: 'Cofre Azul',
        day: null,
      }),
    ]);
    expect(hits('queijo')).toEqual([
      expect.objectContaining({
        entityType: 'finance_transaction',
        entityId: transaction.id,
        title: 'Pão de queijo',
      }),
    ]);
    expect(hits('esquina')[0]).toMatchObject({
      entityType: 'finance_transaction',
      entityId: transaction.id,
    });
    expect(hits('aluguel')[0]).toMatchObject({
      entityType: 'finance_recurrence',
      entityId: recurrence.id,
      title: 'Aluguel do apê',
    });
  });

  it('não acha o item de outro usuário', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const handle = await rawHandle(env.dataDir);
    const otherId = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e6a';
    try {
      handle.sqlite
        .prepare(
          `insert into users (id, created_at, updated_at, deleted_at, display_name, locale, timezone)
           values (?, 1, 1, null, 'Outra pessoa', 'pt-BR', 'UTC')`,
        )
        .run(otherId);
    } finally {
      handle.close();
    }
    const otherCtx = { ...ctx, userId: otherId, actor: { type: 'user' as const, id: otherId } };
    env.vault.services.financeAccounts.create(otherCtx, {
      name: 'Conta alheia',
      kind: 'checking',
      openingBalanceCents: 0,
      openingDay: '2026-01-01',
    });

    expect(hits('alheia')).toEqual([]);
    expect(
      env.vault.services.search.query(otherCtx, { q: 'alheia', limit: 10 }).items,
    ).toHaveLength(1);
  });
});

describe('busca: projetos (fase 6, 2.9 e I8)', () => {
  function hits(term: string) {
    if (env === undefined) throw new Error('cofre ausente');
    return env.vault.services.search.query(env.ctx, { q: term, limit: 10 }).items;
  }

  it('acha projeto por nome e por descrição e abre o detalhe', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const { cupolas, projects } = env.vault.services;
    const cupola = cupolas.create(ctx, { name: 'Casa' });
    const project = projects.create(ctx, {
      cupolaId: cupola.id,
      name: 'Reforma da cozinha',
      description: 'Trocar o piso e a bancada',
      palette: 'amber',
    });

    expect(hits('reforma')).toEqual([
      expect.objectContaining({
        entityType: 'project',
        entityId: project.id,
        title: 'Reforma da cozinha',
        day: null,
      }),
    ]);
    expect(hits('bancada')[0]).toMatchObject({
      entityType: 'project',
      entityId: project.id,
    });
  });

  it('não acha o projeto de cúpula de outra pessoa', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const { cupolas, projects } = env.vault.services;
    const handle = await rawHandle(env.dataDir);
    const otherId = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e6b';
    try {
      handle.sqlite
        .prepare(
          `insert into users (id, created_at, updated_at, deleted_at, display_name, locale, timezone)
           values (?, 1, 1, null, 'Outra pessoa', 'pt-BR', 'UTC')`,
        )
        .run(otherId);
    } finally {
      handle.close();
    }
    const otherCtx = { ...ctx, userId: otherId, actor: { type: 'user' as const, id: otherId } };
    const otherCupola = cupolas.create(otherCtx, { name: 'Casa da outra pessoa' });
    projects.create(otherCtx, {
      cupolaId: otherCupola.id,
      name: 'Viagem dos sonhos',
      palette: 'violet',
    });

    expect(hits('sonhos')).toEqual([]);
    expect(
      env.vault.services.search.query(otherCtx, { q: 'sonhos', limit: 10 }).items,
    ).toHaveLength(1);
  });
});

describe('busca: viagens (fase 8, 3.4 e I10)', () => {
  it('o hit da reserva traz a viagem para a paleta abrir o destino certo', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const { travelTrips, travelReservations, search } = env.vault.services;
    const trip = travelTrips.create(ctx, {
      name: 'Lisboa 2027',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    const startAt = zonedDateTimeToInstant('2027-03-03', '22:40', 'Europe/Lisbon');
    travelReservations.create(ctx, trip.id, {
      type: 'flight',
      title: 'Voo TP123 · Lisboa',
      startAt,
      endAt: startAt + 90 * 60_000,
      timeZone: 'Europe/Lisbon',
      place: 'Aeroporto de Lisboa',
      confirmationCode: 'ABC123',
      airline: 'TAP',
      flightNumber: 'TP123',
      origin: 'GRU',
      destination: 'LIS',
      status: 'confirmed',
    });

    const items = search.query(ctx, { q: 'ABC123', limit: 10 }).items;
    expect(items).toEqual([
      expect.objectContaining({
        entityType: 'travel_reservation',
        tripId: trip.id,
      }),
    ]);
    expect(search.query(ctx, { q: 'Lisboa', limit: 10 }).items).toContainEqual(
      expect.objectContaining({ entityType: 'travel_trip', entityId: trip.id }),
    );
    expect(search.query(ctx, { q: 'Lisboa', limit: 10 }).items[0]?.tripId).toBeNull();
  });
});
