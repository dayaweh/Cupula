import { HOME_CARD_IDS, type HomeCard } from '@cupula/contracts';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { HomeEditor } from './home-editor.tsx';

const DEFAULT: readonly HomeCard[] = HOME_CARD_IDS.map((id) => ({ id, visible: true }));

function row(title: string): HTMLElement {
  const rows = screen.getAllByRole('listitem');
  const found = rows.find((item) => item.textContent.includes(title));
  if (found === undefined) throw new Error(`Linha ${title} não encontrada.`);
  return found;
}

function renderEditor(cards: readonly HomeCard[] = DEFAULT) {
  const api = new FakeApi().install();
  const onDone = vi.fn();
  const onCancel = vi.fn();
  render(
    <AppProviders initialStatus={api.status()}>
      <HomeEditor cards={cards} onDone={onDone} onCancel={onCancel} />
    </AppProviders>,
  );
  return { api, onDone, onCancel };
}

describe('Editar Início', () => {
  it('move por teclado e anuncia a nova posição em aria-live', async () => {
    const user = userEvent.setup();
    const { onDone } = renderEditor();

    await user.click(
      within(row('Agenda de hoje')).getByRole('button', {
        name: 'Mover Agenda de hoje para cima',
      }),
    );

    const rows = screen.getAllByRole('listitem');
    expect(rows[1]).toHaveTextContent('Agenda de hoje');
    expect(
      within(rows[1] as HTMLElement).getByRole('button', {
        name: 'Mover Agenda de hoje para cima',
      }),
    ).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Agenda de hoje movida para a posição 2 de 15. 15 cartões visíveis.',
    );
    expect(onDone).not.toHaveBeenCalled();
  });

  it('o interruptor mostra e esconde, anunciando a contagem', async () => {
    const user = userEvent.setup();
    const { onDone } = renderEditor();

    const off = within(row('Foco da semana')).getByRole('switch', {
      name: 'Mostrar Foco da semana',
    });
    expect(off).toBeChecked();
    await user.click(off);

    expect(off).not.toBeChecked();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Foco da semana escondida. 14 cartões visíveis.',
    );

    await user.click(off);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Foco da semana visível. 15 cartões visíveis.',
    );
    expect(onDone).not.toHaveBeenCalled();
  });

  it('arrastar pela alça muda a ordem e anuncia', () => {
    renderEditor();

    const handle = within(row('Finanças do mês')).getByRole('button', {
      name: 'Arrastar Finanças do mês',
    });
    fireEvent.dragStart(handle);
    const target = row('Foco da semana');
    fireEvent.dragOver(target);
    fireEvent.drop(target);

    const rows = screen.getAllByRole('listitem');
    expect(rows[4]).toHaveTextContent('Finanças do mês');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Finanças do mês movida para a posição 5 de 15. 15 cartões visíveis.',
    );
  });

  it('restaurar padrão volta à ordem da seção 1 com todos visíveis', async () => {
    const user = userEvent.setup();
    const cards: readonly HomeCard[] = [
      { id: 'finance', visible: false },
      { id: 'capture', visible: true },
      ...HOME_CARD_IDS.filter((id) => id !== 'finance' && id !== 'capture').map((id) => ({
        id,
        visible: true,
      })),
    ];
    renderEditor(cards);
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Finanças do mês');

    await user.click(screen.getByRole('button', { name: 'Restaurar padrão' }));

    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Captura rápida');
    expect(
      within(row('Finanças do mês')).getByRole('switch', { name: 'Mostrar Finanças do mês' }),
    ).toBeChecked();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Ordem padrão restaurada. 15 cartões visíveis.',
    );
  });

  it('cancelar descarta e não conclui; concluir entrega a lista editada', async () => {
    const user = userEvent.setup();
    const { onDone, onCancel } = renderEditor();

    await user.click(
      within(row('Agenda de hoje')).getByRole('button', {
        name: 'Mover Agenda de hoje para cima',
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Concluir' }));
    expect(onDone).toHaveBeenCalledTimes(1);
    const next = onDone.mock.calls[0]?.[0] as readonly HomeCard[];
    expect(next[1]?.id).toBe('agenda');
  });

  it('a alça é um botão com o papel de arrastar, e a linha não é botão', () => {
    renderEditor();

    const handles = screen.getAllByRole('button', { name: /^Arrastar / });
    expect(handles).toHaveLength(15);
    expect(handles[0]).toHaveAttribute('aria-roledescription', 'alça de arrastar');
    expect(handles[0]).toHaveAttribute('draggable', 'true');
    const firstRow = screen.getAllByRole('listitem')[0];
    if (firstRow === undefined) throw new Error('Sem linha.');
    expect(firstRow).not.toHaveAttribute('role', 'button');
  });

  it('o modo de edição não carrega os dados dos cartões', () => {
    const { api } = renderEditor();

    const loadedPaths = api.calls.map((call) => call.path);
    expect(loadedPaths).not.toContain('/home/finance');
    expect(loadedPaths).not.toContain('/home/goals');
    expect(loadedPaths).not.toContain('/tasks/focus');
    expect(loadedPaths).not.toContain('/weather');
    expect(loadedPaths).not.toContain('/quotes/today');
    expect(loadedPaths.some((path) => path.startsWith('/journal/'))).toBe(false);
  });
});

describe('ordem dos cartões no editor', () => {
  it('segue a ordem guardada', () => {
    const cards: readonly HomeCard[] = [
      { id: 'reminders', visible: true },
      { id: 'capture', visible: true },
    ];
    renderEditor(cards);

    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Lembretes');
    expect(rows[1]).toHaveTextContent('Captura rápida');
  });
});
