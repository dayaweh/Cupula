import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { todayClock } from './today-agenda.tsx';
import { TodayTasks } from './today-tasks.tsx';

/*
 * "Tarefas e rotinas do dia" da Início (contrato da fase 2, seções 2.4, 2.5, 7.2, 7.5 e 7.8).
 *
 * Hoje e atrasadas dividem o cartão, cada uma com o seu bloco; a caixa de marcar conclui a
 * tarefa (`POST /tasks/:id/complete`) e a rotina traz os passos marcáveis no dia
 * (`POST /routines/:id/check`) — sem abrir a área de Calendário.
 */

const TIME_ZONE = 'America/Sao_Paulo';
const CLOCK = todayClock(Date.now(), TIME_ZONE);
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

/** Dia anterior ao de hoje, sem depender do fuso do processo. */
function previousDay(day: string): string {
  const date = new Date(`${day}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

function renderTasks(api: FakeApi) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter initialEntries={['/']}>
            <TodayTasks />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return api;
}

describe('tarefas e rotinas do dia na Início', () => {
  it('mostra as tarefas de hoje e as atrasadas em blocos próprios (2.4)', async () => {
    const api = new FakeApi();
    api.addTask('Comprar café', { dueDate: CLOCK.day });
    api.addTask('Pagar a conta', { dueDate: previousDay(CLOCK.day) });
    renderTasks(api);

    const today = await screen.findByRole('region', { name: 'Hoje' });
    expect(await within(today).findByRole('button', { name: 'Comprar café' })).toBeInTheDocument();

    const overdue = screen.getByRole('region', { name: 'Atrasadas' });
    expect(within(overdue).getByRole('button', { name: 'Pagar a conta' })).toBeInTheDocument();
    expect(within(overdue).getByText('Atrasada')).toBeInTheDocument();
    // A atrasada não é duplicada em Hoje.
    expect(within(today).queryByRole('button', { name: 'Pagar a conta' })).not.toBeInTheDocument();
  });

  it('conclui a tarefa pela caixa de marcar, com revisão da linha (2.8)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const task = api.addTask('Comprar café', { dueDate: CLOCK.day });
    renderTasks(api);

    await user.click(await screen.findByRole('checkbox', { name: 'Concluir: Comprar café' }));

    const calls = api.callsTo('POST', `/tasks/${task.id}/complete`);
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0]?.rawBody ?? '{}')).toEqual({ baseRevision: 1 });
  });

  it('tarefa já concluída reabre pela mesma caixa, sem pedir concluir de novo (4.4)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const task = api.addTask('Comprar café', { dueDate: CLOCK.day, status: 'done' });
    renderTasks(api);

    await user.click(await screen.findByRole('checkbox', { name: 'Reabrir: Comprar café' }));

    expect(api.callsTo('POST', `/tasks/${task.id}/reopen`)).toHaveLength(1);
    expect(api.callsTo('POST', `/tasks/${task.id}/complete`)).toHaveLength(0);
  });

  it('marca o passo da rotina no dia, ali mesmo (2.5)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const routine = api.addRoutine('Rotina da manhã', {
      daysOfWeek: ALL_DAYS,
      steps: ['Beber água', 'Alongar'],
    });
    renderTasks(api);

    await user.click(await screen.findByRole('checkbox', { name: 'Marcar passo: Beber água' }));

    const calls = api.callsTo('POST', `/routines/${routine.id}/check`);
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0]?.rawBody ?? '{}')).toEqual({
      stepId: routine.steps[0]?.id,
      day: CLOCK.day,
      checked: true,
    });
  });

  it('sem tarefa e sem rotina, diz que nada há para hoje (7.5)', async () => {
    renderTasks(new FakeApi());
    expect(await screen.findByText('Nada para hoje', { selector: 'span' })).toBeInTheDocument();
  });

  it('erro das tarefas mantém o cartão com tentar de novo (7.5)', async () => {
    const api = new FakeApi();
    api.force('GET /tasks/today', 500, 'internal_error');
    renderTasks(api);

    expect(
      await screen.findByRole('heading', { name: 'Não deu para carregar as tarefas de hoje' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});
