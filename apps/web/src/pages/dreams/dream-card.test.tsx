import type { Dream, DreamProgress } from '@cupula/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { DreamCard } from './dream-card.tsx';

function seedSuggestion(api: FakeApi): { dream: Dream; linkId: string } {
  const goal = api.addGoal('Juntar a entrada', { completedAt: api.now });
  const created = api.addDream('Casa de pedra', {
    status: 'on_the_way',
    horizon: { kind: 'year', year: 2027 },
  });
  const linkId = api.id();
  api.dreamLinks.push({
    id: linkId,
    dreamId: created.id,
    targetType: 'goal',
    targetId: goal.id,
    suggestionDismissedAt: null,
    revision: 1,
    deletedAt: null,
  });
  const progress: DreamProgress = {
    linkId,
    targetType: 'goal',
    targetId: goal.id,
    title: 'Juntar a entrada',
    label: 'meta 100%',
    percent: 100,
    fulfilled: true,
  };
  return {
    dream: {
      ...created,
      progress: [progress],
      realizedSuggestion: { targetType: 'goal', targetId: goal.id, title: 'Juntar a entrada' },
    },
    linkId,
  };
}

function renderCard(api: FakeApi, dream: Dream) {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <DreamCard dream={dream} />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('sugestão de realizado no cartão da biblioteca', () => {
  it('mostra "Marcar como realizado?" e abre o diálogo ao aceitar', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedSuggestion(api);
    renderCard(api, seeded.dream);

    const suggestion = await screen.findByRole('region', { name: 'Sugestão de realizado' });
    expect(
      within(suggestion).getByText('Você concluiu "Juntar a entrada". Marcar como realizado?'),
    ).toBeVisible();
    await user.click(within(suggestion).getByRole('button', { name: 'Marcar' }));
    expect(await screen.findByRole('dialog', { name: 'Marcar como realizado' })).toBeVisible();
  });

  it('"Agora não" dispensa a sugestão pelo link do progresso', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedSuggestion(api);
    renderCard(api, seeded.dream);

    const suggestion = await screen.findByRole('region', { name: 'Sugestão de realizado' });
    await user.click(within(suggestion).getByRole('button', { name: 'Agora não' }));

    await waitFor(() => {
      expect(
        api.callsTo('POST', `/dreams/${seeded.dream.id}/links/${seeded.linkId}/dismiss`).length,
      ).toBe(1);
    });
  });

  it('sem sugestão, o cartão não mostra o bloco', () => {
    const api = new FakeApi();
    const dream = api.addDream('Casa de pedra');
    renderCard(api, dream);

    expect(screen.queryByRole('region', { name: 'Sugestão de realizado' })).toBeNull();
  });
});
