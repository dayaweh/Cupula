import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';

function seed(api: FakeApi) {
  const board = api.ensureMainDreamBoard();
  const dream = api.addDream('Casa de pedra com vista para o mar', {
    phrase: 'Acordar com o mar ao fundo.',
    horizon: { kind: 'year', year: 2027 },
  });
  api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });
  return { board, dream };
}

describe('rotas do Quadro dos Sonhos', () => {
  it('/sonhos abre o quadro principal pessoal', async () => {
    const api = new FakeApi();
    const { board } = seed(api);
    const { router } = renderApp('/sonhos', { api });

    expect(await screen.findByRole('heading', { name: 'Meu quadro' })).toBeVisible();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sonhos/quadros/${board.id}`);
    });
  });

  it('/sonhos/quadros lista os quadros', async () => {
    const api = new FakeApi();
    seed(api);
    renderApp('/sonhos/quadros', { api });

    expect(await screen.findByRole('heading', { name: 'Quadros dos Sonhos' })).toBeVisible();
  });

  it('/sonhos/quadros/:boardId abre o quadro', async () => {
    const api = new FakeApi();
    const { board } = seed(api);
    renderApp(`/sonhos/quadros/${board.id}?visao=mosaico`, { api });

    expect(await screen.findByRole('region', { name: 'Mosaico do quadro' })).toBeVisible();
  });

  it('/sonhos/todos abre a biblioteca', async () => {
    const api = new FakeApi();
    seed(api);
    renderApp('/sonhos/todos', { api });

    expect(await screen.findByRole('heading', { name: 'Todos os sonhos' })).toBeVisible();
  });

  it('/sonhos/realizados abre o mural', async () => {
    const api = new FakeApi();
    renderApp('/sonhos/realizados', { api });

    expect(await screen.findByRole('heading', { name: 'Realizados' })).toBeVisible();
  });

  it('/sonhos/sonho/:dreamId abre o detalhe', async () => {
    const api = new FakeApi();
    const { dream } = seed(api);
    renderApp(`/sonhos/sonho/${dream.id}`, { api });

    expect(
      await screen.findByRole('heading', { name: 'Casa de pedra com vista para o mar' }),
    ).toBeVisible();
  });
});
