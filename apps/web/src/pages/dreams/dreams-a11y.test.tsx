import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { ReactNode } from 'react';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { DreamBoardPage } from './dream-boards-page.tsx';
import { DreamBoardsPage } from './dream-boards-page.tsx';
import { DreamDetailPage } from './dream-detail.tsx';
import { DreamLibraryPage } from './dream-library.tsx';
import { DreamRealizedPage } from './dream-realized.tsx';

function renderPage(api: FakeApi, path: string, element: ReactNode, routePath = '*') {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={routePath} element={element} />
        </Routes>
      </MemoryRouter>
    </AppProviders>,
  );
}

function seed(api: FakeApi) {
  const board = api.ensureMainDreamBoard();
  const dream = api.addDream('Casa de pedra com vista para o mar', {
    phrase: 'Acordar com o mar ao fundo.',
    horizon: { kind: 'year', year: 2027 },
  });
  api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });
  return { board, dream };
}

describe('atalho S', () => {
  it('abre o novo sonho na biblioteca e não dispara dentro da busca', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    seed(api);
    renderPage(api, '/sonhos/todos', <DreamLibraryPage />);

    const search = await screen.findByLabelText('Buscar sonhos');
    search.focus();
    await user.keyboard('s');
    expect(screen.queryByRole('dialog', { name: 'Novo sonho' })).toBeNull();

    search.blur();
    await user.keyboard('s');
    expect(await screen.findByRole('dialog', { name: 'Novo sonho' })).toBeVisible();
  });

  it('abre o novo sonho na lista de quadros', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    seed(api);
    renderPage(api, '/sonhos/quadros', <DreamBoardsPage />);

    await screen.findByRole('heading', { name: 'Quadros dos Sonhos' });
    await user.keyboard('s');
    expect(await screen.findByRole('dialog', { name: 'Novo sonho' })).toBeVisible();
  });

  it('abre o novo sonho no mural dos realizados', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderPage(api, '/sonhos/realizados', <DreamRealizedPage />);

    await screen.findByRole('heading', { name: 'Realizados' });
    await user.keyboard('s');
    expect(await screen.findByRole('dialog', { name: 'Novo sonho' })).toBeVisible();
  });

  it('abre o novo sonho no detalhe', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seed(api);
    renderPage(
      api,
      `/sonhos/sonho/${seeded.dream.id}`,
      <DreamDetailPage />,
      '/sonhos/sonho/:dreamId',
    );

    await screen.findByRole('heading', { name: 'Casa de pedra com vista para o mar' });
    await user.keyboard('s');
    expect(await screen.findByRole('dialog', { name: 'Novo sonho' })).toBeVisible();
  });
});

describe('tela pequena e teclado', () => {
  it('deixa a navegação e a lista encolherem em 360 px', async () => {
    const api = new FakeApi();
    seed(api);
    renderPage(api, '/sonhos/todos', <DreamLibraryPage />);

    const nav = await screen.findByRole('navigation', { name: 'Seções do Quadro dos Sonhos' });
    expect(nav).toHaveClass('min-w-0');
    expect(within(nav).getByRole('list').className).toContain('overflow-x-auto');

    const list = await screen.findByRole('list', { name: 'Lista de sonhos' });
    expect(list.className).toContain('grid');
    expect(list.className).toContain('sm:grid-cols-2');
  });

  it('dá nome acessível e foco a cada ação do detalhe', async () => {
    const api = new FakeApi();
    const seeded = seed(api);
    renderPage(
      api,
      `/sonhos/sonho/${seeded.dream.id}`,
      <DreamDetailPage />,
      '/sonhos/sonho/:dreamId',
    );

    await screen.findByRole('heading', { name: 'Casa de pedra com vista para o mar' });
    for (const name of [
      'Editar',
      'Transformar em…',
      'Ligar a…',
      'Marcar como realizado',
      'Pôr no quadro…',
      'Copiar para…',
      'Apagar',
    ]) {
      expect(screen.getByRole('button', { name })).toBeEnabled();
    }
  });

  it('mostra a barra do quadro com botões de toque e a alternância por teclado', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seed(api);
    renderPage(
      api,
      `/sonhos/quadros/${seeded.board.id}`,
      <DreamBoardPage />,
      '/sonhos/quadros/:boardId',
    );

    const view = await screen.findByRole('group', { name: 'Visão do quadro' });
    const mosaic = within(view).getByRole('button', { name: 'Mosaico' });
    expect(mosaic).toHaveAttribute('aria-pressed', 'false');
    mosaic.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(within(view).getByRole('button', { name: 'Mosaico' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    });
    expect(await screen.findByRole('region', { name: 'Mosaico do quadro' })).toBeVisible();

    expect(screen.getByRole('button', { name: 'Novo sonho' }).className).toContain(
      'max-sm:min-h-11',
    );
  });
});
