import type { LifeArea } from '@cupula/contracts';
import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { ProjectsTasksPage } from './tasks.tsx';

/*
 * Visão "Tarefas" de Projetos (contrato da fase 6, seções 2.4, 2.10, 5.3 e 7.6).
 *
 * A tela lê `GET /projects/tasks`: todas as tarefas que a pessoa pode ver, agrupadas por
 * projeto e pela seção "Avulsas", com filtros, cursor e a conclusão no próprio item. Em
 * 360 px vira uma lista de cartões, sem tabela.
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

function renderTasks(api: FakeApi, entry = '/projetos/tarefas') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter initialEntries={[entry]}>
            <ProjectsTasksPage />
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

function statusOf(api: FakeApi, cupolaId: string, kind: string) {
  const status = api.projectStatuses.find(
    (item) => item.cupolaId === cupolaId && item.kind === kind,
  );
  if (status === undefined) throw new Error(`Status ${kind} ausente no fake.`);
  return status;
}

describe('visão de tarefas', () => {
  it('agrupa por projeto com "Avulsas" no fim, sem tabela', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const reforma = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    api.addTask('Comprar piso', { projectId: reforma.id });
    api.addTask('Lavar a louça');

    renderTasks(api);

    const reformaGroup = await screen.findByRole('region', { name: 'Reforma da cozinha' });
    expect(within(reformaGroup).getByText('Comprar piso')).toBeVisible();

    const avulsas = screen.getByRole('region', { name: 'Avulsas' });
    expect(within(avulsas).getByText('Lavar a louça')).toBeVisible();
    expect(within(avulsas).queryByText('Comprar piso')).toBeNull();

    // Em 360 px a visão é uma lista de cartões, nunca uma tabela.
    expect(screen.queryByRole('table')).toBeNull();
    expect(document.querySelector('[data-area="projects"]')).not.toBeNull();
  });

  it('filtra pelo tipo do status do projeto', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const active = statusOf(api, casa.id, 'active');
    const done = statusOf(api, casa.id, 'done');
    const emAndamento = api.addProject('Reforma da cozinha', {
      cupolaId: casa.id,
      statusId: active.id,
    });
    const concluido = api.addProject('Mudança feita', {
      cupolaId: casa.id,
      statusId: done.id,
    });
    api.addTask('Comprar piso', { projectId: emAndamento.id });
    api.addTask('Guardar caixas', { projectId: concluido.id });

    renderTasks(api);

    await screen.findByRole('region', { name: 'Reforma da cozinha' });
    await user.selectOptions(await screen.findByLabelText('Tipo de status'), 'done');

    expect(await screen.findByRole('region', { name: 'Mudança feita' })).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Reforma da cozinha' })).toBeNull();
    });
  });

  it('filtra pela área da vida de quem vê e pelo prazo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const casaArea = lifeArea(api, 'Casa');
    const trabalho = lifeArea(api, 'Trabalho');
    const reforma = api.addProject('Reforma da cozinha', {
      cupolaId: casa.id,
      lifeAreaId: casaArea.id,
    });
    const curso = api.addProject('Curso de desenho', {
      cupolaId: casa.id,
      lifeAreaId: trabalho.id,
      dueDay: shiftDay(todayDay(api.now), -2),
    });
    api.addTask('Comprar piso', { projectId: reforma.id });
    api.addTask('Fazer exercício', {
      projectId: curso.id,
      dueDate: shiftDay(todayDay(api.now), -1),
    });

    renderTasks(api);

    await screen.findByRole('region', { name: 'Curso de desenho' });
    await user.selectOptions(
      await screen.findByLabelText('Área'),
      screen.getByRole('option', { name: 'Trabalho' }),
    );
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Reforma da cozinha' })).toBeNull();
    });
    expect(screen.getByRole('region', { name: 'Curso de desenho' })).toBeVisible();

    await user.click(await screen.findByRole('button', { name: 'Limpar filtros' }));
    await user.selectOptions(await screen.findByLabelText('Prazo'), 'overdue');
    expect(await screen.findByText('Fazer exercício')).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByText('Comprar piso')).toBeNull();
    });
  });

  it('filtra por projeto', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const reforma = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    const viagem = api.addProject('Viagem de férias', { cupolaId: casa.id });
    api.addTask('Comprar piso', { projectId: reforma.id });
    api.addTask('Reservar hotel', { projectId: viagem.id });

    renderTasks(api);

    await screen.findByRole('region', { name: 'Reforma da cozinha' });
    const filters = screen.getByRole('form', { name: 'Filtros de tarefas' });
    await user.selectOptions(
      within(filters).getByLabelText('Projeto'),
      within(filters).getByRole('option', { name: 'Viagem de férias' }),
    );

    expect(await screen.findByText('Reservar hotel')).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByText('Comprar piso')).toBeNull();
    });
  });

  it('carrega a próxima página por cursor', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const reforma = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    for (let index = 1; index <= 55; index += 1) {
      api.addTask(`Tarefa ${String(index).padStart(2, '0')}`, { projectId: reforma.id });
    }

    renderTasks(api);

    expect(await screen.findByText('Tarefa 01')).toBeVisible();
    expect(screen.queryByText('Tarefa 55')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Carregar mais' }));

    expect(await screen.findByText('Tarefa 55')).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull();
    });
  });

  it('conclui a tarefa ali mesmo e mantém o grupo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const reforma = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    const task = api.addTask('Comprar piso', { projectId: reforma.id });

    renderTasks(api);

    await user.click(await screen.findByRole('checkbox', { name: 'Concluir Comprar piso' }));
    await waitFor(() => {
      expect(api.callsTo('POST', `/tasks/${task.id}/complete`)).toHaveLength(1);
    });
    await waitFor(() => {
      expect(api.tasks.find((item) => item.id === task.id)?.status).toBe('done');
    });
    expect(await screen.findByRole('checkbox', { name: 'Reabrir Comprar piso' })).toBeChecked();
    expect(screen.getByRole('region', { name: 'Reforma da cozinha' })).toBeVisible();
  });

  it('cria tarefa inline no projeto escolhido', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const reforma = api.addProject('Reforma da cozinha', { cupolaId: casa.id });

    renderTasks(api);

    const quick = await screen.findByRole('form', { name: 'Nova tarefa' });
    await user.type(within(quick).getByLabelText('Nova tarefa'), 'Comprar piso');
    await user.selectOptions(
      within(quick).getByLabelText('Projeto da tarefa'),
      within(quick).getByRole('option', { name: 'Reforma da cozinha' }),
    );
    await user.click(within(quick).getByRole('button', { name: 'Adicionar tarefa' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/tasks')[0]?.body).toMatchObject({
        title: 'Comprar piso',
        projectId: reforma.id,
      });
    });
    expect(await screen.findByRole('region', { name: 'Reforma da cozinha' })).toBeVisible();
    expect(await screen.findByText('Comprar piso')).toBeVisible();
  });

  it('abre a tarefa destacada pelo link da busca', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const reforma = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    const task = api.addTask('Comprar piso', { projectId: reforma.id });

    renderTasks(api, `/projetos/tarefas?tarefa=${task.id}`);

    const item = await screen.findByRole('listitem', { name: 'Comprar piso' });
    expect(item).toHaveAttribute('data-highlight', 'true');
  });
});
