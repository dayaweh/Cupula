import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';

const captured = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));

vi.mock('@fullcalendar/react', () => ({
  default: (props: Record<string, unknown>) => {
    captured.props = props;
    return null;
  },
}));

const LAZY_TIMEOUT = 10_000;
const TODAY = '2026-11-13';

/*
 * A grade do FullCalendar fica no limite do adaptador: aqui ela é substituída por um dublê que
 * guarda as opções recebidas. O teste prova que a casca entrega `onDropTask` à visão ativa, que
 * a visão repassa ao adaptador e que o `drop` do painel abre o diálogo do bloco no horário.
 */
describe('arrastar tarefa para a grade', () => {
  it('o drop do painel abre o bloco no dia e no horário soltos (2.7 e 7.7)', async () => {
    const api = new FakeApi();
    api.addCalendar('Pessoal');
    api.addTask('Comprar tinta', { estimateMinutes: 45 });
    renderApp(`/calendario?view=week&data=${TODAY}`, { api });

    const panel = await screen.findByRole(
      'region',
      { name: 'Tarefas para agendar' },
      { timeout: LAZY_TIMEOUT },
    );
    const title = await within(panel).findByText('Comprar tinta', {}, { timeout: LAZY_TIMEOUT });
    const item = title.closest('li');
    expect(item).not.toBeNull();
    if (item === null) return;

    await waitFor(
      () => {
        expect(captured.props?.['drop']).toBeTypeOf('function');
      },
      { timeout: LAZY_TIMEOUT },
    );
    const drop = captured.props?.['drop'];
    if (typeof drop !== 'function') return;

    act(() => {
      (drop as (arg: { draggedEl: HTMLElement; date: Date; allDay: boolean }) => void)({
        draggedEl: item,
        date: new Date(Date.UTC(2026, 10, 13, 17)),
        allDay: false,
      });
    });

    const dialog = await screen.findByRole('dialog', { name: 'Agendar bloco' });
    expect(within(dialog).getByLabelText('Dia')).toHaveValue(TODAY);
    expect(within(dialog).getByLabelText('Início')).toHaveValue('14:00');
    expect(within(dialog).getByLabelText('Duração (minutos)')).toHaveValue(45);
    expect(within(dialog).queryByRole('option', { name: /Google/ })).toBeNull();
  });
});
