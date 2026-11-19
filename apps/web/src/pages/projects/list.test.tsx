import type { LifeArea } from '@cupula/contracts';
import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { ProjectsListPage } from './list.tsx';

/*
 * Lista de Projetos (contrato da fase 6, seções 2.3, 7.3 e 7.10), contra a fake-api.
 *
 * Cobre o agrupamento por tipo (cancelado fora), os filtros de área, prazo e busca, o vazio
 * com filtros e a linha que vira cartão em 360 px (sem tabela).
 */

function todayDay(now: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(now));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function shiftDay(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (date ?? 1) + days, 12))
    .toISOString()
    .slice(0, 10);
}

function renderList(api: FakeApi, entry = '/projetos/lista') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter initialEntries={[entry]}>
            <ProjectsListPage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { api, client };
}

function lifeArea(api: FakeApi, name: string): LifeArea {
  const area: LifeArea = {
    id: api.id(),
    name,
    color: null,
    icon: null,
    position: api.lifeAreas.length,
    createdAt: api.now,
    updatedAt: api.now,
  };
  api.lifeAreas.push(area);
  return area;
}

function seed(api: FakeApi) {
  const today = todayDay(api.now);
  const casa = api.addCupola('Casa');
  const casaArea = lifeArea(api, 'Casa');
  const trabalho = lifeArea(api, 'Trabalho');
  const statuses = api.projectStatuses.filter((item) => item.cupolaId === casa.id);
  const byKind = (kind: string) => statuses.find((item) => item.kind === kind);
  const notStarted = byKind('not_started');
  const active = byKind('active');
  const paused = byKind('paused');
  const done = byKind('done');
  const cancelled = byKind('cancelled');
  if (
    notStarted === undefined ||
    active === undefined ||
    paused === undefined ||
    done === undefined ||
    cancelled === undefined
  ) {
    throw new Error('Status padrão ausente no fake.');
  }
  api.addProject('Reforma da cozinha', {
    cupolaId: casa.id,
    statusId: active.id,
    lifeAreaId: casaArea.id,
    dueDay: shiftDay(today, 3),
  });
  api.addProject('Viagem de férias', { cupolaId: casa.id, statusId: notStarted.id });
  api.addProject('Curso de desenho', {
    cupolaId: casa.id,
    statusId: paused.id,
    lifeAreaId: trabalho.id,
    dueDay: shiftDay(today, -2),
  });
  api.addProject('Mudança feita', {
    cupolaId: casa.id,
    statusId: done.id,
    lifeAreaId: casaArea.id,
    dueDay: shiftDay(today, 20),
  });
  api.addProject('Projeto cancelado', { cupolaId: casa.id, statusId: cancelled.id });
  return casa;
}

describe('lista de projetos', () => {
  it('agrupa por tipo na ordem e deixa o cancelado fora', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const casa = seed(api);
    renderList(api, `/projetos/lista?cupula=${casa.id}`);

    const list = await screen.findByRole('region', { name: 'Lista de projetos' });
    expect(within(list).getByRole('region', { name: 'Não iniciados' })).toBeVisible();
    expect(within(list).getByRole('region', { name: 'Em andamento' })).toBeVisible();
    expect(within(list).getByRole('region', { name: 'Pausados' })).toBeVisible();
    expect(within(list).getByRole('region', { name: 'Concluídos' })).toBeVisible();
    expect(within(list).queryByRole('region', { name: 'Cancelados' })).toBeNull();
    expect(within(list).queryByText('Projeto cancelado')).toBeNull();
    expect(within(list).getByText('4 projetos')).toBeVisible();
    // Cada linha é artigo, não linha de tabela: em 360 px ela empilha.
    expect(within(list).queryByRole('table')).toBeNull();
  });

  it('abre a criação pelo botão do cabeçalho e mostra o projeto criado', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    renderList(api, `/projetos/lista?cupula=${casa.id}`);

    await user.click(await screen.findByRole('button', { name: 'Novo projeto' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo projeto' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Reforma da cozinha');
    await user.click(within(dialog).getByRole('button', { name: 'Criar projeto' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/projects')[0]?.body).toMatchObject({
        cupolaId: casa.id,
        name: 'Reforma da cozinha',
      });
    });
    expect(await screen.findByText('Reforma da cozinha')).toBeVisible();
  });

  it('filtra pela área de quem vê e pelo prazo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = seed(api);
    renderList(api, `/projetos/lista?cupula=${casa.id}`);

    const list = await screen.findByRole('region', { name: 'Lista de projetos' });
    await user.selectOptions(
      within(list).getByLabelText('Área'),
      within(list).getByRole('option', { name: 'Casa' }),
    );
    await waitFor(() => {
      expect(screen.queryByText('Viagem de férias')).toBeNull();
    });
    expect(screen.getByText('Reforma da cozinha')).toBeVisible();
    expect(screen.getByText('Mudança feita')).toBeVisible();
    expect(screen.queryByText('Curso de desenho')).toBeNull();

    await user.click(await screen.findByRole('button', { name: 'Limpar filtros' }));
    await user.selectOptions(await screen.findByLabelText('Prazo'), 'overdue');
    expect(await screen.findByText('Curso de desenho')).toBeVisible();
    expect(screen.queryByText('Reforma da cozinha')).toBeNull();
  });

  it('busca por nome e limpa os filtros', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = seed(api);
    renderList(api, `/projetos/lista?cupula=${casa.id}`);

    const list = await screen.findByRole('region', { name: 'Lista de projetos' });
    await user.selectOptions(
      within(list).getByLabelText('Área'),
      within(list).getByRole('option', { name: 'Trabalho' }),
    );
    expect(await screen.findByText('Curso de desenho')).toBeVisible();

    await user.click(await screen.findByRole('button', { name: 'Limpar filtros' }));
    await screen.findByText('Reforma da cozinha');

    await user.type(await screen.findByLabelText('Buscar projeto'), 'viagem');
    await user.click(screen.getByRole('button', { name: 'Filtrar' }));
    expect(await screen.findByText('Viagem de férias')).toBeVisible();
    expect(screen.queryByText('Reforma da cozinha')).toBeNull();
  });

  it('mostra o vazio quando os filtros não acham nada', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = seed(api);
    renderList(api, `/projetos/lista?cupula=${casa.id}`);

    const list = await screen.findByRole('region', { name: 'Lista de projetos' });
    await user.type(within(list).getByLabelText('Buscar projeto'), 'nada com esse nome');
    await user.click(within(list).getByRole('button', { name: 'Filtrar' }));
    expect(await screen.findByText('Nenhum projeto com esses filtros')).toBeVisible();
  });
});
