import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { ReviewPage } from './review-page.tsx';

const FAKE_NOW = Date.UTC(2026, 10, 20, 15, 0);
const WEEK = '2026-11-09';
const LAZY_TIMEOUT = 10_000;

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(FAKE_NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function seedDoneTask(api: FakeApi, title: string, completedAt: number): void {
  const task = api.addTask(title);
  const record = api.tasks.find((item) => item.id === task.id);
  if (record !== undefined) {
    record.status = 'done';
    record.completedAt = completedAt;
  }
}

function renderReview(api: FakeApi, week = WEEK) {
  api.now = FAKE_NOW;
  api.install();
  const router = createMemoryRouter([{ path: '/revisao/:weekStart', element: <ReviewPage /> }], {
    initialEntries: [`/revisao/${week}`],
  });
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { api, router, ...view };
}

describe('página da revisão semanal', () => {
  it('semana pendente não pede a revisão que ainda não existe', async () => {
    const api = new FakeApi();
    renderReview(api);

    await screen.findByRole('navigation', { name: 'Passos da revisão' }, { timeout: LAZY_TIMEOUT });

    expect(api.callsTo('GET', `/reviews/${WEEK}`)).toHaveLength(0);
    expect(api.callsTo('GET', '/reviews').length).toBeGreaterThan(0);
  });

  it('mostra os cinco passos como lista ordenada, com o passo atual em aria-current', async () => {
    const api = new FakeApi();
    renderReview(api);

    const nav = await screen.findByRole(
      'navigation',
      { name: 'Passos da revisão' },
      { timeout: LAZY_TIMEOUT },
    );
    const list = within(nav).getByRole('list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
    const current = within(nav).getByRole('button', { name: /A semana em números/ });
    expect(current).toHaveAttribute('aria-current', 'step');
    expect(within(nav).getByRole('button', { name: /Dinheiro/ })).not.toHaveAttribute(
      'aria-current',
    );

    expect(
      screen.getByRole('heading', { level: 1, name: 'Revisão: semana 46' }),
    ).toBeInTheDocument();
    expect(screen.getByText('9 a 15 de novembro de 2026')).toBeInTheDocument();
    expect(screen.getAllByText(/Passo 1 de 5/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('button', { name: 'Pular passo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Próximo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Concluir revisão' })).toBeInTheDocument();
  });

  it('passo 1 traz os números, a diferença para a semana anterior e o gráfico de humor', async () => {
    const api = new FakeApi();
    for (const [index, title] of ['Proposta', 'Contrato', 'Contas', 'Feira', 'Casa'].entries()) {
      seedDoneTask(api, title, Date.UTC(2026, 10, 10 + index, 10, 0));
    }
    api.addTask('Atrasada 1', { dueDate: '2026-11-10' });
    api.addTask('Atrasada 2', { dueDate: '2026-11-12' });
    const habit = api.addHabit('Alongar', { startDay: '2026-11-01' });
    api.addHabitLog(habit.id, '2026-11-09', 1);
    api.addHabitLog(habit.id, '2026-11-10', 1);
    api.addHabitLog(habit.id, '2026-11-12', 1);
    api.journalDays.push({
      id: api.id(),
      day: '2026-11-10',
      pageId: null,
      mood: 4,
      starred: false,
      highlight: null,
      createdAt: api.now,
      updatedAt: api.now,
    });
    api.journalDays.push({
      id: api.id(),
      day: '2026-11-12',
      pageId: null,
      mood: 3,
      starred: false,
      highlight: null,
      createdAt: api.now,
      updatedAt: api.now,
    });
    seedDoneTask(api, 'Da semana passada', Date.UTC(2026, 10, 4, 10, 0));
    api.addTask('Atrasada anterior', { dueDate: '2026-11-05' });
    api.addHabitLog(habit.id, '2026-11-03', 1);
    api.addHabitLog(habit.id, '2026-11-04', 1);
    api.addCalendar('Pessoal');
    api.addEvent({ title: 'Reunião anterior', startAt: Date.UTC(2026, 10, 4, 12, 0) });

    renderReview(api);

    const tasks = await screen.findByRole(
      'group',
      { name: 'Tarefas concluídas' },
      { timeout: LAZY_TIMEOUT },
    );
    expect(within(tasks).getByText('5')).toBeInTheDocument();
    expect(within(tasks).getByText('+4 sobre a anterior')).toBeInTheDocument();
    expect(
      within(screen.getByRole('group', { name: 'Atrasadas no fim' })).getByText(
        '+2 sobre a anterior',
      ),
    ).toBeInTheDocument();
    const habits = screen.getByRole('group', { name: 'Hábitos' });
    expect(within(habits).getByText('3 de 7')).toBeInTheDocument();
    expect(within(habits).getByText('43% do esperado')).toBeInTheDocument();
    expect(within(habits).getByText('+1 sobre a anterior')).toBeInTheDocument();
    expect(
      within(screen.getByRole('group', { name: 'Eventos' })).getByText('−1 sobre a anterior'),
    ).toBeInTheDocument();
    expect(screen.getByText('3,5 de 5')).toBeInTheDocument();

    const chart = screen.getByRole('img', { name: /Humor de segunda a domingo/ });
    expect(chart).toHaveAccessibleName(/terça bom, quarta sem registro, quinta ok/);
    expect(chart.querySelectorAll('[data-mood-day]')).toHaveLength(7);
    const empty = [...chart.querySelectorAll('[data-empty="true"] circle')];
    expect(empty).toHaveLength(5);
    for (const circle of empty) {
      expect(circle.getAttribute('cy')).toBe('48');
    }
    expect(chart.querySelectorAll('[data-mood="4"] circle')).toHaveLength(1);
  });

  it('sem semana anterior com dado, o passo 1 não mostra diferença', async () => {
    const api = new FakeApi();
    seedDoneTask(api, 'Proposta', Date.UTC(2026, 10, 3, 10, 0));

    renderReview(api, '2026-11-02');

    const tasks = await screen.findByRole(
      'group',
      { name: 'Tarefas concluídas' },
      { timeout: LAZY_TIMEOUT },
    );
    expect(within(tasks).queryByText(/sobre a anterior/)).not.toBeInTheDocument();
    expect(screen.queryByText(/sobre a anterior/)).not.toBeInTheDocument();
  });

  it('passo 2 traz o gasto da semana e a diferença percentual', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const account = api.addFinanceAccount('Conta', 'checking');
    const category = api.addFinanceCategory('Mercado', 'expense');
    api.addFinanceBudget(category.id, 200_000, { startMonth: '2026-11' });
    for (const [description, amountCents, day] of [
      ['Feira', 30_000, '2026-11-10'],
      ['Farmácia', 20_000, '2026-11-11'],
      ['Padaria', 10_000, '2026-11-12'],
    ] as const) {
      api.addFinanceTransaction(description, {
        accountId: account.id,
        categoryId: category.id,
        amountCents,
        day,
      });
    }
    api.addFinanceTransaction('Semana anterior', {
      accountId: account.id,
      categoryId: category.id,
      amountCents: 50_000,
      day: '2026-11-04',
    });

    renderReview(api);
    expect(
      await screen.findByRole('group', { name: 'Tarefas concluídas' }, { timeout: LAZY_TIMEOUT }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Dinheiro/ }));

    expect(screen.getByText('R$ 600,00')).toBeInTheDocument();
    expect(screen.getByText('+20% sobre a semana anterior')).toBeInTheDocument();
    expect(screen.getByText('R$ 1.100,00 de R$ 2.000,00')).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', { name: 'Orçamento de novembro usado' }),
    ).toHaveAttribute('aria-valuetext', '55%');
    const expenses = screen.getByRole('list', { name: 'Três maiores despesas da semana' });
    expect(within(expenses).getAllByRole('listitem')).toHaveLength(3);
    expect(within(expenses).getByText('Feira')).toBeInTheDocument();
    expect(within(expenses).getByText('R$ 300,00')).toBeInTheDocument();
  });

  it('passo 3 mostra metas, sonhos e viagens que andaram na semana', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const goal = api.addGoal('Juntar a entrada', { dueDay: '2027-01-01' });
    api.addGoalCheckin(goal.id, '2026-11-10', 10);
    api.addDream('Curso de cerâmica', { status: 'realized' });
    const dream = api.dreams[0];
    if (dream !== undefined) dream.updatedAt = Date.UTC(2026, 10, 11, 12, 0);
    api.addTravelTrip('Paraty', { startDay: '2026-11-25', endDay: '2026-11-28' });

    renderReview(api);
    expect(
      await screen.findByRole('group', { name: 'Tarefas concluídas' }, { timeout: LAZY_TIMEOUT }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Metas, sonhos e viagens/ }));

    expect(screen.getByRole('heading', { name: 'Metas com movimento' })).toBeInTheDocument();
    expect(screen.getByText('Juntar a entrada')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sonhos que mudaram' })).toBeInTheDocument();
    expect(screen.getByText('Curso de cerâmica')).toBeInTheDocument();
    expect(screen.getByText('realizado')).toBeInTheDocument();
    expect(screen.getByText('Paraty')).toBeInTheDocument();
    expect(screen.getByText('começa em menos de 30 dias')).toBeInTheDocument();
  });

  it('passo 4 traz uma caixa por pergunta dos ajustes e o destaque marcado', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderReview(api);

    await screen.findByRole('group', { name: 'Tarefas concluídas' }, { timeout: LAZY_TIMEOUT });
    for (let index = 0; index < 3; index += 1) {
      await user.click(screen.getByRole('button', { name: 'Próximo' }));
    }

    expect(screen.getByRole('heading', { name: 'Perguntas' })).toBeInTheDocument();
    expect(screen.getByLabelText('O que foi bom?')).toBeInTheDocument();
    expect(screen.getByLabelText('O que travou?')).toBeInTheDocument();
    expect(screen.getByLabelText('Aprendizado')).toBeInTheDocument();
    const highlight = screen.getByLabelText('Destaque da semana');
    expect(highlight).toBeInTheDocument();
    expect(screen.getByText('entra no Meu ano')).toBeInTheDocument();
    expect(screen.getAllByText('0 de 10.000')).toHaveLength(4);

    await user.type(highlight, 'A tigela inteira');
    expect(screen.getByText('16 de 10.000')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(screen.getByRole('heading', { name: 'Metas, sonhos e viagens' })).toBeInTheDocument();
  });

  it('passo 4 limita cada resposta ao teto de 10.000 caracteres', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderReview(api);

    await screen.findByRole('group', { name: 'Tarefas concluídas' }, { timeout: LAZY_TIMEOUT });
    for (let index = 0; index < 3; index += 1) {
      await user.click(screen.getByRole('button', { name: 'Próximo' }));
    }

    for (const label of ['O que foi bom?', 'O que travou?', 'Aprendizado', 'Destaque da semana']) {
      expect(screen.getByLabelText(label)).toHaveAttribute('maxlength', '10000');
    }
  });

  it('pular passo avança para o próximo sem concluir nada', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderReview(api);

    await screen.findByRole('group', { name: 'Tarefas concluídas' }, { timeout: LAZY_TIMEOUT });
    await user.click(screen.getByRole('button', { name: 'Pular passo' }));

    const nav = screen.getByRole('navigation', { name: 'Passos da revisão' });
    expect(within(nav).getByRole('button', { name: /Dinheiro/ })).toHaveAttribute(
      'aria-current',
      'step',
    );
    expect(api.callsTo('POST', '/reviews/2026-11-09/complete')).toHaveLength(0);
    expect(api.callsTo('POST', '/reviews/2026-11-09/skip')).toHaveLength(0);
  });

  it('concluir grava as respostas e as escolhas de foco de uma vez', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const manter = api.addTask('Terminar o capítulo 4');
    const soltar = api.addTask('Ligar para a Dona Ruth');
    const novo = api.addTask('Revisar a proposta');
    for (const task of [manter, soltar]) {
      api.taskFocus.push({ id: api.id(), taskId: task.id, weekStart: WEEK });
    }
    renderReview(api);

    await screen.findByRole('group', { name: 'Tarefas concluídas' }, { timeout: LAZY_TIMEOUT });
    for (let index = 0; index < 3; index += 1) {
      await user.click(screen.getByRole('button', { name: 'Próximo' }));
    }
    await user.type(screen.getByLabelText('O que foi bom?'), 'Semana tranquila');
    await user.click(screen.getByRole('button', { name: 'Próximo' }));
    await user.click(
      within(screen.getByRole('group', { name: 'Foco Ligar para a Dona Ruth' })).getByRole(
        'button',
        { name: 'Soltar' },
      ),
    );
    await user.type(
      screen.getByRole('textbox', { name: 'Buscar tarefas abertas' }),
      'Revisar a proposta',
    );
    await user.click(screen.getByRole('button', { name: 'Adicionar Revisar a proposta ao foco' }));
    await user.click(screen.getByRole('button', { name: 'Concluir revisão' }));

    await screen.findByText('Revisão concluída');
    const calls = api.callsTo('POST', `/reviews/${WEEK}/complete`);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toEqual({
      answers: { good: 'Semana tranquila' },
      keepFocus: [manter.id],
      newFocus: [novo.id],
    });
    expect(api.weeklyReviews[0]?.status).toBe('done');
    expect(await screen.findByText('Concluída')).toBeInTheDocument();
  });

  it('reabrir uma semana concluída preenche as respostas gravadas', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.weeklyReviews.push({
      id: api.id(),
      weekStart: WEEK,
      status: 'done',
      pageId: null,
      answers: { good: 'Deu certo', highlight: 'A tigela inteira' },
      highlight: 'A tigela inteira',
      completedAt: FAKE_NOW,
      revision: 1,
    });
    renderReview(api);

    expect(
      await screen.findByRole('group', { name: 'Tarefas concluídas' }, { timeout: LAZY_TIMEOUT }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Concluída')).toBeInTheDocument();
    for (let index = 0; index < 3; index += 1) {
      await user.click(screen.getByRole('button', { name: 'Próximo' }));
    }
    expect(screen.getByLabelText('O que foi bom?')).toHaveValue('Deu certo');
    expect(screen.getByLabelText('Destaque da semana')).toHaveValue('A tigela inteira');
    expect(screen.getByLabelText('Aprendizado')).toHaveValue('');
  });

  it('uma semana pulada pode ser feita depois e vira concluída', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.weeklyReviews.push({
      id: api.id(),
      weekStart: WEEK,
      status: 'skipped',
      pageId: null,
      answers: {},
      highlight: null,
      completedAt: null,
      revision: 1,
    });
    renderReview(api);

    expect(
      await screen.findByRole('group', { name: 'Tarefas concluídas' }, { timeout: LAZY_TIMEOUT }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Pulada')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Concluir revisão' }));

    await screen.findByText('Revisão concluída');
    expect(api.callsTo('POST', `/reviews/${WEEK}/complete`)).toHaveLength(1);
    expect(api.weeklyReviews[0]?.status).toBe('done');
    expect(await screen.findByText('Concluída')).toBeInTheDocument();
  });

  it('passo 5 encontra tarefa aberta além das primeiras 50', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    for (let index = 1; index <= 130; index += 1) {
      api.addTask(`Tarefa comum ${String(index)}`);
    }
    api.addTask('Encontrar esta tarefa no fim');
    renderReview(api);

    await screen.findByRole('group', { name: 'Tarefas concluídas' }, { timeout: LAZY_TIMEOUT });
    await user.click(screen.getByRole('button', { name: /Próxima semana/ }));

    await user.type(
      screen.getByRole('textbox', { name: 'Buscar tarefas abertas' }),
      'Encontrar esta',
    );
    expect(await screen.findByText('Encontrar esta tarefa no fim')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Adicionar Encontrar esta tarefa no fim ao foco' }),
    ).toBeInTheDocument();
  });

  it('passo 5 manda o texto digitado como busca e não pagina sozinho', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    for (let index = 1; index <= 130; index += 1) {
      api.addTask(`Tarefa comum ${String(index)}`);
    }
    api.addTask('Encontrar esta tarefa no fim');
    renderReview(api);

    await screen.findByRole('group', { name: 'Tarefas concluídas' }, { timeout: LAZY_TIMEOUT });
    await user.click(screen.getByRole('button', { name: /Próxima semana/ }));

    const search = screen.getByRole('textbox', { name: 'Buscar tarefas abertas' });
    await user.type(search, '  encontrar esta  ');
    expect(await screen.findByText('Encontrar esta tarefa no fim')).toBeInTheDocument();

    const searched = api.callsTo('GET', '/tasks').filter((call) => call.query.get('q') !== null);
    expect(searched).toHaveLength(1);
    expect(searched[0]?.query.get('q')).toBe('encontrar esta');
    expect(searched[0]?.query.get('cursor')).toBeNull();
  });

  it('passo 5 decide manter ou soltar cada foco que sobrou', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const primeiro = api.addTask('Terminar o capítulo 4');
    const segundo = api.addTask('Ligar para a Dona Ruth');
    for (const task of [primeiro, segundo]) {
      api.taskFocus.push({ id: api.id(), taskId: task.id, weekStart: WEEK });
    }
    renderReview(api);

    await screen.findByRole('group', { name: 'Tarefas concluídas' }, { timeout: LAZY_TIMEOUT });
    await user.click(screen.getByRole('button', { name: /Próxima semana/ }));

    expect(screen.getByRole('heading', { name: 'Foco que sobrou' })).toBeInTheDocument();
    const firstGroup = screen.getByRole('group', { name: 'Foco Terminar o capítulo 4' });
    expect(within(firstGroup).getByRole('button', { name: 'Manter' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(within(firstGroup).getByRole('button', { name: 'Soltar' }));
    expect(within(firstGroup).getByRole('button', { name: 'Soltar' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(firstGroup).getByRole('button', { name: 'Manter' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    await user.click(screen.getByRole('button', { name: 'Manter todos' }));
    expect(within(firstGroup).getByRole('button', { name: 'Manter' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('passo 5 ignora o foco que já foi concluído', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const aberta = api.addTask('Terminar o capítulo 4');
    const feita = api.addTask('Ligar para a Dona Ruth');
    const record = api.tasks.find((item) => item.id === feita.id);
    if (record !== undefined) {
      record.status = 'done';
      record.completedAt = Date.UTC(2026, 10, 11, 12, 0);
    }
    for (const task of [aberta, feita]) {
      api.taskFocus.push({ id: api.id(), taskId: task.id, weekStart: WEEK });
    }
    renderReview(api);

    await screen.findByRole('group', { name: 'Tarefas concluídas' }, { timeout: LAZY_TIMEOUT });
    await user.click(screen.getByRole('button', { name: /Próxima semana/ }));

    expect(screen.getByText('Terminar o capítulo 4')).toBeInTheDocument();
    expect(screen.queryByText('Ligar para a Dona Ruth')).not.toBeInTheDocument();
  });

  it('passo 5 busca tarefas abertas e avisa acima de cinco focos', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    for (let index = 1; index <= 5; index += 1) {
      const task = api.addTask(`Foco ${String(index)}`);
      api.taskFocus.push({ id: api.id(), taskId: task.id, weekStart: WEEK });
    }
    api.addTask('Revisar a proposta da Maré');
    api.addTask('Aprovar o orçamento');
    api.addTask('Comprar pão', { status: 'done' });
    renderReview(api);

    await screen.findByRole('group', { name: 'Tarefas concluídas' }, { timeout: LAZY_TIMEOUT });
    await user.click(screen.getByRole('button', { name: /Próxima semana/ }));

    const search = screen.getByRole('textbox', { name: 'Buscar tarefas abertas' });
    await user.type(search, 'proposta');
    expect(screen.getByText('Revisar a proposta da Maré')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText('Aprovar o orçamento')).not.toBeInTheDocument();
    });
    expect(screen.queryByText('Comprar pão')).not.toBeInTheDocument();

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Adicionar Revisar a proposta da Maré ao foco' }),
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Você escolheu 6 focos para a semana que vem. O recomendado é até 5; dá para continuar assim.',
    );
    expect(
      screen.getByRole('button', { name: 'Remover Revisar a proposta da Maré do foco' }),
    ).toBeInTheDocument();
  });

  it('uma semana que não começa na segunda mostra o aviso de semana inválida', () => {
    const api = new FakeApi();
    renderReview(api, '2026-11-10');

    expect(
      screen.getByRole('heading', { name: 'Esta semana não pode ser revisada' }),
    ).toBeInTheDocument();
    expect(api.callsTo('GET', '/reviews/2026-11-10/summary')).toHaveLength(0);
  });
});
