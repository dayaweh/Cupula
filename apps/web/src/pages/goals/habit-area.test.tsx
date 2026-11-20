import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { GoalsArea } from './goals-area.tsx';

function renderArea(path = '/metas') {
  const router = createMemoryRouter(
    [
      {
        path: '/metas',
        element: <GoalsArea />,
        children: [
          { index: true, element: <p>tela de hoje</p> },
          { path: 'habitos', element: <p>tela de hábitos</p> },
          { path: 'metas', element: <p>tela de metas</p> },
          { path: 'roda-da-vida', element: <p>tela da roda</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  const view = render(
    <AppProviders initialStatus={new FakeApi().install().status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { router, ...view };
}

describe('casca de Metas e Hábitos', () => {
  it('mostra o cabeçalho da área e as quatro abas, com a aba atual marcada', async () => {
    renderArea();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Metas e Hábitos' }),
    ).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Seções de Metas e Hábitos' });
    expect(within(tabs).getByRole('link', { name: 'Hoje' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    for (const name of ['Hábitos', 'Metas', 'Roda da Vida']) {
      expect(within(tabs).getByRole('link', { name })).toBeInTheDocument();
    }
    expect(await screen.findByText('tela de hoje')).toBeInTheDocument();
    expect(document.title).toContain('Metas e Hábitos');
  });

  it('veste a página com a área de Metas e Hábitos e troca de aba pelo caminho', async () => {
    const user = userEvent.setup();
    const { router } = renderArea();

    expect(document.querySelector('.area-atmosphere[data-area="goals"]')).not.toBeNull();

    const tabs = await screen.findByRole('navigation', { name: 'Seções de Metas e Hábitos' });
    await user.click(within(tabs).getByRole('link', { name: 'Hábitos' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/metas/habitos');
    });
    expect(await screen.findByText('tela de hábitos')).toBeInTheDocument();
  });
});
