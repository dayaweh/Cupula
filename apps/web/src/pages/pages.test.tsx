import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../app.tsx';
import { AppShell } from '../shell/app-shell.tsx';
import { renderApp } from '../test/render-app.tsx';
import { RouteErrorPage } from './pages.tsx';

const LAZY_TIMEOUT = 10_000;

async function renderStyleguide() {
  await import('./styleguide/styleguide.tsx');
  renderApp('/styleguide');
}

describe('/styleguide', () => {
  it('renderiza tudo sem erro nem aviso no console', async () => {
    const error = vi.spyOn(console, 'error');
    const warn = vi.spyOn(console, 'warn');
    await renderStyleguide();

    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Guia de estilo' },
        { timeout: LAZY_TIMEOUT },
      ),
    ).toBeInTheDocument();
    const sections = [
      'Tema e densidade',
      'Cores',
      'Cores por área',
      'Tipografia',
      'Espaçamento e densidade',
      'Raios',
      'Sombras',
      'Movimento',
      'Ícones',
      'Botões',
      'Campos',
      'Seleção',
      'Cartões',
      'Selos, avatares e teclas',
      'Sobreposições',
      'Abas',
      'Avisos',
      'Progresso',
      'Gráficos',
      'Carregando',
      'Vazio e erro',
      'Cabeçalho de página',
      'Atmosfera',
      'Área de rolagem',
    ];
    for (const name of sections) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    }
    const index = screen.getByRole('navigation', { name: 'Seções do guia' });
    for (const link of within(index).getAllByRole('link')) {
      const id = link.getAttribute('href')?.slice(1) ?? '';
      expect(document.getElementById(id), id).not.toBeNull();
    }
    expect(within(index).getAllByRole('link')).toHaveLength(sections.length);

    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('mostra os estados de carregando, vazio e erro', async () => {
    await renderStyleguide();
    await screen.findByRole(
      'heading',
      { level: 1, name: 'Guia de estilo' },
      { timeout: LAZY_TIMEOUT },
    );
    expect(screen.getAllByRole('status', { name: 'Carregando' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { name: 'Nenhuma anotação ainda' })).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('alert')
        .some((alert) => alert.textContent.includes('Não deu para carregar')),
    ).toBe(true);
    expect(screen.getByRole('progressbar', { name: 'Preparando o backup' })).toBeInTheDocument();
  });

  it('as sobreposições abrem: diálogo, alerta, menu e aviso', async () => {
    const user = userEvent.setup();
    await renderStyleguide();

    await user.click(
      await screen.findByRole('button', { name: 'Abrir diálogo' }, { timeout: LAZY_TIMEOUT }),
    );
    expect(screen.getByRole('dialog', { name: 'Renomear página' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Excluir página' }));
    const alert = screen.getByRole('alertdialog', { name: 'Excluir esta página?' });
    await user.click(within(alert).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Abrir menu de ações' }));
    expect(screen.getByRole('menuitem', { name: 'Renomear' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Sucesso' }));
    expect(screen.getByText('Backup concluído')).toBeInTheDocument();

    expect(document.querySelectorAll('style')).toHaveLength(0);
  });

  it('a densidade muda pelo seletor', async () => {
    const user = userEvent.setup();
    await renderStyleguide();
    await user.selectOptions(
      await screen.findByLabelText('Densidade', {}, { timeout: LAZY_TIMEOUT }),
      'Compacta',
    );
    expect(document.documentElement).toHaveAttribute('data-density', 'compact');
  });
});

describe('limite de erro', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function Broken(): never {
    throw new Error('falha de teste');
  }

  it('uma tela que quebra vira ErrorState com mensagem para a pessoa, sem o detalhe técnico', () => {
    // O React registra o erro capturado no console; aqui ele é esperado.
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: <AppShell />,
          children: [
            { errorElement: <RouteErrorPage />, children: [{ index: true, element: <Broken /> }] },
          ],
        },
      ],
      { initialEntries: ['/'] },
    );
    render(
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Algo saiu do lugar');
    expect(alert).not.toHaveTextContent('falha de teste');
    expect(alert).not.toHaveTextContent('Error');
    expect(
      consoleError.mock.calls.some(
        (args) => args[0] === '[cupula/web] erro de renderização na rota:',
      ),
    ).toBe(true);
    expect(screen.getByRole('button', { name: 'Recarregar a página' })).toBeInTheDocument();
    expect(screen.getByRole('complementary')).toBeInTheDocument();
  });
});
