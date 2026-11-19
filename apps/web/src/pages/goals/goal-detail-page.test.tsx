import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { dateKeyOf } from '../calendar/task-dialog.tsx';
import { todayKey } from '../calendar/task-item.tsx';
import { GoalDetailPage } from './goal-detail-page.tsx';

/*
 * Detalhe da meta (contrato da fase 4, seções 2.6, 4.1, 4.3, 7.1 e 7.5) contra a fake-api:
 * gráfico real × ideal com a tabela equivalente, check-in mudando o percentual, marcos
 * mudando o progresso, concluir/reabrir e o aviso de hábito removido com a conversão.
 *
 * QA-4-01: marco e check-in devolvem a **meta inteira**; é ela que atualiza a tela, sem
 * aviso de erro e sem recarregar a página.
 */

const DAY = 86_400_000;
const TODAY = todayKey(Date.now());

function shiftDay(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  return dateKeyOf(Date.UTC(year ?? 0, (month ?? 1) - 1, date ?? 1, 12) + days * DAY);
}

function renderDetail(api: FakeApi, goalId: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter initialEntries={[`/metas/metas/${goalId}`]}>
            <Routes>
              <Route path="/metas/metas/:goalId" element={<GoalDetailPage />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { api, client };
}

describe('detalhe da meta', () => {
  it('desenha real × ideal, mostra a tabela equivalente e o check-in muda o percentual', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const goal = api.addGoal('Ler 600 páginas', {
      startValue: 0,
      targetValue: 600,
      unit: 'páginas',
      startDay: shiftDay(TODAY, -10),
      dueDay: shiftDay(TODAY, 20),
    });
    api.addGoalCheckin(goal.id, shiftDay(TODAY, -5), 300);
    renderDetail(api, goal.id);

    expect(await screen.findByRole('heading', { level: 1, name: 'Ler 600 páginas' })).toBeVisible();
    expect(
      screen.getByRole('img', { name: 'Progresso real e ritmo ideal de Ler 600 páginas' }),
    ).toBeVisible();
    expect(screen.getByText('50%')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Ver como tabela' }));
    const table = screen.getByRole('table', {
      name: 'Progresso real e ritmo ideal de Ler 600 páginas',
    });
    expect(within(table).getByText('300 páginas')).toBeVisible();
    expect(within(table).getByText('Dia')).toBeVisible();

    await user.type(screen.getByLabelText('Valor'), '600');
    await user.click(screen.getByRole('button', { name: 'Registrar progresso' }));

    expect(await screen.findByText('100%')).toBeVisible();
    expect(api.callsTo('POST', `/goals/${goal.id}/checkins`)).toHaveLength(1);
    expect(screen.queryByText('Não deu para registrar o progresso')).toBeNull();
    expect(screen.getAllByText('Concluída').length).toBeGreaterThan(0);
    expect(screen.getByText('600 páginas de 600 páginas')).toBeVisible();
  });

  it('meta de projeto mostra tarefas inteiras no eixo e não repete o dia', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const active = api.projectStatuses.find(
      (item) => item.cupolaId === casa.id && item.kind === 'active',
    );
    if (active === undefined) throw new Error('Status ausente.');
    const project = api.addProject('Reforma da cozinha', {
      cupolaId: casa.id,
      statusId: active.id,
    });
    const goal = api.addGoal('Concluir 10 tarefas da reforma', {
      source: 'project',
      projectId: project.id,
      unit: 'tarefas',
      startValue: 0,
      targetValue: 10,
      startDay: shiftDay(TODAY, -2),
    });
    api.addGoalCheckin(goal.id, shiftDay(TODAY, -1), 3);
    renderDetail(api, goal.id);

    await screen.findByRole('heading', { level: 1, name: 'Concluir 10 tarefas da reforma' });
    const chart = screen.getByRole('img', {
      name: 'Progresso real e ritmo ideal de Concluir 10 tarefas da reforma',
    });
    const yLabels = within(chart)
      .getAllByText(/tarefas$/u)
      .map((node) => node.textContent);
    expect(yLabels.length).toBeGreaterThan(0);
    for (const label of yLabels) {
      expect(label).toMatch(/^\d+ tarefas$/u);
    }
    const xLabels = within(chart)
      .getAllByText(/^\d{2}\/\d{2}$/u)
      .map((node) => node.textContent);
    expect(xLabels.length).toBeGreaterThanOrEqual(2);
    expect(new Set(xLabels).size).toBe(xLabels.length);
  });

  it('marca marcos, muda o progresso e reordena por teclado', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const goal = api.addGoal('Publicar livro', { kind: 'milestones', startDay: TODAY });
    api.addGoalMilestone(goal.id, 'Escrever', { done: true });
    const review = api.addGoalMilestone(goal.id, 'Revisar');
    renderDetail(api, goal.id);

    expect((await screen.findAllByText('1 de 2 marcos')).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('checkbox', { name: 'Concluir Revisar' }));
    expect((await screen.findAllByText('2 de 2 marcos')).length).toBeGreaterThan(0);
    expect(
      api.callsTo('PATCH', `/goals/${goal.id}/milestones/${review.id}`).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText('Concluída').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('checkbox', { name: 'Reabrir Revisar' }));
    expect((await screen.findAllByText('1 de 2 marcos')).length).toBeGreaterThan(0);

    await user.type(screen.getByLabelText('Marco'), 'Imprimir');
    await user.click(screen.getByRole('button', { name: 'Adicionar' }));
    expect((await screen.findAllByText('1 de 3 marcos')).length).toBeGreaterThan(0);
    expect(api.callsTo('POST', `/goals/${goal.id}/milestones`)).toHaveLength(1);
    // QA-4-01: a escrita devolve a meta inteira; nada de aviso de falha depois do 200.
    expect(screen.queryByText('Não deu para salvar o marco')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Mover Imprimir para cima' }));
    expect(api.callsTo('PUT', `/goals/${goal.id}/milestones/order`)).toHaveLength(1);
  });

  it('conclui e reabre uma meta de sim ou não', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const goal = api.addGoal('Viajar para o Chile', {
      kind: 'boolean',
      startDay: TODAY,
      dueDay: shiftDay(TODAY, 60),
    });
    renderDetail(api, goal.id);

    await user.click(await screen.findByRole('button', { name: 'Concluir meta' }));
    expect(await screen.findByText('Meta concluída')).toBeVisible();
    expect(api.callsTo('POST', `/goals/${goal.id}/complete`)).toHaveLength(1);
    expect(await screen.findByRole('button', { name: 'Reabrir meta' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Reabrir meta' }));
    expect(await screen.findByText('Meta reaberta')).toBeVisible();
    expect(api.callsTo('POST', `/goals/${goal.id}/reopen`)).toHaveLength(1);
    expect(await screen.findByRole('button', { name: 'Concluir meta' })).toBeVisible();
  });

  it('mostra o percentual vindo das contas e ele muda com um depósito (I3)', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const savings = api.addFinanceAccount('Poupança', 'savings');
    api.addFinanceTransaction('Depósito', {
      kind: 'income',
      amountCents: 250_000,
      accountId: savings.id,
      day: TODAY,
    });
    const goal = api.addGoal('Reserva de emergência', {
      source: 'finance',
      financeMetric: 'balance',
      financeAccountIds: [savings.id],
      unit: 'R$',
      startValue: 0,
      targetValue: 10_000,
      startDay: TODAY,
    });
    const { client } = renderDetail(api, goal.id);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Reserva de emergência' }),
    ).toBeVisible();
    expect(screen.getByText('25%')).toBeVisible();
    // Valores em moeda pelo `formatCurrency`, não "2500 R$".
    expect(screen.getByText('R$ 2.500,00 de R$ 10.000,00')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Contas da meta' })).toBeVisible();
    expect(await screen.findByText('Poupança · R$ 2.500,00')).toBeVisible();

    // O depósito entra pelas Finanças, que invalida `['goals']` (I3); a meta relê o saldo.
    api.addFinanceTransaction('Depósito', {
      kind: 'income',
      amountCents: 350_000,
      accountId: savings.id,
      day: TODAY,
    });
    await act(async () => {
      await client.invalidateQueries();
    });

    expect(await screen.findByText('60%')).toBeVisible();
    expect(screen.getByText('R$ 6.000,00 de R$ 10.000,00')).toBeVisible();
  });

  it('avisa quando a conta ligada foi arquivada (2.7)', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const savings = api.addFinanceAccount('Poupança', 'savings', {
      openingBalanceCents: 100_000,
    });
    const old = api.addFinanceAccount('Conta antiga', 'checking', { archivedAt: api.now });
    const goal = api.addGoal('Reserva de emergência', {
      source: 'finance',
      financeMetric: 'balance',
      financeAccountIds: [savings.id, old.id],
      unit: 'R$',
      startValue: 0,
      targetValue: 10_000,
      startDay: TODAY,
    });
    renderDetail(api, goal.id);

    expect(await screen.findByRole('alert', { name: 'Conta removida ou arquivada' })).toBeVisible();
    expect(await screen.findByText('· Arquivada')).toBeVisible();
    // Dois caminhos para Contas: o do aviso e o do cartão das contas ligadas.
    expect(screen.getAllByRole('link', { name: 'Abrir Contas' }).length).toBeGreaterThan(0);
    // A conta arquivada continua listada: o vínculo e o aviso não somem (2.7).
    expect(screen.getByText('Conta antiga')).toBeVisible();
  });

  it('avisa quando a conta ligada foi apagada (2.7)', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const savings = api.addFinanceAccount('Poupança', 'savings', {
      openingBalanceCents: 100_000,
    });
    const temporary = api.addFinanceAccount('Conta temporária', 'checking');
    const goal = api.addGoal('Reserva de emergência', {
      source: 'finance',
      financeMetric: 'balance',
      financeAccountIds: [savings.id, temporary.id],
      unit: 'R$',
      startValue: 0,
      targetValue: 10_000,
      startDay: TODAY,
    });
    // A conta some do servidor; a meta continua com o vínculo e mostra o aviso (2.7).
    api.install();
    await fetch(`/api/v1/finance/accounts/${temporary.id}`, {
      method: 'DELETE',
      headers: { 'X-Cupula-Request': '1' },
    });
    renderDetail(api, goal.id);

    expect(await screen.findByRole('alert', { name: 'Conta removida ou arquivada' })).toBeVisible();
    expect(await screen.findByText('Conta removida')).toBeVisible();
    expect(screen.queryByText('Conta temporária')).toBeNull();
    // O saldo das contas vivas continua somando (a apagada fica fora, 2.7).
    expect(screen.getByText('R$ 1.000,00 de R$ 10.000,00')).toBeVisible();
  });

  it('avisa hábito removido e converte a meta para manual', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const habit = api.addHabit('Ler páginas', {
      kind: 'quantity',
      target: 20,
      unit: 'páginas',
    });
    const goal = api.addGoal('Ler 600 páginas', {
      startValue: 0,
      targetValue: 600,
      unit: 'páginas',
      source: 'habit',
      habitId: habit.id,
      habitMetric: 'sum',
      startDay: TODAY,
      dueDay: shiftDay(TODAY, 30),
    });
    // O hábito some do servidor; a meta continua e a tela oferece a conversão (4.3).
    api.install();
    await fetch(`/api/v1/habits/${habit.id}`, {
      method: 'DELETE',
      headers: { 'X-Cupula-Request': '1' },
    });
    renderDetail(api, goal.id);

    expect(await screen.findByRole('alert', { name: 'Hábito removido' })).toBeVisible();
    expect(screen.getByText('Converter para manual')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Converter para manual' }));
    expect(await screen.findByText('Meta convertida para manual')).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole('alert', { name: 'Hábito removido' })).toBeNull();
    });

    const patches = api.callsTo('PATCH', `/goals/${goal.id}`);
    expect(patches).toHaveLength(1);
    expect(patches[0]?.body).toMatchObject({
      source: 'manual',
      habitId: null,
      habitMetric: null,
    });
  });
});
