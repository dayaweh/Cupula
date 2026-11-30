import { describe, expect, it } from 'vitest';
import { pageSummarySchema } from '@cupula/contracts';
import { FakeApi } from '../test/fake-api.ts';
import { apiRequest } from './client.ts';
import { listFocus } from './focus.ts';
import {
  completeReview,
  getPendingReview,
  getReview,
  getReviewSummary,
  listReviews,
  skipReview,
} from './reviews.ts';

function setup(): FakeApi {
  return new FakeApi().install();
}

describe('cliente da Revisão: leitura', () => {
  it('de segunda a sábado a pendência é a semana anterior', async () => {
    const api = setup();
    api.now = Date.UTC(2026, 10, 13, 15, 0);

    await expect(getPendingReview()).resolves.toEqual({ weekStart: '2026-11-02' });
  });

  it('no domingo a pendência é a semana corrente', async () => {
    const api = setup();
    api.now = Date.UTC(2026, 10, 15, 12, 0);

    await expect(getPendingReview()).resolves.toEqual({ weekStart: '2026-11-09' });
  });

  it('revisão já feita ou pulada deixa de estar pendente e o cliente lê 204 como null', async () => {
    const api = setup();
    api.weeklyReviews.push({
      id: api.id(),
      weekStart: '2026-11-02',
      status: 'skipped',
      pageId: null,
      answers: {},
      highlight: null,
      completedAt: null,
      revision: 1,
    });

    await expect(getPendingReview()).resolves.toBeNull();
  });

  it('lista as revisões do ano em ordem de semana', async () => {
    const api = setup();
    api.weeklyReviews.push(
      {
        id: api.id(),
        weekStart: '2026-11-09',
        status: 'done',
        pageId: null,
        answers: {},
        highlight: null,
        completedAt: api.now,
        revision: 1,
      },
      {
        id: api.id(),
        weekStart: '2026-11-02',
        status: 'skipped',
        pageId: null,
        answers: {},
        highlight: null,
        completedAt: null,
        revision: 1,
      },
      {
        id: api.id(),
        weekStart: '2025-12-22',
        status: 'done',
        pageId: null,
        answers: {},
        highlight: null,
        completedAt: api.now,
        revision: 1,
      },
    );

    const list = await listReviews('2026');

    expect(list.items.map((item) => item.weekStart)).toEqual(['2026-11-02', '2026-11-09']);
  });

  it('semana inexistente responde 404 no detalhe', async () => {
    setup();

    await expect(getReview('2026-10-19')).rejects.toMatchObject({ status: 404 });
  });

  it('o resumo traz números, humor de 7 pontos, dinheiro, metas, sonhos, viagens e foco', async () => {
    const api = setup();
    const account = api.addFinanceAccount('Conta', 'checking');
    const category = api.addFinanceCategory('Mercado', 'expense');
    api.addFinanceBudget(category.id, 50_000, { startMonth: '2026-11' });
    api.addFinanceTransaction('Feira', {
      accountId: account.id,
      categoryId: category.id,
      amountCents: 4_000,
      day: '2026-11-04',
    });
    const task = api.addTask('Enviar proposta', { dueDate: '2026-11-04' });
    const done = api.tasks.find((item) => item.id === task.id);
    if (done !== undefined) {
      done.status = 'done';
      done.completedAt = Date.UTC(2026, 10, 4, 10, 0);
    }
    api.addTask('Atrasada', { dueDate: '2026-11-05' });
    const habit = api.addHabit('Alongar', { startDay: '2026-11-01' });
    api.addHabitLog(habit.id, '2026-11-03', 1);
    api.addHabitLog(habit.id, '2026-11-04', 1);
    api.journalDays.push({
      id: api.id(),
      day: '2026-11-04',
      pageId: null,
      mood: 4,
      starred: false,
      highlight: null,
      createdAt: api.now,
      updatedAt: api.now,
    });
    api.journalDays.push({
      id: api.id(),
      day: '2026-11-06',
      pageId: null,
      mood: 2,
      starred: false,
      highlight: null,
      createdAt: api.now,
      updatedAt: api.now,
    });
    api.addGoal('Juntar a entrada', { dueDay: '2027-01-01' });
    const goal = api.goals[0];
    if (goal !== undefined) api.addGoalCheckin(goal.id, '2026-11-05', 10);
    api.addDream('Ver o mar', { status: 'realized', realized: { day: '2025-01-01', note: null } });
    const dream = api.dreams[0];
    if (dream !== undefined) dream.updatedAt = Date.UTC(2026, 10, 5, 12, 0);
    api.addTravelTrip('Lisboa', { startDay: '2026-11-03', endDay: '2026-11-10' });
    api.addTravelTrip('Chapada', { startDay: '2026-10-28', endDay: '2026-11-05' });
    api.addTravelTrip('Peru', { startDay: '2026-11-25', endDay: '2026-12-02' });
    const focusTask = api.addTask('Foco aberto', { dueDate: '2026-11-20' });
    api.taskFocus.push({
      id: api.id(),
      taskId: focusTask.id,
      weekStart: '2026-11-02',
    });

    const summary = await getReviewSummary('2026-11-02');

    expect(summary.weekStart).toBe('2026-11-02');
    expect(summary.weekEnd).toBe('2026-11-08');
    expect(summary.numbers).toEqual({
      tasksDone: 1,
      tasksOverdue: 1,
      habitMarks: 2,
      habitExpected: 7,
      events: 0,
      moodAverage: 3,
    });
    expect(summary.mood).toEqual([null, null, 4, null, 2, null, null]);
    expect(summary.money.weekSpentCents).toBe(4_000);
    expect(summary.money.monthSpentCents).toBe(4_000);
    expect(summary.money.monthBudgetCents).toBe(50_000);
    expect(summary.money.topExpenses.map((item) => item.description)).toEqual(['Feira']);
    expect(summary.goals.map((item) => item.title)).toEqual(['Juntar a entrada']);
    expect(summary.dreams.map((item) => item.title)).toEqual(['Ver o mar']);
    expect(summary.trips).toHaveLength(3);
    expect(summary.trips.map((item) => item.moment)).toEqual(
      expect.arrayContaining(['started', 'ended', 'soon']),
    );
    expect(summary.focusLeft.map((item) => item.id)).toEqual([focusTask.id]);
  });

  it('sem dado na semana anterior a comparação vem nula', async () => {
    const api = setup();
    api.now = Date.UTC(2026, 10, 15, 12, 0);

    const summary = await getReviewSummary('2026-11-09');

    expect(summary.previous).toBeNull();
  });

  it('a comparação traz os cinco números da semana anterior', async () => {
    const api = setup();
    api.now = Date.UTC(2026, 10, 15, 12, 0);
    const account = api.addFinanceAccount('Conta', 'checking');
    const category = api.addFinanceCategory('Mercado', 'expense');
    api.addFinanceTransaction('Feira', {
      accountId: account.id,
      categoryId: category.id,
      amountCents: 2_500,
      day: '2026-11-04',
    });
    const task = api.addTask('Enviar proposta', { dueDate: '2026-11-04' });
    const done = api.tasks.find((item) => item.id === task.id);
    if (done !== undefined) {
      done.status = 'done';
      done.completedAt = Date.UTC(2026, 10, 4, 10, 0);
    }
    api.addTask('Atrasada', { dueDate: '2026-11-05' });
    const habit = api.addHabit('Alongar', { startDay: '2026-11-01' });
    api.addHabitLog(habit.id, '2026-11-03', 1);

    const summary = await getReviewSummary('2026-11-09');

    expect(summary.previous).toEqual({
      tasksDone: 1,
      tasksOverdue: 1,
      habitMarks: 1,
      events: 0,
      weekSpentCents: 2_500,
    });
  });
});

describe('cliente da Revisão: escrita', () => {
  it('concluir grava a revisão, cria a nota em "Revisões" e aplica o foco na semana seguinte', async () => {
    const api = setup();
    const manter = api.addTask('Manter o foco');
    const novo = api.addTask('Novo foco');

    const review = await completeReview('2026-11-02', {
      answers: { good: 'Semana calma.', highlight: 'A entrega saiu.' },
      keepFocus: [manter.id],
      newFocus: [novo.id],
    });

    expect(review.status).toBe('done');
    expect(review.highlight).toBe('A entrega saiu.');
    expect(review.pageId).not.toBeNull();
    const page = api.pages.find((item) => item.id === review.pageId);
    const collection = api.pages.find((item) => item.title === 'Revisões');
    expect(page?.title).toBe('Revisão: semana 45 (2 a 8 de nov. de 2026)');
    expect(page?.parentId).toBe(collection?.id);
    const focus = await listFocus('2026-11-09');
    expect(focus.items.map((item) => item.id)).toEqual([manter.id, novo.id]);
    await expect(getPendingReview()).resolves.toBeNull();
  });

  it('concluir de novo atualiza a mesma nota e as respostas', async () => {
    const api = setup();
    const first = await completeReview('2026-11-02', {
      answers: { good: 'Primeira versão.' },
    });
    const reopened = await getReview('2026-11-02');
    expect(reopened.answers).toEqual({ good: 'Primeira versão.' });

    const second = await completeReview('2026-11-02', {
      answers: { good: 'Versão revista.', highlight: 'Outro destaque.' },
    });

    expect(second.pageId).toBe(first.pageId);
    expect(second.answers).toEqual({ good: 'Versão revista.', highlight: 'Outro destaque.' });
    expect(second.highlight).toBe('Outro destaque.');
    expect(api.pages.filter((item) => item.title.startsWith('Revisão: '))).toHaveLength(1);
  });

  it('pular grava skipped sem nota e a semana pode ser feita depois', async () => {
    const api = setup();

    const skipped = await skipReview('2026-11-02');

    expect(skipped.status).toBe('skipped');
    expect(skipped.pageId).toBeNull();
    expect(api.pages.some((item) => item.title.startsWith('Revisão: '))).toBe(false);
    await expect(getPendingReview()).resolves.toBeNull();

    const done = await completeReview('2026-11-02', { answers: {} });
    expect(done.status).toBe('done');
    expect(done.pageId).not.toBeNull();
  });

  it('semana que não começa na segunda responde review_invalid_week', async () => {
    setup();

    await expect(completeReview('2026-11-03', { answers: {} })).rejects.toMatchObject({
      status: 400,
      code: 'review_invalid_week',
    });
    await expect(skipReview('2026-11-04')).rejects.toMatchObject({
      status: 400,
      code: 'review_invalid_week',
    });
  });

  it('semana futura responde review_future_week', async () => {
    setup();

    await expect(completeReview('2026-11-16', { answers: {} })).rejects.toMatchObject({
      status: 400,
      code: 'review_future_week',
    });
    await expect(getReview('2026-11-16')).rejects.toMatchObject({
      status: 400,
      code: 'review_future_week',
    });
  });

  it('a nota da revisão não pode ser movida para uma cúpula', async () => {
    setup();
    const review = await completeReview('2026-11-02', { answers: {} });

    await expect(
      apiRequest({
        method: 'PATCH',
        path: `/pages/${review.pageId ?? ''}`,
        body: { cupolaId: '00000000-0000-7000-8000-000000000999' },
        schema: pageSummarySchema,
      }),
    ).rejects.toMatchObject({ status: 400, code: 'special_page_personal' });
  });
});
