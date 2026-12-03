import { zonedParts } from '@cupula/i18n';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { seedDemo } from './seed.ts';

const CLOCK = Date.UTC(2026, 10, 13, 15, 0);
const DAY_MS = 86_400_000;

function seeded() {
  const api = new FakeApi();
  const result = seedDemo(api, () => CLOCK);
  return { api, result };
}

function snapshot(api: FakeApi) {
  return {
    pages: api.pages.map((page) => page.title),
    events: api.events.map((event) => [event.title, event.startAt]),
    finance: api.financeTransactions.map((item) => [item.description, item.day, item.amountCents]),
    trips: api.travelTrips.map((trip) => [trip.name, trip.startDay, trip.endDay]),
    people: api.people.map((person) => person.name),
  };
}

function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function shiftMonth(month: string, delta: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + delta;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}

function localDay(instant: number): string {
  const { year, month, day } = zonedParts(instant);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function hourIn(instant: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(instant));
}

describe('dados da demonstração', () => {
  it('semeia todas as áreas do menu com dados', () => {
    const { api } = seeded();

    expect(api.calendars.length).toBeGreaterThanOrEqual(3);
    expect(api.events.length).toBeGreaterThanOrEqual(4);
    expect(api.pages.length).toBeGreaterThanOrEqual(6);
    expect(api.journalDays.length).toBeGreaterThanOrEqual(3);
    expect(api.habits.length).toBeGreaterThanOrEqual(3);
    expect(api.goals.length).toBeGreaterThanOrEqual(3);
    expect(api.financeAccounts.length).toBeGreaterThanOrEqual(4);
    expect(api.financeTransactions.length).toBeGreaterThanOrEqual(8);
    expect(api.financeBudgets.length).toBeGreaterThanOrEqual(3);
    expect(api.projects.length).toBeGreaterThanOrEqual(4);
    expect(api.people.length).toBeGreaterThanOrEqual(5);
    expect(api.travelTrips.length).toBeGreaterThanOrEqual(1);
    expect(api.dreams.length).toBeGreaterThanOrEqual(3);
    expect(api.dreamBoards.length).toBeGreaterThanOrEqual(2);
    expect(api.taskFocus.length).toBeGreaterThanOrEqual(2);
    expect(api.reminders.length).toBeGreaterThanOrEqual(2);
  });

  it('mantém as datas futuras no futuro em relação ao relógio recebido', () => {
    const { api, result } = seeded();
    const today = result.today;

    expect(today).toBe('2026-11-13');
    expect(result.weekStart).toBe('2026-11-09');
    expect(result.tripStart > today).toBe(true);
    expect(result.dueBillDay > today).toBe(true);

    const trip = api.travelTrips[0];
    expect(trip?.startDay ?? '').toBe(result.tripStart);
    expect((trip?.endDay ?? '') > result.tripStart).toBe(true);

    const bill = api.financeTransactions.find((item) => item.description === 'Conta de luz');
    expect(bill?.day).toBe(result.dueBillDay);
    expect(bill?.status).toBe('planned');

    const reservation = api.travelReservations[0];
    expect(reservation?.startAt ?? 0).toBeGreaterThan(api.now);

    for (const goal of api.goals) {
      if (goal.dueDay !== null) expect(goal.dueDay > today).toBe(true);
    }
    for (const project of api.projects) {
      if (project.dueDay !== null) expect(project.dueDay > today).toBe(true);
    }
  });

  it.each(['2026-12-31', '2027-01-01', '2028-02-29', '2027-03-01', '2027-08-31'])(
    'mantém metas futuras e progresso em dias distintos em %s',
    (day) => {
      const api = new FakeApi();
      seedDemo(api, () => Date.parse(`${day}T15:00:00Z`));
      for (const goal of api.goals) {
        if (goal.dueDay !== null) expect(goal.dueDay > day).toBe(true);
      }
      const books = api.goals.find((goal) => goal.title.startsWith('Ler 24 livros'));
      const days = api.goalCheckins.filter((item) => item.goalId === books?.id);
      expect(new Set(days.map((item) => item.day)).size).toBe(3);
    },
  );

  it('não oferece conexão com o Google', () => {
    const { api } = seeded();
    expect(api.googleStatus().configured).toBe(false);
  });

  it('usa só contatos reservados para exemplo', () => {
    const { api } = seeded();
    expect(api.personEmails.length).toBeGreaterThan(0);
    expect(api.personPhones.length).toBeGreaterThan(0);
    for (const email of api.personEmails) expect(email.address).toMatch(/@example\.com$/);
    for (const phone of api.personPhones) expect(phone.number).toMatch(/^\(00\)/);
  });

  it('é determinístico com o mesmo relógio', () => {
    const first = seeded();
    const second = seeded();

    expect(snapshot(first.api)).toEqual(snapshot(second.api));
    expect(first.result).toEqual(second.result);
  });

  it('a viagem aparece na agenda e a conta a vencer aparece na Início', async () => {
    const { api, result } = seeded();
    api.install();
    const from = Date.UTC(2026, 10, 8);
    const to = Date.UTC(2026, 11, 28);

    const feed = (await (
      await fetch(`/api/v1/agenda/feed?from=${from}&to=${to}&sources=travel,finance&limit=100`)
    ).json()) as { items: { kind: string; title: string }[] };
    expect(
      feed.items.some((item) => item.kind === 'trip' && item.title === 'Lisboa e Sintra'),
    ).toBe(true);
    expect(feed.items.some((item) => item.kind === 'bill' && item.title === 'Conta de luz')).toBe(
      true,
    );

    const home = (await (await fetch('/api/v1/home/finance')).json()) as {
      month: string;
      upcoming: { description: string; day: string }[];
    };
    expect(home.month).toBe(result.today.slice(0, 7));
    expect(home.upcoming.map((item) => item.description)).toContain('Conta de luz');
  });

  it('usa emoji, não nome de ícone, nos campos de ícone do app', () => {
    const { api } = seeded();
    const values = [
      ...api.habits.map((item) => item.icon),
      ...api.projects.map((item) => item.icon),
      ...api.pages.map((item) => item.icon),
      ...api.routines.map((item) => item.icon),
      ...api.financeCategories.map((item) => item.icon),
    ].filter((item): item is string => item !== null);

    expect(values.length).toBeGreaterThan(10);
    for (const value of values) {
      expect(value).not.toMatch(/^[a-z][a-z-]*$/);
    }
  });

  it('mostra rotina, evento e lembrete no fuso de São Paulo', async () => {
    const { api } = seeded();
    api.install();
    const from = Date.parse('2026-11-12T00:00:00-03:00');
    const to = Date.parse('2026-11-16T00:00:00-03:00');
    const feed = (await (
      await fetch(
        `/api/v1/agenda/feed?from=${from}&to=${to}&sources=events,routines,reminders&limit=100`,
      )
    ).json()) as {
      items: { kind: string; title: string; start: number; timeZone: string }[];
    };

    const routine = feed.items.find(
      (item) => item.kind === 'routine' && item.title === 'Manhã tranquila',
    );
    expect(routine?.timeZone).toBe('America/Sao_Paulo');
    expect(routine === undefined ? '' : hourIn(routine.start, routine.timeZone)).toBe('07');

    const event = feed.items.find(
      (item) => item.kind === 'event' && item.title === 'Café com a Helena',
    );
    expect(event?.timeZone).toBe('America/Sao_Paulo');
    expect(event === undefined ? '' : hourIn(event.start, event.timeZone)).toBe('09');

    const reminder = feed.items.find((item) => item.title === 'Regar as plantas da varanda');
    expect(reminder?.timeZone).toBe('America/Sao_Paulo');
    expect(reminder === undefined ? '' : hourIn(reminder.start, reminder.timeZone)).toBe('18');
  });

  it.each([1, 15, 30])('finanças coerentes no dia %i', async (dayNumber) => {
    const clock = Date.UTC(2026, 10, dayNumber, 15);
    const api = new FakeApi();
    const result = seedDemo(api, () => clock);
    const today = result.today;
    const month = today.slice(0, 7);
    const cleared = api.financeTransactions.filter((item) => item.status === 'cleared');

    expect(cleared.every((item) => item.day <= today)).toBe(true);
    const currentCleared = cleared.filter((item) => item.day.startsWith(month));
    expect(currentCleared.some((item) => item.kind === 'income')).toBe(true);
    expect(currentCleared.some((item) => item.kind === 'expense')).toBe(true);
    expect(currentCleared.map((item) => item.description)).toContain('Salário');
    expect(currentCleared.map((item) => item.description)).toContain('Aluguel');
    expect(currentCleared.filter((item) => item.kind === 'expense').length).toBeGreaterThanOrEqual(
      3,
    );

    api.install();
    const home = (await (await fetch('/api/v1/home/finance')).json()) as {
      month: string;
      spentCents: number;
      budgetCents: number;
      categories: { categoryId: string; percent: number }[];
    };
    expect(home.month).toBe(month);
    expect(home.spentCents).toBeGreaterThan(0);
    expect(home.budgetCents).toBeGreaterThan(0);
    expect(home.categories.length).toBeGreaterThan(0);

    const accounts = (await (await fetch('/api/v1/finance/accounts')).json()) as {
      items: { kind: string; balanceCents: number }[];
    };
    for (const account of accounts.items.filter((item) => item.kind !== 'credit_card')) {
      expect(account.balanceCents).toBeGreaterThanOrEqual(0);
    }

    const report = (await (
      await fetch('/api/v1/finance/reports/income-expense?months=6')
    ).json()) as { items: { month: string; incomeCents: number; expenseCents: number }[] };
    expect(report.items).toHaveLength(6);
    for (let back = 5; back >= 0; back -= 1) {
      const item = report.items.find((entry) => entry.month === shiftMonth(month, -back));
      expect(item?.incomeCents ?? 0).toBeGreaterThan(0);
      expect(item?.expenseCents ?? 0).toBeGreaterThan(0);
    }

    const previousBudget = (await (
      await fetch(`/api/v1/finance/budgets/${shiftMonth(month, -1)}`)
    ).json()) as { totalSpentCents: number };
    expect(previousBudget.totalSpentCents).toBeGreaterThan(0);
  });

  it('mantém estado e progresso dos projetos coerentes', () => {
    const { api } = seeded();

    for (const project of api.projects) {
      const status = api.projectStatuses.find((item) => item.id === project.statusId);
      const tasks = api.tasks.filter(
        (item) => item.projectId === project.id && item.deletedAt === null,
      );
      const done = tasks.filter((item) => item.status === 'done').length;
      expect(status).toBeDefined();
      if (status?.kind === 'not_started') expect(done).toBe(0);
      if (status?.kind === 'done') expect(done).toBe(tasks.length);
    }

    const album = api.projects.find((item) => item.name === 'Álbum de Lisboa');
    const albumStatus = api.projectStatuses.find((item) => item.id === album?.statusId);
    expect(albumStatus?.kind).toBe('active');
  });

  it('mantém reservas no fuso da viagem e a revisão dentro da semana revisada', () => {
    const { api } = seeded();
    const trip = api.travelTrips[0];
    const reservations = api.travelReservations.filter((item) => item.tripId === trip?.id);

    expect(reservations.length).toBeGreaterThanOrEqual(2);
    for (const reservation of reservations) {
      expect(reservation.timeZone).toBe(trip?.timeZone);
    }
    const flight = reservations.find((item) => item.type === 'flight');
    expect(flight === undefined ? '' : hourIn(flight.startAt, 'Europe/Lisbon')).toBe('09');

    const review = api.weeklyReviews[0];
    expect(review).toBeDefined();
    const weekEnd = shiftDay(review?.weekStart ?? '', 6);
    const completedDay = localDay(review?.completedAt ?? 0);
    expect(completedDay >= (review?.weekStart ?? '')).toBe(true);
    expect(completedDay <= weekEnd).toBe(true);
  });
});
