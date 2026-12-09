import {
  financeAccountListSchema,
  financeAccountSchema,
  financeBudgetMonthSchema,
  financeCardStatementsSchema,
  financeCashFlowReportSchema,
  financeCategoriesReportSchema,
  financeCategoryListSchema,
  financeCategorySchema,
  financeDeleteResultSchema,
  financeImportBatchSchema,
  financeImportPreviewSchema,
  financeIncomeExpenseReportSchema,
  financeMonthProjectionSchema,
  financeNetWorthReportSchema,
  financeOverviewSchema,
  financeRecurrenceListSchema,
  financeRecurrenceSchema,
  financeStatementPaymentResultSchema,
  financeStatementSchema,
  financeSubscriptionsSchema,
  financeTopExpensesReportSchema,
  financeTransactionListSchema,
  financeTransactionSchema,
} from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import { FakeApi } from './fake-api.ts';

const HOUR = 3_600_000;

interface ActivityItem {
  readonly id: string;
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string;
}

function request(method: string, path: string, body?: unknown): Promise<Response> {
  return fetch(`/api/v1${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Cupula-Request': '1' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function series(api: FakeApi) {
  const calendar = api.addCalendar('Pessoal');
  const start = Date.UTC(2026, 10, 20, 12);
  const event = api.addEvent({
    calendarId: calendar.id,
    title: 'Semanal',
    startAt: start,
    endAt: start + HOUR,
    rrule: 'FREQ=WEEKLY',
  });
  return { calendar, start, event };
}

describe('fake-api: escopo "só este" como o servidor (REV-2-06)', () => {
  it.each([
    ['pageId', { pageId: null }],
    ['reminderMinutes', { reminderMinutes: [10] }],
    ['calendarId', { calendarId: '0199c0de-0000-7000-8000-0000000000ff' }],
    ['rrule', { rrule: 'FREQ=DAILY' }],
  ])('recusa %s no PATCH com scope=this e não grava a exceção', async (_field, extra) => {
    const api = new FakeApi().install();
    const { start, event } = series(api);

    const response = await request('PATCH', `/events/${event.id}`, {
      baseRevision: 1,
      scope: 'this',
      occurrence: start,
      title: 'Só esta',
      ...extra,
    });

    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { message: string } };
    expect(body.error.message).toBe('Este campo é da série; altere com o escopo "todos".');
    expect(api.eventExceptions).toEqual([]);
    expect(api.events[0]?.revision).toBe(1);
  });

  it('grava a exceção com os campos que ela aceita e sobe a revisão da série', async () => {
    const api = new FakeApi().install();
    const { start, event } = series(api);

    const response = await request('PATCH', `/events/${event.id}`, {
      baseRevision: 1,
      scope: 'this',
      occurrence: start,
      title: 'Só esta',
      location: 'Sala 2',
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ eventId: event.id, revision: 2, split: null });
    expect(api.eventExceptions[0]).toMatchObject({ recurrenceAt: start, title: 'Só esta' });
    expect(api.events[0]?.revision).toBe(2);
  });

  it('recusa revisão errada com 409 e não sobrescreve nada', async () => {
    const api = new FakeApi().install();
    const { start, event } = series(api);

    await request('PATCH', `/events/${event.id}`, {
      baseRevision: 1,
      scope: 'this',
      occurrence: start,
      title: 'Primeira',
    });

    const stale = await request('PATCH', `/events/${event.id}`, {
      baseRevision: 1,
      title: 'Segunda',
    });
    expect(stale.status).toBe(409);
    const details = (await stale.json()) as { error: { details: { currentRevision: number } } };
    expect(details.error.details.currentRevision).toBe(2);
    expect(api.events[0]?.title).toBe('Semanal');
  });

  it('apagar "só este" grava a exceção cancelada e sobe a revisão', async () => {
    const api = new FakeApi().install();
    const { start, event } = series(api);

    const response = await request('DELETE', `/events/${event.id}?scope=this&occurrence=${start}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ eventId: event.id, revision: 2, split: null });
    expect(api.eventExceptions[0]).toMatchObject({ recurrenceAt: start, kind: 'cancelled' });
  });
});

describe('fake-api: primeiro uso como o servidor (REV-2-02)', () => {
  it('GET /calendars de cofre vazio cria "Pessoal" padrão, uma vez só', async () => {
    const api = new FakeApi().install();

    const response = await request('GET', '/calendars');
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: { name: string; isDefault: boolean; palette: string }[];
    };
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({ name: 'Pessoal', isDefault: true, palette: 'blue' });

    const again = (await (await request('GET', '/calendars')).json()) as { items: unknown[] };
    expect(again.items).toHaveLength(1);
    expect(api.calendars).toHaveLength(1);
  });
});

describe('fake-api: Google como o servidor (REV-3-17)', () => {
  it('readOnly conta writer e writerWithoutPrivateAccess, como o servidor', () => {
    const api = new FakeApi();
    api.connectGoogle();
    api.addGoogleCalendar('Pessoal', { isPrimary: true });
    api.addGoogleCalendar('Equipe', { accessRole: 'writer' });
    api.addGoogleCalendar('Feriados', { accessRole: 'reader' });
    api.addGoogleCalendar('Sala', { accessRole: 'writerWithoutPrivateAccess' });

    expect(api.googleStatus().calendars).toEqual({ total: 4, selected: 0, readOnly: 3 });
  });

  it('desconectar com keepEvents conta os importados vivos e não apaga nada', async () => {
    const api = new FakeApi().install();
    api.connectGoogle();
    const mirror = api.addCalendar('Trabalho', { origin: 'google', googleCalendarId: 'cal-1' });
    const local = api.addCalendar('Pessoal');
    const imported = api.addEvent({
      calendarId: mirror.id,
      title: 'Do Google',
      origin: 'google',
    });
    api.addEvent({ calendarId: mirror.id, title: 'Outro importado', origin: 'google' });
    const localEvent = api.addEvent({ calendarId: local.id, title: 'Local' });
    const tombstone = api.events.find(
      (item) => item.id !== imported.id && item.origin === 'google',
    );
    if (tombstone !== undefined) tombstone.deletedAt = api.now;

    const response = await request('POST', '/integrations/google/disconnect', {
      keepEvents: true,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ revoked: true, events: 1, kept: true });
    expect(api.events.find((item) => item.id === imported.id)?.deletedAt).toBeNull();
    expect(api.events.find((item) => item.id === localEvent.id)?.deletedAt).toBeNull();
  });

  it('desconectar com keepEvents=false apaga só os importados e não toca no local', async () => {
    const api = new FakeApi().install();
    api.connectGoogle();
    const mirror = api.addCalendar('Trabalho', { origin: 'google', googleCalendarId: 'cal-1' });
    const local = api.addCalendar('Pessoal');
    const imported = api.addEvent({
      calendarId: mirror.id,
      title: 'Do Google',
      origin: 'google',
    });
    const localEvent = api.addEvent({ calendarId: local.id, title: 'Local' });

    const response = await request('POST', '/integrations/google/disconnect', {
      keepEvents: false,
    });
    expect(await response.json()).toEqual({ revoked: true, events: 1, kept: false });
    expect(api.events.find((item) => item.id === imported.id)?.deletedAt).toBe(api.now);
    expect(api.events.find((item) => item.id === localEvent.id)?.deletedAt).toBeNull();

    const from = 0;
    const to = api.now + 86_400_000;
    const events = (await (await request('GET', `/events?from=${from}&to=${to}`)).json()) as {
      items: { id: string }[];
    };
    expect(events.items.map((item) => item.id)).toEqual([localEvent.id]);
  });
});

interface HabitTodayBody {
  day: string;
  items: {
    habitId: string;
    value: number;
    done: boolean;
    week: { done: number; target: number };
  }[];
}

interface HabitStatsBody {
  heatmap: { day: string; value: number; level: number }[];
  period: { done: number; scheduled: number; rate: number };
  rates: {
    week: { from: string; done: number; scheduled: number };
    month: { from: string; done: number; scheduled: number };
    year: { from: string; done: number; scheduled: number };
  };
  series: { key: string }[];
  streak: { unit: string; current: number; best: number };
}

interface GoalProgressBody {
  currentValue: number;
  percent: number;
  status: string;
  real: { day: string; value: number }[];
}

interface GoalDetailBody {
  id: string;
  progress: { currentValue: number; percent: number; status: string };
  milestones: { id: string; title: string; doneAt: number | null }[];
  checkins: { value: number }[];
}

describe('fake-api: hábitos (fase 4, seção 5.1)', () => {
  it('cria, registra o dia e soma os incrementos no servidor', async () => {
    const api = new FakeApi().install();
    const created = await request('POST', '/habits', {
      title: 'Beber água',
      kind: 'quantity',
      target: 2,
      unit: 'L',
      step: 0.25,
      frequency: 'daily',
    });
    expect(created.status).toBe(201);
    const habit = (await created.json()) as { id: string; step: number; revision: number };
    expect(habit.step).toBe(0.25);
    expect(habit.revision).toBe(1);

    await request('PUT', `/habits/${habit.id}/logs/2026-11-13`, { value: 0.5 });
    await request('POST', `/habits/${habit.id}/logs/2026-11-13/increment`, { delta: 0.25 });

    const partial = (await (
      await request('GET', '/habits/today?day=2026-11-13')
    ).json()) as HabitTodayBody;
    expect(partial.day).toBe('2026-11-13');
    expect(partial.items[0]?.value).toBe(0.75);
    expect(partial.items[0]?.done).toBe(false);

    await request('POST', `/habits/${habit.id}/logs/2026-11-13/increment`, { delta: 1.25 });
    const done = (await (
      await request('GET', '/habits/today?day=2026-11-13')
    ).json()) as HabitTodayBody;
    expect(done.items[0]?.value).toBe(2);
    expect(done.items[0]?.done).toBe(true);
    expect(done.items[0]?.week.done).toBe(1);
    expect(api.habitLogs).toHaveLength(1);
  });

  it('recusa dia futuro, incremento não finito e corpo inválido', async () => {
    new FakeApi().install();
    const habit = (await (
      await request('POST', '/habits', { title: 'Ler', kind: 'check', frequency: 'daily' })
    ).json()) as { id: string };

    const future = await request('PUT', `/habits/${habit.id}/logs/2026-11-14`, { value: 1 });
    expect(future.status).toBe(400);

    const invalid = await request('POST', `/habits/${habit.id}/logs/2026-11-13/increment`, {
      delta: 'muito',
    });
    expect(invalid.status).toBe(400);

    const empty = await request('POST', '/habits', {
      title: '',
      kind: 'check',
      frequency: 'daily',
    });
    expect(empty.status).toBe(400);
  });

  it('devolve 409 de revisão e o dia do arquivamento ainda conta (2.4)', async () => {
    const api = new FakeApi().install();
    const habit = api.addHabit('Ler');

    const first = await request('PATCH', `/habits/${habit.id}`, {
      baseRevision: 1,
      title: 'Ler mais',
    });
    expect(first.status).toBe(200);

    const stale = await request('PATCH', `/habits/${habit.id}`, {
      baseRevision: 1,
      title: 'Outra aba',
    });
    expect(stale.status).toBe(409);
    const body = (await stale.json()) as { error: { details: { currentRevision: number } } };
    expect(body.error.details.currentRevision).toBe(2);

    await request('POST', `/habits/${habit.id}/archive`);
    const sameDay = (await (
      await request('GET', '/habits/today?day=2026-11-13')
    ).json()) as HabitTodayBody;
    expect(sameDay.items.map((item) => item.habitId)).toEqual([habit.id]);
    api.now = Date.UTC(2026, 10, 14, 15, 0);
    const nextDay = (await (
      await request('GET', '/habits/today?day=2026-11-14')
    ).json()) as HabitTodayBody;
    expect(nextDay.items).toEqual([]);
    expect((await request('GET', '/habits')).status).toBe(200);
  });

  it('estatística devolve calor de 12 meses, período e série por balde', async () => {
    const api = new FakeApi().install();
    const habit = api.addHabit('Água', {
      kind: 'quantity',
      target: 2,
      unit: 'L',
      startDay: '2026-11-01',
    });
    api.addHabitLog(habit.id, '2026-11-11', 2);
    api.addHabitLog(habit.id, '2026-11-12', 1);
    api.addHabitLog(habit.id, '2026-11-13', 2);

    const response = await request(
      'GET',
      `/habits/${habit.id}/stats?from=2026-11-01&to=2026-11-13&bucket=day`,
    );
    expect(response.status).toBe(200);
    const stats = (await response.json()) as HabitStatsBody;
    expect(stats.heatmap).toHaveLength(371);
    expect(stats.heatmap.at(-1)?.day).toBe('2026-11-13');
    expect(stats.heatmap.at(-1)?.level).toBe(4);
    expect(stats.period.done).toBe(2);
    expect(stats.period.scheduled).toBe(13);
    expect(stats.series).toHaveLength(13);
    expect(stats.streak.unit).toBe('day');
    expect(stats.streak.current).toBe(1);

    const invalid = await request('GET', `/habits/${habit.id}/stats?from=2026-11-13&to=2026-11-01`);
    expect(invalid.status).toBe(400);
  });
});

describe('fake-api: metas (fase 4, seção 5.2)', () => {
  it('meta manual usa o último registro e conclui ao atingir o alvo', async () => {
    new FakeApi().install();
    const created = await request('POST', '/goals', {
      title: 'Ler 600 páginas',
      kind: 'numeric',
      startValue: 0,
      targetValue: 600,
      unit: 'páginas',
    });
    expect(created.status).toBe(201);
    const goal = (await created.json()) as GoalDetailBody;
    expect(goal.progress.percent).toBe(0);

    await request('POST', `/goals/${goal.id}/checkins`, { day: '2026-11-12', value: 120 });
    await request('POST', `/goals/${goal.id}/checkins`, { day: '2026-11-13', value: 600 });

    const detail = (await (await request('GET', `/goals/${goal.id}`)).json()) as GoalDetailBody;
    expect(detail.checkins.map((item) => item.value)).toEqual([120, 600]);
    expect(detail.progress.currentValue).toBe(600);
    expect(detail.progress.percent).toBe(100);
    expect(detail.progress.status).toBe('completed');

    const progress = (await (
      await request('GET', `/goals/${goal.id}/progress`)
    ).json()) as GoalProgressBody;
    expect(progress.real.map((point) => point.value)).toEqual([120, 600]);
  });

  it('meta por hábito soma as quantidades (I4)', async () => {
    const api = new FakeApi().install();
    const habit = api.addHabit('Leitura', {
      kind: 'quantity',
      target: 20,
      startDay: '2026-11-01',
    });
    api.addHabitLog(habit.id, '2026-11-01', 30);
    api.addHabitLog(habit.id, '2026-11-02', 20);
    const goal = api.addGoal('Ler 600 páginas', {
      source: 'habit',
      habitId: habit.id,
      habitMetric: 'sum',
      startDay: '2026-11-01',
      startValue: 0,
      targetValue: 600,
    });

    const response = await request('GET', `/goals/${goal.id}/progress`);
    const progress = (await response.json()) as GoalProgressBody;
    expect(progress.currentValue).toBe(50);
    expect(progress.percent).toBeCloseTo((50 / 600) * 100, 5);

    const manual = await request('POST', `/goals/${goal.id}/checkins`, {
      day: '2026-11-13',
      value: 10,
    });
    expect(manual.status).toBe(409);
  });

  it('meta por marcos conclui marco e recalcula o percentual', async () => {
    const api = new FakeApi().install();
    const goal = api.addGoal('Reforma', { kind: 'milestones' });
    const first = await request('POST', `/goals/${goal.id}/milestones`, { title: 'Cozinha' });
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as GoalDetailBody;
    expect(firstBody.milestones.map((item) => item.title)).toEqual(['Cozinha']);
    const milestone = firstBody.milestones[0];
    if (milestone === undefined) throw new Error('O fake não devolveu o marco criado.');
    await request('POST', `/goals/${goal.id}/milestones`, { title: 'Banheiro' });

    const empty = (await (
      await request('GET', `/goals/${goal.id}/progress`)
    ).json()) as GoalProgressBody;
    expect(empty.percent).toBe(0);

    const patched = await request('PATCH', `/goals/${goal.id}/milestones/${milestone.id}`, {
      done: true,
    });
    expect(patched.status).toBe(200);
    const patchedBody = (await patched.json()) as GoalDetailBody;
    expect(patchedBody.milestones.find((item) => item.id === milestone.id)?.doneAt).not.toBeNull();
    const half = (await (
      await request('GET', `/goals/${goal.id}/progress`)
    ).json()) as GoalProgressBody;
    expect(half.percent).toBe(50);

    const completed = await request('POST', `/goals/${goal.id}/complete`);
    expect(completed.status).toBe(200);
    const detail = (await completed.json()) as GoalDetailBody;
    expect(detail.progress.status).toBe('completed');
  });

  it('recusa concluir meta numérica à mão e aceita arquivar', async () => {
    const api = new FakeApi().install();
    const goal = api.addGoal('Peso', { startValue: 100, targetValue: 90 });

    expect((await request('POST', `/goals/${goal.id}/complete`)).status).toBe(400);
    expect((await request('POST', `/goals/${goal.id}/archive`)).status).toBe(200);
    const active = (await (await request('GET', '/goals')).json()) as { items: unknown[] };
    expect(active.items).toEqual([]);
    const all = (await (await request('GET', '/goals?archived=true')).json()) as {
      items: unknown[];
    };
    expect(all.items).toHaveLength(1);
  });
});

describe('fake-api: Roda da Vida (fase 4, seção 5.3)', () => {
  it('grava o mês inteiro e lê o intervalo na ordem das áreas', async () => {
    const api = new FakeApi().install();
    const saude = {
      id: api.id(),
      name: 'Saúde',
      color: null,
      icon: null,
      position: 0,
      createdAt: api.now,
      updatedAt: api.now,
    };
    const carreira = {
      id: api.id(),
      name: 'Carreira',
      color: null,
      icon: null,
      position: 1,
      createdAt: api.now,
      updatedAt: api.now,
    };
    api.lifeAreas.push(saude, carreira);

    const saved = await request('PUT', '/life-wheel/2026-11', {
      scores: [
        { lifeAreaId: carreira.id, score: 5, note: 'Semana cheia' },
        { lifeAreaId: saude.id, score: 9 },
      ],
    });
    expect(saved.status).toBe(200);
    const month = (await saved.json()) as {
      month: string;
      scores: { lifeAreaName: string; score: number }[];
    };
    expect(month.month).toBe('2026-11');
    expect(month.scores.map((score) => score.lifeAreaName)).toEqual(['Saúde', 'Carreira']);

    const listed = (await (await request('GET', '/life-wheel?from=2026-01&to=2026-11')).json()) as {
      items: { month: string; scores: unknown[] }[];
    };
    expect(listed.items).toHaveLength(11);
    expect(listed.items[0]).toEqual({ month: '2026-01', scores: [] });
    expect(listed.items.at(-1)?.month).toBe('2026-11');
    expect(listed.items.at(-1)?.scores).toHaveLength(2);

    expect((await request('PUT', '/life-wheel/2026-12', { scores: [] })).status).toBe(400);
    expect((await request('GET', '/life-wheel?from=2026-11&to=2026-10')).status).toBe(400);
  });
});

describe('fake-api: hábito no feed da agenda (fase 4, 2.8)', () => {
  const FROM = Date.UTC(2026, 10, 13, 3);
  const TO = Date.UTC(2026, 10, 15, 3);

  it('entrega dia inteiro com valor, meta, unidade e cumprido', async () => {
    const api = new FakeApi().install();
    const habit = api.addHabit('Água', {
      kind: 'quantity',
      target: 1_000,
      unit: 'ml',
      startDay: '2026-11-01',
    });
    api.addHabitLog(habit.id, '2026-11-13', 1_500);

    const response = await request('GET', `/agenda/feed?from=${String(FROM)}&to=${String(TO)}`);
    const body = (await response.json()) as {
      items: { kind: string; allDay: boolean; id: string; meta: Record<string, unknown> }[];
    };
    const items = body.items.filter((item) => item.kind === 'habit');

    expect(items).toHaveLength(2);
    expect(items[0]?.id).toBe(habit.id);
    expect(items[0]?.allDay).toBe(true);
    expect(items[0]?.meta).toMatchObject({
      habitId: habit.id,
      value: 1_500,
      target: 1_000,
      unit: 'ml',
      done: true,
    });
    expect(items[1]?.meta).toMatchObject({ value: 0, done: false });
  });

  it('respeita dias da semana, início e arquivamento', async () => {
    const api = new FakeApi().install();
    const monday = api.addHabit('Corrida', {
      kind: 'check',
      frequency: 'weekdays',
      daysOfWeek: [1],
      startDay: '2026-11-01',
    });
    const archived = api.addHabit('Antigo', {
      kind: 'check',
      archivedAt: Date.UTC(2026, 10, 13, 18),
      startDay: '2026-11-01',
    });

    const response = await request('GET', `/agenda/feed?from=${String(FROM)}&to=${String(TO)}`);
    const body = (await response.json()) as { items: { kind: string; id: string }[] };
    const habits = body.items.filter((item) => item.kind === 'habit');

    expect(habits.some((item) => item.id === monday.id)).toBe(false);
    expect(habits.filter((item) => item.id === archived.id)).toHaveLength(1);
  });
});

describe('fake-api: desfazer a exclusão do hábito (fase 4, I8)', () => {
  it('a exclusão lógica volta pelo log de atividades com histórico e posição', async () => {
    const api = new FakeApi().install();
    const habit = api.addHabit('Água', { kind: 'quantity', target: 1, unit: 'L' });
    api.addHabitLog(habit.id, '2026-11-13', 1);

    const deleted = await request('DELETE', `/habits/${habit.id}`);
    expect(deleted.status).toBe(200);
    expect(api.habits[0]?.deletedAt).not.toBeNull();

    const activity = await request('GET', '/activity?limit=5');
    const page = (await activity.json()) as {
      items: { id: string; action: string; entityType: string; entityId: string }[];
    };
    const entry = page.items.find(
      (item) =>
        item.action === 'delete' && item.entityType === 'habit' && item.entityId === habit.id,
    );
    expect(entry).toBeDefined();
    if (entry === undefined) return;

    const undone = await request('POST', `/activity/${entry.id}/undo`);
    expect(undone.status).toBe(200);
    expect(api.habits[0]?.deletedAt).toBeNull();
    expect(api.habitLogs).toHaveLength(1);

    const list = await request('GET', '/habits');
    const listBody = (await list.json()) as { items: { id: string }[] };
    expect(listBody.items.map((item) => item.id)).toEqual([habit.id]);
  });
});

describe('fake-api: desfazer da meta e dos itens dela (fase 4, I8)', () => {
  function entryOf(
    items: { id: string; action: string; entityType: string; entityId: string }[],
    action: string,
    entityType: string,
    entityId: string,
  ) {
    return items.find(
      (item) =>
        item.action === action && item.entityType === entityType && item.entityId === entityId,
    );
  }

  async function page(): Promise<{
    items: { id: string; action: string; entityType: string; entityId: string }[];
  }> {
    return (await (await request('GET', '/activity?limit=50')).json()) as {
      items: { id: string; action: string; entityType: string; entityId: string }[];
    };
  }

  it('a meta excluída volta com marcos e check-ins pelo desfazer', async () => {
    const api = new FakeApi().install();
    const goal = api.addGoal('Ler 600 páginas', { startValue: 0, targetValue: 600 });
    api.addGoalCheckin(goal.id, '2026-11-12', 200);
    const milestone = api.addGoalMilestone(goal.id, 'Primeiro capítulo');

    const deleted = await request('DELETE', `/goals/${goal.id}`);
    expect(deleted.status).toBe(200);
    expect(api.goals[0]?.deletedAt).not.toBeNull();

    const entry = entryOf((await page()).items, 'delete', 'goal_delete', goal.id);
    if (entry === undefined) throw new Error('O fake não registrou a exclusão da meta.');
    expect((await request('POST', `/activity/${entry.id}/undo`)).status).toBe(200);

    expect(api.goals[0]?.deletedAt).toBeNull();
    const detail = (await (await request('GET', `/goals/${goal.id}`)).json()) as GoalDetailBody;
    expect(detail.checkins).toHaveLength(1);
    expect(detail.milestones.map((item) => item.id)).toEqual([milestone.id]);
  });

  it('desfaz check-in criado e marco criado/alterado/excluído', async () => {
    const api = new FakeApi().install();
    const goal = api.addGoal('Reforma', { kind: 'milestones' });
    const numeric = api.addGoal('Páginas', { startValue: 0, targetValue: 600 });

    await request('POST', `/goals/${numeric.id}/checkins`, { day: '2026-11-13', value: 10 });
    const checkinEntry = (await page()).items.find(
      (item) => item.action === 'create' && item.entityType === 'goal_checkin',
    );
    if (checkinEntry === undefined) throw new Error('Sem check-in no log.');
    await request('POST', `/activity/${checkinEntry.id}/undo`);
    expect(api.goalCheckins[0]?.deletedAt).not.toBeNull();

    const created = await request('POST', `/goals/${goal.id}/milestones`, { title: 'Piso' });
    const createdBody = (await created.json()) as GoalDetailBody;
    if (createdBody.milestones[0] === undefined) throw new Error('Sem marco criado.');
    const createEntry = (await page()).items.find(
      (item) => item.action === 'create' && item.entityType === 'goal_milestone',
    );
    if (createEntry === undefined) throw new Error('Sem criação de marco no log.');
    await request('POST', `/activity/${createEntry.id}/undo`);
    expect(api.goalMilestones.find((item) => item.id === createEntry.entityId)?.deletedAt).not.toBe(
      null,
    );

    const second = await request('POST', `/goals/${goal.id}/milestones`, { title: 'Telhado' });
    const secondBody = (await second.json()) as GoalDetailBody;
    const milestoneId = secondBody.milestones.find((item) => item.title === 'Telhado')?.id;
    if (milestoneId === undefined) throw new Error('Sem segundo marco.');
    await request('PATCH', `/goals/${goal.id}/milestones/${milestoneId}`, {
      title: 'Telhado novo',
    });
    const updateEntry = (await page()).items.find(
      (item) =>
        item.action === 'update' &&
        item.entityType === 'goal_milestone' &&
        item.entityId === milestoneId,
    );
    if (updateEntry === undefined) throw new Error('Sem alteração de marco no log.');
    await request('POST', `/activity/${updateEntry.id}/undo`);
    expect(api.goalMilestones.find((item) => item.id === milestoneId)?.title).toBe('Telhado');

    await request('DELETE', `/goals/${goal.id}/milestones/${milestoneId}`);
    const deleteEntry = (await page()).items.find(
      (item) =>
        item.action === 'delete' &&
        item.entityType === 'goal_milestone' &&
        item.entityId === milestoneId,
    );
    if (deleteEntry === undefined) throw new Error('Sem exclusão de marco no log.');
    await request('POST', `/activity/${deleteEntry.id}/undo`);
    expect(api.goalMilestones.find((item) => item.id === milestoneId)?.deletedAt).toBeNull();
  });
});

describe('fake-api: estatística e meta alinhadas ao serviço (REV-4-13)', () => {
  it('o recorde olha todo o histórico, não só 12 meses', async () => {
    const api = new FakeApi().install();
    const habit = api.addHabit('Caminhada', {
      kind: 'check',
      startDay: '2022-01-01',
    });
    for (let index = 0; index < 200; index += 1) {
      const day = new Date(Date.UTC(2022, 0, 1 + index)).toISOString().slice(0, 10);
      api.addHabitLog(habit.id, day, 1);
    }

    const stats = (await (
      await request('GET', `/habits/${habit.id}/stats?from=2026-11-01&to=2026-11-13&bucket=day`)
    ).json()) as HabitStatsBody;
    expect(stats.streak.best).toBe(200);
  });

  it('o valor atual manual é o último por dia, não o último criado', async () => {
    const api = new FakeApi().install();
    const goal = api.addGoal('Páginas', { startValue: 0, targetValue: 600 });
    api.addGoalCheckin(goal.id, '2026-11-13', 50);
    api.addGoalCheckin(goal.id, '2026-11-10', 500);

    const detail = (await (await request('GET', `/goals/${goal.id}`)).json()) as GoalDetailBody;
    expect(detail.progress.currentValue).toBe(50);
  });

  it('a taxa semanal usa a meta proporcional da semana', async () => {
    const api = new FakeApi().install();
    api.now = Date.UTC(2026, 10, 15, 15, 0);
    const habit = api.addHabit('Corrida', {
      kind: 'check',
      frequency: 'weekly',
      timesPerWeek: 4,
      startDay: '2026-11-08',
    });
    for (const day of ['2026-11-09', '2026-11-10', '2026-11-11']) {
      api.addHabitLog(habit.id, day, 1);
    }

    const stats = (await (
      await request('GET', `/habits/${habit.id}/stats?from=2026-11-08&to=2026-11-14&bucket=day`)
    ).json()) as HabitStatsBody;
    expect(stats.period.done).toBe(3);
    expect(stats.period.scheduled).toBe(4);
    expect(stats.period.rate).toBe(0.75);
  });

  it('as taxas de semana, mês e ano correntes saem do fake (2.5 e 5.1)', async () => {
    const api = new FakeApi().install();
    api.now = Date.UTC(2026, 10, 14, 15, 0);
    const habit = api.addHabit('Corrida', { kind: 'check', startDay: '2026-11-01' });
    for (const day of ['2026-11-09', '2026-11-10', '2026-11-11']) {
      api.addHabitLog(habit.id, day, 1);
    }

    const stats = (await (
      await request('GET', `/habits/${habit.id}/stats?from=2026-11-01&to=2026-11-14&bucket=day`)
    ).json()) as HabitStatsBody;
    expect(stats.rates.week).toMatchObject({ from: '2026-11-08', done: 3, scheduled: 7 });
    expect(stats.rates.month).toMatchObject({ from: '2026-11-01', done: 3, scheduled: 14 });
    expect(stats.rates.year).toMatchObject({ from: '2026-01-01', done: 3, scheduled: 14 });
  });

  it('marco e check-in devolvem o detalhe da meta, como o servidor', async () => {
    const api = new FakeApi().install();
    const goal = api.addGoal('Reforma', { kind: 'milestones' });
    const milestone = await request('POST', `/goals/${goal.id}/milestones`, { title: 'Piso' });
    expect(milestone.status).toBe(200);
    const milestoneBody = (await milestone.json()) as GoalDetailBody;
    expect(milestoneBody.id).toBe(goal.id);
    expect(milestoneBody.milestones).toHaveLength(1);

    const numeric = api.addGoal('Páginas', { startValue: 0, targetValue: 600 });
    const checkin = await request('POST', `/goals/${numeric.id}/checkins`, {
      day: '2026-11-13',
      value: 120,
    });
    expect(checkin.status).toBe(200);
    const checkinBody = (await checkin.json()) as GoalDetailBody;
    expect(checkinBody.id).toBe(numeric.id);
    expect(checkinBody.progress.currentValue).toBe(120);
  });
});

interface FinanceAccountBody {
  id: string;
  balanceCents: number;
  debtCents: number | null;
  availableCents: number | null;
}

interface FinanceStatementBody {
  month: string;
  closingDate: string;
  dueDate: string;
  totalCents: number;
  paidCents: number;
  state: string;
}

interface FinanceBudgetBody {
  month: string;
  items: { categoryId: string; budgetCents: number; spentCents: number; percent: number }[];
}

interface FinanceOverviewBody {
  netWorthCents: number;
  accounts: FinanceAccountBody[];
}

interface GoalProgressFinanceBody {
  currentValue: number;
  percent: number;
}

describe('fake-api: finanças (fase 5, 2.2, 2.4 e 2.6)', () => {
  it('o saldo soma receita, despesa, transferência e ajuste, e o cartão entra negativo (2.2)', async () => {
    const api = new FakeApi().install();
    const checking = api.addFinanceAccount('Nubank', 'checking', {
      openingBalanceCents: 200_000,
    });
    const cash = api.addFinanceAccount('Carteira', 'cash', { position: 1 });
    const card = api.addFinanceAccount('Visa', 'credit_card', {
      closingDay: 3,
      dueDay: 10,
      position: 2,
    });

    api.addFinanceTransaction('Salário', {
      accountId: checking.id,
      kind: 'income',
      amountCents: 100_000,
      day: '2026-11-01',
    });
    api.addFinanceTransaction('Feira', {
      accountId: checking.id,
      kind: 'expense',
      amountCents: 30_000,
      day: '2026-11-02',
    });
    api.addFinanceTransaction('Saque', {
      accountId: checking.id,
      transferAccountId: cash.id,
      kind: 'transfer',
      amountCents: 20_000,
      day: '2026-11-03',
    });
    api.addFinanceTransaction('Rendimento', {
      accountId: checking.id,
      kind: 'adjustment',
      amountCents: 5_000,
      day: '2026-11-04',
    });
    api.addFinanceTransaction('Mercado', {
      accountId: card.id,
      kind: 'expense',
      amountCents: 10_000,
      day: '2026-11-05',
    });

    const response = await request('GET', '/finance/accounts');
    expect(response.status).toBe(200);
    const accounts = ((await response.json()) as { items: FinanceAccountBody[] }).items;
    expect(accounts.find((item) => item.id === checking.id)?.balanceCents).toBe(255_000);
    expect(accounts.find((item) => item.id === cash.id)?.balanceCents).toBe(20_000);
    expect(accounts.find((item) => item.id === card.id)?.balanceCents).toBe(-10_000);
    expect(accounts.find((item) => item.id === card.id)?.debtCents).toBe(10_000);
    expect(accounts.find((item) => item.id === card.id)?.availableCents).toBeNull();

    const overview = await request('GET', '/finance/overview?month=2026-11');
    const body = (await overview.json()) as FinanceOverviewBody;
    expect(body.netWorthCents).toBe(265_000);
  });

  it('fatura com fechamento depois do vencimento cai no mês seguinte (2.4)', async () => {
    const api = new FakeApi().install();
    const card = api.addFinanceAccount('Visa', 'credit_card', { closingDay: 25, dueDay: 5 });
    api.addFinanceTransaction('Mercado', {
      accountId: card.id,
      kind: 'expense',
      amountCents: 10_000,
      day: '2026-11-20',
    });

    const response = await request('GET', `/finance/cards/${card.id}/statements/2026-12`);
    const statement = (await response.json()) as FinanceStatementBody;
    expect(statement.month).toBe('2026-12');
    expect(statement.closingDate).toBe('2026-11-25');
    expect(statement.dueDate).toBe('2026-12-05');
    expect(statement.totalCents).toBe(10_000);
    expect(statement.state).toBe('open');
  });

  it('a parcela do cartão conta no orçamento do mês da fatura (2.6)', async () => {
    const api = new FakeApi().install();
    const card = api.addFinanceAccount('Visa', 'credit_card', { closingDay: 3, dueDay: 10 });
    const shopping = api.addFinanceCategory('Compras', 'expense');
    api.addFinanceBudget(shopping.id, 50_000, { startMonth: '2026-11' });
    api.addFinanceTransaction('Notebook', {
      accountId: card.id,
      categoryId: shopping.id,
      kind: 'expense',
      amountCents: 20_000,
      day: '2026-11-05',
    });

    const november = await request('GET', '/finance/budgets/2026-11');
    const novemberBody = (await november.json()) as FinanceBudgetBody;
    expect(novemberBody.items[0]?.spentCents).toBe(0);

    const december = await request('GET', '/finance/budgets/2026-12');
    const decemberBody = (await december.json()) as FinanceBudgetBody;
    expect(decemberBody.items[0]?.budgetCents).toBe(50_000);
    expect(decemberBody.items[0]?.spentCents).toBe(20_000);
    expect(decemberBody.items[0]?.percent).toBe(40);
  });
});

describe('fake-api: vencimentos no feed da agenda (fase 5, I1)', () => {
  it('recorrência, previsto e fatura entram como `bill` da fonte `finance`', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const card = api.addFinanceAccount('Visa', 'credit_card', { closingDay: 3, dueDay: 10 });
    api.addFinanceRecurrence('Aluguel', {
      accountId: account.id,
      amountCents: 150_000,
      startDay: '2026-11-05',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
    });
    api.addFinanceTransaction('Luz', {
      accountId: account.id,
      kind: 'expense',
      amountCents: 8_000,
      status: 'planned',
      day: '2026-11-20',
    });
    api.addFinanceTransaction('Mercado', {
      accountId: card.id,
      kind: 'expense',
      amountCents: 10_000,
      day: '2026-11-01',
    });

    const from = Date.UTC(2026, 10, 1);
    const to = Date.UTC(2026, 11, 1);
    const response = await request(
      'GET',
      `/agenda/feed?from=${String(from)}&to=${String(to)}&sources=finance`,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: { kind: string; title: string; meta: { billOrigin?: string; amountCents?: number } }[];
    };
    expect(body.items).toHaveLength(3);
    expect(body.items.every((item) => item.kind === 'bill')).toBe(true);
    expect(body.items.map((item) => item.meta.billOrigin).sort()).toEqual([
      'planned',
      'recurrence',
      'statement',
    ]);
    expect(body.items.some((item) => item.title === 'Aluguel')).toBe(true);
    expect(body.items.some((item) => item.title === 'Fatura Visa')).toBe(true);
  });
});

describe('fake-api: meta financeira (fase 5, I3)', () => {
  it('lê o saldo das contas ligadas e avisa quando a conta é arquivada', async () => {
    const api = new FakeApi().install();
    const savings = api.addFinanceAccount('Reserva', 'savings', {
      openingBalanceCents: 500_000,
    });
    const goal = api.addGoal('Reserva de emergência', {
      source: 'finance',
      financeMetric: 'balance',
      financeAccountIds: [savings.id],
      unit: 'R$',
      startValue: 0,
      targetValue: 10_000,
    });

    const first = await request('GET', `/goals/${goal.id}/progress`);
    expect(((await first.json()) as GoalProgressFinanceBody).currentValue).toBe(5_000);

    api.addFinanceTransaction('Depósito', {
      accountId: savings.id,
      kind: 'income',
      amountCents: 250_000,
      day: '2026-11-12',
    });

    const second = await request('GET', `/goals/${goal.id}/progress`);
    const progress = (await second.json()) as GoalProgressFinanceBody;
    expect(progress.currentValue).toBe(7_500);
    expect(progress.percent).toBe(75);

    const archived = await request('POST', `/finance/accounts/${savings.id}/archive`);
    expect(archived.status).toBe(200);
    const detail = await request('GET', `/goals/${goal.id}`);
    const body = (await detail.json()) as { financeAccountWarning: boolean };
    expect(body.financeAccountWarning).toBe(true);
  });
});

describe('fake-api: importação de extrato (fase 5, 2.9)', () => {
  it('a prévia multipart devolve linhas, duplicados e categoria sugerida; o desfazer apaga o lote', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const category = api.addFinanceCategory('Mercado', 'expense');
    api.addFinanceTransaction('Mercado', {
      accountId: account.id,
      categoryId: category.id,
      amountCents: 4_590,
      day: '2026-11-05',
    });

    const csv = [
      'Data;Descrição;Valor',
      '05/11/2026;Mercado;-45,90',
      '07/11/2026;Feira;-20,00',
    ].join('\n');
    const form = new FormData();
    form.set('accountId', account.id);
    form.set('format', 'csv');
    form.set(
      'mapping',
      JSON.stringify({
        separator: ';',
        decimal: 'comma',
        dateFormat: 'DD/MM/AAAA',
        headerRows: 1,
        dateColumn: 0,
        descriptionColumn: 1,
        amountColumn: 2,
      }),
    );
    form.set('file', new File([csv], 'extrato.csv', { type: 'text/csv' }));

    const previewResponse = await fetch('/api/v1/finance/imports/preview', {
      method: 'POST',
      headers: { 'X-Cupula-Request': '1' },
      body: form,
    });
    expect(previewResponse.status).toBe(200);
    const preview = (await previewResponse.json()) as {
      previewToken: string;
      duplicateCount: number;
      rows: { description: string | null; duplicate: string; suggestedCategoryId?: string }[];
    };
    expect(preview.duplicateCount).toBe(1);
    expect(preview.rows[0]?.duplicate).toBe('probable');
    expect(preview.rows[0]?.suggestedCategoryId).toBe(category.id);
    expect(preview.rows[0]?.description).toBe('Mercado');

    const commitResponse = await request('POST', '/finance/imports/commit', {
      previewToken: preview.previewToken,
      rows: [
        { line: 2, include: false },
        { line: 3, include: true, categoryId: category.id },
      ],
    });
    expect(commitResponse.status).toBe(201);
    const batch = (await commitResponse.json()) as { id: string; importedCount: number };
    expect(batch.importedCount).toBe(1);

    const undo = await request('DELETE', `/finance/imports/${batch.id}`);
    expect(undo.status).toBe(200);
    expect(
      api.financeTransactions.filter(
        (item) => item.importBatchId === batch.id && item.deletedAt === null,
      ),
    ).toHaveLength(0);
  });

  it('devolve o mapping aplicado no CSV e nulo no OFX, e o commit salva na conta', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const record = api.financeAccounts.find((item) => item.id === account.id);
    if (record === undefined) throw new Error('A conta do fake não foi criada.');
    const saved = {
      separator: ',',
      decimal: 'dot',
      dateFormat: 'AAAA-MM-DD',
      headerRows: 1,
      dateColumn: 0,
      descriptionColumn: 1,
      amountColumn: 2,
    } as const;
    record.csvMapping = saved;

    const form = new FormData();
    form.set('accountId', account.id);
    form.set('format', 'csv');
    form.set(
      'file',
      new File(['Data,Descrição,Valor\n2026-11-05,Padaria,-45.90'], 'extrato.csv', {
        type: 'text/csv',
      }),
    );
    const previewResponse = await fetch('/api/v1/finance/imports/preview', {
      method: 'POST',
      headers: { 'X-Cupula-Request': '1' },
      body: form,
    });
    expect(previewResponse.status).toBe(200);
    const preview = (await previewResponse.json()) as {
      previewToken: string;
      mapping: unknown;
    };
    expect(preview.mapping).toEqual(saved);

    const ofxForm = new FormData();
    ofxForm.set('accountId', account.id);
    ofxForm.set('format', 'ofx');
    ofxForm.set(
      'file',
      new File(
        [
          '<OFX><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261105<TRNAMT>-45.90<FITID>FIT-1<NAME>Padaria</STMTTRN></OFX>',
        ],
        'extrato.ofx',
        { type: 'application/x-ofx' },
      ),
    );
    const ofxResponse = await fetch('/api/v1/finance/imports/preview', {
      method: 'POST',
      headers: { 'X-Cupula-Request': '1' },
      body: ofxForm,
    });
    expect(ofxResponse.status).toBe(200);
    const ofxPreview = (await ofxResponse.json()) as { mapping: unknown };
    expect(ofxPreview.mapping).toBeNull();

    const commit = await request('POST', '/finance/imports/commit', {
      previewToken: preview.previewToken,
      rows: [{ line: 2, include: true }],
    });
    expect(commit.status).toBe(201);
    expect(record.csvMapping).toEqual(saved);
  });
});

interface SchemaLike {
  parse: (value: unknown) => unknown;
}

async function expectSchema(response: Response, schema: unknown): Promise<unknown> {
  expect(response.status).toBeLessThan(300);
  const body: unknown = await response.json();
  (schema as SchemaLike).parse(body);
  return body;
}

function financeScenario(): {
  api: FakeApi;
  checking: { id: string };
  card: { id: string };
  food: { id: string };
  market: { id: string };
} {
  const api = new FakeApi().install();
  const checking = api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 200_000 });
  const card = api.addFinanceAccount('Visa', 'credit_card', {
    closingDay: 3,
    dueDay: 10,
    creditLimitCents: 100_000,
    position: 1,
  });
  const food = api.addFinanceCategory('Alimentação', 'expense');
  const market = api.addFinanceCategory('Mercado', 'expense', { parentId: food.id });
  const salary = api.addFinanceCategory('Salário', 'income');
  api.addFinanceBudget(food.id, 80_000, { startMonth: '2026-11' });
  api.addFinanceBudget(food.id, 100_000, { month: '2026-11' });
  api.addFinanceTransaction('Salário de novembro', {
    accountId: checking.id,
    categoryId: salary.id,
    kind: 'income',
    amountCents: 500_000,
    day: '2026-11-01',
    paymentMethod: 'pix',
  });
  api.addFinanceTransaction('Feira', {
    accountId: checking.id,
    categoryId: market.id,
    kind: 'expense',
    amountCents: 65_000,
    day: '2026-11-05',
  });
  api.addFinanceTransaction('Mercado no cartão', {
    accountId: card.id,
    categoryId: market.id,
    kind: 'expense',
    amountCents: 10_000,
    day: '2026-11-02',
  });
  api.addFinanceTransaction('Luz', {
    accountId: checking.id,
    categoryId: food.id,
    kind: 'expense',
    amountCents: 8_000,
    day: '2026-11-20',
    status: 'planned',
  });
  api.addFinanceRecurrence('Aluguel', {
    accountId: checking.id,
    categoryId: food.id,
    amountCents: 150_000,
    startDay: '2026-11-25',
    rrule: 'FREQ=MONTHLY;BYMONTHDAY=25',
  });
  api.addFinanceRecurrence('Netflix', {
    accountId: checking.id,
    categoryId: food.id,
    amountCents: 3_990,
    startDay: '2026-11-20',
    rrule: 'FREQ=MONTHLY;BYMONTHDAY=20',
    isSubscription: true,
  });
  return { api, checking, card, food, market };
}

describe('fake-api: toda rota de finanças passa pelos schemas de saída (fase 5, 5)', () => {
  it('contas, categorias, lançamentos, cartão, recorrências, orçamento, painéis e visão geral', async () => {
    const { api, checking, card, food } = financeScenario();

    await expectSchema(await request('GET', '/finance/accounts'), financeAccountListSchema);
    await expectSchema(
      await request('GET', '/finance/accounts?archived=true'),
      financeAccountListSchema,
    );
    await expectSchema(
      await request('GET', `/finance/accounts/${checking.id}`),
      financeAccountSchema,
    );
    await expectSchema(await request('GET', '/finance/categories'), financeCategoryListSchema);

    const createdAccount = await request('POST', '/finance/accounts', {
      name: 'Poupança',
      kind: 'savings',
      openingBalanceCents: 10_000,
      openingDay: '2026-11-01',
    });
    await expectSchema(createdAccount, financeAccountSchema);
    await expectSchema(
      await request('PATCH', `/finance/accounts/${checking.id}`, {
        baseRevision: 1,
        name: 'Nubank PJ',
      }),
      financeAccountSchema,
    );
    await expectSchema(
      await request('POST', `/finance/accounts/${checking.id}/archive`),
      financeAccountSchema,
    );
    await expectSchema(
      await request('POST', `/finance/accounts/${checking.id}/unarchive`),
      financeAccountSchema,
    );
    await expectSchema(
      await request('POST', `/finance/accounts/${checking.id}/adjust`, {
        day: '2026-11-13',
        targetBalanceCents: 210_000,
      }),
      financeAccountSchema,
    );
    await expectSchema(
      await request('PUT', '/finance/accounts/order', {
        ids: api.financeAccounts
          .filter((item) => item.deletedAt === null)
          .sort((a, b) => a.position - b.position)
          .map((item) => item.id),
      }),
      financeAccountListSchema,
    );

    const child = await request('POST', '/finance/categories', {
      name: 'Restaurante',
      kind: 'expense',
      parentId: food.id,
    });
    await expectSchema(child, financeCategorySchema);
    await expectSchema(
      await request('PATCH', `/finance/categories/${food.id}`, { name: 'Alimentação em casa' }),
      financeCategorySchema,
    );
    await expectSchema(
      await request('PUT', '/finance/categories/order', {
        ids: api.financeCategories
          .filter((item) => item.deletedAt === null)
          .sort((a, b) => a.position - b.position)
          .map((item) => item.id),
      }),
      financeCategoryListSchema,
    );

    const list = await request('GET', '/finance/transactions?from=2026-11-01&to=2026-11-30');
    await expectSchema(list, financeTransactionListSchema);
    const created = await request('POST', '/finance/transactions', {
      kind: 'expense',
      day: '2026-11-10',
      amountCents: 4_590,
      accountId: checking.id,
      categoryId: food.id,
      description: 'Padaria',
    });
    const createdBody = (await expectSchema(created, financeTransactionSchema)) as { id: string };
    await expectSchema(
      await request('GET', `/finance/transactions/${createdBody.id}`),
      financeTransactionSchema,
    );
    await expectSchema(
      await request('PATCH', `/finance/transactions/${createdBody.id}`, {
        baseRevision: 1,
        description: 'Padaria da esquina',
      }),
      financeTransactionSchema,
    );
    const planned = await request('POST', '/finance/transactions', {
      kind: 'expense',
      day: '2026-11-28',
      amountCents: 8_000,
      accountId: checking.id,
      categoryId: food.id,
      description: 'Água',
    });
    const plannedBody = (await expectSchema(planned, financeTransactionSchema)) as { id: string };
    await expectSchema(
      await request('POST', `/finance/transactions/${plannedBody.id}/clear`, {
        amountCents: 8_500,
      }),
      financeTransactionSchema,
    );
    await expectSchema(
      await request('DELETE', `/finance/transactions/${createdBody.id}?scope=one`),
      financeDeleteResultSchema,
    );

    await expectSchema(
      await request('GET', `/finance/cards/${card.id}/statements?from=2026-11&to=2027-01`),
      financeCardStatementsSchema,
    );
    await expectSchema(
      await request('GET', `/finance/cards/${card.id}/statements/2026-11`),
      financeStatementSchema,
    );
    await expectSchema(
      await request('POST', `/finance/cards/${card.id}/statements/2026-11/pay`, {
        fromAccountId: checking.id,
        amountCents: 4_000,
        day: '2026-11-10',
      }),
      financeStatementPaymentResultSchema,
    );

    await expectSchema(await request('GET', '/finance/recurrences'), financeRecurrenceListSchema);
    const recurrence = await request('POST', '/finance/recurrences', {
      kind: 'expense',
      amountCents: 2_000,
      accountId: checking.id,
      categoryId: food.id,
      description: 'Streaming',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=8',
      startDay: '2026-11-08',
      isSubscription: true,
    });
    const recurrenceBody = (await expectSchema(recurrence, financeRecurrenceSchema)) as {
      id: string;
    };
    await expectSchema(
      await request('GET', `/finance/recurrences/${recurrenceBody.id}`),
      financeRecurrenceSchema,
    );
    await expectSchema(
      await request('PATCH', `/finance/recurrences/${recurrenceBody.id}`, {
        baseRevision: 1,
        amountCents: 2_500,
      }),
      financeRecurrenceSchema,
    );
    await expectSchema(
      await request('POST', `/finance/recurrences/${recurrenceBody.id}/pause`),
      financeRecurrenceSchema,
    );
    await expectSchema(
      await request('POST', `/finance/recurrences/${recurrenceBody.id}/resume`),
      financeRecurrenceSchema,
    );
    await expectSchema(
      await request('POST', `/finance/recurrences/${recurrenceBody.id}/skip`, {
        day: '2026-12-08',
      }),
      financeRecurrenceSchema,
    );
    await expectSchema(
      await request('DELETE', `/finance/recurrences/${recurrenceBody.id}`),
      financeDeleteResultSchema,
    );
    await expectSchema(await request('GET', '/finance/subscriptions'), financeSubscriptionsSchema);

    await expectSchema(await request('GET', '/finance/budgets/2026-11'), financeBudgetMonthSchema);
    await expectSchema(
      await request('PUT', `/finance/budgets/default/${food.id}`, {
        amountCents: 90_000,
        startMonth: '2026-11',
      }),
      financeBudgetMonthSchema,
    );
    await expectSchema(
      await request('PUT', `/finance/budgets/2026-12/${food.id}`, { amountCents: 120_000 }),
      financeBudgetMonthSchema,
    );
    await expectSchema(
      await request('PUT', `/finance/budgets/2026-12/${food.id}`, { amountCents: null }),
      financeBudgetMonthSchema,
    );

    await expectSchema(
      await request('GET', '/finance/reports/categories?month=2026-11'),
      financeCategoriesReportSchema,
    );
    await expectSchema(
      await request('GET', '/finance/reports/income-expense?months=6'),
      financeIncomeExpenseReportSchema,
    );
    await expectSchema(
      await request('GET', '/finance/reports/net-worth?from=2026-01&to=2026-11'),
      financeNetWorthReportSchema,
    );
    await expectSchema(
      await request('GET', '/finance/reports/month-projection?month=2026-11'),
      financeMonthProjectionSchema,
    );
    await expectSchema(
      await request('GET', '/finance/reports/top-expenses?from=2026-11-01&to=2026-11-30'),
      financeTopExpensesReportSchema,
    );
    await expectSchema(
      await request('GET', '/finance/reports/cash-flow?from=2026-11-14&to=2027-01-31'),
      financeCashFlowReportSchema,
    );
    await expectSchema(
      await request('GET', '/finance/overview?month=2026-11'),
      financeOverviewSchema,
    );
  });

  it('a importação devolve a prévia e o lote pelos schemas do contrato (2.9)', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const category = api.addFinanceCategory('Mercado', 'expense');

    const csv = ['Data;Descrição;Valor', '05/11/2026;Mercado;-45,90'].join('\n');
    const form = new FormData();
    form.set('accountId', account.id);
    form.set('format', 'csv');
    form.set(
      'mapping',
      JSON.stringify({
        separator: ';',
        decimal: 'comma',
        dateFormat: 'DD/MM/AAAA',
        headerRows: 1,
        dateColumn: 0,
        descriptionColumn: 1,
        amountColumn: 2,
      }),
    );
    form.set('file', new File([csv], 'extrato.csv', { type: 'text/csv' }));
    const previewResponse = await fetch('/api/v1/finance/imports/preview', {
      method: 'POST',
      headers: { 'X-Cupula-Request': '1' },
      body: form,
    });
    const preview = (await expectSchema(previewResponse, financeImportPreviewSchema)) as {
      previewToken: string;
    };

    const commit = await request('POST', '/finance/imports/commit', {
      previewToken: preview.previewToken,
      rows: [{ line: 2, include: true, categoryId: category.id }],
    });
    const batch = (await expectSchema(commit, financeImportBatchSchema)) as { id: string };
    await expectSchema(
      await request('DELETE', `/finance/imports/${batch.id}`),
      financeDeleteResultSchema,
    );
  });
});

describe('fake-api: orçamento com padrão e ajuste do mês (fase 5, 2.6)', () => {
  it('publica defaultCents e monthCents, e o ajuste vence o padrão', async () => {
    const api = new FakeApi().install();
    const food = api.addFinanceCategory('Alimentação', 'expense');
    const market = api.addFinanceCategory('Mercado', 'expense', { parentId: food.id });
    const account = api.addFinanceAccount('Nubank', 'checking');
    api.addFinanceBudget(food.id, 80_000, { startMonth: '2026-11' });
    api.addFinanceTransaction('Feira', {
      accountId: account.id,
      categoryId: market.id,
      kind: 'expense',
      amountCents: 65_000,
      day: '2026-11-05',
    });

    const november = await request('GET', '/finance/budgets/2026-11');
    const body = (await november.json()) as {
      items: {
        categoryId: string;
        budgetCents: number;
        defaultCents: number | null;
        monthCents: number | null;
        spentCents: number;
        percent: number;
        thresholdReached: 80 | 100 | null;
      }[];
    };
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      categoryId: food.id,
      budgetCents: 80_000,
      defaultCents: 80_000,
      monthCents: null,
      spentCents: 65_000,
      percent: 81.25,
      thresholdReached: 80,
    });

    await request('PUT', `/finance/budgets/2026-11/${food.id}`, { amountCents: 100_000 });
    const adjusted = (await (await request('GET', '/finance/budgets/2026-11')).json()) as {
      items: { budgetCents: number; defaultCents: number | null; monthCents: number | null }[];
    };
    expect(adjusted.items[0]).toMatchObject({
      budgetCents: 100_000,
      defaultCents: 80_000,
      monthCents: 100_000,
    });

    await request('PUT', `/finance/budgets/2026-11/${food.id}`, { amountCents: null });
    const restored = (await (await request('GET', '/finance/budgets/2026-11')).json()) as {
      items: { budgetCents: number; defaultCents: number | null; monthCents: number | null }[];
    };
    expect(restored.items[0]).toMatchObject({
      budgetCents: 80_000,
      defaultCents: 80_000,
      monthCents: null,
    });

    const other = api.addFinanceCategory('Transporte', 'expense');
    api.addFinanceTransaction('Ônibus', {
      accountId: account.id,
      categoryId: other.id,
      kind: 'expense',
      amountCents: 5_000,
      day: '2026-11-05',
    });
    const withSpendOnly = (await (await request('GET', '/finance/budgets/2026-11')).json()) as {
      items: { categoryId: string }[];
      totalSpentCents: number;
    };
    expect(withSpendOnly.items.map((item) => item.categoryId)).toEqual([food.id]);
    expect(withSpendOnly.totalSpentCents).toBe(65_000);
  });
});

describe('fake-api: total do orçamento com mãe e filha (fase 5, 2.6)', () => {
  it('conta a filha orçada uma vez só, dentro da mãe orçada', async () => {
    const api = new FakeApi().install();
    const home = api.addFinanceCategory('Casa', 'expense');
    const market = api.addFinanceCategory('Mercado', 'expense', { parentId: home.id });
    const account = api.addFinanceAccount('Nubank', 'checking');
    api.addFinanceBudget(home.id, 100_000, { startMonth: '2026-11' });
    api.addFinanceBudget(market.id, 30_000, { startMonth: '2026-11' });
    api.addFinanceTransaction('Feira', {
      accountId: account.id,
      categoryId: market.id,
      kind: 'expense',
      amountCents: 20_000,
      day: '2026-11-05',
    });

    const response = await request('GET', '/finance/budgets/2026-11');
    const body = (await response.json()) as {
      items: { categoryId: string; budgetCents: number; spentCents: number }[];
      totalBudgetCents: number;
      totalSpentCents: number;
    };
    const byId = new Map(body.items.map((item) => [item.categoryId, item]));
    expect(byId.get(home.id)).toMatchObject({ budgetCents: 100_000, spentCents: 20_000 });
    expect(byId.get(market.id)).toMatchObject({ budgetCents: 30_000, spentCents: 20_000 });
    expect(body.totalBudgetCents).toBe(100_000);
    expect(body.totalSpentCents).toBe(20_000);
  });
});

describe('fake-api: recorrência financeira no último dia do mês (fase 5, 2.5)', () => {
  async function nextOccurrences(api: FakeApi, recurrenceId: string): Promise<string[]> {
    const response = await request('GET', `/finance/recurrences/${recurrenceId}`);
    return ((await response.json()) as { nextOccurrences: string[] }).nextOccurrences;
  }

  it('a mensal do dia 30 cai em 28 de fevereiro, e a do dia 29 também', async () => {
    const api = new FakeApi().install();
    api.now = Date.UTC(2026, 0, 1, 12);
    const account = api.addFinanceAccount('Nubank', 'checking');
    const thirty = api.addFinanceRecurrence('Aluguel', {
      accountId: account.id,
      startDay: '2026-01-15',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=30',
    });
    expect((await nextOccurrences(api, thirty.id)).slice(0, 3)).toEqual([
      '2026-01-30',
      '2026-02-28',
      '2026-03-30',
    ]);

    const twentyNine = api.addFinanceRecurrence('Internet', {
      accountId: account.id,
      startDay: '2026-01-29',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=29',
    });
    expect((await nextOccurrences(api, twentyNine.id)).slice(0, 3)).toEqual([
      '2026-01-29',
      '2026-02-28',
      '2026-03-29',
    ]);
  });

  it('a anual de 29 de fevereiro cai em 28 no ano comum', async () => {
    const api = new FakeApi().install();
    api.now = Date.UTC(2024, 0, 1, 12);
    const account = api.addFinanceAccount('Nubank', 'checking');
    const recurrence = api.addFinanceRecurrence('Seguro', {
      accountId: account.id,
      startDay: '2023-06-01',
      rrule: 'FREQ=YEARLY;BYMONTHDAY=29;BYMONTH=2',
    });
    expect(await nextOccurrences(api, recurrence.id)).toEqual(['2024-02-29', '2025-02-28']);
  });
});

describe('fake-api: fatura da visão geral com o cartão dono (fase 5, 7.1)', () => {
  it('traz accountId e accountName e não põe fatura nos próximos vencimentos', async () => {
    const api = new FakeApi().install();
    api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 200_000 });
    const card = api.addFinanceAccount('Visa', 'credit_card', {
      closingDay: 3,
      dueDay: 10,
      position: 1,
    });
    api.addFinanceTransaction('Mercado', {
      accountId: card.id,
      kind: 'expense',
      amountCents: 10_000,
      day: '2026-11-02',
    });

    const response = await request('GET', '/finance/overview?month=2026-11');
    const body = (await response.json()) as {
      today: string;
      statements: {
        month: string;
        accountId: string;
        accountName: string;
        totalCents: number;
      }[];
      upcomingBills: { description: string }[];
    };
    expect(body.today).toBe('2026-11-13');
    expect(body.statements).toHaveLength(1);
    expect(body.statements[0]).toMatchObject({
      month: '2026-11',
      accountId: card.id,
      accountName: 'Visa',
      totalCents: 10_000,
    });
    expect(body.upcomingBills.map((bill) => bill.description)).not.toContain('Fatura Visa');
  });

  it('a fatura do mês atual aparece zerada; a seguinte, só se tiver movimento', async () => {
    const api = new FakeApi().install();
    const card = api.addFinanceAccount('Visa', 'credit_card', { closingDay: 3, dueDay: 10 });
    api.addFinanceTransaction('Mercado', {
      accountId: card.id,
      kind: 'expense',
      amountCents: 10_000,
      day: '2026-11-05',
    });

    const body = (await (await request('GET', '/finance/overview')).json()) as {
      statements: { month: string; totalCents: number }[];
    };
    expect(body.statements.map((item) => item.month)).toEqual(['2026-11', '2026-12']);
    expect(body.statements[0]?.totalCents).toBe(0);
    expect(body.statements[1]?.totalCents).toBe(10_000);
  });
});

describe('fake-api: exportação CSV como o servidor (fase 5, 2.9)', () => {
  it('traz BOM, o cabeçalho do servidor, decimal vírgula e neutraliza fórmula', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const market = api.addFinanceCategory('Mercado', 'expense');
    const salary = api.addFinanceCategory('Salário', 'income');
    api.addFinanceTransaction('Mercado', {
      accountId: account.id,
      categoryId: market.id,
      kind: 'expense',
      amountCents: 4_590,
      day: '2026-11-05',
    });
    api.addFinanceTransaction('Bônus', {
      accountId: account.id,
      categoryId: salary.id,
      kind: 'income',
      amountCents: 1_234_567,
      day: '2026-11-06',
    });
    api.addFinanceTransaction('=HYPERLINK("http://x")', {
      accountId: account.id,
      categoryId: market.id,
      kind: 'expense',
      amountCents: 1_000,
      day: '2026-11-07',
      note: '@import',
    });

    const filtered = await request(
      'GET',
      '/finance/transactions/export.csv?from=2026-11-01&to=2026-11-30&q=mercado',
    );
    expect(filtered.status).toBe(200);
    expect(filtered.headers.get('Content-Disposition')).toContain('attachment');
    const bytes = new Uint8Array(await filtered.clone().arrayBuffer());
    expect([bytes[0], bytes[1], bytes[2]]).toEqual([0xef, 0xbb, 0xbf]);
    const filteredText = await filtered.text();
    const filteredLines = filteredText.split('\r\n');
    expect(filteredLines[0]).toBe('Data;Descrição;Categoria;Conta;Tipo;Valor;Situação;Nota');
    expect(filteredLines.filter((line) => line !== '')).toHaveLength(2);
    expect(filteredLines[1]).toBe('2026-11-05;Mercado;Mercado;Nubank;Despesa;45,90;Efetivado;');

    const all = await request(
      'GET',
      '/finance/transactions/export.csv?from=2026-11-01&to=2026-11-30',
    );
    const text = await all.text();
    expect(text).toContain(';12.345,67;');
    expect(text).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(text).toContain("'@import");
  });
});

describe('fake-api: desfazer o lançamento (fase 5, I8)', () => {
  it('grava a atividade com o tipo do retrato e o desfazer devolve o lançamento', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const category = api.addFinanceCategory('Mercado', 'expense');
    const transaction = api.addFinanceTransaction('Mercado', {
      accountId: account.id,
      categoryId: category.id,
      amountCents: 4_590,
      day: '2026-11-05',
    });

    const deleted = await request('DELETE', `/finance/transactions/${transaction.id}`);
    expect(deleted.status).toBe(200);
    expect(api.financeTransactions[0]?.deletedAt).not.toBeNull();

    const activity = await request('GET', '/activity?limit=10');
    const page = (await activity.json()) as {
      items: { id: string; action: string; entityType: string; entityId: string }[];
    };
    const entry = page.items.find(
      (item) =>
        item.action === 'delete' &&
        item.entityId === transaction.id &&
        item.entityType === 'finance_transaction_edit',
    );
    if (entry === undefined) {
      throw new Error(
        'O fake não gravou a exclusão com `finance_transaction_edit`, como o serviço.',
      );
    }

    const undone = await request('POST', `/activity/${entry.id}/undo`);
    expect(undone.status).toBe(200);
    expect(api.financeTransactions[0]?.deletedAt).toBeNull();
    const list = (await (
      await request('GET', '/finance/transactions?from=2026-11-01&to=2026-11-30')
    ).json()) as { items: { id: string }[] };
    expect(list.items.map((item) => item.id)).toContain(transaction.id);
  });
});

describe('fake-api: desfazer da recorrência (fase 5, I8)', () => {
  it('a recorrência excluída volta viva pelo log de atividades', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const recurrence = api.addFinanceRecurrence('Aluguel', {
      accountId: account.id,
      amountCents: 150_000,
      startDay: '2026-11-05',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
    });

    const deleted = await request('DELETE', `/finance/recurrences/${recurrence.id}`);
    expect(deleted.status).toBe(200);
    expect(api.financeRecurrences[0]?.deletedAt).not.toBeNull();
    const empty = (await (await request('GET', '/finance/recurrences')).json()) as {
      items: unknown[];
    };
    expect(empty.items).toEqual([]);

    const activity = await request('GET', '/activity?limit=10');
    const page = (await activity.json()) as {
      items: { id: string; action: string; entityType: string; entityId: string }[];
    };
    const entry = page.items.find(
      (item) =>
        item.action === 'delete' &&
        item.entityType === 'finance_recurrence' &&
        item.entityId === recurrence.id,
    );
    if (entry === undefined) throw new Error('O fake não registrou a exclusão da recorrência.');

    const undone = await request('POST', `/activity/${entry.id}/undo`);
    expect(undone.status).toBe(200);
    expect(api.financeRecurrences[0]?.deletedAt).toBeNull();
    const list = (await (await request('GET', '/finance/recurrences')).json()) as {
      items: { id: string }[];
    };
    expect(list.items.map((item) => item.id)).toEqual([recurrence.id]);
  });
});

describe('fake-api: fatura e patrimônio como o servidor (REV-5-16 a 18)', () => {
  async function stateAt(
    api: FakeApi,
    cardId: string,
    statementMonth: string,
    day: string,
  ): Promise<string> {
    api.now = Date.parse(`${day}T15:00:00Z`);
    const response = await request('GET', `/finance/cards/${cardId}/statements/${statementMonth}`);
    return ((await response.json()) as FinanceStatementBody).state;
  }

  it('o estado da fatura segue paid → overdue → partial → closed → open (2.4)', async () => {
    const api = new FakeApi().install();
    const checking = api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 500_000 });
    const card = api.addFinanceAccount('Visa', 'credit_card', { closingDay: 3, dueDay: 10 });
    api.addFinanceTransaction('Mercado', {
      accountId: card.id,
      kind: 'expense',
      amountCents: 10_000,
      day: '2026-11-05',
    });
    const pay = (amountCents: number): void => {
      api.addFinanceTransaction('Pagamento da fatura', {
        accountId: checking.id,
        transferAccountId: card.id,
        kind: 'transfer',
        amountCents,
        day: '2026-12-02',
        statementMonth: '2026-12',
      });
    };

    expect(await stateAt(api, card.id, '2026-12', '2026-12-01')).toBe('open');
    expect(await stateAt(api, card.id, '2026-12', '2026-12-03')).toBe('open');
    expect(await stateAt(api, card.id, '2026-12', '2026-12-04')).toBe('closed');
    expect(await stateAt(api, card.id, '2026-12', '2026-12-11')).toBe('overdue');

    pay(5_000);
    expect(await stateAt(api, card.id, '2026-12', '2026-12-01')).toBe('partial');
    expect(await stateAt(api, card.id, '2026-12', '2026-12-11')).toBe('overdue');

    pay(5_000);
    expect(await stateAt(api, card.id, '2026-12', '2026-12-11')).toBe('paid');

    expect(await stateAt(api, card.id, '2027-05', '2027-05-03')).toBe('open');
    expect(await stateAt(api, card.id, '2027-05', '2027-05-04')).toBe('closed');
  });

  it('as parcelas mantêm o dia da compra e uma fatura por mês, com o mês explícito (2.4)', async () => {
    const api = new FakeApi().install();
    const card = api.addFinanceAccount('Visa', 'credit_card', { closingDay: 3, dueDay: 10 });
    const category = api.addFinanceCategory('Compras', 'expense');
    const notebook = await request('POST', '/finance/transactions', {
      kind: 'expense',
      day: '2026-11-05',
      amountCents: 100_000,
      accountId: card.id,
      categoryId: category.id,
      description: 'Notebook',
      installmentCount: 3,
    });
    expect(notebook.status).toBe(201);
    const course = await request('POST', '/finance/transactions', {
      kind: 'expense',
      day: '2026-11-05',
      amountCents: 50_000,
      accountId: card.id,
      categoryId: category.id,
      description: 'Curso',
      installmentCount: 2,
      statementMonth: '2027-03',
    });
    expect(course.status).toBe(201);

    const response = await request('GET', '/finance/transactions?from=2026-11-01&to=2027-12-31');
    const list = (await response.json()) as {
      items: {
        description: string;
        day: string;
        statementMonth: string | null;
        amountCents: number;
        installmentIndex: number | null;
      }[];
    };
    const notebookItems = list.items
      .filter((item) => item.description === 'Notebook')
      .sort((a, b) => (a.installmentIndex ?? 0) - (b.installmentIndex ?? 0));
    expect(notebookItems.map((item) => [item.day, item.statementMonth, item.amountCents])).toEqual([
      ['2026-11-05', '2026-12', 33_334],
      ['2026-11-05', '2027-01', 33_333],
      ['2026-11-05', '2027-02', 33_333],
    ]);
    const courseItems = list.items
      .filter((item) => item.description === 'Curso')
      .sort((a, b) => (a.installmentIndex ?? 0) - (b.installmentIndex ?? 0));
    expect(courseItems.map((item) => item.statementMonth)).toEqual(['2027-03', '2027-04']);
  });

  it('a conta arquivada só sai do patrimônio a partir do dia seguinte ao arquivamento (2.2)', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Reserva', 'savings', {
      openingBalanceCents: 100_000,
      openingDay: '2026-09-10',
    });
    api.now = Date.parse('2026-11-20T15:00:00Z');
    const archived = await request('POST', `/finance/accounts/${account.id}/archive`);
    expect(archived.status).toBe(200);

    const response = await request('GET', '/finance/reports/net-worth?from=2026-08&to=2026-11');
    const report = (await response.json()) as {
      items: { month: string; balanceCents: number }[];
    };
    expect(report.items.map((item) => [item.month, item.balanceCents])).toEqual([
      ['2026-08', 0],
      ['2026-09', 100_000],
      ['2026-10', 100_000],
      ['2026-11', 100_000],
    ]);
  });
});

describe('fake-api: mover tarefa no grupo (parent, projeto, marco) (fase 6, 2.6)', () => {
  it('troca de marco, insere antes da referência e fecha o buraco no grupo antigo', async () => {
    const api = new FakeApi().install();
    const project = api.addProject('Reforma da cozinha');
    const demolicao = api.addProjectMilestone(project.id, 'Demolição', '2026-12-01');
    const instalacao = api.addProjectMilestone(project.id, 'Instalação', '2026-12-20');
    const first = api.addTask('Quebrar azulejo', {
      projectId: project.id,
      milestoneId: demolicao.id,
    });
    const second = api.addTask('Tirar armário', {
      projectId: project.id,
      milestoneId: demolicao.id,
    });
    const target = api.addTask('Ligar a tomada', {
      projectId: project.id,
      milestoneId: instalacao.id,
    });

    const response = await request('POST', `/tasks/${first.id}/move`, {
      baseRevision: first.revision,
      beforeId: target.id,
      milestoneId: instalacao.id,
    });
    expect(response.status).toBe(200);
    const moved = (await response.json()) as { milestoneId: string; revision: number };
    expect(moved.milestoneId).toBe(instalacao.id);
    expect(moved.revision).toBe(first.revision + 1);

    const oldGroup = await request('GET', `/projects/${project.id}/tasks`);
    const groups = (await oldGroup.json()) as {
      groups: { milestone: { id: string } | null; tasks: { id: string; position: number }[] }[];
    };
    const demolicaoTasks =
      groups.groups.find((group) => group.milestone?.id === demolicao.id)?.tasks ?? [];
    const instalacaoTasks =
      groups.groups.find((group) => group.milestone?.id === instalacao.id)?.tasks ?? [];
    expect(demolicaoTasks.map((task) => [task.id, task.position])).toEqual([[second.id, 0]]);
    expect(instalacaoTasks.map((task) => task.id)).toEqual([first.id, target.id]);
    expect(instalacaoTasks.map((task) => task.position)).toEqual([0, 1]);
  });

  it('recusa referência que está em outro grupo e marco sem projeto', async () => {
    const api = new FakeApi().install();
    const project = api.addProject('Reforma da cozinha');
    const demolicao = api.addProjectMilestone(project.id, 'Demolição', '2026-12-01');
    const instalacao = api.addProjectMilestone(project.id, 'Instalação', '2026-12-20');
    const first = api.addTask('Quebrar azulejo', {
      projectId: project.id,
      milestoneId: demolicao.id,
    });
    const sibling = api.addTask('Tirar armário', {
      projectId: project.id,
      milestoneId: demolicao.id,
    });

    const wrongGroup = await request('POST', `/tasks/${first.id}/move`, {
      baseRevision: first.revision,
      beforeId: sibling.id,
      milestoneId: instalacao.id,
    });
    expect(wrongGroup.status).toBe(400);

    const loose = api.addTask('Lavar roupa');
    const noProject = await request('POST', `/tasks/${loose.id}/move`, {
      baseRevision: loose.revision,
      beforeId: null,
      milestoneId: instalacao.id,
    });
    expect(noProject.status).toBe(400);
  });
});

describe('fake-api: listas pessoais escondem nota de cúpula (fase 6, 4.5)', () => {
  it('a árvore, favoritos, recentes, caixa de entrada e lixeira só trazem páginas pessoais', async () => {
    const api = new FakeApi().install();
    const cupola = api.addCupola('Casa');
    const personal = api.addPage('Ideias');
    api.addPage('Favorita', { favorite: true });
    const favorite = api.pages.find((page) => page.title === 'Favorita');
    if (favorite === undefined) throw new Error('Página favorita ausente.');
    favorite.contentUpdatedAt = api.now;
    api.addPage('Caixa', { inbox: true });
    const trashed = api.addPage('Lixo');
    const trashedRecord = api.pages.find((page) => page.id === trashed.id);
    if (trashedRecord === undefined) throw new Error('Página da lixeira ausente.');
    trashedRecord.deletedAt = api.now;

    const note = api.addPage('Nota do projeto');
    const noteRecord = api.pages.find((page) => page.id === note.id);
    if (noteRecord === undefined) throw new Error('Nota do projeto ausente.');
    noteRecord.cupolaId = cupola.id;
    noteRecord.isFavorite = true;
    noteRecord.inboxedAt = api.now;
    noteRecord.contentUpdatedAt = api.now;

    const tree = (await (await request('GET', '/pages')).json()) as {
      items: { id: string }[];
    };
    expect(tree.items.map((item) => item.id)).not.toContain(note.id);
    expect(tree.items.map((item) => item.id)).toContain(personal.id);

    const favorites = (await (await request('GET', '/pages/favorites')).json()) as {
      items: { id: string; title: string }[];
    };
    expect(favorites.items.map((item) => item.title)).toEqual(['Favorita']);

    const recent = (await (await request('GET', '/pages/recent')).json()) as {
      items: { id: string; title: string }[];
    };
    expect(recent.items.map((item) => item.title)).not.toContain('Nota do projeto');

    const inbox = (await (await request('GET', '/pages/inbox')).json()) as {
      items: { id: string; title: string }[];
    };
    expect(inbox.items.map((item) => item.title)).toEqual(['Caixa']);

    const trash = (await (await request('GET', '/pages/trash')).json()) as {
      items: { id: string }[];
    };
    expect(trash.items.map((item) => item.id)).toEqual([trashed.id]);
  });

  it('o detalhe do projeto devolve o papel real na cúpula, não owner fixo', async () => {
    const api = new FakeApi().install();
    const cupola = api.addCupola('Casa');
    const page = api.addPage('Nota da reforma');
    const noteRecord = api.pages.find((item) => item.id === page.id);
    if (noteRecord === undefined) throw new Error('Nota ausente.');
    noteRecord.cupolaId = cupola.id;
    const project = api.addProject('Reforma da cozinha', {
      cupolaId: cupola.id,
      pageId: page.id,
    });
    const member = api.cupolaMembers.find((item) => item.cupolaId === cupola.id);
    if (member === undefined) throw new Error('Membro ausente.');

    member.role = 'editor';
    const asEditor = (await (await request('GET', `/projects/${project.id}`)).json()) as {
      note: { myRole: string } | null;
    };
    expect(asEditor.note?.myRole).toBe('editor');

    member.role = 'viewer';
    const asViewer = (await (await request('GET', `/projects/${project.id}`)).json()) as {
      note: { myRole: string } | null;
    };
    expect(asViewer.note?.myRole).toBe('viewer');
  });
});

describe('fake-api: desfazer meta e lugar com ligação ao sonho (revisão da fase 9)', () => {
  async function deleteEntry(entityType: string, entityId: string): Promise<ActivityItem> {
    const page = (await (await request('GET', '/activity?limit=50')).json()) as {
      items: ActivityItem[];
    };
    const entry = page.items.find(
      (item) =>
        item.action === 'delete' && item.entityType === entityType && item.entityId === entityId,
    );
    if (entry === undefined) throw new Error(`O fake não registrou ${entityType}.`);
    return entry;
  }

  it('a meta excluída grava goal_delete e o desfazer religa a ligação do sonho', async () => {
    const api = new FakeApi().install();
    const dream = api.addDream('Casa de pedra');
    const goal = api.addGoal('Juntar a entrada');
    const linked = await request('POST', `/dreams/${dream.id}/links`, {
      targetType: 'goal',
      targetId: goal.id,
    });
    expect(linked.status).toBe(200);
    expect(api.dreamLinks).toHaveLength(1);

    expect((await request('DELETE', `/goals/${goal.id}`)).status).toBe(200);
    expect(api.dreamLinks[0]?.deletedAt).not.toBeNull();

    const entry = await deleteEntry('goal_delete', goal.id);
    expect((await request('POST', `/activity/${entry.id}/undo`)).status).toBe(200);

    expect(api.goals.find((item) => item.id === goal.id)?.deletedAt).toBeNull();
    expect(api.dreamLinks[0]?.deletedAt).toBeNull();
  });

  it('o lugar excluído grava travel_place_delete e o desfazer religa a ligação do sonho', async () => {
    const api = new FakeApi().install();
    const dream = api.addDream('Casa de pedra');
    const place = api.addTravelPlace('Sintra', { city: 'Sintra', country: 'Portugal' });
    const linked = await request('POST', `/dreams/${dream.id}/links`, {
      targetType: 'travel_place',
      targetId: place.id,
    });
    expect(linked.status).toBe(200);
    expect(api.dreamLinks).toHaveLength(1);

    expect((await request('DELETE', `/travel/places/${place.id}`)).status).toBe(200);
    expect(api.dreamLinks[0]?.deletedAt).not.toBeNull();

    const entry = await deleteEntry('travel_place_delete', place.id);
    expect((await request('POST', `/activity/${entry.id}/undo`)).status).toBe(200);

    expect(api.travelPlaces.find((item) => item.id === place.id)?.deletedAt).toBeNull();
    expect(api.dreamLinks[0]?.deletedAt).toBeNull();
  });
});

describe('fake-api: gasto do mês da Início pelo mês da fatura (10.5)', () => {
  async function homeFinance(): Promise<{ month: string; spentCents: number }> {
    return (await (await request('GET', '/home/finance')).json()) as {
      month: string;
      spentCents: number;
    };
  }

  it('compra no cartão antes e depois do fechamento segue o mês da fatura', async () => {
    const api = new FakeApi().install();
    api.now = Date.UTC(2027, 2, 9, 15);
    const card = api.addFinanceAccount('Visa', 'credit_card', { closingDay: 3, dueDay: 10 });
    const checking = api.addFinanceAccount('Conta', 'checking');
    api.addFinanceTransaction('Antes do fechamento', {
      accountId: card.id,
      amountCents: 10_000,
      day: '2027-03-03',
    });
    api.addFinanceTransaction('Depois do fechamento', {
      accountId: card.id,
      amountCents: 20_000,
      day: '2027-03-10',
    });
    api.addFinanceTransaction('Feira', {
      accountId: checking.id,
      amountCents: 7_000,
      day: '2027-03-04',
    });

    const body = await homeFinance();

    expect(body.month).toBe('2027-03');
    expect(body.spentCents).toBe(17_000);

    const report = (await (
      await request('GET', '/finance/reports/income-expense?months=3')
    ).json()) as { items: { month: string; expenseCents: number }[] };
    expect(report.items.find((item) => item.month === '2027-03')?.expenseCents).toBe(17_000);

    const overview = (await (await request('GET', '/finance/overview?month=2027-03')).json()) as {
      expenseCents: number;
    };
    expect(overview.expenseCents).toBe(body.spentCents);
  });

  it('compra do mês anterior com fatura no mês atual conta no mês atual', async () => {
    const api = new FakeApi().install();
    api.now = Date.UTC(2027, 2, 9, 15);
    const card = api.addFinanceAccount('Visa', 'credit_card', { closingDay: 3, dueDay: 10 });
    api.addFinanceTransaction('Passagem', {
      accountId: card.id,
      amountCents: 15_000,
      day: '2027-02-20',
    });

    const body = await homeFinance();

    expect(body.month).toBe('2027-03');
    expect(body.spentCents).toBe(15_000);
  });
});

describe('feed do fake no dia local do usuário (America/Sao_Paulo)', () => {
  const SP = 'America/Sao_Paulo';
  const DAY = '2026-11-15';
  const FROM = Date.UTC(2026, 10, 15, 3);
  const TO = Date.UTC(2026, 10, 16, 3);

  interface FeedItem {
    readonly title: string;
    readonly start: number;
    readonly end: number;
    readonly allDay: boolean;
    readonly timeZone: string;
    readonly occurrenceAt: number;
  }

  async function feedOf(source: string, from = FROM, to = TO): Promise<FeedItem[]> {
    const response = await request('GET', `/agenda/feed?from=${from}&to=${to}&sources=${source}`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: FeedItem[] };
    return body.items;
  }

  it('traz cada hábito uma vez só, à meia-noite local', async () => {
    const api = new FakeApi().install();
    api.now = Date.UTC(2026, 10, 15, 15);
    for (const title of ['Beber água', 'Ler 20 páginas', 'Caminhar no parque']) {
      api.addHabit(title, { startDay: '2026-11-01' });
    }

    const items = await feedOf('habits');

    expect(items.map((item) => item.title).sort()).toEqual([
      'Beber água',
      'Caminhar no parque',
      'Ler 20 páginas',
    ]);
    for (const item of items) {
      expect(item.start).toBe(FROM);
      expect(item.end).toBe(TO);
      expect(item.timeZone).toBe(SP);
      expect(item.allDay).toBe(true);
    }
  });

  it('cobra só o vencimento do dia local, à meia-noite local', async () => {
    const api = new FakeApi().install();
    api.now = Date.UTC(2026, 10, 15, 15);
    const account = api.addFinanceAccount('Conta', 'checking');
    api.addFinanceTransaction('Conta de luz', {
      accountId: account.id,
      amountCents: 12_000,
      day: DAY,
      status: 'planned',
    });
    api.addFinanceTransaction('Internet', {
      accountId: account.id,
      amountCents: 9_000,
      day: '2026-11-16',
      status: 'planned',
    });

    const items = await feedOf('finance');

    expect(items.map((item) => item.title)).toEqual(['Conta de luz']);
    expect(items[0]?.start).toBe(FROM);
    expect(items[0]?.end).toBe(TO);
    expect(items[0]?.timeZone).toBe(SP);
  });

  it('põe a tarefa de dia inteiro nos limites do dia local', async () => {
    const api = new FakeApi().install();
    api.now = Date.UTC(2026, 10, 15, 15);
    api.addTask('Tarefa de hoje', { dueDate: DAY });
    api.addTask('Tarefa de amanhã', { dueDate: '2026-11-16' });

    const items = await feedOf('tasks');

    expect(items.map((item) => item.title)).toEqual(['Tarefa de hoje']);
    expect(items[0]?.start).toBe(FROM);
    expect(items[0]?.occurrenceAt).toBe(FROM);
    expect(items[0]?.end).toBe(TO);
    expect(items[0]?.timeZone).toBe(SP);
    expect(items[0]?.allDay).toBe(true);
  });

  it('começa o dia à uma da manhã quando o horário de verão pula a meia-noite', async () => {
    const api = new FakeApi().install();
    api.now = Date.UTC(2026, 8, 6, 15);
    api.settings = {
      ...api.settings,
      calendar: { ...api.settings.calendar, timeZone: 'America/Santiago' },
    };
    api.addHabit('Beber água', { startDay: '2026-09-01' });
    const from = Date.UTC(2026, 8, 6, 4);
    const to = Date.UTC(2026, 8, 7, 3);

    const items = await feedOf('habits', from, to);

    expect(items).toHaveLength(1);
    expect(items[0]?.start).toBe(from);
    expect(items[0]?.end).toBe(to);
  });

  it('põe o marco do projeto nos limites do dia local', async () => {
    const api = new FakeApi().install();
    api.now = Date.UTC(2026, 10, 15, 15);
    const project = api.addProject('Reforma da varanda', { dueDay: DAY });
    api.addProjectMilestone(project.id, 'Piso instalado', '2026-11-16');

    const items = await feedOf('projects');

    expect(items.map((item) => item.title)).toEqual(['Reforma da varanda']);
    expect(items[0]?.start).toBe(FROM);
    expect(items[0]?.end).toBe(TO);
    expect(items[0]?.timeZone).toBe(SP);
    expect(items[0]?.allDay).toBe(true);
  });
});

describe('fake-api: revogar cliente recusa os pedidos pendentes dele (PR #41, R3)', () => {
  it('pedido pendente do cliente revogado vira rejected; o de outro cliente continua pendente', async () => {
    const api = new FakeApi().install();
    const quem = api.addAiClient('Claude Code', 'write');
    const outro = api.addAiClient('Outro cliente', 'write');
    const pedidoDoQuem = api.addAiApproval({
      clientId: quem.id,
      tool: 'apagar_nota',
      summary: 'Apagar a nota "Lista"',
    });
    const pedidoDoOutro = api.addAiApproval({
      clientId: outro.id,
      tool: 'apagar_nota',
      summary: 'Apagar a nota "Outra"',
    });
    const revogado = await request('POST', `/ai/clients/${quem.id}/revoke`);
    expect(revogado.ok).toBe(true);
    const lista = (await (await request('GET', '/ai/approvals')).json()) as {
      items: { id: string; status: string }[];
    };
    const status = new Map(lista.items.map((item) => [item.id, item.status]));
    expect(status.get(pedidoDoQuem.id)).toBe('rejected');
    expect(status.get(pedidoDoOutro.id)).toBe('pending');
  });
});

describe('fake-api: revogar cliente lê as notificações dos pedidos recusados e some com a prévia (PR #41, R4)', () => {
  it('revogar marca como lidas as notificações dos pedidos recusados e deixa as outras não lidas', async () => {
    const api = new FakeApi().install();
    const quem = api.addAiClient('Claude Code', 'write');
    const outro = api.addAiClient('Outro cliente', 'write');
    const pedidoDoQuem = api.addAiApproval({
      clientId: quem.id,
      tool: 'apagar_nota',
      summary: 'Apagar a nota "Lista"',
    });
    const pedidoDoOutro = api.addAiApproval({
      clientId: outro.id,
      tool: 'apagar_nota',
      summary: 'Apagar a nota "Outra"',
    });
    await request('POST', `/ai/clients/${quem.id}/revoke`);
    const lido = (id: string): boolean => {
      const notificacao = api.notifications.find(
        (item) => item.link === `/ia/pedidos?pedido=${id}`,
      );
      return notificacao !== undefined && notificacao.readAt !== null;
    };
    expect(lido(pedidoDoQuem.id)).toBe(true);
    expect(lido(pedidoDoOutro.id)).toBe(false);
  });

  it('pedido que não está mais pendente não volta com prévia na lista', async () => {
    const api = new FakeApi().install();
    const cliente = api.addAiClient('Claude Code', 'write');
    const preview = { fields: [{ key: 'titulo' as const, value: 'Reunião' }] };
    const aberto = api.addAiApproval({
      clientId: cliente.id,
      tool: 'editar_evento',
      summary: 'Editar a reunião',
      preview,
    });
    const executado = api.addAiApproval({
      clientId: cliente.id,
      tool: 'editar_evento',
      summary: 'Editar a reunião antiga',
      status: 'executed',
      preview,
    });
    const lista = (await (await request('GET', '/ai/approvals')).json()) as {
      items: { id: string; preview?: unknown }[];
    };
    expect(lista.items.find((item) => item.id === aberto.id)?.preview).toBeDefined();
    expect(lista.items.find((item) => item.id === executado.id)?.preview).toBeUndefined();
  });

  it('revogar tira a prévia do pedido recusado', async () => {
    const api = new FakeApi().install();
    const cliente = api.addAiClient('Claude Code', 'write');
    const pedido = api.addAiApproval({
      clientId: cliente.id,
      tool: 'editar_evento',
      summary: 'Editar a reunião',
      preview: { fields: [{ key: 'titulo' as const, value: 'Reunião' }] },
    });
    await request('POST', `/ai/clients/${cliente.id}/revoke`);
    const lista = (await (await request('GET', '/ai/approvals')).json()) as {
      items: { id: string; status: string; preview?: unknown }[];
    };
    const recusado = lista.items.find((item) => item.id === pedido.id);
    expect(recusado?.status).toBe('rejected');
    expect(recusado?.preview).toBeUndefined();
  });
});
