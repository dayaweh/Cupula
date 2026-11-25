import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { DreamProgress as DreamProgressData } from '@cupula/contracts';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { DreamDetailPage } from './dream-detail.tsx';
import { DreamProgress } from './dream-progress.tsx';

function progress(overrides: Partial<DreamProgressData>): DreamProgressData {
  return {
    linkId: 'link-1',
    targetType: 'goal',
    targetId: 'goal-1',
    title: 'Juntar a entrada da casa',
    label: 'meta 0%',
    percent: 0,
    fulfilled: false,
    ...overrides,
  };
}

function renderProgress(value: DreamProgressData) {
  const api = new FakeApi();
  render(
    <AppProviders initialStatus={api.status()}>
      <DreamProgress progress={value} />
    </AppProviders>,
  );
}

function seedPath(api: FakeApi) {
  api.now = Date.UTC(2026, 10, 25, 12);
  const board = api.ensureMainDreamBoard();
  const dream = api.addDream('Casa de pedra com vista para o mar', { status: 'on_the_way' });
  api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });
  const goal = api.addGoal('Juntar a entrada da casa', {
    kind: 'numeric',
    startValue: 0,
    targetValue: 100,
    completedAt: api.now,
  });
  const trip = api.addTravelTrip('Sintra, Portugal', { status: 'dream' });
  const goalLink = api.id();
  const tripLink = api.id();
  api.dreamLinks.push({
    id: goalLink,
    dreamId: dream.id,
    targetType: 'goal',
    targetId: goal.id,
    suggestionDismissedAt: null,
    revision: 1,
    deletedAt: null,
  });
  api.dreamLinks.push({
    id: tripLink,
    dreamId: dream.id,
    targetType: 'travel_trip',
    targetId: trip.id,
    suggestionDismissedAt: null,
    revision: 1,
    deletedAt: null,
  });
  return { dream, goal, trip, goalLink, tripLink };
}

function renderDetail(api: FakeApi, dreamId: string) {
  api.install();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[`/sonhos/sonho/${dreamId}`]}>
        <Routes>
          <Route path="/sonhos/sonho/:dreamId" element={<DreamDetailPage />} />
        </Routes>
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('progresso do caminho', () => {
  it('mostra a meta com o percentual', () => {
    renderProgress(progress({ percent: 40, label: 'meta 40%' }));
    expect(screen.getByText('meta 40%')).toBeVisible();
    expect(
      screen.getByRole('progressbar', { name: 'Progresso de Juntar a entrada da casa' }),
    ).toHaveAttribute('aria-valuenow', '40');
  });

  it('mostra o projeto com o progresso', () => {
    renderProgress(
      progress({
        targetType: 'project',
        title: 'Reformar a cozinha',
        percent: 60,
        label: 'projeto 60%',
      }),
    );
    expect(screen.getByText('projeto 60%')).toBeVisible();
    expect(
      screen.getByRole('progressbar', { name: 'Progresso de Reformar a cozinha' }),
    ).toHaveAttribute('aria-valuenow', '60');
  });

  it('mostra a viagem com o status e sem barra', () => {
    renderProgress(
      progress({
        targetType: 'travel_trip',
        title: 'Lisboa 2027',
        percent: null,
        label: 'viagem: planejando',
      }),
    );
    expect(screen.getByText('viagem: planejando')).toBeVisible();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('mostra o lugar com o dia da visita', () => {
    renderProgress(
      progress({
        targetType: 'travel_place',
        title: 'Sintra',
        percent: null,
        label: 'visitado em 2027-03-15',
        fulfilled: true,
      }),
    );
    expect(screen.getByText('visitado em 2027-03-15')).toBeVisible();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('desliga cada ligação do caminho pelo botão da linha', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedPath(api);
    renderDetail(api, seeded.dream.id);

    const path = await screen.findByRole('region', { name: 'Caminho' });
    const buttons = await within(path).findAllByRole('button', { name: 'Desligar' });
    expect(buttons).toHaveLength(2);
    await user.click(buttons[1] as HTMLElement);

    await waitFor(() => {
      expect(
        api.callsTo('DELETE', `/dreams/${seeded.dream.id}/links/${seeded.tripLink}`).length,
      ).toBe(1);
    });
    expect(
      api.callsTo('DELETE', `/dreams/${seeded.dream.id}/links/${seeded.goalLink}`).length,
    ).toBe(0);
  });

  it('sugere marcar como realizado e abre o diálogo pelo botão', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedPath(api);
    renderDetail(api, seeded.dream.id);

    const suggestion = await screen.findByRole('region', { name: 'Sugestão de realizado' });
    expect(
      within(suggestion).getByText(
        'Você concluiu "Juntar a entrada da casa". Marcar como realizado?',
      ),
    ).toBeVisible();
    await user.click(within(suggestion).getByRole('button', { name: 'Marcar' }));
    expect(await screen.findByRole('dialog', { name: 'Marcar como realizado' })).toBeVisible();
  });

  it('dispensa a sugestão com "Agora não"', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedPath(api);
    renderDetail(api, seeded.dream.id);

    const suggestion = await screen.findByRole('region', { name: 'Sugestão de realizado' });
    await user.click(within(suggestion).getByRole('button', { name: 'Agora não' }));
    await waitFor(() => {
      expect(
        api.callsTo('POST', `/dreams/${seeded.dream.id}/links/${seeded.goalLink}/dismiss`).length,
      ).toBe(1);
    });
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Sugestão de realizado' })).toBeNull();
    });
  });
});
