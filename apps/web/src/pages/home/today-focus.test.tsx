import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { TodayFocus } from './today-focus.tsx';

const WEEK = '2026-11-09';
const FAKE_NOW = Date.UTC(2026, 10, 13, 15, 0);

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(FAKE_NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderCard(api: FakeApi) {
  const router = createMemoryRouter([{ path: '/', element: <TodayFocus /> }], {
    initialEntries: ['/'],
  });
  render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

function focusTask(api: FakeApi, title: string) {
  const task = api.addTask(title);
  api.taskFocus.push({ id: api.id(), taskId: task.id, weekStart: WEEK });
  return task;
}

describe('cartão do foco da semana', () => {
  it('mostra as tarefas em foco com a semana e conta até cinco', async () => {
    const api = new FakeApi().install();
    focusTask(api, 'Revisar contrato');
    focusTask(api, 'Ligar para Helena');

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Foco da semana' });
    expect(await within(card).findByText('Revisar contrato')).toBeInTheDocument();
    expect(within(card).getByText('Ligar para Helena')).toBeInTheDocument();
    expect(within(card).getByText('2 de 5')).toBeInTheDocument();
    expect(within(card).getByText('Semana 46')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Ver o foco em Tarefas' })).toHaveAttribute(
      'href',
      '/projetos/tarefas?foco=1',
    );
  });

  it('acima de cinco, mostra só cinco e o "+N"', async () => {
    const api = new FakeApi().install();
    for (let index = 1; index <= 7; index += 1) focusTask(api, `Foco ${String(index)}`);

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Foco da semana' });
    const rows = await within(card).findAllByRole('listitem');
    expect(rows).toHaveLength(5);
    expect(within(card).getByText('Foco 5')).toBeInTheDocument();
    expect(within(card).queryByText('Foco 6')).not.toBeInTheDocument();
    expect(within(card).getByText('+2')).toBeInTheDocument();
  });

  it('marcar como feita conclui a tarefa', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    const task = focusTask(api, 'Revisar contrato');

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Foco da semana' });
    const checkbox = await within(card).findByRole('checkbox', {
      name: 'Concluir: Revisar contrato',
    });
    await user.click(checkbox);

    await waitFor(() => {
      expect(api.callsTo('POST', `/tasks/${task.id}/complete`)).toHaveLength(1);
    });
    expect(within(card).getByRole('checkbox', { name: 'Reabrir: Revisar contrato' })).toBeChecked();
  });

  it('num projeto de cúpula que a pessoa só lê, a caixa fica desabilitada', async () => {
    const api = new FakeApi().install();
    const cupola = api.addCupola('Equipe');
    const status = api.addProjectStatus(cupola.id, 'A fazer');
    const project = api.addProject('Projeto', { cupolaId: cupola.id, statusId: status.id });
    const task = api.addTask('Revisar contrato', { projectId: project.id });
    api.taskFocus.push({ id: api.id(), taskId: task.id, weekStart: WEEK });
    const membership = api.cupolaMembers.find((item) => item.cupolaId === cupola.id);
    if (membership === undefined) throw new Error('Sem vínculo com a cúpula.');
    membership.role = 'viewer';

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Foco da semana' });
    expect(await within(card).findByText('Você só lê este projeto')).toBeInTheDocument();
    expect(
      within(card).getByRole('checkbox', { name: 'Concluir: Revisar contrato' }),
    ).toBeDisabled();
  });

  it('o papel vem na resposta do foco, sem um GET de projeto por linha', async () => {
    const api = new FakeApi().install();
    const cupola = api.addCupola('Equipe');
    const status = api.addProjectStatus(cupola.id, 'A fazer');
    const project = api.addProject('Projeto', { cupolaId: cupola.id, statusId: status.id });
    for (let index = 1; index <= 3; index += 1) {
      const task = api.addTask(`Foco ${String(index)}`, { projectId: project.id });
      api.taskFocus.push({ id: api.id(), taskId: task.id, weekStart: WEEK });
    }

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Foco da semana' });
    expect(await within(card).findByText('Foco 3')).toBeInTheDocument();
    const projectCalls = api.calls.filter(
      (call) => call.method === 'GET' && call.path.startsWith('/projects/'),
    );
    expect(projectCalls).toEqual([]);
  });

  it('sem foco, o cartão some', async () => {
    const api = new FakeApi().install();

    renderCard(api);

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('region', { name: 'Foco da semana' })).not.toBeInTheDocument();
  });

  it('mostra o esqueleto enquanto carrega', () => {
    const api = new FakeApi().install();

    renderCard(api);

    expect(screen.getByRole('status', { name: 'Carregando o foco da semana' })).toBeInTheDocument();
  });

  it('com erro, mostra "Tentar de novo"', async () => {
    const api = new FakeApi().install();
    api.force('GET /tasks/focus', 500, 'internal_error');

    renderCard(api);

    expect(await screen.findByText('Não deu para carregar o foco da semana')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});
