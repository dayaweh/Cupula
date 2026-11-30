import { render, screen } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { ReviewRedirect } from './review-redirect.tsx';

const FAKE_NOW = Date.UTC(2026, 10, 13, 15, 0);

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(FAKE_NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderRedirect(api: FakeApi) {
  api.now = FAKE_NOW;
  api.install();
  const router = createMemoryRouter(
    [
      { path: '/revisao', element: <ReviewRedirect /> },
      { path: '/revisao/:weekStart', element: <p>semana aberta</p> },
    ],
    { initialEntries: ['/revisao'] },
  );
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { api, router, ...view };
}

describe('redirecionamento da revisão', () => {
  it('abre a semana pendente', async () => {
    const api = new FakeApi();
    const { router } = renderRedirect(api);

    await screen.findByText('semana aberta');
    expect(router.state.location.pathname).toBe('/revisao/2026-11-02');
    expect(api.callsTo('GET', '/reviews/pending')).toHaveLength(1);
  });

  it('sem pendência, abre a semana corrente', async () => {
    const api = new FakeApi();
    api.weeklyReviews.push({
      id: api.id(),
      weekStart: '2026-11-02',
      status: 'skipped',
      pageId: null,
      answers: {},
      highlight: null,
      completedAt: null,
      revision: 1,
    });
    const { router } = renderRedirect(api);

    await screen.findByText('semana aberta');
    expect(router.state.location.pathname).toBe('/revisao/2026-11-09');
  });
});
