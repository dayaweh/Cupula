import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { getYearSummary } from './year.ts';

function setup(): FakeApi {
  return new FakeApi().install();
}

describe('cliente do Meu ano', () => {
  it('ano futuro é recusado', async () => {
    setup();

    await expect(getYearSummary(2027)).rejects.toMatchObject({ status: 400 });
  });

  it('agrega por área tarefas, metas, hábitos, sonhos, viagens, projetos e a roda', async () => {
    const api = setup();
    const area = api.addLifeArea('Trabalho');
    const task = api.addTask('Entregar', { dueDate: '2026-03-01' });
    const taskRecord = api.tasks.find((item) => item.id === task.id);
    if (taskRecord !== undefined) {
      taskRecord.lifeAreaId = area.id;
      taskRecord.status = 'done';
      taskRecord.completedAt = Date.UTC(2026, 2, 2, 12, 0);
    }
    const goal = api.addGoal('Publicar', { lifeAreaId: area.id });
    const goalRecord = api.goals.find((item) => item.id === goal.id);
    if (goalRecord !== undefined) goalRecord.completedAt = Date.UTC(2026, 4, 10, 12, 0);
    const habit = api.addHabit('Escrever', { lifeAreaId: area.id, startDay: '2026-01-01' });
    api.addHabitLog(habit.id, '2026-01-02', 1);
    api.addHabitLog(habit.id, '2026-01-03', 1);
    api.addDream('Morar fora', {
      lifeAreaId: area.id,
      status: 'realized',
      realized: { day: '2026-06-01', note: null },
    });
    api.addTravelTrip('Lisboa', {
      lifeAreaId: area.id,
      startDay: '2026-07-01',
      endDay: '2026-07-10',
    });
    const project = api.addProject('Reforma', { lifeAreaId: area.id });
    const projectRecord = api.projects.find((item) => item.id === project.id);
    if (projectRecord !== undefined) projectRecord.closedAt = Date.UTC(2026, 7, 1, 12, 0);
    api.addLifeWheelScore('2026-01', area.id, 4);
    api.addLifeWheelScore('2026-02', area.id, 6);

    const year = await getYearSummary(2026);

    expect(year.from).toBe('2026-01-01');
    expect(year.to).toBe('2026-11-13');
    expect(year.areas).toEqual([
      {
        lifeAreaId: area.id,
        lifeAreaName: 'Trabalho',
        tasksDone: 1,
        goalsDone: 1,
        habitDays: 2,
        dreamsRealized: 1,
        tripsDone: 1,
        projectsClosed: 1,
        wheelAverage: 5,
      },
    ]);
  });

  it('lista sonhos, viagens e metas concluídas no ano', async () => {
    const api = setup();
    const dream = api.addDream('Ver o mar', {
      status: 'realized',
      realized: { day: '2026-06-01', note: null },
    });
    api.addTravelTrip('Lisboa', { startDay: '2026-07-01', endDay: '2026-07-10' });
    api.addTravelTrip('Peru', { startDay: '2026-12-01', endDay: '2027-01-10' });
    const goal = api.addGoal('Publicar');
    const goalRecord = api.goals.find((item) => item.id === goal.id);
    if (goalRecord !== undefined) goalRecord.completedAt = Date.UTC(2026, 4, 10, 12, 0);

    const year = await getYearSummary(2026);

    expect(year.dreams).toEqual([
      { id: dream.id, title: 'Ver o mar', day: '2026-06-01', imageFileId: null },
    ]);
    expect(year.trips.map((item) => item.name)).toEqual(['Lisboa']);
    expect(year.goals).toEqual([{ id: goal.id, title: 'Publicar', day: '2026-05-10' }]);
  });

  it('maiores sequências de hábitos, até três', async () => {
    const api = setup();
    const primeiro = api.addHabit('Ler', { startDay: '2026-01-01' });
    for (let day = 1; day <= 5; day += 1) {
      api.addHabitLog(primeiro.id, `2026-01-0${String(day)}`, 1);
    }
    const segundo = api.addHabit('Correr', { startDay: '2026-01-01' });
    for (let day = 1; day <= 3; day += 1) {
      api.addHabitLog(segundo.id, `2026-02-0${String(day)}`, 1);
    }
    const terceiro = api.addHabit('Meditar', { startDay: '2026-01-01' });
    for (let day = 1; day <= 2; day += 1) {
      api.addHabitLog(terceiro.id, `2026-03-0${String(day)}`, 1);
    }
    const quarto = api.addHabit('Nadar', { startDay: '2026-01-01' });
    api.addHabitLog(quarto.id, '2026-04-01', 1);

    const year = await getYearSummary(2026);

    expect(year.habitStreaks).toEqual([
      { habitId: primeiro.id, title: 'Ler', days: 5 },
      { habitId: segundo.id, title: 'Correr', days: 3 },
      { habitId: terceiro.id, title: 'Meditar', days: 2 },
    ]);
  });

  it('finanças, humor, notas e destaques do ano', async () => {
    const api = setup();
    const account = api.addFinanceAccount('Conta', 'checking');
    const mercado = api.addFinanceCategory('Mercado', 'expense');
    const casa = api.addFinanceCategory('Casa', 'expense');
    api.addFinanceTransaction('Salário', {
      accountId: account.id,
      kind: 'income',
      amountCents: 500_000,
      day: '2026-01-05',
    });
    api.addFinanceTransaction('Feira', {
      accountId: account.id,
      categoryId: mercado.id,
      amountCents: 40_000,
      day: '2026-01-06',
    });
    api.addFinanceTransaction('Aluguel', {
      accountId: account.id,
      categoryId: casa.id,
      amountCents: 100_000,
      day: '2026-01-07',
    });
    api.journalDays.push({
      id: api.id(),
      day: '2026-02-10',
      pageId: null,
      mood: 5,
      starred: true,
      highlight: 'Dia bonito.',
      createdAt: api.now,
      updatedAt: api.now,
    });
    api.journalDays.push({
      id: api.id(),
      day: '2026-02-11',
      pageId: null,
      mood: 3,
      starred: false,
      highlight: null,
      createdAt: api.now,
      updatedAt: api.now,
    });
    api.weeklyReviews.push({
      id: api.id(),
      weekStart: '2026-03-02',
      status: 'done',
      pageId: null,
      answers: {},
      highlight: 'A entrega saiu.',
      completedAt: api.now,
      revision: 1,
    });
    api.addPage('Nota comum');
    const journalPage = api.addPage('Diário: 10 de fevereiro de 2026');
    const firstJournal = api.journalDays[0];
    if (firstJournal !== undefined) firstJournal.pageId = journalPage.id;
    const created = api.pages.find((item) => item.id === journalPage.id);
    if (created !== undefined) created.createdAt = Date.UTC(2026, 1, 10, 12, 0);
    const common = api.pages.find((item) => item.title === 'Nota comum');
    if (common !== undefined) common.createdAt = Date.UTC(2026, 1, 12, 12, 0);

    const year = await getYearSummary(2026);

    expect(year.finance).toEqual({
      incomeCents: 500_000,
      expenseCents: 140_000,
      balanceCents: 360_000,
      topCategories: [
        { categoryId: casa.id, name: 'Casa', amountCents: 100_000 },
        { categoryId: mercado.id, name: 'Mercado', amountCents: 40_000 },
      ],
    });
    expect(year.mood.monthly).toEqual([
      null,
      4,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(year.mood.distribution).toEqual([
      { mood: 1, count: 0 },
      { mood: 2, count: 0 },
      { mood: 3, count: 1 },
      { mood: 4, count: 0 },
      { mood: 5, count: 1 },
    ]);
    expect(year.notes).toEqual({ written: 1, journalDays: 1, reviews: 1 });
    expect(year.highlights).toEqual([
      { day: '2026-02-10', text: 'Dia bonito.' },
      { day: '2026-03-02', text: 'A entrega saiu.' },
    ]);
  });
});
