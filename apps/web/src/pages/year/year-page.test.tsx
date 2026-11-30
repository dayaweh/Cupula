import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { YearPage } from './year-page.tsx';

function renderYear(api: FakeApi, year = '2026') {
  const router = createMemoryRouter([{ path: '/meu-ano/:ano', element: <YearPage /> }], {
    initialEntries: [`/meu-ano/${year}`],
  });
  return render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

function addJournalDay(
  api: FakeApi,
  day: string,
  mood: number | null,
  starred = false,
  highlight: string | null = null,
) {
  const page = api.addPage(`Diário: ${day}`);
  api.journalDays.push({
    id: api.id(),
    day,
    pageId: page.id,
    mood,
    starred,
    highlight,
    createdAt: api.now,
    updatedAt: api.now,
  });
}

function addReview(api: FakeApi, weekStart: string, highlight: string) {
  api.weeklyReviews.push({
    id: api.id(),
    weekStart,
    status: 'done',
    pageId: null,
    answers: {},
    highlight,
    completedAt: api.now,
    revision: 1,
  });
}

function seedYear(api: FakeApi) {
  const saude = api.addLifeArea('Saúde');
  api.addLifeArea('Carreira');
  const task = api.addTask('Correr 5 km', { status: 'done' });
  const record = api.tasks.find((item) => item.id === task.id);
  if (record !== undefined) record.lifeAreaId = saude.id;
  const habit = api.addHabit('Meditar', { lifeAreaId: saude.id, startDay: '2026-01-01' });
  api.addHabitLog(habit.id, '2026-01-02', 1);
  api.addHabitLog(habit.id, '2026-01-03', 1);
  api.addHabitLog(habit.id, '2026-01-04', 1);
  api.addGoal('Ler 12 livros', {
    lifeAreaId: saude.id,
    completedAt: Date.UTC(2026, 5, 30, 12),
  });
  api.addDream('Horta na varanda', {
    status: 'realized',
    lifeAreaId: saude.id,
    realized: { day: '2026-05-04' },
  });
  api.addTravelTrip('Lisboa', {
    startDay: '2026-03-12',
    endDay: '2026-03-19',
    lifeAreaId: saude.id,
  });
  api.addLifeWheelScore('2026-03', saude.id, 8);
  api.addLifeWheelScore('2026-04', saude.id, 6);
  const account = api.addFinanceAccount('Conta', 'checking');
  const mercado = api.addFinanceCategory('Mercado', 'expense');
  const moradia = api.addFinanceCategory('Moradia', 'expense');
  api.addFinanceTransaction('Salário', {
    accountId: account.id,
    kind: 'income',
    day: '2026-01-05',
    amountCents: 900_000,
  });
  api.addFinanceTransaction('Feira', {
    accountId: account.id,
    categoryId: mercado.id,
    kind: 'expense',
    day: '2026-02-10',
    amountCents: 120_000,
  });
  api.addFinanceTransaction('Aluguel', {
    accountId: account.id,
    categoryId: moradia.id,
    kind: 'expense',
    day: '2026-02-11',
    amountCents: 250_000,
  });
  addJournalDay(api, '2026-02-16', 4, true, 'O primeiro dia na mesa nova.');
  addJournalDay(api, '2026-02-17', 2);
  addJournalDay(api, '2026-03-01', 5);
  api.addPage('Nota solta');
  addReview(api, '2026-03-23', 'Lisboa: andar sem mapa.');
  return { saude };
}

describe('Meu ano: capa e frase de abertura (2.8 e 11.29)', () => {
  it('mostra o ano em andamento até hoje, com o período e os números da capa', async () => {
    const api = new FakeApi();
    seedYear(api);
    api.install();
    renderYear(api);

    expect(await screen.findByRole('heading', { level: 1, name: 'Meu ano' })).toBeInTheDocument();
    expect(screen.getByText('2026')).toBeInTheDocument();
    expect(screen.getByText('1 de janeiro a 13 de novembro de 2026')).toBeInTheDocument();
    expect(screen.getByText('1 tarefa concluída')).toBeInTheDocument();
    expect(screen.getByText('3 dias de diário')).toBeInTheDocument();
    expect(screen.getByText('1 viagem')).toBeInTheDocument();
  });

  it('mostra a frase de abertura gravada e some quando vazia', async () => {
    const api = new FakeApi();
    api.settings.year.titles = { '2026': 'Um ano de casa, mar e caderno.' };
    api.install();
    renderYear(api);

    expect(await screen.findByText('Um ano de casa, mar e caderno.')).toBeInTheDocument();
  });

  it('não escreve texto gerado quando a frase do ano está vazia', async () => {
    const api = new FakeApi();
    api.install();
    renderYear(api);

    await screen.findByRole('heading', { level: 1, name: 'Meu ano' });
    expect(screen.queryByText(/Um ano de/)).toBeNull();
  });

  it('edita a frase de abertura e grava em settings.year.titles', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.install();
    renderYear(api);

    const field = await screen.findByLabelText('Frase de abertura do ano');
    await user.type(field, 'Um ano de mar.');
    await user.click(screen.getByRole('button', { name: 'Salvar frase' }));

    await waitFor(() => {
      expect(api.settings.year.titles['2026']).toBe('Um ano de mar.');
    });
    expect(api.callsTo('PATCH', '/settings')[0]?.body).toEqual({
      year: { titles: { '2026': 'Um ano de mar.' } },
    });
    expect(screen.getByText('Um ano de mar.')).toBeInTheDocument();
  });

  it('apaga a frase de abertura quando o campo fica vazio', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.settings.year.titles = { '2026': 'Uma frase antiga.' };
    api.install();
    renderYear(api);

    const field = await screen.findByLabelText('Frase de abertura do ano');
    await user.clear(field);
    await user.click(screen.getByRole('button', { name: 'Salvar frase' }));

    await waitFor(() => {
      expect(api.settings.year.titles['2026']).toBeUndefined();
    });
    expect(api.callsTo('PATCH', '/settings')[0]?.body).toEqual({
      year: { titles: { '2026': null } },
    });
  });

  it('limita a frase de abertura a 120 caracteres', async () => {
    const api = new FakeApi();
    api.install();
    renderYear(api);

    const field = await screen.findByLabelText('Frase de abertura do ano');
    expect(field).toHaveAttribute('maxlength', '120');
  });
});

describe('Meu ano: por área, o que ficou e as sequências (2.8)', () => {
  it('mostra os números por área com a média da Roda da Vida', async () => {
    const api = new FakeApi();
    const { saude } = seedYear(api);
    api.install();
    renderYear(api);

    const table = await screen.findByRole('table');
    expect(table.querySelector('caption')?.textContent).toBe(
      'Números do ano de 2026 por área da vida.',
    );
    const row = within(table).getByRole('rowheader', { name: 'Saúde' }).closest('tr');
    expect(row).not.toBeNull();
    if (row === null) return;
    expect(
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['1', '1', '3', '1', '1', '—', '7']);
    const header = within(table).getByRole('rowheader', { name: 'Carreira' });
    expect(header).toBeInTheDocument();
    expect(api.lifeAreas).toContainEqual(expect.objectContaining({ id: saude.id }));
  });

  it('lista sonhos realizados, viagens e metas concluídas com as datas', async () => {
    const api = new FakeApi();
    seedYear(api);
    api.install();
    renderYear(api);

    const dreams = await screen.findByRole('region', { name: 'Sonhos realizados' });
    expect(within(dreams).getByText('Horta na varanda')).toBeInTheDocument();
    expect(within(dreams).getByText('04/05')).toBeInTheDocument();

    const trips = screen.getByRole('region', { name: 'Viagens' });
    expect(within(trips).getByText('Lisboa')).toBeInTheDocument();
    expect(within(trips).getByText('12–19/03')).toBeInTheDocument();

    const goals = screen.getByRole('region', { name: 'Metas concluídas' });
    expect(within(goals).getByText('Ler 12 livros')).toBeInTheDocument();
    expect(within(goals).getByText('30/06')).toBeInTheDocument();
  });

  it('mostra as maiores sequências de hábitos, até três, com os dias', async () => {
    const api = new FakeApi();
    seedYear(api);
    const outros = api.addHabit('Ler', { startDay: '2026-01-01' });
    api.addHabitLog(outros.id, '2026-01-02', 1);
    api.addHabitLog(outros.id, '2026-01-03', 1);
    api.install();
    renderYear(api);

    const streaks = await screen.findByRole('region', { name: 'Maiores sequências' });
    expect(within(streaks).getByText('Meditar')).toBeInTheDocument();
    expect(within(streaks).getByText('3 dias')).toBeInTheDocument();
    expect(within(streaks).getByText('Ler')).toBeInTheDocument();
    expect(within(streaks).getAllByRole('listitem')).toHaveLength(2);
  });
});

describe('Meu ano: dinheiro, humor e escrita (2.8)', () => {
  it('mostra receitas, despesas, saldo e as três maiores categorias', async () => {
    const api = new FakeApi();
    seedYear(api);
    api.install();
    renderYear(api);

    const finance = await screen.findByRole('region', { name: 'Finanças do ano' });
    expect(within(finance).getByText('R$ 9.000,00')).toBeInTheDocument();
    expect(within(finance).getByText('R$ 3.700,00')).toBeInTheDocument();
    expect(within(finance).getByText('R$ 5.300,00')).toBeInTheDocument();
    expect(within(finance).getByText('Moradia')).toBeInTheDocument();
    expect(within(finance).getByText('Mercado')).toBeInTheDocument();
  });

  it('desenha o humor mês a mês, com os meses sem registro vazios', async () => {
    const api = new FakeApi();
    seedYear(api);
    api.install();
    renderYear(api);

    const chart = await screen.findByRole('img', { name: /Humor médio por mês/ });
    expect(chart.getAttribute('aria-label')).toContain('fevereiro 3,0');
    expect(chart.getAttribute('aria-label')).toContain('março 5,0');
    expect(chart.getAttribute('aria-label')).toContain('janeiro sem registro');
    expect(chart.querySelectorAll('rect')).toHaveLength(2);
  });

  it('mostra a distribuição de humor de 1 a 5', async () => {
    const api = new FakeApi();
    seedYear(api);
    api.install();
    renderYear(api);

    const distribution = await screen.findByRole('region', { name: 'Distribuição do humor' });
    const list = within(distribution).getByRole('list', { name: 'Distribuição do humor' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['péssimo0 · 0%', 'ruim1 · 33%', 'ok0 · 0%', 'bom1 · 33%', 'ótimo1 · 33%']);
  });

  it('mostra dias com diário, revisões e notas escritas', async () => {
    const api = new FakeApi();
    seedYear(api);
    api.install();
    renderYear(api);

    const written = await screen.findByRole('region', { name: 'Escrita' });
    expect(within(written).getByText('dias com diário')).toBeInTheDocument();
    expect(within(written).getByText('revisões feitas')).toBeInTheDocument();
    expect(within(written).getByText('notas escritas')).toBeInTheDocument();
    expect(within(written).getByText('sem contar diário e revisões')).toBeInTheDocument();
  });

  it('lista os destaques em ordem de data, com estrela do diário e revisão', async () => {
    const api = new FakeApi();
    addJournalDay(api, '2026-02-16', 4, true, 'O primeiro dia na mesa nova.');
    addJournalDay(api, '2026-05-04', 5, true, 'A horta saiu do papel.');
    addReview(api, '2026-03-23', 'Lisboa: andar sem mapa.');
    api.install();
    renderYear(api);

    const highlights = await screen.findByRole('region', { name: 'Destaques' });
    const items = within(highlights).getAllByRole('article');
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('O primeiro dia na mesa nova.'),
      expect.stringContaining('Lisboa: andar sem mapa.'),
      expect.stringContaining('A horta saiu do papel.'),
    ]);
    expect(within(items[0] as HTMLElement).getByText(/diário/)).toBeInTheDocument();
    expect(within(items[1] as HTMLElement).getByText(/revisão da semana 13/)).toBeInTheDocument();
  });
});

describe('Meu ano: estados', () => {
  it('ano futuro mostra a mensagem e não consulta o servidor', async () => {
    const api = new FakeApi();
    api.install();
    renderYear(api, '2027');

    expect(
      await screen.findByRole('heading', { name: 'Este ano ainda não chegou' }),
    ).toBeInTheDocument();
    expect(api.callsTo('GET', '/year/2027')).toHaveLength(0);
  });

  it('mostra o erro de carregamento com "tentar de novo"', async () => {
    const api = new FakeApi();
    api.force('GET /year/2026', 500, 'internal_error');
    api.install();
    renderYear(api);

    expect(await screen.findByText('Não deu para carregar o seu ano')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});
