import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ScopeDialog } from './scope-dialog.tsx';

/*
 * Três escopos de 2.10: a ocorrência, "este e os próximos" e a série inteira.
 * O padrão é "só este" — o menor estrago e o que o arrasto já assume.
 */

const LABEL = 'quarta-feira, 18 de novembro de 2026, 10:00';

describe('diálogo de escopo', () => {
  it('abre em "só este" e devolve o escopo escolhido ao alterar', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <ScopeDialog
        open
        intent="edit"
        occurrenceLabel={LABEL}
        onConfirm={onConfirm}
        onOpenChange={() => undefined}
      />,
    );

    const dialog = screen.getByRole('alertdialog', { name: 'Alterar a repetição' });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText(/Só a ocorrência de/)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Só este' })).toBeChecked();

    await user.click(screen.getByRole('radio', { name: 'Todos' }));
    await user.click(screen.getByRole('button', { name: 'Alterar' }));
    expect(onConfirm).toHaveBeenCalledWith('all');
  });

  it('devolve "este e os próximos" quando a pessoa escolhe dividir a série', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <ScopeDialog
        open
        intent="edit"
        occurrenceLabel={LABEL}
        onConfirm={onConfirm}
        onOpenChange={() => undefined}
      />,
    );

    await user.click(screen.getByRole('radio', { name: 'Este e os próximos' }));
    await user.click(screen.getByRole('button', { name: 'Alterar' }));
    expect(onConfirm).toHaveBeenCalledWith('following');
  });

  it('pede o escopo também ao apagar e mantém o padrão "só este"', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <ScopeDialog
        open
        intent="delete"
        occurrenceLabel={LABEL}
        onConfirm={onConfirm}
        onOpenChange={() => undefined}
      />,
    );

    expect(screen.getByRole('alertdialog', { name: 'Apagar da repetição' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Apagar' }));
    expect(onConfirm).toHaveBeenCalledWith('this');
  });

  it('trava as três saídas enquanto a escrita está em andamento', () => {
    render(
      <ScopeDialog
        open
        intent="delete"
        occurrenceLabel={LABEL}
        busy
        onConfirm={() => undefined}
        onOpenChange={() => undefined}
      />,
    );

    expect(screen.getByRole('button', { name: 'Apagar' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Todos' })).toBeDisabled();
  });

  it('fecha com Esc sem confirmar', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <ScopeDialog
        open
        intent="edit"
        occurrenceLabel={LABEL}
        onConfirm={onConfirm}
        onOpenChange={onOpenChange}
      />,
    );

    await user.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
