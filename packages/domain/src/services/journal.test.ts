import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DiskFileStore } from '@cupula/storage';
import { newId, reminders as remindersTable, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { Core } from '../core.ts';
import { userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { silentLogger } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { builtinNoteTemplateDoc } from '../note-templates.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { ValidationError } from '../errors.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createAgendaService } from './agenda.ts';
import type { AgendaService } from './agenda.ts';
import { createCalendarsService } from './calendars.ts';
import type { CalendarsService } from './calendars.ts';
import { createDreamsService } from './dreams.ts';
import type { DreamsService } from './dreams.ts';
import { createEventsService } from './events.ts';
import type { EventsService } from './events.ts';
import { createFinanceAccountsService } from './finance-accounts.ts';
import type { FinanceAccountsService } from './finance-accounts.ts';
import { createFinanceCategoriesService } from './finance-categories.ts';
import type { FinanceCategoriesService } from './finance-categories.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import type { FinanceTransactionsService } from './finance-transactions.ts';
import { createHabitsService } from './habits.ts';
import type { HabitsService } from './habits.ts';
import { createJournalService, JournalFutureDayError } from './journal.ts';
import type { JournalService } from './journal.ts';
import { createPagesService, registerBuiltinNoteTemplates } from './pages.ts';
import type { PagesService } from './pages.ts';
import { refreshReminderHorizon } from './reminder-horizon.ts';
import { createRemindersService } from './reminders.ts';
import type { RemindersService } from './reminders.ts';
import { createSettingsService } from './settings.ts';
import type { SettingsService } from './settings.ts';
import { createTasksService } from './tasks.ts';
import type { TasksService } from './tasks.ts';
import { createTravelTripsService } from './travel-trips.ts';
import type { TravelTripsService } from './travel-trips.ts';
import { addDays, formatDay } from '../calendar-time.ts';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let pages: PagesService;
let agenda: AgendaService;
let journal: JournalService;
let activity: ActivityService;
let calendars: CalendarsService;
let events: EventsService;
let tasks: TasksService;
let habits: HabitsService;
let accounts: FinanceAccountsService;
let categories: FinanceCategoriesService;
let transactions: FinanceTransactionsService;
let trips: TravelTripsService;
let dreams: DreamsService;
let settings: SettingsService;
let reminders: RemindersService;

const TIME_ZONE = 'America/Sao_Paulo';

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-diario-teste')),
    filesKey: Buffer.alloc(32, 1),
    dbKey: Buffer.alloc(32, 2),
    logger: silentLogger,
    now: env.clock.now,
  });
  registerBuiltinNoteTemplates(builtinNoteTemplateDoc);
  pages = createPagesService(core);
  agenda = createAgendaService(core);
  journal = createJournalService(core, { pages, agenda });
  activity = createActivityService(core);
  calendars = createCalendarsService(core);
  events = createEventsService(core);
  tasks = createTasksService(core);
  habits = createHabitsService(core);
  accounts = createFinanceAccountsService(core);
  categories = createFinanceCategoriesService(core);
  transactions = createFinanceTransactionsService(core);
  trips = createTravelTripsService(core);
  dreams = createDreamsService(core);
  settings = createSettingsService(core);
  reminders = createRemindersService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

describe('humor e estrela (2.5)', () => {
  it('marcar humor grava a data sem criar nota', () => {
    const updated = journal.update(ctx, '2026-11-10', { mood: 4 });

    expect(updated).toMatchObject({ day: '2026-11-10', pageId: null, mood: 4 });
    expect(pages.list(ctx, { limit: 100 }).items).toEqual([]);
  });

  it('o humor pode ser trocado e limpo', () => {
    journal.update(ctx, '2026-11-10', { mood: 2 });
    expect(journal.update(ctx, '2026-11-10', { mood: 5 }).mood).toBe(5);
    expect(journal.update(ctx, '2026-11-10', { mood: null }).mood).toBeNull();
  });

  it('humor não entra na atividade', () => {
    journal.update(ctx, '2026-11-10', { mood: 3 });
    const entries = activity
      .list(ctx, { limit: 50 })
      .items.filter((item) => item.entityType.startsWith('journal'));
    expect(entries).toEqual([]);
  });

  it('estrela com destaque entra na atividade e desfaz junto', () => {
    const updated = journal.update(ctx, '2026-11-10', {
      starred: true,
      highlight: 'O dia rendeu.',
    });
    expect(updated).toMatchObject({ starred: true, highlight: 'O dia rendeu.' });

    const entry = activity
      .list(ctx, { limit: 50 })
      .items.find((item) => item.entityType === 'journal_star');
    expect(entry).toMatchObject({ entityId: '2026-11-10', undoable: true });
    activity.undo(ctx, entry?.id ?? '');
    expect(journal.get(ctx, '2026-11-10')).toMatchObject({ starred: false, highlight: null });
  });

  it('mudar só o destaque também é desfazível', () => {
    journal.update(ctx, '2026-11-10', { starred: true, highlight: 'Primeiro' });
    journal.update(ctx, '2026-11-10', { highlight: 'Segundo' });
    expect(journal.get(ctx, '2026-11-10').highlight).toBe('Segundo');

    const [entry] = activity
      .list(ctx, { limit: 50 })
      .items.filter((item) => item.entityType === 'journal_star');
    activity.undo(ctx, entry?.id ?? '');
    expect(journal.get(ctx, '2026-11-10').highlight).toBe('Primeiro');
  });

  it('recusa atualizar um dia futuro', () => {
    expect(() => journal.update(ctx, '2027-01-16', { mood: 1 })).toThrow(JournalFutureDayError);
  });
});

describe('calendário do mês (2.3, 5.1)', () => {
  it('devolve só os dias do mês, em ordem, com humor e estrela', () => {
    journal.update(ctx, '2026-11-20', { mood: 2, starred: true, highlight: 'Dia leve' });
    journal.update(ctx, '2026-11-03', { mood: 5 });
    journal.update(ctx, '2026-12-01', { mood: 1 });

    const { items } = journal.month(ctx, '2026-11');
    expect(items.map((item) => item.day)).toEqual(['2026-11-03', '2026-11-20']);
    expect(items[0]).toMatchObject({ mood: 5, starred: false, pageId: null });
    expect(items[1]).toMatchObject({ mood: 2, starred: true, highlight: 'Dia leve' });
  });

  it('o dia com nota devolve o pageId', () => {
    const opened = journal.open(ctx, '2026-11-10');
    expect(journal.month(ctx, '2026-11').items).toMatchObject([
      { day: '2026-11-10', pageId: opened.pageId },
    ]);
  });

  it('mês sem registros devolve a lista vazia', () => {
    expect(journal.month(ctx, '2026-11')).toEqual({ items: [] });
  });

  it('recusa um mês fora do formato', () => {
    expect(() => journal.month(ctx, '2026-13')).toThrow(ValidationError);
    expect(() => journal.month(ctx, 'novembro')).toThrow(ValidationError);
  });

  it('não vaza o diário de outro usuário', () => {
    const otherId = newId();
    const now = env.clock.now();
    handle.db
      .insert(users)
      .values({ id: otherId, displayName: 'Outra pessoa', createdAt: now, updatedAt: now })
      .run();
    const otherCtx = userCtx(otherId, 'req-outro-diario', env.clock.now);
    journal.update(otherCtx, '2026-11-10', { mood: 1 });

    expect(journal.month(ctx, '2026-11')).toEqual({ items: [] });
    expect(journal.get(ctx, '2026-11-10')).toMatchObject({ mood: null, starred: false });
  });
});

describe('abrir o dia (2.3)', () => {
  it('sem registro, o dia volta vazio', () => {
    expect(journal.get(ctx, '2026-11-10')).toEqual({
      day: '2026-11-10',
      pageId: null,
      mood: null,
      starred: false,
      highlight: null,
    });
  });

  it('renomear a nota é livre e não muda o dia', () => {
    const opened = journal.open(ctx, '2026-11-10');
    pages.update(ctx, opened.pageId, { title: 'Um dia para lembrar' });

    expect(pages.get(ctx, opened.pageId).title).toBe('Um dia para lembrar');
    expect(journal.open(ctx, '2026-11-10').pageId).toBe(opened.pageId);
  });

  it('o passado não tem limite', () => {
    expect(journal.open(ctx, '2001-01-02').day).toBe('2001-01-02');
  });

  it('cria a nota do dia sob a coleção "Diário", com o título e o modelo', () => {
    const opened = journal.open(ctx, '2026-11-10');

    expect(opened.day).toBe('2026-11-10');
    const page = pages.get(ctx, opened.pageId);
    expect(page.title).toBe('Diário: 10 de novembro de 2026');
    expect(page.cupolaId).toBeNull();
    expect(pages.get(ctx, page.parentId ?? '').title).toBe('Diário');
    expect(JSON.stringify(page.doc)).toContain('Como foi o dia?');
  });

  it('abrir de novo devolve a mesma nota, sem criar outra', () => {
    const first = journal.open(ctx, '2026-11-10');
    const second = journal.open(ctx, '2026-11-10');

    expect(second.pageId).toBe(first.pageId);
    const motherId = pages.get(ctx, first.pageId).parentId;
    expect(pages.list(ctx, { limit: 100, parentId: motherId ?? undefined }).items).toHaveLength(1);
  });

  it('dois open simultâneos do mesmo dia devolvem a mesma nota', async () => {
    const [first, second] = await Promise.all([
      Promise.resolve().then(() => journal.open(ctx, '2026-11-10')),
      Promise.resolve().then(() => journal.open(ctx, '2026-11-10')),
    ]);

    expect(second.pageId).toBe(first.pageId);
    expect(
      pages.list(ctx, { limit: 100, parentId: pages.get(ctx, first.pageId).parentId ?? undefined })
        .items,
    ).toHaveLength(1);
  });

  it('se outra abertura grava a nota no meio, a perdedora devolve a vencedora e não deixa nota viva', () => {
    let inner: { pageId: string; day: string } | undefined;
    let fired = false;
    const racyPages: PagesService = {
      ...pages,
      create: (who, input) => {
        if (!fired && input.templateRef === 'b.journal') {
          fired = true;
          inner = journal.open(who, '2026-11-10');
        }
        return pages.create(who, input);
      },
    };
    const racy = createJournalService(core, { pages: racyPages, agenda });

    const outer = racy.open(ctx, '2026-11-10');

    expect(fired).toBe(true);
    expect(inner).toBeDefined();
    expect(outer.pageId).toBe(inner?.pageId);
    const motherId = pages.get(ctx, outer.pageId).parentId ?? undefined;
    expect(pages.list(ctx, { limit: 100, parentId: motherId }).items).toHaveLength(1);
  });

  it('duas aberturas concorrentes criam uma única coleção "Diário"', () => {
    let fired = false;
    const racyPages: PagesService = {
      ...pages,
      create: (who, input) => {
        if (!fired && input.title === 'Diário' && input.parentId === undefined) {
          fired = true;
          journal.open(who, '2026-11-11');
        }
        return pages.create(who, input);
      },
    };
    const racy = createJournalService(core, { pages: racyPages, agenda });

    const ten = racy.open(ctx, '2026-11-10');
    const eleven = journal.open(ctx, '2026-11-11');

    expect(fired).toBe(true);
    expect(pages.get(ctx, ten.pageId).parentId).toBe(pages.get(ctx, eleven.pageId).parentId);
    expect(
      pages.list(ctx, { limit: 100 }).items.filter((item) => item.title === 'Diário'),
    ).toHaveLength(1);
  });

  it('cada dia tem a sua nota', () => {
    const ten = journal.open(ctx, '2026-11-10');
    const eleven = journal.open(ctx, '2026-11-11');
    expect(eleven.pageId).not.toBe(ten.pageId);
  });

  it('recusa o dia futuro no fuso do usuário, mesmo quando o UTC já virou', () => {
    const target = Date.UTC(2027, 0, 16, 2, 0, 0);
    env.clock.advance(target - env.clock.now());

    expect(() => journal.open(ctx, '2027-01-16')).toThrow(JournalFutureDayError);
    expect(() => journal.open(ctx, '2027-01-16')).toThrow('O diário do futuro ainda não existe.');
    expect(journal.open(ctx, '2027-01-15').day).toBe('2027-01-15');
  });

  it('registra a abertura só na primeira vez do dia, sem desfazer', () => {
    journal.open(ctx, '2026-11-10');
    journal.open(ctx, '2026-11-10');

    const entries = activity
      .list(ctx, { limit: 50 })
      .items.filter((entry) => entry.entityType === 'journal_open');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ undoable: false, summary: 'Diário aberto' });
    expect(() => activity.undo(ctx, entries[0]?.id ?? '')).toThrow(ValidationError);
  });

  it('se a nota ligada foi apagada, abre outra e religa', () => {
    const first = journal.open(ctx, '2026-11-10');
    pages.trash(ctx, first.pageId);

    const second = journal.open(ctx, '2026-11-10');
    expect(second.pageId).not.toBe(first.pageId);
    expect(pages.get(ctx, second.pageId).title).toBe('Diário: 10 de novembro de 2026');
  });

  it('restaurar a nota antiga da lixeira não troca a ligação', () => {
    const first = journal.open(ctx, '2026-11-10');
    pages.trash(ctx, first.pageId);
    const second = journal.open(ctx, '2026-11-10');
    pages.restore(ctx, first.pageId);

    expect(journal.open(ctx, '2026-11-10').pageId).toBe(second.pageId);
    expect(pages.get(ctx, first.pageId).title).toBe('Diário: 10 de novembro de 2026');
  });
});

describe('resumo do dia (2.4)', () => {
  function today(): string {
    return formatDay(env.clock.now(), TIME_ZONE);
  }

  it('sem nada no dia, devolve listas vazias e gasto zero', () => {
    expect(journal.summary(ctx, today())).toEqual({
      day: today(),
      events: [],
      tasksDone: [],
      habitsDone: [],
      finance: { totalCents: 0, topExpenses: [] },
      trips: [],
      dreams: [],
    });
  });

  it('traz as ocorrências da agenda do dia, só as visíveis', () => {
    const visible = calendars.ensureDefault(ctx);
    const hidden = calendars.create(ctx, { name: 'Escondido', palette: 'teal' });
    calendars.update(ctx, hidden.id, { isVisible: false });
    const day = today();
    events.create(ctx, {
      calendarId: visible.id,
      title: 'Dentista',
      allDay: true,
      startDate: day,
      endDate: day,
      timeZone: TIME_ZONE,
    });
    events.create(ctx, {
      calendarId: hidden.id,
      title: 'Segredo',
      allDay: true,
      startDate: day,
      endDate: day,
      timeZone: TIME_ZONE,
    });

    expect(journal.summary(ctx, day).events.map((item) => item.title)).toEqual(['Dentista']);
  });

  it('traz as tarefas concluídas no dia, sem as de outro dia', () => {
    const day = today();
    const task = tasks.create(ctx, { title: 'Enviar relatório' });
    tasks.complete(ctx, task.id, { baseRevision: task.revision });
    env.clock.advance(24 * 60 * 60_000);
    const other = tasks.create(ctx, { title: 'Tarefa de amanhã' });
    tasks.complete(ctx, other.id, { baseRevision: other.revision });

    expect(journal.summary(ctx, day).tasksDone).toEqual([
      { id: task.id, title: 'Enviar relatório' },
    ]);
  });

  it('traz os hábitos marcados no dia', () => {
    const day = today();
    const done = habits.create(ctx, {
      title: 'Ler 10 páginas',
      kind: 'check',
      frequency: 'daily',
      startDay: day,
    });
    const untouched = habits.create(ctx, {
      title: 'Correr',
      kind: 'check',
      frequency: 'daily',
      startDay: day,
    });
    habits.setLog(ctx, done.id, day, 1);

    expect(journal.summary(ctx, day).habitsDone).toEqual([
      { id: done.id, title: 'Ler 10 páginas' },
    ]);
    expect(journal.summary(ctx, day).habitsDone.map((item) => item.id)).not.toContain(untouched.id);
  });

  it('soma as despesas do dia e devolve as 5 maiores', () => {
    const day = today();
    const account = accounts.create(ctx, {
      name: 'Conta',
      kind: 'checking',
      openingBalanceCents: 0,
      openingDay: day,
    });
    const category = categories.create(ctx, { name: 'Casa', kind: 'expense' });
    const amounts = [1200, 5400, 300, 9000, 250, 4700];
    const created = amounts.map((amountCents, index) =>
      transactions.create(ctx, {
        kind: 'expense',
        day,
        amountCents,
        accountId: account.id,
        categoryId: category.id,
        description: `Despesa ${String(index)}`,
        status: 'cleared',
      }),
    );
    transactions.create(ctx, {
      kind: 'income',
      day,
      amountCents: 50_000,
      accountId: account.id,
      categoryId: categories.create(ctx, { name: 'Salário', kind: 'income' }).id,
      description: 'Salário',
      status: 'cleared',
    });

    const summary = journal.summary(ctx, day);
    expect(summary.finance.totalCents).toBe(20_850);
    expect(summary.finance.topExpenses.map((item) => item.amountCents)).toEqual([
      9000, 5400, 4700, 1200, 300,
    ]);
    expect(summary.finance.topExpenses[0]?.transactionId).toBe(created[3]?.id);
  });

  it('traz a viagem começando ou terminando no dia', () => {
    const day = today();
    const starting = trips.create(ctx, {
      name: 'Lisboa',
      startDay: day,
      endDay: addDays(day, 4),
    });
    const ending = trips.create(ctx, {
      name: 'Porto',
      startDay: addDays(day, -3),
      endDay: day,
    });

    expect(journal.summary(ctx, day).trips).toEqual([
      { id: starting.id, name: 'Lisboa', kind: 'start' },
      { id: ending.id, name: 'Porto', kind: 'end' },
    ]);
  });

  it('traz o sonho realizado no dia', () => {
    const day = today();
    const dream = dreams.create(ctx, { title: 'Casa de pedra' });
    dreams.realize(ctx, dream.id, { day });

    expect(journal.summary(ctx, day).dreams).toEqual([{ id: dream.id, title: 'Casa de pedra' }]);
  });
});

describe('o sino limpa a pendência do dia (2.12)', () => {
  const DAY = '2027-01-15';

  function pending(): string[] {
    return reminders
      .list(ctx, { limit: 100, status: 'pending' })
      .items.filter((item) => item.entityType === 'journal_daily')
      .flatMap((item) => (item.entityId === null ? [] : [item.entityId]));
  }

  function arm(): void {
    settings.patch(ctx, { journal: { reminder: { enabled: true, time: '21:00' } } });
    refreshReminderHorizon(core, ctx);
    expect(pending()).toContain(DAY);
  }

  it('abrir o diário limpa a pendência do dia', () => {
    arm();

    journal.open(ctx, DAY);

    expect(pending()).not.toContain(DAY);
    expect(pending().length).toBeGreaterThan(0);
  });

  it('marcar o humor limpa a pendência do dia', () => {
    arm();

    journal.update(ctx, DAY, { mood: 3 });

    expect(pending()).not.toContain(DAY);
  });

  it('abrir de novo o dia que já tem nota também limpa a pendência', () => {
    journal.open(ctx, DAY);
    const now = env.clock.now();
    handle.db
      .insert(remindersTable)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        title: 'Como foi o dia?',
        dueAt: now + 60_000,
        occurrenceAt: now + 60_000,
        entityType: 'journal_daily',
        entityId: DAY,
      })
      .run();
    expect(pending()).toContain(DAY);

    journal.open(ctx, DAY);

    expect(pending()).not.toContain(DAY);
  });

  it('estrela e destaque não limpam a pendência', () => {
    arm();

    journal.update(ctx, DAY, { starred: true, highlight: 'Um dia inteiro' });

    expect(pending()).toContain(DAY);
  });
});
