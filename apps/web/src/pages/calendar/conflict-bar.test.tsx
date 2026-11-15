import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ConflictBar } from './conflict-bar.tsx';

/*
 * Conflito de revisão do evento (2.8): duas saídas, nenhuma perda silenciosa. A barra
 * é `role="alert"` e carrega a revisão do servidor para o diálogo reenviar.
 */

const UPDATED_AT = Date.UTC(2026, 10, 15, 12, 0);

describe('barra de conflito', () => {
  it('mostra a revisão do servidor e as duas saídas', () => {
    render(
      <ConflictBar
        currentRevision={7}
        updatedAt={UPDATED_AT}
        busy={null}
        onKeepMine={() => undefined}
        onUseServer={() => undefined}
      />,
    );

    const bar = screen.getByRole('alert', { name: 'O evento mudou em outra aba' });
    expect(bar).toHaveAttribute('data-current-revision', '7');
    expect(screen.getByText(/A última gravação foi em/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Manter a minha' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Usar a do servidor' })).toBeEnabled();
  });

  it('chama a saída escolhida', async () => {
    const user = userEvent.setup();
    const onKeepMine = vi.fn();
    const onUseServer = vi.fn();
    render(
      <ConflictBar
        currentRevision={2}
        updatedAt={UPDATED_AT}
        busy={null}
        onKeepMine={onKeepMine}
        onUseServer={onUseServer}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Manter a minha' }));
    expect(onKeepMine).toHaveBeenCalledTimes(1);
    expect(onUseServer).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Usar a do servidor' }));
    expect(onUseServer).toHaveBeenCalledTimes(1);
  });

  it('desabilita a outra saída enquanto uma está em andamento', () => {
    render(
      <ConflictBar
        currentRevision={2}
        updatedAt={UPDATED_AT}
        busy="keep"
        onKeepMine={() => undefined}
        onUseServer={() => undefined}
      />,
    );

    const keep = screen.getByRole('button', { name: 'Manter a minha' });
    expect(keep).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: 'Usar a do servidor' })).toBeDisabled();
  });
});
