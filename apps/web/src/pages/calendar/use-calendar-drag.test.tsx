import type { AgendaOccurrence } from '@cupula/contracts';
import { ToastProvider } from '@cupula/ui';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { OccurrenceChange } from './fullcalendar-adapter.tsx';
import {
  movedWhenLabel,
  occurrenceFromRef,
  useCalendarDrag,
  type MoveHandler,
  type MoveResult,
} from './use-calendar-drag.ts';

/*
 * Arrastar e redimensionar na grade (contrato da fase 2, seções 2.8, 2.10, 7.6 e 7.7).
 *
 * O gesto do FullCalendar é do adaptador; o que este teste protege é a **política**: só
 * evento se move, um gesto por vez, série assume "só este" com aviso e desfazer, `409`
 * descarta o gesto e avisa, e o `aria-live` diz onde o evento ficou.
 */

const SP = 'America/Sao_Paulo';
const CALENDAR_ID = '0199c0de-0000-7000-8000-0000000000aa';

function sp(day: number, hour: number, minute = 0): number {
  return Date.UTC(2026, 10, day, hour + 3, minute);
}

const event: AgendaOccurrence = {
  kind: 'event',
  id: '0199c0de-0000-7000-8000-000000000011',
  occurrenceAt: sp(15, 9),
  title: 'Dentista',
  start: sp(15, 9),
  end: sp(15, 10),
  allDay: false,
  timeZone: SP,
  palette: 'blue',
  icon: 'calendar-days',
  sourceId: CALENDAR_ID,
  navigable: true,
  meta: { calendarId: CALENDAR_ID },
};

const task: AgendaOccurrence = {
  kind: 'task',
  id: '0199c0de-0000-7000-8000-000000000013',
  occurrenceAt: sp(15, 9),
  title: 'Pagar conta',
  start: sp(15, 9),
  end: sp(15, 9, 30),
  allDay: false,
  timeZone: SP,
  palette: 'orange',
  icon: 'square-check',
  sourceId: null,
  navigable: true,
  meta: { status: 'open' },
};

/** Gesto como o adaptador o entrega: referência, novo intervalo e o `revert` da grade. */
function dragChange(
  occurrence: AgendaOccurrence,
  start: number,
  end: number,
): { change: OccurrenceChange; revert: ReturnType<typeof vi.fn> } {
  const revert = vi.fn();
  return {
    change: {
      ref: { kind: occurrence.kind, id: occurrence.id, occurrenceAt: occurrence.occurrenceAt },
      start,
      end,
      allDay: false,
      revert,
    },
    revert,
  };
}

interface ProbeProps {
  readonly items: readonly AgendaOccurrence[];
  readonly change: OccurrenceChange;
  readonly onMove?: MoveHandler;
  readonly allowDrag?: boolean;
}

function Probe({ items, change, onMove, allowDrag }: ProbeProps) {
  const drag = useCalendarDrag({
    items,
    timeZone: SP,
    ...(onMove === undefined ? {} : { onMove }),
    ...(allowDrag === undefined ? {} : { allowDrag }),
  });
  return (
    <div>
      <span data-testid="editable">{drag.editable ? 'sim' : 'não'}</span>
      <span data-testid="pending">{drag.pending ? 'sim' : 'não'}</span>
      <p data-testid="announcement">{drag.announcement}</p>
      <button
        type="button"
        onClick={() => {
          drag.handleChange(change);
        }}
      >
        Arrastar
      </button>
    </div>
  );
}

function renderProbe(props: ProbeProps) {
  return render(
    <ToastProvider regionLabel="Avisos ({hotkey})" closeLabel="Fechar">
      <Probe {...props} />
    </ToastProvider>,
  );
}

function toasts(): HTMLElement {
  return screen.getByRole('region', { name: 'Avisos (F8)' });
}

describe('arrastar e redimensionar', () => {
  it('chama o mover com a ocorrência e o intervalo novo (2.10)', async () => {
    const onMove = vi.fn<MoveHandler>(() =>
      Promise.resolve<MoveResult>({ status: 'moved', scope: 'all' }),
    );
    const { change, revert } = dragChange(event, sp(15, 10), sp(15, 11));
    renderProbe({ items: [event], change, onMove });

    fireEvent.click(screen.getByRole('button', { name: 'Arrastar' }));

    await waitFor(() => {
      expect(onMove).toHaveBeenCalledTimes(1);
    });
    expect(onMove.mock.calls[0]?.[0]).toEqual({
      occurrence: event,
      start: sp(15, 10),
      end: sp(15, 11),
      allDay: false,
    });
    expect(revert).not.toHaveBeenCalled();
    expect(await within(toasts()).findByText('Evento movido')).toBeInTheDocument();
    expect(screen.getByTestId('announcement').textContent).toContain(
      'Dentista movido para domingo, 10:00.',
    );
  });

  it('redimensionar anuncia a duração, não "movido" (QA-2-17)', async () => {
    const onMove = vi.fn<MoveHandler>(() =>
      Promise.resolve<MoveResult>({ status: 'moved', scope: 'all' }),
    );
    // Mesmo início, fim meia hora depois: foi a borda de baixo que andou.
    const { change } = dragChange(event, sp(15, 9), sp(15, 10, 30));
    renderProbe({ items: [event], change, onMove });

    fireEvent.click(screen.getByRole('button', { name: 'Arrastar' }));

    await waitFor(() => {
      expect(screen.getByTestId('announcement').textContent).toContain('redimensionado');
    });
    expect(screen.getByTestId('announcement').textContent).toBe(
      'Dentista redimensionado; agora termina às 10:30.',
    );
  });

  it('série assume "só este", avisa e oferece desfazer (decisão 11)', async () => {
    const user = userEvent.setup();
    const undo = vi.fn(() => Promise.resolve());
    const onMove = vi.fn<MoveHandler>(() =>
      Promise.resolve<MoveResult>({ status: 'moved', scope: 'this', undo }),
    );
    const { change } = dragChange(event, sp(15, 11), sp(15, 12));
    renderProbe({ items: [event], change, onMove });

    fireEvent.click(screen.getByRole('button', { name: 'Arrastar' }));

    expect(await within(toasts()).findByText('Mudei só esta ocorrência')).toBeInTheDocument();
    expect(within(toasts()).getByText(/alterar a série toda/)).toBeInTheDocument();

    await user.click(within(toasts()).getByRole('button', { name: 'Desfazer' }));
    await waitFor(() => {
      expect(undo).toHaveBeenCalledTimes(1);
    });
    expect(await within(toasts()).findByText('Mudança desfeita')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('announcement').textContent).toContain('de volta para');
    });
  });

  it('409 descarta o gesto, avisa e não sobrescreve (2.8)', async () => {
    const onMove = vi.fn<MoveHandler>(() => Promise.resolve<MoveResult>({ status: 'conflict' }));
    const { change, revert } = dragChange(event, sp(15, 11), sp(15, 12));
    renderProbe({ items: [event], change, onMove });

    fireEvent.click(screen.getByRole('button', { name: 'Arrastar' }));

    await waitFor(() => {
      expect(revert).toHaveBeenCalledTimes(1);
    });
    expect(await within(toasts()).findByText('O evento mudou em outra aba')).toBeInTheDocument();
    expect(screen.getByTestId('announcement').textContent).toBe(
      'O evento mudou em outra aba. A grade foi recarregada.',
    );
  });

  it('falha de rede devolve o gesto e mostra o erro', async () => {
    const onMove = vi.fn<MoveHandler>(() => Promise.reject(new Error('sem rede')));
    const { change, revert } = dragChange(event, sp(15, 11), sp(15, 12));
    renderProbe({ items: [event], change, onMove });

    fireEvent.click(screen.getByRole('button', { name: 'Arrastar' }));

    await waitFor(() => {
      expect(revert).toHaveBeenCalledTimes(1);
    });
    expect(await within(toasts()).findByText('Não deu para mover o evento')).toBeInTheDocument();
  });

  it('tarefa e rotina não se movem: nada é gravado (2.6)', async () => {
    const onMove = vi.fn<MoveHandler>(() =>
      Promise.resolve<MoveResult>({ status: 'moved', scope: 'all' }),
    );
    const { change, revert } = dragChange(task, sp(15, 10), sp(15, 10, 30));
    renderProbe({ items: [task], change, onMove });

    fireEvent.click(screen.getByRole('button', { name: 'Arrastar' }));

    expect(revert).toHaveBeenCalledTimes(1);
    expect(onMove).not.toHaveBeenCalled();
    expect(await within(toasts()).findByText('Só eventos se movem na grade')).toBeInTheDocument();
  });

  it('um gesto por vez: o segundo é descartado enquanto o primeiro não volta', async () => {
    let settle: (result: MoveResult) => void = () => undefined;
    const onMove = vi.fn<MoveHandler>(
      () =>
        new Promise<MoveResult>((resolve) => {
          settle = resolve;
        }),
    );
    const { change, revert } = dragChange(event, sp(15, 11), sp(15, 12));
    renderProbe({ items: [event], change, onMove });

    fireEvent.click(screen.getByRole('button', { name: 'Arrastar' }));
    await waitFor(() => {
      expect(screen.getByTestId('pending').textContent).toBe('sim');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Arrastar' }));
    expect(revert).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(
      await within(toasts()).findByText('A mudança anterior ainda está indo'),
    ).toBeInTheDocument();

    settle({ status: 'moved', scope: 'all' });
    await waitFor(() => {
      expect(screen.getByTestId('pending').textContent).toBe('não');
    });
  });

  it('ocorrência que não é do feed é descartada sem toast', () => {
    const onMove = vi.fn<MoveHandler>(() =>
      Promise.resolve<MoveResult>({ status: 'moved', scope: 'all' }),
    );
    const outsider: AgendaOccurrence = { ...event, id: '0199c0de-0000-7000-8000-0000000000ff' };
    const { change, revert } = dragChange(outsider, sp(15, 11), sp(15, 12));
    renderProbe({ items: [event], change, onMove });

    fireEvent.click(screen.getByRole('button', { name: 'Arrastar' }));

    expect(revert).toHaveBeenCalledTimes(1);
    expect(onMove).not.toHaveBeenCalled();
    expect(within(toasts()).queryByRole('listitem')).not.toBeInTheDocument();
  });

  it('sem a escrita da casca não existe gesto (7.7)', () => {
    const { change } = dragChange(event, sp(15, 11), sp(15, 12));
    renderProbe({ items: [event], change });

    expect(screen.getByTestId('editable').textContent).toBe('não');
  });

  it('o texto do novo horário sai em pt-BR, no fuso do evento', () => {
    expect(movedWhenLabel(sp(15, 10), SP)).toBe('domingo, 10:00');
  });

  it('acha a ocorrência pela referência do adaptador', () => {
    expect(
      occurrenceFromRef({ kind: 'event', id: event.id, occurrenceAt: event.occurrenceAt }, [event]),
    ).toBe(event);
    expect(occurrenceFromRef(null, [event])).toBeNull();
    expect(
      occurrenceFromRef({ kind: 'event', id: event.id, occurrenceAt: sp(20, 9) }, [event]),
    ).toBeNull();
  });
});
