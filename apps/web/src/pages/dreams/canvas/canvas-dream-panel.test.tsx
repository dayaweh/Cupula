import type { Dream } from '@cupula/contracts';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../../app.tsx';
import { FakeApi } from '../../../test/fake-api.ts';
import { CanvasDreamPanel } from './canvas-dream-panel.tsx';

function wrap(ui: ReactElement, api: FakeApi = new FakeApi()) {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>{ui}</MemoryRouter>
    </AppProviders>,
  );
}

function makeDream(overrides: Partial<Dream> = {}): Dream {
  return {
    id: 'dream-1',
    title: 'Casa de pedra',
    phrase: 'Acordar com o mar ao fundo.',
    cupolaId: null,
    myRole: null,
    status: 'on_the_way',
    horizon: { kind: 'year', year: 2027, day: null },
    image: null,
    credit: null,
    lifeAreaId: null,
    tagIds: [],
    page: null,
    boardIds: ['board-1'],
    progress: [],
    realizedSuggestion: null,
    realized: null,
    position: 0,
    revision: 1,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe('painel lateral do sonho na área livre', () => {
  it('mostra título, frase, horizonte e status', () => {
    wrap(<CanvasDreamPanel dream={makeDream()} onClose={vi.fn()} />);
    const panel = screen.getByRole('complementary', { name: 'Detalhe do sonho' });
    expect(panel).toBeVisible();
    expect(screen.getByText('Casa de pedra')).toBeVisible();
    expect(screen.getByText('Acordar com o mar ao fundo.')).toBeVisible();
    expect(screen.getByText('2027')).toBeVisible();
    expect(screen.getByText('a caminho')).toBeVisible();
  });

  it('leva ao detalhe completo do sonho', () => {
    wrap(<CanvasDreamPanel dream={makeDream()} onClose={vi.fn()} />);
    expect(screen.getByRole('link', { name: 'Abrir detalhe' })).toHaveAttribute(
      'href',
      '/sonhos/sonho/dream-1',
    );
  });

  it('fecha pelo botão', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    wrap(<CanvasDreamPanel dream={makeDream()} onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Fechar detalhe' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('mostra a sugestão de realizado no painel do sonho', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const goal = api.addGoal('Juntar a entrada', { completedAt: api.now });
    const dream = makeDream({
      progress: [
        {
          linkId: 'link-1',
          targetType: 'goal',
          targetId: goal.id,
          title: 'Juntar a entrada',
          label: 'meta 100%',
          percent: 100,
          fulfilled: true,
        },
      ],
      realizedSuggestion: { targetType: 'goal', targetId: goal.id, title: 'Juntar a entrada' },
    });
    wrap(<CanvasDreamPanel dream={dream} onClose={vi.fn()} />, api);

    const suggestion = await screen.findByRole('region', { name: 'Sugestão de realizado' });
    expect(
      within(suggestion).getByText('Você concluiu "Juntar a entrada". Marcar como realizado?'),
    ).toBeVisible();
    await user.click(within(suggestion).getByRole('button', { name: 'Marcar' }));
    expect(await screen.findByRole('dialog', { name: 'Marcar como realizado' })).toBeVisible();
  });
});
