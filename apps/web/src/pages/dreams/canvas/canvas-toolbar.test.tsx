import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CanvasToolbar } from './canvas-toolbar.tsx';

function setup(overrides: { hasDream?: boolean } = {}) {
  const actions = {
    onBringForward: vi.fn(),
    onSendBack: vi.fn(),
    onDelete: vi.fn(),
    onOpen: vi.fn(),
  };
  render(
    <CanvasToolbar
      hasDream={overrides.hasDream ?? true}
      position={{ x: 118, y: 292 }}
      {...actions}
    />,
  );
  return actions;
}

describe('mini-barra do item selecionado', () => {
  it('mostra as quatro ações do cartão de sonho', () => {
    setup();
    expect(screen.getByRole('toolbar', { name: 'Ações do item selecionado' })).toBeVisible();
    for (const name of ['Trazer para frente', 'Enviar para trás', 'Apagar', 'Abrir']) {
      expect(screen.getByRole('button', { name })).toBeVisible();
    }
  });

  it('sem sonho, não oferece Abrir', () => {
    setup({ hasDream: false });
    expect(screen.queryByRole('button', { name: 'Abrir' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Apagar' })).toBeVisible();
  });

  it('cada ação chama o seu comando', async () => {
    const user = userEvent.setup();
    const actions = setup();
    await user.click(screen.getByRole('button', { name: 'Trazer para frente' }));
    await user.click(screen.getByRole('button', { name: 'Enviar para trás' }));
    await user.click(screen.getByRole('button', { name: 'Apagar' }));
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    expect(actions.onBringForward).toHaveBeenCalledTimes(1);
    expect(actions.onSendBack).toHaveBeenCalledTimes(1);
    expect(actions.onDelete).toHaveBeenCalledTimes(1);
    expect(actions.onOpen).toHaveBeenCalledTimes(1);
  });

  it('fica em espaço de tela, na posição calculada', () => {
    setup();
    const toolbar = screen.getByRole('toolbar', { name: 'Ações do item selecionado' });
    expect(toolbar).toHaveStyle({ left: '118px', top: '292px' });
  });
});
