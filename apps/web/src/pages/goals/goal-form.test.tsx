import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { todayKey } from '../calendar/task-item.tsx';
import { GoalsListPage } from './goals-list-page.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

function renderList(api: FakeApi) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter initialEntries={['/metas/metas']}>
            <GoalsListPage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { api, client };
}

describe('formulário de meta', () => {
  it('aplica as regras cruzadas e cria uma meta alimentada por hábito', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const habit = api.addHabit('Ler páginas', {
      kind: 'quantity',
      target: 20,
      unit: 'páginas',
    });
    api.addGoal('Rascunho existente', { startDay: todayKey(FIXED_NOW) });
    renderList(api);

    await user.click(await screen.findByRole('button', { name: 'Nova meta' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Nova meta')).toBeVisible();

    const title = within(dialog).getByLabelText('Título');
    await user.type(title, 'Ler 600 páginas');
    const start = within(dialog).getByLabelText('Valor inicial');
    const target = within(dialog).getByLabelText('Valor alvo');
    await user.type(start, '10');
    await user.type(target, '10');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(
      await within(dialog).findByText('O alvo precisa ser diferente do valor inicial.'),
    ).toBeVisible();

    await user.clear(target);
    await user.type(target, '20');
    fireEvent.change(within(dialog).getByLabelText('Início'), {
      target: { value: '2026-05-10' },
    });
    fireEvent.change(within(dialog).getByLabelText('Prazo'), {
      target: { value: '2026-05-09' },
    });
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(
      await within(dialog).findByText('O prazo precisa ser no mesmo dia do início ou depois.'),
    ).toBeVisible();

    await user.click(within(dialog).getByRole('radio', { name: 'Sim ou não' }));
    await user.selectOptions(within(dialog).getByLabelText('Fonte do progresso'), 'habit');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(
      await within(dialog).findByText(
        'Meta alimentada por hábito só pode ser numérica. Escolha a fonte manual ou volte para numérica.',
      ),
    ).toBeVisible();
    expect(api.callsTo('POST', '/goals')).toHaveLength(0);

    await user.click(within(dialog).getByRole('radio', { name: 'Numérica' }));
    fireEvent.change(within(dialog).getByLabelText('Prazo'), {
      target: { value: '2026-06-10' },
    });
    await user.type(within(dialog).getByLabelText('Unidade'), 'páginas');
    await user.selectOptions(within(dialog).getByLabelText('Hábito'), habit.id);
    expect(within(dialog).getByLabelText('O que contar')).toHaveValue('sum');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByText('Meta criada')).toBeVisible();
    expect(screen.queryByRole('dialog')).toBeNull();
    const calls = api.callsTo('POST', '/goals');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toMatchObject({
      title: 'Ler 600 páginas',
      kind: 'numeric',
      source: 'habit',
      habitId: habit.id,
      habitMetric: 'sum',
      unit: 'páginas',
      startValue: 10,
      targetValue: 20,
      startDay: '2026-05-10',
      dueDay: '2026-06-10',
    });
    expect(await screen.findByRole('link', { name: 'Ler 600 páginas' })).toBeVisible();
  });

  it('liga a meta a uma nota pelo mesmo seletor do hábito (REV-4-15)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const page = api.addPage('Plano de leitura');
    api.addGoal('Rascunho existente', { startDay: todayKey(FIXED_NOW) });
    renderList(api);

    await user.click(await screen.findByRole('button', { name: 'Nova meta' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Título'), 'Ler 12 livros');
    await user.type(within(dialog).getByLabelText('Valor inicial'), '0');
    await user.type(within(dialog).getByLabelText('Valor alvo'), '12');

    await user.click(within(dialog).getByRole('button', { name: 'Ligar a uma nota' }));
    const picker = await screen.findByRole('dialog', { name: 'Ligar a uma nota' });
    await user.type(within(picker).getByLabelText('Buscar nota'), 'Plano');
    await user.click(await within(picker).findByRole('button', { name: 'Plano de leitura' }));

    expect(await within(dialog).findByText('Plano de leitura')).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByText('Meta criada')).toBeVisible();
    expect(api.callsTo('POST', '/goals')[0]?.body).toMatchObject({ pageId: page.id });
  });

  it('cria a meta financeira com duas contas e o alvo em reais (REV-5-02)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const savings = api.addFinanceAccount('Poupança', 'savings', {
      openingBalanceCents: 250_000,
    });
    const investment = api.addFinanceAccount('Reserva CDB', 'investment');
    api.addFinanceAccount('Visa', 'credit_card');
    api.addFinanceAccount('Conta antiga', 'checking', { archivedAt: api.now });
    api.addGoal('Rascunho existente', { startDay: todayKey(FIXED_NOW) });
    renderList(api);

    await user.click(await screen.findByRole('button', { name: 'Nova meta' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Título'), 'Reserva de emergência');
    await user.selectOptions(within(dialog).getByLabelText('Fonte do progresso'), 'finance');

    expect(within(dialog).getByRole('radio', { name: 'Numérica' })).toBeChecked();
    expect(within(dialog).getByLabelText('Unidade')).toHaveValue('R$');

    await user.type(within(dialog).getByLabelText('Valor alvo em reais'), '10.000,00');
    expect(within(dialog).queryByRole('checkbox', { name: /Visa/ })).toBeNull();
    expect(within(dialog).queryByRole('checkbox', { name: /Conta antiga/ })).toBeNull();

    await user.click(within(dialog).getByRole('checkbox', { name: /Poupança/ }));
    await user.click(await within(dialog).findByRole('checkbox', { name: /Reserva CDB/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByText('Meta criada')).toBeVisible();
    expect(api.callsTo('POST', '/goals')[0]?.body).toMatchObject({
      title: 'Reserva de emergência',
      kind: 'numeric',
      source: 'finance',
      financeMetric: 'balance',
      financeAccountIds: [savings.id, investment.id],
      unit: 'R$',
      startValue: 0,
      targetValue: 10_000,
    });
    expect(await screen.findByRole('link', { name: 'Reserva de emergência' })).toBeVisible();
    expect(screen.getByText('R$ 2.500,00 de R$ 10.000,00')).toBeVisible();
  });

  it('edita a métrica e as contas de uma meta financeira', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const savings = api.addFinanceAccount('Poupança', 'savings', {
      openingBalanceCents: 500_000,
    });
    const investment = api.addFinanceAccount('Reserva CDB', 'investment');
    const goal = api.addGoal('Reserva de emergência', {
      source: 'finance',
      financeMetric: 'balance',
      financeAccountIds: [savings.id, investment.id],
      unit: 'R$',
      startValue: 0,
      targetValue: 10_000,
      startDay: todayKey(FIXED_NOW),
    });
    renderList(api);

    await user.click(await screen.findByRole('button', { name: 'Editar Reserva de emergência' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Valor alvo em reais')).toHaveValue('10.000,00');

    await user.selectOptions(within(dialog).getByLabelText('O que contar'), 'saved');
    await user.click(await within(dialog).findByRole('checkbox', { name: /Reserva CDB/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByText('Meta salva')).toBeVisible();
    expect(api.callsTo('PATCH', `/goals/${goal.id}`)[0]?.body).toMatchObject({
      source: 'finance',
      financeMetric: 'saved',
      financeAccountIds: [savings.id],
      unit: 'R$',
      targetValue: 10_000,
    });
  });

  it('preserva o vínculo da conta removida quando só o título muda', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const savings = api.addFinanceAccount('Poupança', 'savings');
    const archived = api.addFinanceAccount('Conta antiga', 'checking', { archivedAt: api.now });
    const goal = api.addGoal('Reserva de emergência', {
      source: 'finance',
      financeMetric: 'balance',
      financeAccountIds: [savings.id, archived.id],
      unit: 'R$',
      startValue: 0,
      targetValue: 10_000,
      startDay: todayKey(FIXED_NOW),
    });
    renderList(api);

    await user.click(await screen.findByRole('button', { name: 'Editar Reserva de emergência' }));
    const dialog = await screen.findByRole('dialog');
    const archivedBox = await within(dialog).findByRole('checkbox', { name: /Conta antiga/ });
    expect(archivedBox).toBeChecked();
    expect(archivedBox).toBeDisabled();

    const title = within(dialog).getByLabelText('Título');
    await user.clear(title);
    await user.type(title, 'Reserva de emergência maior');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByText('Meta salva')).toBeVisible();
    const body = api.callsTo('PATCH', `/goals/${goal.id}`)[0]?.body as Record<string, unknown>;
    expect(body).not.toHaveProperty('financeAccountIds');
  });

  it('salva a meta de projeto removido quando só o título muda (fase 6, 2.8)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const removedProjectId = api.id();
    api.addGoal('Concluir a reforma', {
      source: 'project',
      projectId: removedProjectId,
      unit: 'tarefas',
      startValue: 0,
      targetValue: 10,
      startDay: todayKey(FIXED_NOW),
    });
    renderList(api);

    await user.click(await screen.findByRole('button', { name: 'Editar Concluir a reforma' }));
    const dialog = await screen.findByRole('dialog');
    const title = within(dialog).getByLabelText('Título');
    await user.clear(title);
    await user.type(title, 'Concluir a reforma depois');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByText('Meta salva')).toBeVisible();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.callsTo('PATCH', `/goals/${api.goals[0]?.id ?? ''}`)[0]?.body).toMatchObject({
      title: 'Concluir a reforma depois',
      source: 'project',
    });
  });

  it('não envia o projectId quando ele não mudou', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const project = api.addProject('Reforma da cozinha');
    const goal = api.addGoal('Concluir 10 tarefas', {
      source: 'project',
      projectId: project.id,
      unit: 'tarefas',
      startValue: 0,
      targetValue: 10,
      startDay: todayKey(FIXED_NOW),
    });
    renderList(api);

    await user.click(await screen.findByRole('button', { name: 'Editar Concluir 10 tarefas' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('option', { name: 'Reforma da cozinha' });
    expect(within(dialog).getByLabelText('Projeto')).toHaveDisplayValue('Reforma da cozinha');
    const title = within(dialog).getByLabelText('Título');
    await user.clear(title);
    await user.type(title, 'Concluir 20 tarefas');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByText('Meta salva')).toBeVisible();
    const body = api.callsTo('PATCH', `/goals/${goal.id}`)[0]?.body as Record<string, unknown>;
    expect(body).toMatchObject({ source: 'project', title: 'Concluir 20 tarefas' });
    expect(body).not.toHaveProperty('projectId');
  });

  it('mostra o projeto removido no seletor da meta', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addGoal('Concluir a reforma', {
      source: 'project',
      projectId: api.id(),
      unit: 'tarefas',
      startValue: 0,
      targetValue: 10,
      startDay: todayKey(FIXED_NOW),
    });
    renderList(api);

    await user.click(await screen.findByRole('button', { name: 'Editar Concluir a reforma' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('option', { name: 'Projeto removido' })).toBeVisible();
    expect(within(dialog).getByLabelText('Projeto')).toHaveDisplayValue('Projeto removido');
  });

  it('aplica a regra cruzada ao editar uma meta existente', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addGoal('Meta para editar', {
      startValue: 0,
      targetValue: 100,
      startDay: todayKey(FIXED_NOW),
    });
    renderList(api);

    await user.click(await screen.findByRole('button', { name: 'Editar Meta para editar' }));
    const dialog = await screen.findByRole('dialog');
    const target = within(dialog).getByLabelText('Valor alvo');
    await user.clear(target);
    await user.type(target, '0');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(
      await within(dialog).findByText('O alvo precisa ser diferente do valor inicial.'),
    ).toBeVisible();
    expect(api.callsTo('PATCH', `/goals/${api.goals[0]?.id ?? ''}`)).toHaveLength(0);
  });
});
