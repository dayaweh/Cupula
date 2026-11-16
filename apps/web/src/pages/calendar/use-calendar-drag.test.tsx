import type { AgendaOccurrence } from '@cupula/contracts';
import { ToastProvider } from '@cupula/ui';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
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

/**
 * Dispara o gesto e espera o que ele provoca: a promessa do `onMove` resolve no microtask (o
 * hook não agenda timer nenhum) e o aviso do Radix monta no commit seguinte. Quando o `act`
 * devolve, o anúncio e o aviso já estão no DOM, então as asserções não dependem de relógio.
 *
 * Antes daqui havia `waitFor`/`findBy*`, que param no teto de 1 000 ms do Testing Library
 * (tempo de parede). Isolado, cada teste levava dezenas de milissegundos; na suíte inteira
 * (quinze workers nos dezesseis núcleos) a mesma espera ficou várias vezes mais lenta e às
 * vezes estourava o teto — a falha era de orçamento de relógio, não de estado, porque o gesto
 * já tinha terminado quando o `act` devolve. Subir o teto só adiaria o problema: o `act`
 * espera o commit, não o cronômetro. O aviso, aliás, some sozinho em 5 s — outro prazo de
 * parede de que estas asserções não devem depender.
 */
async function dragAndSettle(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Arrastar' }));
    // Um giro de microtask: a continuação do `onMove` (já resolvido) roda aqui dentro.
    await Promise.resolve();
  });
}

/**
 * Deixa virar commit um trabalho assíncrono já disparado por uma interação anterior (o
 * desfazer do aviso, por exemplo): ele também só atravessa microtasks.
 */
async function flushUpdates(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

describe('arrastar e redimensionar', () => {
  it('chama o mover com a ocorrência e o intervalo novo (2.10)', async () => {
    const onMove = vi.fn<MoveHandler>(() =>
      Promise.resolve<MoveResult>({ status: 'moved', scope: 'all' }),
    );
    const { change, revert } = dragChange(event, sp(15, 10), sp(15, 11));
    renderProbe({ items: [event], change, onMove });

    await dragAndSettle();

    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove.mock.calls[0]?.[0]).toEqual({
      occurrence: event,
      start: sp(15, 10),
      end: sp(15, 11),
      allDay: false,
    });
    expect(revert).not.toHaveBeenCalled();
    expect(within(toasts()).getByText('Evento movido')).toBeInTheDocument();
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

    await dragAndSettle();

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

    await dragAndSettle();

    expect(within(toasts()).getByText('Mudei só esta ocorrência')).toBeInTheDocument();
    expect(within(toasts()).getByText(/alterar a série toda/)).toBeInTheDocument();

    await user.click(within(toasts()).getByRole('button', { name: 'Desfazer' }));
    await flushUpdates();

    expect(undo).toHaveBeenCalledTimes(1);
    expect(within(toasts()).getByText('Mudança desfeita')).toBeInTheDocument();
    expect(screen.getByTestId('announcement').textContent).toContain('de volta para');
  });

  it('409 descarta o gesto, avisa e não sobrescreve (2.8)', async () => {
    const onMove = vi.fn<MoveHandler>(() => Promise.resolve<MoveResult>({ status: 'conflict' }));
    const { change, revert } = dragChange(event, sp(15, 11), sp(15, 12));
    renderProbe({ items: [event], change, onMove });

    await dragAndSettle();

    expect(revert).toHaveBeenCalledTimes(1);
    expect(within(toasts()).getByText('O evento mudou em outra aba')).toBeInTheDocument();
    expect(screen.getByTestId('announcement').textContent).toBe(
      'O evento mudou em outra aba. A grade foi recarregada.',
    );
  });

  it('falha de rede devolve o gesto e mostra o erro', async () => {
    const onMove = vi.fn<MoveHandler>(() => Promise.reject(new Error('sem rede')));
    const { change, revert } = dragChange(event, sp(15, 11), sp(15, 12));
    renderProbe({ items: [event], change, onMove });

    await dragAndSettle();

    expect(revert).toHaveBeenCalledTimes(1);
    expect(within(toasts()).getByText('Não deu para mover o evento')).toBeInTheDocument();
  });

  it('tarefa e rotina não se movem: nada é gravado (2.6)', async () => {
    const onMove = vi.fn<MoveHandler>(() =>
      Promise.resolve<MoveResult>({ status: 'moved', scope: 'all' }),
    );
    const { change, revert } = dragChange(task, sp(15, 10), sp(15, 10, 30));
    renderProbe({ items: [task], change, onMove });

    await dragAndSettle();

    expect(revert).toHaveBeenCalledTimes(1);
    expect(onMove).not.toHaveBeenCalled();
    expect(within(toasts()).getByText('Só eventos se movem na grade')).toBeInTheDocument();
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

    await dragAndSettle();
    expect(screen.getByTestId('pending').textContent).toBe('sim');

    await dragAndSettle();
    expect(revert).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(within(toasts()).getByText('A mudança anterior ainda está indo')).toBeInTheDocument();

    await act(async () => {
      settle({ status: 'moved', scope: 'all' });
      await Promise.resolve();
    });
    expect(screen.getByTestId('pending').textContent).toBe('não');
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
