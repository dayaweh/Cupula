import type { AgendaOccurrence } from '@cupula/contracts';
import { ToastProvider } from '@cupula/ui';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { DayView } from './views/day-view.tsx';

/*
 * Visão de dia (contrato da fase 2, seções 7.3, 7.5, 7.6 e 7.7).
 *
 * A grade é a mesma da semana (`TimeGridView`); aqui se confere o que é do dia: uma coluna,
 * a lista de horários no celular (7.7), o deslocamento antes do evento, o anúncio do dia e
 * os estados vazio e carregando.
 */

const SP = 'America/Sao_Paulo';
const CALENDAR_ID = '0199c0de-0000-7000-8000-0000000000aa';

function sp(day: number, hour: number, minute = 0): number {
  return Date.UTC(2026, 10, day, hour + 3, minute);
}

const event: AgendaOccurrence = {
  kind: 'event',
  id: '0199c0de-0000-7000-8000-000000000011',
  occurrenceAt: sp(17, 9),
  title: 'Dentista',
  start: sp(17, 9),
  end: sp(17, 10),
  allDay: false,
  timeZone: SP,
  palette: 'blue',
  icon: 'calendar-days',
  sourceId: CALENDAR_ID,
  navigable: true,
  meta: { calendarId: CALENDAR_ID, travelMinutes: 15 },
};

const task: AgendaOccurrence = {
  kind: 'task',
  id: '0199c0de-0000-7000-8000-000000000013',
  occurrenceAt: sp(17, 14),
  title: 'Pagar conta',
  start: sp(17, 14),
  end: sp(17, 14, 30),
  allDay: false,
  timeZone: SP,
  palette: 'orange',
  icon: 'square-check',
  sourceId: null,
  navigable: true,
  meta: { status: 'open' },
};

const items: readonly AgendaOccurrence[] = [event, task];

function renderDay(ui: ReactElement) {
  return render(
    <ToastProvider regionLabel="Avisos ({hotkey})" closeLabel="Fechar">
      {ui}
    </ToastProvider>,
  );
}

describe('visão de dia', () => {
  it('desenha um dia só, com a hora em pt-BR e o deslocamento antes (7.3)', () => {
    const view = renderDay(<DayView items={items} date="2026-11-17" timeZone={SP} />);

    expect(view.container.querySelector('[data-view="day"]')).not.toBeNull();
    const texts = [...view.container.querySelectorAll<HTMLElement>('.fc-event')].map(
      (element) => element.textContent,
    );
    expect(texts.some((text) => text.includes('09:00–10:00 Dentista'))).toBe(true);
    expect(texts.some((text) => text.includes('Deslocamento de 15 min'))).toBe(true);
    expect(texts.some((text) => text.includes('14:00–14:30 Pagar conta'))).toBe(true);
  });

  it('anuncia o dia no aria-live (7.6)', () => {
    const view = renderDay(<DayView items={items} date="2026-11-17" timeZone={SP} />);
    const live = view.container.querySelector('[aria-live="polite"]');
    expect(live?.textContent).toBe('terça-feira, 17 de novembro de 2026: 1 evento, 1 tarefa.');
  });

  it('no celular a lista é de horários: uma hora por grupo (7.7)', () => {
    const view = renderDay(<DayView items={items} date="2026-11-17" timeZone={SP} />);

    const blocks = [...view.container.querySelectorAll('[data-day]')];
    expect(blocks).toHaveLength(1);
    const day = screen.getByRole('region', {
      name: 'terça-feira, 17 de novembro de 2026: 1 evento, 1 tarefa',
    });
    expect(within(day).getByText('9h')).toBeInTheDocument();
    expect(within(day).getByText('14h')).toBeInTheDocument();
    expect(within(day).getByText('deslocamento de 15 min antes de Dentista')).toBeInTheDocument();
  });

  it('estado vazio fala do dia e deixa criar (7.5)', async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn();
    renderDay(<DayView items={[]} date="2026-11-17" timeZone={SP} onCreate={onCreate} />);

    expect(
      screen.getByText('Nenhum compromisso neste dia. Clique num horário para criar.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Novo evento' }));
    expect(onCreate).toHaveBeenCalledWith('2026-11-17');
  });

  it('carregando mostra esqueleto no lugar da grade (7.5)', () => {
    const view = renderDay(<DayView items={[]} date="2026-11-17" timeZone={SP} loading />);
    expect(screen.getByRole('status', { name: 'Carregando a agenda…' })).toBeInTheDocument();
    expect(view.container.querySelector('.fc')).toBeNull();
  });
});
