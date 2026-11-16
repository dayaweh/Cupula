import { AppProviders } from '../../app.tsx';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import type { AgendaOccurrence } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { CalendarPage, type CalendarViewProps } from './calendar-shell.tsx';
import type { MoveResult } from './use-calendar-drag.ts';

/**
 * Desfazer o arrasto pela casca (QA-2-15). A visão de semana é substituída por uma sonda
 * que chama o `onMove` da casca e depois o `undo` que ela devolveu — é o mesmo caminho do
 * botão "Desfazer" do aviso da grade, sem depender do gesto do FullCalendar (que o jsdom
 * não consegue arrastar). O que este teste protege: o desfazer é o do histórico, não uma
 * segunda escrita que deixaria a exceção idêntica à série.
 */

const HOUR = 60 * 60 * 1_000;
const DAY = '2026-11-13';

function at(hour: number): number {
  return Date.UTC(2026, 10, 13, hour + 3);
}

function DragProbe({ items, onMove }: CalendarViewProps) {
  const [result, setResult] = useState<MoveResult | null>(null);
  const occurrence = items.find((item) => item.kind === 'event');
  const move = (target: AgendaOccurrence): void => {
    if (onMove === undefined) return;
    void onMove({
      occurrence: target,
      start: target.start + 2 * HOUR,
      end: target.end + 2 * HOUR,
      allDay: false,
    }).then(setResult);
  };
  return (
    <div>
      <button
        type="button"
        onClick={() => {
          if (occurrence !== undefined) move(occurrence);
        }}
      >
        arrastar
      </button>
      <button
        type="button"
        onClick={() => {
          if (result?.status === 'moved') void result.undo?.();
        }}
      >
        desfazer
      </button>
      <p data-testid="starts">{items.map((item) => String(item.start)).join(',')}</p>
    </div>
  );
}

describe('desfazer o arrasto na casca do calendário (QA-2-15)', () => {
  it('usa o desfazer do histórico e remove a exceção criada', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.install();
    const calendar = api.addCalendar('Pessoal');
    const event = api.addEvent({
      title: 'Reunião semanal',
      calendarId: calendar.id,
      startAt: at(9),
      endAt: at(10),
      rrule: 'FREQ=WEEKLY;BYDAY=FR',
    });

    render(
      <AppProviders initialStatus={api.status()}>
        <MemoryRouter initialEntries={[`/calendario?view=week&data=${DAY}`]}>
          <CalendarPage views={{ week: DragProbe }} />
        </MemoryRouter>
      </AppProviders>,
    );

    const mover = await screen.findByRole('button', { name: 'arrastar' });
    await user.click(mover);
    await waitFor(() => {
      expect(api.callsTo('POST', `/events/${event.id}/move`)).toHaveLength(1);
    });
    expect(api.eventExceptions.filter((item) => item.deletedAt === null)).toHaveLength(1);

    const activity = api.activity.find((entry) => entry.entityType === 'event_occurrence');
    expect(activity).toBeDefined();

    await user.click(screen.getByRole('button', { name: 'desfazer' }));
    await waitFor(() => {
      expect(api.callsTo('POST', `/activity/${activity?.id ?? ''}/undo`)).toHaveLength(1);
    });

    // Uma escrita só: o desfazer não mandou um segundo `move`.
    expect(api.callsTo('POST', `/events/${event.id}/move`)).toHaveLength(1);
    // Nenhum `override` vivo sobra e a revisão da série volta a 1.
    expect(api.eventExceptions.filter((item) => item.deletedAt === null)).toHaveLength(0);
    expect(api.events.find((item) => item.id === event.id)?.revision).toBe(1);
    await waitFor(() => {
      expect(screen.getByTestId('starts').textContent).toBe(String(at(9)));
    });
  });
});
