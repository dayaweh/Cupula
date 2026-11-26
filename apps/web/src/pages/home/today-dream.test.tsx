import { act, render, screen, waitFor, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { HomePage } from '../pages.tsx';
import { TodayDream, msUntilLocalMidnight } from './today-dream.tsx';

function renderCard(api: FakeApi) {
  api.install();
  const router = createMemoryRouter(
    [
      { path: '/', element: <TodayDream /> },
      { path: '/sonhos/quadros/:boardId', element: <p>o quadro</p> },
    ],
    { initialEntries: ['/'] },
  );
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { api, router, ...view };
}

describe('cartão "Do Quadro dos Sonhos" da Início', () => {
  it('mostra a imagem com texto alternativo, a frase, o horizonte e "Ver quadro"', async () => {
    const api = new FakeApi();
    const board = api.ensureMainDreamBoard();
    const dream = api.addDream('Casa de pedra com vista para o mar', {
      phrase: 'Acordar com o mar ao fundo e a manhã inteira pela frente.',
      horizon: { kind: 'year', year: 2027 },
      image: {
        fileId: api.id(),
        thumbFileId: api.id(),
        source: 'upload',
      },
    });
    api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Do Quadro dos Sonhos' });
    expect(
      within(card).getByRole('img', {
        name: 'Imagem do sonho Casa de pedra com vista para o mar',
      }),
    ).toBeInTheDocument();
    expect(
      within(card).getByText('Acordar com o mar ao fundo e a manhã inteira pela frente.'),
    ).toBeInTheDocument();
    expect(within(card).getByText('Quadro dos Sonhos · 2027')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Ver quadro' })).toHaveAttribute(
      'href',
      `/sonhos/quadros/${board.id}`,
    );
  });

  it('aplica o véu lavanda mais leve, em 10, 30 e 58%', async () => {
    const api = new FakeApi();
    const board = api.ensureMainDreamBoard();
    const dream = api.addDream('Casa de pedra', {
      horizon: { kind: 'someday' },
      image: {
        fileId: api.id(),
        thumbFileId: api.id(),
        source: 'upload',
      },
    });
    api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Do Quadro dos Sonhos' });
    const veil = card.querySelector('[data-testid="today-dream-veil"]');
    expect(veil).not.toBeNull();
    expect(veil).toHaveAttribute('aria-hidden', 'true');
    const gradient = (veil as HTMLElement).style.backgroundImage;
    expect(gradient).toContain('var(--area-dreams-mid)');
    expect(gradient).toContain('var(--area-dreams-soft)');
    expect(gradient).toContain('10%');
    expect(gradient).toContain('30%');
    expect(gradient).toContain('58%');
  });

  it('sem frase, usa o título', async () => {
    const api = new FakeApi();
    const board = api.ensureMainDreamBoard();
    const dream = api.addDream('Aprender a velejar', {
      horizon: { kind: 'someday' },
      image: {
        fileId: api.id(),
        thumbFileId: api.id(),
        source: 'upload',
      },
    });
    api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Do Quadro dos Sonhos' });
    expect(within(card).getByText('Aprender a velejar')).toBeInTheDocument();
    expect(within(card).getByText('Quadro dos Sonhos · Algum dia')).toBeInTheDocument();
  });

  it('sem candidato, o cartão não aparece', async () => {
    const api = new FakeApi();
    renderCard(api);

    await waitFor(() => {
      expect(api.callsTo('GET', '/dreams/today')).toHaveLength(1);
    });
    expect(screen.queryByRole('region', { name: 'Do Quadro dos Sonhos' })).toBeNull();
  });

  it('sonho só com imagem também é candidato', async () => {
    const api = new FakeApi();
    const board = api.ensureMainDreamBoard();
    const dream = api.addDream('Sem frase, com imagem', {
      image: {
        fileId: api.id(),
        thumbFileId: api.id(),
        source: 'upload',
      },
    });
    api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Do Quadro dos Sonhos' });
    expect(within(card).getByText('Sem frase, com imagem')).toBeInTheDocument();
  });

  it('conta até a meia-noite local', () => {
    const almost = new Date(2026, 10, 25, 23, 59, 30).getTime();
    expect(msUntilLocalMidnight(almost)).toBe(30_000);
    const midnight = new Date(2026, 10, 26, 0, 0, 0).getTime();
    expect(msUntilLocalMidnight(midnight)).toBe(86_400_000);
  });

  it('busca outro sonho quando o dia local vira', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 10, 25, 23, 59, 30));
      const api = new FakeApi();
      const board = api.ensureMainDreamBoard();
      const dream = api.addDream('Casa de pedra', { phrase: 'Ver o mar todo dia.' });
      api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });
      renderCard(api);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(api.callsTo('GET', '/dreams/today')).toHaveLength(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(31_000);
      });
      expect(api.callsTo('GET', '/dreams/today').length).toBeGreaterThanOrEqual(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('aparece depois do cartão de viagem na Início', async () => {
    const api = new FakeApi();
    const board = api.ensureMainDreamBoard();
    const dream = api.addDream('Casa de pedra', { phrase: 'Ver o mar todo dia.' });
    api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });
    api.addTravelPlace('Sintra', { city: 'Sintra', country: 'Portugal' });

    api.install();
    const router = createMemoryRouter(
      [
        { path: '/', element: <HomePage /> },
        { path: '/sonhos/quadros/:boardId', element: <p>o quadro</p> },
        { path: '/viagens/:tripId', element: <p>a viagem</p> },
        { path: '/viagens/quero-conhecer', element: <p>quero conhecer</p> },
      ],
      { initialEntries: ['/'] },
    );
    render(
      <AppProviders initialStatus={api.status()}>
        <RouterProvider router={router} />
      </AppProviders>,
    );

    const trip = await screen.findByRole('region', { name: 'Quero conhecer' });
    const card = await screen.findByRole('region', { name: 'Do Quadro dos Sonhos' });
    expect(trip.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
