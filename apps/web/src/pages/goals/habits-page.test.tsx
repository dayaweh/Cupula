import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { HabitsPage } from './habits-page.tsx';

/*
 * Lista e gerenciamento de hábitos (contrato da fase 4, seções 2.4, 3.1, 7.1 e 7.5).
 *
 * O que este teste protege: ativos e arquivados, o formulário com todos os campos e as regras
 * cruzadas (dias da semana obrigatórios em `weekdays`, vezes por semana em `weekly`, meta e
 * incremento em `quantity`), o aviso de R5 ao mudar a meta, arquivar/desarquivar, apagar com
 * desfazer e a reordenação por teclado.
 */

function renderHabits(api: FakeApi, path = '/metas/habitos') {
  const router = createMemoryRouter(
    [
      { path: '/metas/habitos', element: <HabitsPage /> },
      { path: '/metas/habitos/:habitId', element: <p>detalhe do hábito</p> },
    ],
    { initialEntries: [path] },
  );
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { api, router, ...view };
}

describe('lista de hábitos', () => {
  it('separa os ativos dos arquivados e resume meta e frequência', async () => {
    const api = new FakeApi().install();
    api.addHabit('Água', { kind: 'quantity', target: 3, unit: 'L', step: 0.25 });
    api.addHabit('Ler', { kind: 'check', frequency: 'weekly', timesPerWeek: 5 });
    api.addHabit('Antigo', { kind: 'check', archivedAt: Date.UTC(2026, 10, 1) });

    renderHabits(api);

    expect(await screen.findByRole('heading', { name: /Ativos/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Água' })).toBeInTheDocument();
    expect(screen.getByText('3 L por dia')).toBeInTheDocument();
    expect(screen.getByText('5 vezes por semana')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Arquivados/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Antigo' })).toBeInTheDocument();
    expect(screen.getByText('Arquivado')).toBeInTheDocument();
  });

  it('sem hábito, convida a criar o primeiro', async () => {
    const api = new FakeApi().install();
    renderHabits(api);

    expect(await screen.findByRole('heading', { name: 'Nenhum hábito ainda' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Criar o primeiro hábito' })).toBeInTheDocument();
  });

  it('o atalho ?novo=1 abre o formulário de criação', async () => {
    const api = new FakeApi().install();
    renderHabits(api, '/metas/habitos?novo=1');

    expect(await screen.findByRole('dialog', { name: 'Novo hábito' })).toBeInTheDocument();
  });
});

describe('formulário de hábito', () => {
  it('cria um hábito de quantidade com meta, unidade e incremento', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    renderHabits(api);

    await user.click(await screen.findByRole('button', { name: 'Novo hábito' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo hábito' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Água');
    await user.selectOptions(within(dialog).getByLabelText('Tipo'), 'quantity');
    await user.type(within(dialog).getByLabelText('Meta do dia'), '3000');
    await user.type(within(dialog).getByLabelText('Unidade'), 'ml');
    await user.type(within(dialog).getByLabelText('Incremento do toque'), '250');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(await screen.findByRole('heading', { name: 'Água' })).toBeInTheDocument();
    expect(api.callsTo('POST', '/habits')[0]?.body).toMatchObject({
      title: 'Água',
      kind: 'quantity',
      target: 3000,
      unit: 'ml',
      step: 250,
      frequency: 'daily',
    });
  });

  it('recusa frequência em dias da semana sem nenhum dia marcado', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    renderHabits(api);

    await user.click(await screen.findByRole('button', { name: 'Novo hábito' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo hábito' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Corrida');
    await user.selectOptions(within(dialog).getByLabelText('Frequência'), 'weekdays');
    for (const box of within(dialog).getAllByRole('checkbox')) {
      if (box.getAttribute('aria-checked') === 'true') await user.click(box);
    }
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await within(dialog).findByText('Marque ao menos um dia.')).toBeInTheDocument();
    expect(api.callsTo('POST', '/habits')).toHaveLength(0);
  });

  it('recusa "vezes por semana" sem um número de 1 a 7', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    renderHabits(api);

    await user.click(await screen.findByRole('button', { name: 'Novo hábito' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo hábito' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Ler');
    await user.selectOptions(within(dialog).getByLabelText('Frequência'), 'weekly');
    const times = within(dialog).getByLabelText('Vezes por semana');
    fireEvent.change(times, { target: { value: '' } });
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(
      await within(dialog).findByText('Escolha de 1 a 7 vezes por semana.'),
    ).toBeInTheDocument();
    expect(api.callsTo('POST', '/habits')).toHaveLength(0);
  });

  it('avisa que sequência e calor serão recalculados ao mudar a meta (R5)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    api.addHabit('Água', { kind: 'quantity', target: 3, unit: 'L', step: 0.25 });

    renderHabits(api);
    await user.click(await screen.findByRole('button', { name: 'Editar Água' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar hábito' });

    expect(
      within(dialog).queryByText(/sequência e o calor serão recalculados/i),
    ).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Meta do dia'), { target: { value: '4' } });
    expect(
      await within(dialog).findByText(/sequência e o calor serão recalculados/i),
    ).toBeInTheDocument();
  });
});

describe('arquivar, apagar e reordenar', () => {
  it('arquiva e desarquiva pela lista', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    api.addHabit('Manhã', { kind: 'check' });

    renderHabits(api);
    await user.click(await screen.findByRole('button', { name: 'Arquivar Manhã' }));

    expect(await screen.findByRole('button', { name: 'Desarquivar Manhã' })).toBeInTheDocument();
    expect(api.habits[0]?.archivedAt).not.toBeNull();

    await user.click(screen.getByRole('button', { name: 'Desarquivar Manhã' }));
    expect(await screen.findByRole('button', { name: 'Arquivar Manhã' })).toBeInTheDocument();
    expect(api.habits[0]?.archivedAt).toBeNull();
  });

  it('apaga com desfazer pelo log de atividades (I8)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    api.addHabit('Manhã', { kind: 'check' });

    renderHabits(api);
    await user.click(await screen.findByRole('button', { name: 'Apagar Manhã' }));
    const confirmation = await screen.findByRole('alertdialog');
    await user.click(within(confirmation).getByRole('button', { name: 'Apagar' }));

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Manhã' })).toBeNull();
    });
    expect(api.habits[0]?.deletedAt).not.toBeNull();

    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    expect(await screen.findByRole('heading', { name: 'Manhã' })).toBeInTheDocument();
    expect(api.habits[0]?.deletedAt).toBeNull();
  });

  it('reordena por teclado e envia a lista ativa nova', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    const manha = api.addHabit('Manhã', { kind: 'check' });
    const noite = api.addHabit('Noite', { kind: 'check' });

    renderHabits(api);
    await user.click(await screen.findByRole('button', { name: 'Mover Noite para cima' }));

    await waitFor(() => {
      expect(api.callsTo('PUT', '/habits/order')[0]?.body).toEqual({
        ids: [noite.id, manha.id],
      });
    });
  });

  it('os botões de ícone da lista têm 44 px de altura no celular (REV-4-17)', async () => {
    const api = new FakeApi().install();
    api.addHabit('Manhã', { kind: 'check' });
    api.addHabit('Noite', { kind: 'check' });

    renderHabits(api);

    for (const name of [
      'Editar Manhã',
      'Arquivar Manhã',
      'Apagar Manhã',
      'Mover Noite para cima',
      'Mover Manhã para baixo',
    ]) {
      const button = await screen.findByRole('button', { name });
      // O `IconButton` padrão é `size-control-md` (38 px); no toque o mínimo é 44 × 44.
      expect(button).toHaveClass('max-sm:min-h-11');
      expect(button).toHaveClass('max-sm:min-w-11');
    }
  });

  it('erro de rede vira estado com tentar de novo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.offline = true;
    api.install();

    renderHabits(api);
    expect(
      await screen.findByRole(
        'heading',
        { name: 'Não deu para carregar os hábitos' },
        { timeout: 5_000 },
      ),
    ).toBeInTheDocument();

    api.offline = false;
    api.addHabit('Manhã', { kind: 'check' });
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(
      await screen.findByRole('heading', { name: 'Manhã' }, { timeout: 5_000 }),
    ).toBeInTheDocument();
  });
});
