import type { Dream } from '@cupula/contracts';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { CanvasDreamPanel } from './canvas-dream-panel.tsx';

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
    render(
      <MemoryRouter>
        <CanvasDreamPanel dream={makeDream()} onClose={vi.fn()} />
      </MemoryRouter>,
    );
    const panel = screen.getByRole('complementary', { name: 'Detalhe do sonho' });
    expect(panel).toBeVisible();
    expect(screen.getByText('Casa de pedra')).toBeVisible();
    expect(screen.getByText('Acordar com o mar ao fundo.')).toBeVisible();
    expect(screen.getByText('2027')).toBeVisible();
    expect(screen.getByText('a caminho')).toBeVisible();
  });

  it('leva ao detalhe completo do sonho', () => {
    render(
      <MemoryRouter>
        <CanvasDreamPanel dream={makeDream()} onClose={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Abrir detalhe' })).toHaveAttribute(
      'href',
      '/sonhos/sonho/dream-1',
    );
  });

  it('fecha pelo botão', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <MemoryRouter>
        <CanvasDreamPanel dream={makeDream()} onClose={onClose} />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole('button', { name: 'Fechar detalhe' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
