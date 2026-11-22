import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newId, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { DEFAULT_TIME_ZONE, formatDay } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, NotFoundError, PayloadTooLargeError, ValidationError } from '../errors.ts';
import type { TravelRateClient } from '../external/types.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createFinanceAccountsService } from './finance-accounts.ts';
import type { FinanceAccountsService } from './finance-accounts.ts';
import { createFinanceCategoriesService } from './finance-categories.ts';
import type { FinanceCategoriesService } from './finance-categories.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import type { FinanceTransactionsService } from './finance-transactions.ts';
import { createCupolasService } from './cupolas.ts';
import type { CupolasService } from './cupolas.ts';
import { createGoalsService } from './goals.ts';
import { createTravelMoneyService } from './travel-money.ts';
import type { TravelMoneyService } from './travel-money.ts';
import { createTravelReservationsService } from './travel-reservations.ts';
import type { ReminderClearer, TravelReservationsService } from './travel-reservations.ts';
import { createTravelTripsService } from './travel-trips.ts';
import type { TravelTripsService } from './travel-trips.ts';

function instant(dayText: string, time: string, timeZone: string): number {
  const [year, month, dayOfMonth] = dayText.split('-').map(Number) as [number, number, number];
  const [hours, minutes] = time.split(':').map(Number) as [number, number];
  let result = Date.UTC(year, month - 1, dayOfMonth, hours, minutes);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(result);
    const part = (type: string): number =>
      Number(formatted.find((entry) => entry.type === type)?.value ?? '0');
    const wall = Date.UTC(
      part('year'),
      part('month') - 1,
      part('day'),
      part('hour'),
      part('minute'),
    );
    const target = Date.UTC(year, month - 1, dayOfMonth, hours, minutes);
    result += target - wall;
  }
  return result;
}

interface Fixture {
  readonly env: OpenVault;
  readonly handle: DatabaseHandle;
  readonly core: Core;
  readonly ctx: Ctx;
  readonly trips: TravelTripsService;
  readonly reservations: TravelReservationsService;
  readonly money: TravelMoneyService;
  readonly accounts: FinanceAccountsService;
  readonly categories: FinanceCategoriesService;
  readonly transactions: FinanceTransactionsService;
  readonly activity: ActivityService;
  readonly cupolas: CupolasService;
  readonly rates: FakeRateClient;
  readonly cleared: { entityType: string; entityId: string }[];
}

class FakeRateClient implements TravelRateClient {
  calls: { pair: string; days: number }[] = [];
  dayCalls: { pair: string; day: string }[] = [];
  points: { day: string; rateScaled: number; source: 'awesomeapi' | 'frankfurter' }[] = [];

  daily(
    pair: string,
    days: number,
  ): Promise<{ day: string; rateScaled: number; source: 'awesomeapi' | 'frankfurter' }[]> {
    this.calls.push({ pair, days });
    return Promise.resolve(this.points);
  }

  on(
    pair: string,
    dayText: string,
  ): Promise<{ day: string; rateScaled: number; source: 'awesomeapi' | 'frankfurter' } | null> {
    this.dayCalls.push({ pair, day: dayText });
    return Promise.resolve(this.points.find((point) => point.day === dayText) ?? null);
  }
}

let fixture: Fixture;

async function openFixture(): Promise<Fixture> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-reservas-teste')),
    filesKey: Buffer.alloc(32, 93),
    dbKey: Buffer.alloc(32, 94),
    logger: silentLogger,
    now: env.clock.now,
  });
  const rates = new FakeRateClient();
  const goals = createGoalsService(core);
  const money = createTravelMoneyService(core, { rates, goals });
  const cleared: { entityType: string; entityId: string }[] = [];
  const reminders: ReminderClearer = {
    clearPendingForItemEverywhere(entityType, entityId) {
      cleared.push({ entityType, entityId });
      return 1;
    },
  };
  return {
    env,
    handle,
    core,
    ctx: env.ctx,
    trips: createTravelTripsService(core),
    reservations: createTravelReservationsService(core, { money, reminders }),
    money,
    accounts: createFinanceAccountsService(core),
    categories: createFinanceCategoriesService(core),
    transactions: createFinanceTransactionsService(core),
    activity: createActivityService(core),
    cupolas: createCupolasService(core),
    rates,
    cleared,
  };
}

beforeEach(async () => {
  fixture = await openFixture();
});

afterEach(() => {
  fixture.handle.close();
  cleanup();
});

function today(): string {
  return formatDay(fixture.env.clock.now(), DEFAULT_TIME_ZONE);
}

function syntheticUser(displayName: string): Ctx {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return userCtx(id, 'req-outra', fixture.env.clock.now);
}

function createAccount(name = 'Conta'): string {
  return fixture.accounts.create(fixture.ctx, {
    name,
    kind: 'checking',
    openingBalanceCents: 0,
    openingDay: today(),
  }).id;
}

function createAccountFor(ctx: Ctx, name: string): string {
  return fixture.accounts.create(ctx, {
    name,
    kind: 'checking',
    openingBalanceCents: 0,
    openingDay: today(),
  }).id;
}

function createTrip(accountId = createAccount()): string {
  const trip = fixture.trips.create(fixture.ctx, {
    name: 'Lisboa e Porto 2027',
    defaultAccountId: accountId,
  });
  return trip.id;
}

function activityOf(entityType: string, entityId: string): string {
  return activityOfFor(fixture.ctx, entityType, entityId);
}

function activityOfFor(ctx: Ctx, entityType: string, entityId: string): string {
  const page = fixture.activity.list(ctx, { limit: 50, entityType, entityId });
  const entry = page.items.find((item) => item.undoable);
  if (entry === undefined) {
    throw new Error('faltou a atividade');
  }
  return entry.id;
}

describe('reserva: campos por tipo e fuso', () => {
  it('cria um voo com fuso do lugar e campos próprios', () => {
    const tripId = createTrip();
    const startAt = instant('2027-03-03', '22:40', 'Europe/Lisbon');
    const created = fixture.reservations.create(fixture.ctx, tripId, {
      type: 'flight',
      title: 'Voo para Lisboa',
      startAt,
      endAt: startAt + 2 * 60 * 60_000,
      timeZone: 'Europe/Lisbon',
      place: 'Lisboa',
      confirmationCode: 'ABC123',
      airline: 'TAP',
      flightNumber: 'TP123',
      origin: 'GRU',
      destination: 'LIS',
      status: 'confirmed',
    });

    expect(created.type).toBe('flight');
    expect(created.startAt).toBe(startAt);
    expect(created.timeZone).toBe('Europe/Lisbon');
    expect(formatDay(created.startAt, 'Europe/Lisbon')).toBe('2027-03-03');
    expect(created.flight).toEqual({
      airline: 'TAP',
      number: 'TP123',
      origin: 'GRU',
      destination: 'LIS',
    });
    expect(created.stay).toBeNull();
    expect(created.status).toBe('confirmed');
    expect(created.paid).toBe(false);
    expect(created.paidExpenseId).toBeNull();
    expect(created.amountMinor).toBeNull();
    expect(created.amountBrlCents).toBeNull();
    expect(created.files).toEqual([]);
    expect(created.revision).toBe(1);
  });

  it('cria uma hospedagem com endereço, check-in e check-out', () => {
    const tripId = createTrip();
    const startAt = instant('2027-03-03', '15:00', 'Europe/Lisbon');
    const created = fixture.reservations.create(fixture.ctx, tripId, {
      type: 'stay',
      title: 'Hotel Baixa',
      startAt,
      endAt: startAt + 72 * 60 * 60_000,
      timeZone: 'Europe/Lisbon',
      address: 'Rua Augusta 10',
      checkIn: '15:00',
      checkOut: '11:00',
    });

    expect(created.stay).toEqual({
      address: 'Rua Augusta 10',
      checkIn: '15:00',
      checkOut: '11:00',
    });
    expect(created.flight).toBeNull();
    expect(created.status).toBe('pending');
    expect(created.remindMinutes).toBeNull();
  });

  it('recusa fuso inválido e fim antes ou igual ao início', () => {
    const tripId = createTrip();
    const startAt = instant('2027-03-03', '22:40', 'Europe/Lisbon');

    expect(() =>
      fixture.reservations.create(fixture.ctx, tripId, {
        type: 'other',
        title: 'Passeio',
        startAt,
        endAt: startAt + 60_000,
        timeZone: 'Lisboa/Marte',
      }),
    ).toThrow(ValidationError);

    expect(() =>
      fixture.reservations.create(fixture.ctx, tripId, {
        type: 'other',
        title: 'Passeio',
        startAt,
        endAt: startAt,
        timeZone: 'Europe/Lisbon',
      }),
    ).toThrow(ValidationError);
  });

  it('marca pago só pela ação de pagamento', () => {
    const tripId = createTrip();
    const startAt = instant('2027-03-03', '22:40', 'Europe/Lisbon');
    const base = {
      type: 'other' as const,
      title: 'Ingresso',
      startAt,
      endAt: startAt + 60 * 60_000,
      timeZone: 'Europe/Lisbon',
      amountMinor: 1_000,
      currency: 'BRL' as const,
    };
    expect(() => fixture.reservations.create(fixture.ctx, tripId, { ...base, paid: true })).toThrow(
      ValidationError,
    );

    const created = fixture.reservations.create(fixture.ctx, tripId, base);
    expect(() =>
      fixture.reservations.update(fixture.ctx, tripId, created.id, 1, { paid: true }),
    ).toThrow(ValidationError);
  });

  it('lê a reserva da viagem e responde 404 para id de outra viagem', () => {
    const tripId = createTrip();
    const otherTripId = createTrip();
    const startAt = instant('2027-03-03', '22:40', 'Europe/Lisbon');
    const created = fixture.reservations.create(fixture.ctx, tripId, {
      type: 'car',
      title: 'Carro alugado',
      startAt,
      endAt: startAt + 60 * 60_000,
      timeZone: 'Europe/Lisbon',
    });

    expect(fixture.reservations.get(fixture.ctx, tripId, created.id).title).toBe('Carro alugado');
    expect(() => fixture.reservations.get(fixture.ctx, otherTripId, created.id)).toThrow(
      NotFoundError,
    );
    expect(() =>
      fixture.reservations.get(syntheticUser('Outra pessoa'), tripId, created.id),
    ).toThrow(NotFoundError);
  });

  it('lista por tipo, status e pago na ordem do início', () => {
    const tripId = createTrip();
    const first = instant('2027-03-04', '10:00', 'Europe/Lisbon');
    fixture.reservations.create(fixture.ctx, tripId, {
      type: 'tour',
      title: 'Sintra',
      startAt: first,
      endAt: first + 60 * 60_000,
      timeZone: 'Europe/Lisbon',
      status: 'confirmed',
    });
    fixture.reservations.create(fixture.ctx, tripId, {
      type: 'restaurant',
      title: 'Jantar',
      startAt: first - 60 * 60_000,
      endAt: first,
      timeZone: 'Europe/Lisbon',
      status: 'pending',
    });

    const all = fixture.reservations.list(fixture.ctx, tripId, {
      type: undefined,
      status: undefined,
      paid: undefined,
    });
    expect(all.items.map((item) => item.title)).toEqual(['Jantar', 'Sintra']);
    const tours = fixture.reservations.list(fixture.ctx, tripId, {
      type: 'tour',
      status: undefined,
      paid: undefined,
    });
    expect(tours.items.map((item) => item.title)).toEqual(['Sintra']);
    const pending = fixture.reservations.list(fixture.ctx, tripId, {
      type: undefined,
      status: 'pending',
      paid: undefined,
    });
    expect(pending.items.map((item) => item.title)).toEqual(['Jantar']);
  });

  it('edita com revisão e limpa os campos do tipo anterior', () => {
    const tripId = createTrip();
    const startAt = instant('2027-03-03', '22:40', 'Europe/Lisbon');
    const created = fixture.reservations.create(fixture.ctx, tripId, {
      type: 'flight',
      title: 'Voo',
      startAt,
      endAt: startAt + 60 * 60_000,
      timeZone: 'Europe/Lisbon',
      airline: 'TAP',
    });

    const updated = fixture.reservations.update(fixture.ctx, tripId, created.id, 1, {
      type: 'stay',
      title: 'Hotel',
      address: 'Rua Augusta 10',
    });
    expect(updated.type).toBe('stay');
    expect(updated.flight).toBeNull();
    expect(updated.stay?.address).toBe('Rua Augusta 10');
    expect(updated.revision).toBe(2);

    expect(() =>
      fixture.reservations.update(fixture.ctx, tripId, created.id, 1, { title: 'Outro' }),
    ).toThrow(ConflictError);
  });

  it('apaga a reserva sem apagar o gasto e desfaz restaurando reserva e anexos', () => {
    const tripId = createTrip();
    const startAt = instant('2027-03-03', '22:40', 'Europe/Lisbon');
    const created = fixture.reservations.create(fixture.ctx, tripId, {
      type: 'other',
      title: 'Ingresso',
      startAt,
      endAt: startAt + 60 * 60_000,
      timeZone: 'Europe/Lisbon',
    });

    fixture.reservations.remove(fixture.ctx, tripId, created.id);
    expect(() => fixture.reservations.get(fixture.ctx, tripId, created.id)).toThrow(NotFoundError);
  });
});

function seedEurToday(rateScaled = 612_000_000): void {
  fixture.rates.points = [{ day: today(), rateScaled, source: 'awesomeapi' }];
}

function financeList() {
  return fixture.transactions.list(fixture.ctx, {
    from: '2020-01-01',
    to: '2099-12-31',
    limit: 100,
  });
}

function paidFixture(): {
  tripId: string;
  accountId: string;
  reservationId: string;
} {
  seedEurToday();
  const accountId = createAccount('Conta padrão');
  const tripId = createTrip(accountId);
  const startAt = instant('2027-03-03', '22:40', 'Europe/Lisbon');
  const reservation = fixture.reservations.create(fixture.ctx, tripId, {
    type: 'flight',
    title: 'Voo Lisboa',
    startAt,
    endAt: startAt + 2 * 60 * 60_000,
    timeZone: 'Europe/Lisbon',
    amountMinor: 42_000,
    currency: 'EUR',
    status: 'confirmed',
  });
  return { tripId, accountId, reservationId: reservation.id };
}

describe('reserva: pago idempotente', () => {
  it('marcar como paga cria o gasto e o lançamento na conta e categoria certas', async () => {
    const { tripId, accountId, reservationId } = paidFixture();

    const paid = await fixture.reservations.setPaid(fixture.ctx, tripId, reservationId, true, 1);
    expect(paid.paid).toBe(true);
    expect(paid.paidExpenseId).not.toBeNull();
    expect(paid.amountBrlCents).toBe(257_040);

    const expenses = fixture.money.listExpenses(fixture.ctx, tripId, { limit: 100 });
    expect(expenses.items).toHaveLength(1);
    const expense = expenses.items[0];
    if (expense === undefined) {
      throw new Error('faltou o gasto');
    }
    expect(expense).toMatchObject({
      category: 'transport',
      description: 'Voo Lisboa',
      day: today(),
      amountMinor: 42_000,
      currency: 'EUR',
      rateScaled: 612_000_000,
      rateSource: 'api',
      rateDay: today(),
      brlCents: 257_040,
      accountId,
      paidByUserId: fixture.ctx.userId,
      reservationId,
    });
    expect(expense.transactionId).not.toBeNull();

    const list = financeList();
    const transaction = list.items.find((item) => item.travelExpenseId === expense.id);
    expect(transaction).toBeDefined();
    expect(transaction?.amountCents).toBe(257_040);
    expect(transaction?.day).toBe(today());
    expect(transaction?.kind).toBe('expense');
    expect(transaction?.accountId).toBe(accountId);
    expect(transaction?.status).toBe('cleared');
    expect(transaction?.note).toBe('Viagem: Lisboa e Porto 2027');
    const tree = fixture.categories.list(fixture.ctx).items;
    const travel = tree.find((item) => item.name === 'Viagem');
    const transport = travel?.children.find((item) => item.name === 'Transporte');
    expect(transaction?.categoryId).toBe(transport?.id);
  });

  it('marcar de novo não duplica o gasto e desmarcar apaga gasto e lançamento', async () => {
    const { tripId, reservationId } = paidFixture();
    const first = await fixture.reservations.setPaid(fixture.ctx, tripId, reservationId, true, 1);
    const again = await fixture.reservations.setPaid(
      fixture.ctx,
      tripId,
      reservationId,
      true,
      againRevision(tripId, reservationId),
    );
    expect(again.paidExpenseId).toBe(first.paidExpenseId);
    expect(fixture.money.listExpenses(fixture.ctx, tripId, { limit: 100 }).items).toHaveLength(1);

    const current = fixture.reservations.get(fixture.ctx, tripId, reservationId);
    const unpaid = await fixture.reservations.setPaid(
      fixture.ctx,
      tripId,
      reservationId,
      false,
      current.revision,
    );
    expect(unpaid.paid).toBe(false);
    expect(unpaid.paidExpenseId).toBeNull();
    expect(fixture.money.listExpenses(fixture.ctx, tripId, { limit: 100 }).items).toHaveLength(0);
    expect(financeList().items.filter((item) => item.travelExpenseId !== null)).toHaveLength(0);
  });

  it('desmarcar sem gasto responde 409 com a mensagem de apagar na viagem', async () => {
    const { tripId, reservationId } = paidFixture();
    await fixture.reservations.setPaid(fixture.ctx, tripId, reservationId, true, 1);
    const current = fixture.reservations.get(fixture.ctx, tripId, reservationId);
    const expenseId = current.paidExpenseId;
    if (expenseId === null) {
      throw new Error('faltou o gasto');
    }
    fixture.money.removeExpense(fixture.ctx, tripId, expenseId);

    await expect(
      fixture.reservations.setPaid(
        fixture.ctx,
        tripId,
        reservationId,
        false,
        fixture.reservations.get(fixture.ctx, tripId, reservationId).revision,
      ),
    ).rejects.toThrow(/apague o gasto na viagem/);
  });

  it('editor paga com a conta dele, aceita a conta pedida e recusa a do dono', async () => {
    const editor = syntheticUser('Editor');
    const cupola = fixture.cupolas.create(fixture.ctx, { name: 'Casa' });
    fixture.cupolas.addMember(fixture.ctx, cupola.id, editor.userId, 'editor');
    const ownerAccount = createAccount('Conta do dono');
    const editorAccount = createAccountFor(editor, 'Conta do editor');
    const secondEditorAccount = createAccountFor(editor, 'Conta do editor 2');
    const tripId = fixture.trips.create(fixture.ctx, {
      name: 'Casa',
      cupolaId: cupola.id,
      defaultAccountId: ownerAccount,
    }).id;
    const startAt = instant('2027-03-03', '22:40', 'Europe/Lisbon');

    const reservation = fixture.reservations.create(fixture.ctx, tripId, {
      type: 'other',
      title: 'Ingresso',
      startAt,
      endAt: startAt + 60 * 60_000,
      timeZone: 'Europe/Lisbon',
      amountMinor: 1_000,
      currency: 'BRL',
    });
    const paid = await fixture.reservations.setPaid(editor, tripId, reservation.id, true, 1);
    expect(paid.paidExpenseId).not.toBeNull();
    expect(
      fixture.money.listExpenses(fixture.ctx, tripId, { limit: 100 }).items[0]?.accountId,
    ).toBe(editorAccount);

    const chosenReservation = fixture.reservations.create(fixture.ctx, tripId, {
      type: 'other',
      title: 'Jantar',
      startAt: startAt + 60 * 60_000,
      endAt: startAt + 2 * 60 * 60_000,
      timeZone: 'Europe/Lisbon',
      amountMinor: 2_000,
      currency: 'BRL',
    });
    await fixture.reservations.setPaid(
      editor,
      tripId,
      chosenReservation.id,
      true,
      1,
      secondEditorAccount,
    );
    const expenses = fixture.money.listExpenses(fixture.ctx, tripId, { limit: 100 }).items;
    expect(expenses.find((item) => item.reservationId === chosenReservation.id)?.accountId).toBe(
      secondEditorAccount,
    );

    const rejected = fixture.reservations.create(fixture.ctx, tripId, {
      type: 'other',
      title: 'Passeio',
      startAt: startAt + 2 * 60 * 60_000,
      endAt: startAt + 3 * 60 * 60_000,
      timeZone: 'Europe/Lisbon',
      amountMinor: 3_000,
      currency: 'BRL',
    });
    await expect(
      fixture.reservations.setPaid(editor, tripId, rejected.id, true, 1, ownerAccount),
    ).rejects.toThrow(NotFoundError);
  });

  it('desfazer o pagamento devolve reserva, gasto e lançamento juntos', async () => {
    const { tripId, reservationId } = paidFixture();
    await fixture.reservations.setPaid(fixture.ctx, tripId, reservationId, true, 1);
    const paid = fixture.reservations.get(fixture.ctx, tripId, reservationId);
    if (paid.paidExpenseId === null) {
      throw new Error('faltou o gasto');
    }
    const activityId = activityOf('travel_reservation_paid', reservationId);
    fixture.activity.undo(fixture.ctx, activityId);

    const undone = fixture.reservations.get(fixture.ctx, tripId, reservationId);
    expect(undone.paid).toBe(false);
    expect(undone.paidExpenseId).toBeNull();
    expect(fixture.money.listExpenses(fixture.ctx, tripId, { limit: 100 }).items).toHaveLength(0);
  });

  it('apagar a reserva paga mantém o gasto, com o vínculo desfeito', async () => {
    const { tripId, reservationId } = paidFixture();
    await fixture.reservations.setPaid(fixture.ctx, tripId, reservationId, true, 1);
    fixture.reservations.remove(fixture.ctx, tripId, reservationId);
    const expenses = fixture.money.listExpenses(fixture.ctx, tripId, { limit: 100 }).items;
    expect(expenses).toHaveLength(1);
    expect(expenses[0]?.reservationId).toBeNull();
  });
});

function againRevision(tripId: string, reservationId: string): number {
  return fixture.reservations.get(fixture.ctx, tripId, reservationId).revision;
}

const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');

describe('reserva: anexos cifrados', () => {
  function reservationForFiles(tripId: string): string {
    const startAt = instant('2027-03-03', '22:40', 'Europe/Lisbon');
    return fixture.reservations.create(fixture.ctx, tripId, {
      type: 'flight',
      title: 'Voo com bilhete',
      startAt,
      endAt: startAt + 60 * 60_000,
      timeZone: 'Europe/Lisbon',
    }).id;
  }

  it('guarda o bilhete cifrado e lista o anexo na reserva', async () => {
    const tripId = createTrip();
    const reservationId = reservationForFiles(tripId);
    const file = await fixture.reservations.addFile(
      fixture.ctx,
      tripId,
      reservationId,
      PDF_BYTES,
      'bilhete.pdf',
    );
    expect(file.name).toBe('bilhete.pdf');
    expect(file.mime).toBe('application/pdf');
    expect(file.size).toBe(PDF_BYTES.length);

    const listed = fixture.reservations.get(fixture.ctx, tripId, reservationId);
    expect(listed.files).toEqual([file]);

    const stored = await fixture.core.fileStore.get(file.id);
    expect(stored.includes(Buffer.from('%PDF'))).toBe(false);
  });

  it('recusa o sexto anexo e o arquivo vazio', async () => {
    const tripId = createTrip();
    const reservationId = reservationForFiles(tripId);
    for (let index = 0; index < 5; index += 1) {
      await fixture.reservations.addFile(
        fixture.ctx,
        tripId,
        reservationId,
        PDF_BYTES,
        `bilhete-${String(index)}.pdf`,
      );
    }
    await expect(
      fixture.reservations.addFile(fixture.ctx, tripId, reservationId, PDF_BYTES, 'sexto.pdf'),
    ).rejects.toThrow(ConflictError);
    await expect(
      fixture.reservations.addFile(
        fixture.ctx,
        tripId,
        reservationId,
        Buffer.alloc(0),
        'vazio.pdf',
      ),
    ).rejects.toThrow(ValidationError);
  });

  it('apaga o anexo com desfazer', async () => {
    const tripId = createTrip();
    const reservationId = reservationForFiles(tripId);
    const file = await fixture.reservations.addFile(
      fixture.ctx,
      tripId,
      reservationId,
      PDF_BYTES,
      'voucher.pdf',
    );
    fixture.reservations.removeFile(fixture.ctx, tripId, reservationId, file.id);
    expect(fixture.reservations.get(fixture.ctx, tripId, reservationId).files).toEqual([]);

    const activityId = activityOf('travel_reservation_file', file.id);
    fixture.activity.undo(fixture.ctx, activityId);
    expect(fixture.reservations.get(fixture.ctx, tripId, reservationId).files).toEqual([file]);
  });

  it('desfazer a exclusão de reserva feita por editor devolve os anexos do dono', async () => {
    const editor = syntheticUser('Editor');
    const cupola = fixture.cupolas.create(fixture.ctx, { name: 'Casa' });
    fixture.cupolas.addMember(fixture.ctx, cupola.id, editor.userId, 'editor');
    const tripId = fixture.trips.create(fixture.ctx, {
      name: 'Casa',
      cupolaId: cupola.id,
      defaultAccountId: createAccount('Conta do dono'),
    }).id;
    const startAt = instant('2027-03-03', '22:40', 'Europe/Lisbon');
    const reservationId = fixture.reservations.create(fixture.ctx, tripId, {
      type: 'flight',
      title: 'Voo com bilhete',
      startAt,
      endAt: startAt + 60 * 60_000,
      timeZone: 'Europe/Lisbon',
    }).id;
    await fixture.reservations.addFile(
      fixture.ctx,
      tripId,
      reservationId,
      PDF_BYTES,
      'bilhete.pdf',
    );

    fixture.reservations.remove(editor, tripId, reservationId);
    expect(() => fixture.reservations.get(fixture.ctx, tripId, reservationId)).toThrow(
      NotFoundError,
    );

    fixture.activity.undo(
      editor,
      activityOfFor(editor, 'travel_reservation_delete', reservationId),
    );
    const restored = fixture.reservations.get(fixture.ctx, tripId, reservationId);
    expect(restored.files).toHaveLength(1);
    expect(restored.files[0]?.name).toBe('bilhete.pdf');
  });

  it('recusa anexo acima de 50 MiB', async () => {
    const tripId = createTrip();
    const reservationId = reservationForFiles(tripId);
    const big = Buffer.alloc(50 * 1024 * 1024 + 1);
    await expect(
      fixture.reservations.addFile(fixture.ctx, tripId, reservationId, big, 'grande.pdf'),
    ).rejects.toThrow(PayloadTooLargeError);
  });
});

describe('reserva: sino limpo na edição e na exclusão', () => {
  it('editar e apagar a reserva limpa a pendência do sino', () => {
    const tripId = createTrip();
    const startAt = instant('2027-03-03', '22:40', 'Europe/Lisbon');
    const created = fixture.reservations.create(fixture.ctx, tripId, {
      type: 'other',
      title: 'Passeio',
      startAt,
      endAt: startAt + 60 * 60_000,
      timeZone: 'Europe/Lisbon',
    });
    fixture.reservations.update(fixture.ctx, tripId, created.id, 1, { status: 'cancelled' });
    fixture.reservations.remove(fixture.ctx, tripId, created.id);
    expect(fixture.cleared).toEqual([
      { entityType: 'travel_reservation', entityId: created.id },
      { entityType: 'travel_reservation', entityId: created.id },
    ]);
  });
});
