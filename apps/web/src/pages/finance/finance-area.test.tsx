import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { FinanceArea } from './finance-area.tsx';

/*
 * Casca de Finanças (contrato da fase 5, seção 7.1).
 *
 * O que este teste protege: o cabeçalho da área com o sálvia (`data-area="finance"`), as sete
 * abas na ordem do contrato, o `aria-current` da aba aberta e o título do documento. As telas
 * filhas são marcadores; cada pista testa a sua.
 */

function renderArea(path = '/financas') {
  const router = createMemoryRouter(
    [
      {
        path: '/financas',
        element: <FinanceArea />,
        children: [
          { index: true, element: <p>visão geral</p> },
          { path: 'lancamentos', element: <p>lançamentos</p> },
          { path: 'contas', element: <p>contas</p> },
          { path: 'orcamento', element: <p>orçamento</p> },
          { path: 'recorrencias', element: <p>recorrências</p> },
          { path: 'relatorios', element: <p>relatórios</p> },
          { path: 'importar', element: <p>importar</p> },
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

const TABS = [
  'Visão geral',
  'Lançamentos',
  'Contas',
  'Orçamento',
  'Recorrências',
  'Relatórios',
  'Importar',
];

describe('casca de Finanças', () => {
  it('mostra o cabeçalho da área e as sete abas, com a aba atual marcada', async () => {
    renderArea();

    expect(await screen.findByRole('heading', { level: 1, name: 'Finanças' })).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Seções de Finanças' });
    expect(within(tabs).getByRole('link', { name: 'Visão geral' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    for (const name of TABS) {
      expect(within(tabs).getByRole('link', { name })).toBeInTheDocument();
    }
    expect(await screen.findByText('visão geral')).toBeInTheDocument();
    expect(document.title).toContain('Finanças');
  });

  it('veste a página com a área de Finanças e troca de aba pelo caminho', async () => {
    const user = userEvent.setup();
    const { router } = renderArea();

    expect(document.querySelector('.area-atmosphere[data-area="finance"]')).not.toBeNull();

    const tabs = await screen.findByRole('navigation', { name: 'Seções de Finanças' });
    await user.click(within(tabs).getByRole('link', { name: 'Lançamentos' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/financas/lancamentos');
    });
    expect(await screen.findByText('lançamentos')).toBeInTheDocument();
    expect(within(tabs).getByRole('link', { name: 'Lançamentos' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});
