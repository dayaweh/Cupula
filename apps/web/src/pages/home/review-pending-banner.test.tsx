import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { ReviewPendingBanner } from './review-pending-banner.tsx';

const WEEK = '2026-11-02';

function renderBanner(api: FakeApi) {
  const router = createMemoryRouter([{ path: '/', element: <ReviewPendingBanner /> }], {
    initialEntries: ['/'],
  });
  render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

describe('aviso da revisão pendente', () => {
  it('mostra a faixa com "Fazer agora" para a semana pendente', async () => {
    const api = new FakeApi().install();

    renderBanner(api);

    expect(await screen.findByText('Revisão da semana pendente')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Fazer agora' })).toHaveAttribute(
      'href',
      `/revisao/${WEEK}`,
    );
    expect(screen.getByRole('button', { name: 'Pular esta semana' })).toBeInTheDocument();
  });

  it('pular grava a semana e oferece desfazer, que traz a faixa de volta', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();

    renderBanner(api);

    await user.click(await screen.findByRole('button', { name: 'Pular esta semana' }));
    await waitFor(() => {
      expect(api.callsTo('POST', `/reviews/${WEEK}/skip`)).toHaveLength(1);
    });
    expect(api.weeklyReviews).toHaveLength(1);
    expect(await screen.findByText('Revisão pulada')).toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(() => {
      const entry = api.activity.find(
        (item) => item.entityType === 'review_skip' && item.undoOfId === null,
      );
      expect(entry).toBeDefined();
      expect(api.callsTo('POST', `/activity/${entry?.id ?? ''}/undo`)).toHaveLength(1);
    });
    expect(await screen.findByText('Revisão da semana pendente')).toBeInTheDocument();
  });

  it('sem revisão pendente, não mostra nada', async () => {
    const api = new FakeApi().install();
    api.weeklyReviews.push({
      id: api.id(),
      weekStart: WEEK,
      status: 'skipped',
      pageId: null,
      answers: {},
      highlight: null,
      completedAt: null,
      revision: 1,
    });

    const { container } = render(
      <AppProviders initialStatus={api.status()}>
        <RouterProvider
          router={createMemoryRouter([{ path: '/', element: <ReviewPendingBanner /> }], {
            initialEntries: ['/'],
          })}
        />
      </AppProviders>,
    );

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(container).not.toHaveTextContent('Revisão da semana pendente');
  });

  it('a faixa empilha as ações no celular', async () => {
    const api = new FakeApi().install();

    renderBanner(api);

    const title = await screen.findByText('Revisão da semana pendente');
    const banner = title.closest('section');
    if (banner === null) throw new Error('Faixa não encontrada.');
    expect(banner.className).toContain('flex-col');
    expect(within(banner).getByRole('link', { name: 'Fazer agora' }).className).toContain(
      'max-sm:w-full',
    );
  });
});
