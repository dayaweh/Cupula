import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { ProjectsTasksPage } from './tasks.tsx';

const WEEK = '2026-11-09';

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

function focusTask(api: FakeApi, title: string) {
  const task = api.addTask(title);
  api.taskFocus.push({ id: api.id(), taskId: task.id, weekStart: WEEK });
  return task;
}

describe('filtro e selo do foco da semana em Tarefas', () => {
  it('abre com o filtro ligado por ?foco=1 e mostra só o foco da semana', async () => {
    const api = new FakeApi();
    focusTask(api, 'Revisar contrato');
    api.addTask('Fora do foco');

    renderTasks(api, '/projetos/tarefas?foco=1');

    expect(await screen.findByText('Revisar contrato')).toBeInTheDocument();
    expect(screen.queryByText('Fora do foco')).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Foco da semana' })).toBeChecked();
    expect(api.callsTo('GET', '/tasks/focus')).toHaveLength(1);
  });

  it('marca o item em foco com o selo "Foco"', async () => {
    const api = new FakeApi();
    focusTask(api, 'Revisar contrato');
    api.addTask('Fora do foco');

    renderTasks(api);

    const focusedRow = await screen.findByRole('listitem', { name: 'Revisar contrato' });
    expect(await within(focusedRow).findByText('Foco')).toBeInTheDocument();
    const otherRow = screen.getByRole('listitem', { name: 'Fora do foco' });
    expect(within(otherRow).queryByText('Foco')).not.toBeInTheDocument();
  });

  it('liga e desliga o filtro pela caixa "Foco da semana"', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    focusTask(api, 'Revisar contrato');
    api.addTask('Fora do foco');

    renderTasks(api);

    expect(await screen.findByText('Fora do foco')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Foco da semana' }));

    await waitFor(() => {
      expect(screen.queryByText('Fora do foco')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Revisar contrato')).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Foco da semana' }));
    expect(await screen.findByText('Fora do foco')).toBeInTheDocument();
  });
});
