import type { AgendaOccurrence } from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { ToastProvider } from '@cupula/ui';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { MoveHandler } from './use-calendar-drag.ts';
import { WeekView, timeGridItems, weekDays, weekStart } from './views/week-view.tsx';

const PROJECT_ID = '0199c0de-0000-7000-8000-000000000099';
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
  meta: { calendarId: CALENDAR_ID, travelMinutes: 30 },
};

const allDay: AgendaOccurrence = {
  kind: 'event',
  id: '0199c0de-0000-7000-8000-000000000012',
  occurrenceAt: sp(18, 0),
  title: 'Viagem',
  start: sp(18, 0),
  end: sp(19, 0),
  allDay: true,
  timeZone: SP,
  palette: 'amber',
  icon: 'calendar-days',
  sourceId: CALENDAR_ID,
  navigable: true,
  meta: {},
};

const task: AgendaOccurrence = {
  kind: 'task',
  id: '0199c0de-0000-7000-8000-000000000013',
  occurrenceAt: sp(17, 9),
  title: 'Pagar conta',
  start: sp(17, 9),
  end: sp(17, 9, 30),
  allDay: false,
  timeZone: SP,
  palette: 'orange',
  icon: 'square-check',
  sourceId: null,
  navigable: true,
  meta: { status: 'open' },
};

const routine: AgendaOccurrence = {
  kind: 'routine',
  id: '0199c0de-0000-7000-8000-000000000014',
  occurrenceAt: sp(17, 7),
  title: 'Rotina da manhã',
  start: sp(17, 7),
  end: sp(17, 8),
  allDay: false,
  timeZone: SP,
  palette: 'green',
  icon: 'list-checks',
  sourceId: null,
  navigable: true,
  meta: { checkedSteps: 1, totalSteps: 3 },
};

const items: readonly AgendaOccurrence[] = [event, allDay, task, routine];

function renderWeek(ui: ReactElement) {
  return render(
    <ToastProvider regionLabel="Avisos ({hotkey})" closeLabel="Fechar">
      {ui}
    </ToastProvider>,
  );
}

function eventsIn(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('.fc-event')];
}

describe('grade de semana', () => {
  it('a hora do bloco é a do fuso do usuário, com a marca do fuso de origem (QA-2-09)', () => {
    const lisbon: AgendaOccurrence = {
      ...event,
      id: '0199c0de-0000-7000-8000-000000000015',
      occurrenceAt: Date.UTC(2026, 10, 16, 9),
      start: Date.UTC(2026, 10, 16, 9),
      end: Date.UTC(2026, 10, 16, 10),
      title: 'Consulta',
      timeZone: 'Europe/Lisbon',
      meta: {},
    };
    const view = renderWeek(<WeekView items={[lisbon]} date="2026-11-17" timeZone={SP} />);

    const chip = eventsIn(view.container).find((element) =>
      element.textContent.includes('Consulta'),
    );
    expect(chip?.textContent).toContain('06:00–07:00 Consulta · Lisbon');
    expect(chip?.textContent).not.toContain('09:00');
    expect(chip?.getAttribute('aria-label')).toBe('06:00–07:00 (Europe/Lisbon), Consulta, evento');
  });

  it('mostra a hora de parede em pt-BR e a rotina como bloco (7.3, 2.5)', () => {
    const view = renderWeek(<WeekView items={items} date="2026-11-17" timeZone={SP} />);

    const texts = eventsIn(view.container).map((element) => element.textContent);
    expect(texts.some((text) => text.includes('09:00–10:00 Dentista'))).toBe(true);
    expect(texts.some((text) => text.includes('07:00–08:00 Rotina da manhã'))).toBe(true);
    expect(texts.some((text) => /AM|PM/.test(text))).toBe(false);
    expect(view.container.querySelector('.fc-agenda-routine')).not.toBeNull();
  });

  it('desenha o deslocamento antes do evento, na cor de Viagens (2.2)', () => {
    const view = renderWeek(<WeekView items={[event]} date="2026-11-17" timeZone={SP} />);

    const travel = [...view.container.querySelectorAll<HTMLElement>('.fc-event')].filter(
      (element) => element.textContent.includes('Deslocamento de 30 min'),
    );
    expect(travel).toHaveLength(1);
    expect(travel[0]?.className).toContain('fc-agenda-palette-teal');

    const order = eventsIn(view.container).map((element) => element.textContent);
    expect(order.findIndex((text) => text.includes('Deslocamento'))).toBeLessThan(
      order.findIndex((text) => text.includes('Dentista')),
    );
  });

  it('anuncia o período e a contagem no aria-live (7.6)', () => {
    const view = renderWeek(
      <WeekView
        items={items}
        date="2026-11-17"
        timeZone={SP}
        periodLabel="Semana de 15 a 21 de novembro"
      />,
    );

    const live = view.container.querySelector('[aria-live="polite"]');
    expect(live?.textContent).toBe('Semana de 15 a 21 de novembro: 2 eventos, 1 tarefa, 1 rotina.');
  });

  it('sem periodLabel monta o intervalo da semana (7.6)', () => {
    const view = renderWeek(<WeekView items={[]} date="2026-11-17" timeZone={SP} />);
    const live = view.container.querySelector('[aria-live="polite"]');
    expect(live?.textContent).toContain('15/11/2026 – 21/11/2026');
  });

  it('360 px: um bloco por dia, com o deslocamento escrito antes do item (7.7)', async () => {
    const user = userEvent.setup();
    const onOpenDay = vi.fn();
    const view = renderWeek(
      <WeekView items={items} date="2026-11-17" timeZone={SP} onOpenDay={onOpenDay} />,
    );

    const blocks = [...view.container.querySelectorAll('[data-day]')];
    expect(blocks).toHaveLength(7);
    expect(blocks[0]?.getAttribute('data-day')).toBe('2026-11-15');

    const tuesday = screen.getByRole('region', {
      name: 'terça-feira, 17 de novembro de 2026: 1 evento, 1 tarefa, 1 rotina',
    });
    expect(
      within(tuesday).getByText('deslocamento de 30 min antes de Dentista'),
    ).toBeInTheDocument();

    await user.click(within(tuesday).getByRole('button', { name: 'Ver o dia' }));
    expect(onOpenDay).toHaveBeenCalledWith('2026-11-17');
  });

  it('bloco de 1 hora separa horário e nome sem cortar a letra no meio (README)', () => {
    const view = renderWeek(<WeekView items={[routine]} date="2026-11-17" timeZone={SP} />);

    const chip = eventsIn(view.container).find((element) =>
      element.textContent.includes('Rotina da manhã'),
    );
    const time = chip?.querySelector<HTMLElement>('[data-event-time]');
    const name = chip?.querySelector<HTMLElement>('[data-event-title]');

    expect(chip?.querySelector('[data-event-layout="column"]')).not.toBeNull();
    expect(time?.textContent.trim()).toBe('07:00–08:00');
    expect(time?.className).toContain('whitespace-nowrap');
    expect(name?.textContent).toBe('Rotina da manhã');
    expect(name?.className).toContain('truncate');
    expect(chip?.textContent).toContain('07:00–08:00 Rotina da manhã');
    expect(chip?.getAttribute('aria-label')).toBe(
      '07:00–08:00, Rotina da manhã, rotina, 1 de 3 passos',
    );
  });

  it('bloco de meia hora põe horário e nome na mesma linha', () => {
    const view = renderWeek(<WeekView items={[task]} date="2026-11-17" timeZone={SP} />);

    const chip = eventsIn(view.container).find((element) =>
      element.textContent.includes('Pagar conta'),
    );
    expect(chip?.querySelector<HTMLElement>('[data-event-time]')?.textContent.trim()).toBe(
      '09:00–09:30',
    );
    expect(chip?.querySelector<HTMLElement>('[data-event-title]')?.textContent).toBe('Pagar conta');
    expect(chip?.querySelector('[data-event-layout="row"]')).not.toBeNull();
    expect(chip?.getAttribute('aria-label')).toBe('09:00–09:30, Pagar conta, tarefa');
  });

  it('tarefa de projeto mostra o nome do projeto no bloco da grade', () => {
    const projectTask: AgendaOccurrence = {
      ...task,
      meta: {
        ...task.meta,
        projectId: PROJECT_ID,
        projectName: 'Reforma',
        projectPalette: 'violet',
      },
    };
    const view = renderWeek(<WeekView items={[projectTask]} date="2026-11-17" timeZone={SP} />);

    const chip = eventsIn(view.container).find((element) =>
      element.textContent.includes('Pagar conta'),
    );
    expect(chip?.querySelector('[data-project-name]')?.textContent).toContain('Reforma');
  });

  it('evento do Google leva a marca na linha do dia e no nome da grade (fase 3, 7.4)', () => {
    const google: AgendaOccurrence = {
      ...event,
      meta: { calendarId: CALENDAR_ID, travelMinutes: 30, origin: 'google' },
    };
    const view = renderWeek(
      <WeekView
        items={[google]}
        date="2026-11-17"
        timeZone={SP}
        sourceLabels={new Map([[CALENDAR_ID, 'Pessoal']])}
      />,
    );

    const marks = [...view.container.querySelectorAll('[data-google-mark]')];
    expect(marks).toHaveLength(2);
    const listMark = marks.find((mark) => mark.closest('.fc-event') === null);
    const chipMark = marks.find((mark) => mark.closest('.fc-event') !== null);
    expect(listMark?.closest('button')?.getAttribute('aria-label')).toBe(
      '09:00–10:00, Dentista, evento do calendário Pessoal, do Google',
    );
    expect(chipMark?.getAttribute('aria-label')).toBe('do Google');
    expect(chipMark?.querySelector('svg')).not.toBeNull();

    const chip = eventsIn(view.container).find((element) =>
      element.textContent.includes('09:00–10:00 Dentista'),
    );
    expect(chip?.getAttribute('aria-label')).toBe(
      '09:00–10:00, Dentista, evento do calendário Pessoal, do Google',
    );
    expect(chip?.textContent).toBe('09:00–10:00 Dentista');
  });

  it('clique no bloco abre a ocorrência certa', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const view = renderWeek(
      <WeekView items={items} date="2026-11-17" timeZone={SP} onOpen={onOpen} />,
    );

    const chip = eventsIn(view.container).find((element) =>
      element.textContent.includes('09:00–10:00 Dentista'),
    );
    expect(chip).toBeDefined();
    if (chip !== undefined) await user.click(chip);
    expect(onOpen).toHaveBeenCalledWith(event);
  });

  it('a grade entrega nome acessível nos eventos e atalho para a agenda (7.6, REV-2-07)', async () => {
    const user = userEvent.setup();
    const onOpenAgenda = vi.fn();
    const labels = new Map<string, string>([[CALENDAR_ID, 'Pessoal']]);
    const view = renderWeek(
      <WeekView
        items={items}
        date="2026-11-17"
        timeZone={SP}
        sourceLabels={labels}
        onOpenAgenda={onOpenAgenda}
      />,
    );

    const chip = eventsIn(view.container).find((element) =>
      element.textContent.includes('09:00–10:00 Dentista'),
    );
    expect(chip?.getAttribute('role')).toBe('button');
    expect(chip?.getAttribute('aria-label')).toBe(
      '09:00–10:00, Dentista, evento do calendário Pessoal',
    );

    await user.click(screen.getByRole('button', { name: 'Abrir a visão de agenda acessível' }));
    expect(onOpenAgenda).toHaveBeenCalledTimes(1);
  });

  it('com ponteiro fino e escrita o gesto é oferecido; sem eles, o texto do celular (7.7)', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      media: query,
      matches: query.includes('any-pointer: fine'),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const onMove: MoveHandler = () => Promise.resolve({ status: 'moved', scope: 'all' });
    const first = renderWeek(
      <WeekView items={items} date="2026-11-17" timeZone={SP} onMove={onMove} />,
    );
    expect(screen.getByText(/Arraste um evento para mudar o horário/)).toBeInTheDocument();
    first.unmount();

    renderWeek(<WeekView items={items} date="2026-11-17" timeZone={SP} />);
    expect(screen.getByText(/No celular não há arrastar/)).toBeInTheDocument();
  });

  it('estado vazio mostra a dica e o botão de novo evento (7.5)', async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn();
    renderWeek(<WeekView items={[]} date="2026-11-17" timeZone={SP} onCreate={onCreate} />);

    expect(
      screen.getByText('Nenhum compromisso nesta semana. Clique num horário para criar.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Novo evento' }));
    expect(onCreate).toHaveBeenCalledWith('2026-11-17');
  });

  it('carregando mostra esqueleto anunciado no lugar da grade (7.5)', () => {
    const view = renderWeek(<WeekView items={[]} date="2026-11-17" timeZone={SP} loading />);

    expect(screen.getByRole('status', { name: 'Carregando a agenda…' })).toBeInTheDocument();
    expect(view.container.querySelector('.fc')).toBeNull();
  });

  it('erro de feed fica dentro da grade, com "tentar de novo" (7.5)', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    renderWeek(
      <WeekView
        items={items}
        date="2026-11-17"
        timeZone={SP}
        error={new Error('sem rede')}
        onRetry={onRetry}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('A agenda não carregou');
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('truncated avisa e leva para a agenda (7.5)', async () => {
    const user = userEvent.setup();
    const onOpenAgenda = vi.fn();
    renderWeek(
      <WeekView
        items={items}
        date="2026-11-17"
        timeZone={SP}
        truncated
        onOpenAgenda={onOpenAgenda}
      />,
    );

    expect(screen.getByText('Há mais itens neste período do que cabem aqui.')).toBeInTheDocument();
    const buttons = screen.getAllByRole('button', { name: 'Ver na agenda' });
    await user.click(buttons[0] as HTMLElement);
    expect(onOpenAgenda).toHaveBeenCalled();
  });
});

describe('dias da semana', () => {
  it('começa no domingo por padrão e respeita weekStartsOn (3.6)', () => {
    expect(weekStart('2026-11-17', 0)).toBe('2026-11-15');
    expect(weekStart('2026-11-17', 1)).toBe('2026-11-16');
    expect(weekDays('2026-11-17', 0)).toHaveLength(7);
    expect(weekDays('2026-11-17', 0)[6]).toBe('2026-11-21');
    expect(weekDays('2026-12-30', 1)[0]).toBe('2026-12-28');
  });
});

describe('itens da grade', () => {
  it('põe o deslocamento antes do evento e mantém o dia inteiro sem hora (2.2)', () => {
    const grid = timeGridItems([event, allDay], SP, t);

    expect(grid).toHaveLength(3);
    const travel = grid[0];
    expect(travel?.title).toBe('Deslocamento de 30 min');
    expect(travel?.start).toBe(sp(17, 9) - 30 * 60_000);
    expect(travel?.end).toBe(sp(17, 9));
    expect(travel?.palette).toBe('teal');
    expect(grid.some((item) => item.title === 'Viagem')).toBe(true);
    expect(grid.some((item) => item.title === '09:00–10:00 Dentista')).toBe(true);
  });
});
