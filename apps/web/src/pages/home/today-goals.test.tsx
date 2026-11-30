import { render, screen, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { TodayGoals } from './today-goals.tsx';

function renderCard(api: FakeApi) {
  const router = createMemoryRouter([{ path: '/', element: <TodayGoals /> }], {
    initialEntries: ['/'],
  });
  render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

function goalWith(api: FakeApi, title: string, dueDay: string | null, percent: number): void {
  const goal = api.addGoal(title, { startValue: 0, targetValue: 100, dueDay });
  api.addGoalCheckin(goal.id, '2026-11-13', percent);
}

describe('cartão de metas em andamento', () => {
  it('mostra as três metas ativas pelo prazo mais próximo, com percentual e prazo', async () => {
    const api = new FakeApi().install();
    goalWith(api, 'Reserva', '2027-06-30', 61);
    goalWith(api, 'Meia maratona', '2027-03-21', 56);
    goalWith(api, 'Ler 24 livros', '2026-12-31', 71);
    api.addGoal('Sonho antigo', { dueDay: '2027-01-01', completedAt: api.now });

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Metas em andamento' });
    const rows = await within(card).findAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Ler 24 livros');
    expect(rows[0]).toHaveTextContent('71%');
    expect(rows[0]).toHaveTextContent('Prazo: 31/12/2026');
    expect(rows[1]).toHaveTextContent('Meia maratona');
    expect(rows[2]).toHaveTextContent('Reserva');
    expect(rows.some((row) => row.textContent.includes('Sonho antigo'))).toBe(false);
    expect(within(card).getByRole('link', { name: 'Ver metas' })).toHaveAttribute(
      'href',
      '/metas/metas',
    );
  });

  it('meta sem prazo vai depois das com prazo', async () => {
    const api = new FakeApi().install();
    goalWith(api, 'Com prazo', '2027-01-02', 40);
    goalWith(api, 'Sem prazo', null, 20);

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Metas em andamento' });
    const rows = await within(card).findAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Com prazo');
    expect(rows[1]).toHaveTextContent('Sem prazo');
    expect(rows[1]).toHaveTextContent('Sem prazo');
  });

  it('sem meta ativa, o cartão some', async () => {
    const api = new FakeApi().install();

    renderCard(api);

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('region', { name: 'Metas em andamento' })).not.toBeInTheDocument();
  });

  it('mostra o esqueleto enquanto carrega', () => {
    const api = new FakeApi().install();

    renderCard(api);

    expect(
      screen.getByRole('status', { name: 'Carregando as metas em andamento' }),
    ).toBeInTheDocument();
  });

  it('com erro, mostra "Tentar de novo"', async () => {
    const api = new FakeApi().install();
    api.force('GET /home/goals', 500, 'internal_error');

    renderCard(api);

    expect(
      await screen.findByText('Não deu para carregar as metas em andamento'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});
