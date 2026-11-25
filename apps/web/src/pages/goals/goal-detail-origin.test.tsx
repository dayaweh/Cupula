import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { GoalDetailPage } from './goal-detail-page.tsx';
import { GoalDetailOrigin } from './goal-detail-origin.tsx';

function renderBlock(dream: { id: string; title: string } | null) {
  const api = new FakeApi();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <GoalDetailOrigin dream={dream} />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('origem do sonho na meta', () => {
  it('mostra "Do Quadro dos Sonhos" com o link do sonho', () => {
    renderBlock({ id: 'dream-1', title: 'Casa de pedra com vista para o mar' });
    expect(screen.getByText('Do Quadro dos Sonhos:')).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Casa de pedra com vista para o mar' }),
    ).toHaveAttribute('href', '/sonhos/sonho/dream-1');
  });

  it('não mostra nada quando o sonho não é legível', () => {
    render(
      <AppProviders initialStatus={new FakeApi().status()}>
        <MemoryRouter>
          <div data-testid="origin">
            <GoalDetailOrigin dream={null} />
          </div>
        </MemoryRouter>
      </AppProviders>,
    );
    expect(screen.getByTestId('origin')).toBeEmptyDOMElement();
  });

  it('aparece no detalhe da meta quando a saída traz o sonho', async () => {
    const api = new FakeApi();
    const lar = api.addLifeArea('Lar');
    const dream = api.addDream('Casa de pedra com vista para o mar', { lifeAreaId: lar.id });
    const goal = api.addGoal('Juntar a entrada da casa', {
      kind: 'numeric',
      targetValue: 45_000,
      lifeAreaId: lar.id,
    });
    api.dreamLinks.push({
      id: api.id(),
      dreamId: dream.id,
      targetType: 'goal',
      targetId: goal.id,
      suggestionDismissedAt: null,
      revision: 1,
      deletedAt: null,
    });
    api.install();
    render(
      <AppProviders initialStatus={api.status()}>
        <MemoryRouter initialEntries={[`/metas/metas/${goal.id}`]}>
          <Routes>
            <Route path="/metas/metas/:goalId" element={<GoalDetailPage />} />
          </Routes>
        </MemoryRouter>
      </AppProviders>,
    );

    expect(await screen.findByText('Do Quadro dos Sonhos:')).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Casa de pedra com vista para o mar' }),
    ).toHaveAttribute('href', `/sonhos/sonho/${dream.id}`);
  });
});
