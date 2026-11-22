import type { AgendaOccurrence } from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import {
  AREA_BY_PALETTE,
  AgendaItem,
  agendaItemLabel,
  agendaSummary,
  habitValueLabel,
  isGoogleEvent,
  isOccurrenceDone,
} from './agenda-item.tsx';

const SP = 'America/Sao_Paulo';
const LISBOA = 'Europe/Lisbon';
const CALENDAR_ID = '0199c0de-0000-7000-8000-0000000000aa';

function sp(day: number, hour: number, minute = 0): number {
  return Date.UTC(2026, 10, day, hour + 3, minute);
}

const event: AgendaOccurrence = {
  kind: 'event',
  id: '0199c0de-0000-7000-8000-000000000001',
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

const googleEvent: AgendaOccurrence = {
  ...event,
  id: '0199c0de-0000-7000-8000-000000000007',
  title: 'Reunião',
  occurrenceAt: sp(15, 14),
  start: sp(15, 14),
  end: sp(15, 15),
  meta: { calendarId: CALENDAR_ID, origin: 'google' },
};

const allDay: AgendaOccurrence = {
  kind: 'event',
  id: '0199c0de-0000-7000-8000-000000000002',
  occurrenceAt: sp(17, 0),
  title: 'Viagem',
  start: sp(17, 0),
  end: sp(19, 0),
  allDay: true,
  timeZone: SP,
  palette: 'amber',
  icon: 'calendar-days',
  sourceId: CALENDAR_ID,
  navigable: true,
  meta: {},
};

const lisbon: AgendaOccurrence = {
  kind: 'event',
  id: '0199c0de-0000-7000-8000-000000000003',
  occurrenceAt: Date.UTC(2026, 10, 16, 9),
  title: 'Reunião',
  start: Date.UTC(2026, 10, 16, 9),
  end: Date.UTC(2026, 10, 16, 10),
  allDay: false,
  timeZone: LISBOA,
  palette: 'violet',
  icon: 'calendar-days',
  sourceId: CALENDAR_ID,
  navigable: true,
  meta: {},
};

const task: AgendaOccurrence = {
  kind: 'task',
  id: '0199c0de-0000-7000-8000-000000000004',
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
  meta: { status: 'open', priority: 'high' },
};

const routine: AgendaOccurrence = {
  kind: 'routine',
  id: '0199c0de-0000-7000-8000-000000000005',
  occurrenceAt: sp(18, 7),
  title: 'Rotina da manhã',
  start: sp(18, 7),
  end: sp(18, 8),
  allDay: false,
  timeZone: SP,
  palette: 'green',
  icon: 'list-checks',
  sourceId: null,
  navigable: true,
  meta: { routineId: '0199c0de-0000-7000-8000-000000000005', checkedSteps: 1, totalSteps: 3 },
};

const reminder: AgendaOccurrence = {
  kind: 'reminder',
  id: '0199c0de-0000-7000-8000-000000000006',
  occurrenceAt: sp(19, 8),
  title: 'Tomar remédio',
  start: sp(19, 8),
  end: sp(19, 8, 15),
  allDay: false,
  timeZone: SP,
  palette: 'amber',
  icon: 'alarm-clock',
  sourceId: null,
  navigable: false,
  meta: {},
};

describe('item da agenda', () => {
  it('isola o título do usuário com bdi contra spoofing bidi (SEG-2-04)', () => {
    const rlo = '\u202Egnp.exe';
    const { container } = render(
      <AgendaItem occurrence={{ ...event, title: rlo }} displayTimeZone={SP} />,
    );

    const title = [...container.querySelectorAll('bdi')].map((element) => element.textContent);
    expect(title).toEqual([rlo]);
  });

  it('tem o nome acessível do contrato, com hora, título, tipo e calendário', () => {
    render(<AgendaItem occurrence={event} displayTimeZone={SP} sourceLabel="Pessoal" />);

    const item = screen.getByRole('button', {
      name: '09:00–10:00, Dentista, evento do calendário Pessoal',
    });
    expect(item).toHaveAttribute('data-kind', 'event');
    expect(item).toHaveAttribute('data-icon', 'calendar-days');
    expect(item).toHaveAttribute('data-palette', 'blue');
    expect(item).toHaveAttribute('data-area', 'calendar');
  });

  it('dia inteiro não mostra hora e continua com o tipo no nome', () => {
    render(<AgendaItem occurrence={allDay} displayTimeZone={SP} sourceLabel="Pessoal" />);

    expect(
      screen.getByRole('button', { name: 'dia inteiro, Viagem, evento do calendário Pessoal' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^09:00/)).not.toBeInTheDocument();
  });

  it('evento em outro fuso mostra a hora no fuso do usuário e a marca do evento (7.5, QA-2-09)', () => {
    render(<AgendaItem occurrence={lisbon} displayTimeZone={SP} sourceLabel="Pessoal" />);

    const item = screen.getByRole('button', {
      name: '06:00–07:00 (Europe/Lisbon), Reunião, evento do calendário Pessoal',
    });
    expect(item).toHaveAttribute('data-foreign-zone', 'true');
    expect(item).toHaveAttribute('title', 'Fuso do evento: Europe/Lisbon');
    expect(item.textContent).toContain('06:00–07:00 · Lisbon');
  });

  it('Enter abre, Espaço marca e Delete pede confirmação (7.6)', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const onToggle = vi.fn();
    const onDelete = vi.fn();
    render(
      <AgendaItem
        occurrence={task}
        displayTimeZone={SP}
        onOpen={onOpen}
        onToggle={onToggle}
        onDelete={onDelete}
      />,
    );

    const item = screen.getByRole('button', { name: '09:00–09:30, Pagar conta, tarefa' });
    item.focus();

    await user.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledTimes(1);

    await user.keyboard(' ');
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(1);

    await user.keyboard('{Delete}');
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('tarefa concluída fica marcada e prensada para o leitor de tela', () => {
    render(
      <AgendaItem
        occurrence={{ ...task, meta: { status: 'done' } }}
        displayTimeZone={SP}
        onToggle={() => undefined}
      />,
    );

    const item = screen.getByRole('button', {
      name: '09:00–09:30, Pagar conta, tarefa, concluída',
    });
    expect(item).toHaveAttribute('aria-pressed', 'true');
    expect(item).toHaveAttribute('data-done', 'true');
  });

  it('rotina é bloco com horário e mostra os passos do dia', () => {
    render(<AgendaItem occurrence={routine} displayTimeZone={SP} variant="chip" />);

    const item = screen.getByRole('button', {
      name: '07:00–08:00, Rotina da manhã, rotina, 1 de 3 passos',
    });
    expect(item).toHaveAttribute('data-area', 'finance');
    expect(item.className).toContain('bg-area-soft');
  });

  it('a linha da agenda tem alvo de 44 px e é o caminho de teclado', () => {
    render(<AgendaItem occurrence={event} displayTimeZone={SP} />);
    const item = screen.getByRole('button', { name: /Dentista/ });
    expect(item.className).toContain('min-h-11');
    expect(item).toHaveAttribute('type', 'button');
  });
});

describe('tarefa e bloco de projeto na agenda (fase 6, 2.7)', () => {
  const projectTask: AgendaOccurrence = {
    ...task,
    palette: 'violet',
    meta: {
      status: 'open',
      taskId: task.id,
      projectId: '0199c0de-0000-7000-8000-000000000099',
      projectName: 'Reforma da cozinha',
      projectPalette: 'violet',
    },
  };

  const doneBlock: AgendaOccurrence = {
    kind: 'event',
    id: '0199c0de-0000-7000-8000-0000000000aa',
    occurrenceAt: sp(17, 10),
    title: 'Pintar a parede',
    start: sp(17, 10),
    end: sp(17, 11),
    allDay: false,
    timeZone: SP,
    palette: 'violet',
    icon: 'calendar-days',
    sourceId: CALENDAR_ID,
    navigable: true,
    meta: {
      eventId: '0199c0de-0000-7000-8000-0000000000aa',
      calendarId: CALENDAR_ID,
      taskId: '0199c0de-0000-7000-8000-0000000000ab',
      status: 'done',
      projectId: '0199c0de-0000-7000-8000-000000000099',
      projectName: 'Reforma da cozinha',
    },
  };

  it('mostra a cor e o nome do projeto em texto, não só a cor', () => {
    render(<AgendaItem occurrence={projectTask} displayTimeZone={SP} />);

    const item = screen.getByRole('button', {
      name: '09:00–09:30, Pagar conta, tarefa, projeto Reforma da cozinha',
    });
    expect(item).toHaveAttribute('data-palette', 'violet');
    expect(item).toHaveAttribute('data-area', 'projects');
    expect(within(item).getByText('Reforma da cozinha')).toBeInTheDocument();
  });

  it('tarefa sem projeto continua sem o nome do projeto', () => {
    render(<AgendaItem occurrence={task} displayTimeZone={SP} />);

    expect(
      screen.getByRole('button', { name: '09:00–09:30, Pagar conta, tarefa' }),
    ).toBeInTheDocument();
  });

  it('bloco de tarefa concluída mostra o estado de concluído', () => {
    render(<AgendaItem occurrence={doneBlock} displayTimeZone={SP} sourceLabel="Pessoal" />);

    const item = screen.getByRole('button', {
      name: '10:00–11:00, Pintar a parede, evento do calendário Pessoal, projeto Reforma da cozinha, concluída',
    });
    expect(item).toHaveAttribute('data-done', 'true');
    expect(within(item).getByText('Pintar a parede').closest('span')).toHaveClass('line-through');
    expect(item.querySelector('svg.lucide-check')).not.toBeNull();
  });

  it('bloco de tarefa aberta não é marcado como concluído', () => {
    render(
      <AgendaItem
        occurrence={{ ...doneBlock, meta: { ...doneBlock.meta, status: 'open' } }}
        displayTimeZone={SP}
      />,
    );

    expect(screen.getByRole('button', { name: /Pintar a parede/ })).not.toHaveAttribute(
      'data-done',
    );
  });
});

describe('evento espelhado do Google (fase 3, 7.4)', () => {
  it('mostra a nuvem com o texto antes do título da linha', () => {
    render(<AgendaItem occurrence={googleEvent} displayTimeZone={SP} sourceLabel="Pessoal" />);

    const item = screen.getByRole('button', {
      name: '14:00–15:00, Reunião, evento do calendário Pessoal, do Google',
    });
    const mark = within(item).getByRole('img', { name: 'do Google' });
    expect(mark).toHaveTextContent('do Google');
    const text = item.textContent;
    expect(text.indexOf('do Google')).toBeLessThan(text.indexOf('Reunião'));
  });

  it('o nome acessível carrega a marca, porque o aria-label substitui o conteúdo', () => {
    expect(agendaItemLabel({ occurrence: googleEvent, displayTimeZone: SP, t })).toBe(
      '14:00–15:00, Reunião, evento, do Google',
    );
  });

  it('o chip compacto também leva a marca', () => {
    render(<AgendaItem occurrence={googleEvent} displayTimeZone={SP} variant="chip" />);

    const item = screen.getByRole('button', { name: /Reunião/ });
    expect(within(item).getByRole('img', { name: 'do Google' })).toBeInTheDocument();
  });

  it('evento local e os outros tipos não ganham marca', () => {
    const view = render(
      <>
        <AgendaItem occurrence={event} displayTimeZone={SP} />
        <AgendaItem occurrence={{ ...task, meta: { ...task.meta, origin: 'google' } }} />
      </>,
    );

    expect(view.container.querySelector('[data-google-mark]')).toBeNull();
    expect(screen.queryByRole('img', { name: 'do Google' })).toBeNull();
  });

  it('só evento com origin google é espelhado', () => {
    expect(isGoogleEvent(googleEvent)).toBe(true);
    expect(isGoogleEvent(event)).toBe(false);
    expect(isGoogleEvent({ ...task, meta: { ...task.meta, origin: 'google' } })).toBe(false);
  });
});

describe('identidade das fontes e resumo', () => {
  it('cada paleta do contrato cai numa área do design system (2.3)', () => {
    expect(AREA_BY_PALETTE).toEqual({
      blue: 'calendar',
      amber: 'notes',
      orange: 'goals',
      green: 'finance',
      violet: 'projects',
      red: 'people',
      teal: 'travel',
      magenta: 'dreams',
    });
    expect(new Set(Object.values(AREA_BY_PALETTE)).size).toBe(8);
  });

  it('o resumo conta por tipo e diz "nada marcado" no vazio', () => {
    expect(agendaSummary([event, allDay, task, routine, reminder], t)).toBe(
      '2 eventos, 1 tarefa, 1 rotina, 1 lembrete',
    );
    expect(agendaSummary([event], t)).toBe('1 evento');
    expect(agendaSummary([], t)).toBe('nada marcado');
  });

  it('o lembrete aparece como lembrete, com ícone próprio', () => {
    render(<AgendaItem occurrence={reminder} displayTimeZone={SP} />);
    const item = screen.getByRole('button', {
      name: '08:00–08:15, Tomar remédio, lembrete',
    });
    expect(item).toHaveAttribute('data-icon', 'alarm-clock');
    expect(item).toHaveAttribute('data-area', 'notes');
  });

  it('o rótulo puro segue a regra do 7.6 sem depender do React', () => {
    expect(agendaItemLabel({ occurrence: task, displayTimeZone: SP, t })).toBe(
      '09:00–09:30, Pagar conta, tarefa',
    );
    expect(isOccurrenceDone(task)).toBe(false);
    expect(isOccurrenceDone({ ...task, meta: { status: 'done' } })).toBe(true);
    expect(isOccurrenceDone(event)).toBe(false);
  });
});

const habit: AgendaOccurrence = {
  kind: 'habit',
  id: '0199c0de-0000-7000-8000-0000000000c4',
  occurrenceAt: sp(15, 0),
  title: 'Água',
  start: sp(15, 0),
  end: sp(16, 0),
  allDay: true,
  timeZone: SP,
  palette: 'orange',
  icon: 'list-checks',
  sourceId: null,
  navigable: true,
  meta: {
    habitId: '0199c0de-0000-7000-8000-0000000000c4',
    value: 1.5,
    target: 3,
    unit: 'L',
    done: false,
  },
};

describe('chip do hábito (I1)', () => {
  it('mostra o valor do dia no formato "1,5/3 L" e conta como hábito no resumo', () => {
    expect(habitValueLabel(habit)).toBe('1,5/3 L');
    expect(habitValueLabel(event)).toBeNull();
    expect(habitValueLabel({ ...habit, meta: { value: 1, target: null, done: true } })).toBeNull();
    expect(agendaSummary([habit], t)).toBe('1 hábito');
  });

  it('cumprido usa meta.done e entra no nome acessível', () => {
    expect(isOccurrenceDone(habit)).toBe(false);
    const done: AgendaOccurrence = { ...habit, meta: { ...habit.meta, done: true } };
    expect(isOccurrenceDone(done)).toBe(true);
    expect(agendaItemLabel({ occurrence: done, displayTimeZone: SP, t })).toContain('cumprido');
  });

  it('desenha dia inteiro, valor e ícone da fonte de hábitos', () => {
    render(<AgendaItem occurrence={habit} displayTimeZone={SP} />);
    const item = screen.getByRole('button', { name: /Água/ });
    expect(item).toHaveAttribute('data-kind', 'habit');
    expect(item).toHaveAttribute('data-icon', 'list-checks');
    expect(item).toHaveAttribute('data-area', 'goals');
    expect(within(item).getByText('1,5/3 L')).toBeInTheDocument();
  });
});

const bill: AgendaOccurrence = {
  kind: 'bill',
  id: '0199c0de-0000-7000-8000-0000000000c5',
  occurrenceAt: sp(15, 0),
  title: 'Aluguel',
  start: sp(15, 0),
  end: sp(16, 0),
  allDay: true,
  timeZone: SP,
  palette: 'green',
  icon: 'wallet',
  sourceId: null,
  navigable: true,
  meta: {
    billOrigin: 'recurrence',
    recurrenceId: '0199c0de-0000-7000-8000-0000000000c5',
    amountCents: 150_000,
    kind: 'expense',
  },
};

function LocationProbe() {
  const location = useLocation();
  return <p>{`rota:${location.pathname}${location.search}`}</p>;
}

function renderBillItem(api: FakeApi, occurrence: AgendaOccurrence) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  const router = createMemoryRouter(
    [
      { path: '/', element: <AgendaItem occurrence={occurrence} displayTimeZone={SP} /> },
      { path: '/financas/contas/:accountId', element: <LocationProbe /> },
      { path: '/financas/recorrencias', element: <LocationProbe /> },
    ],
    { initialEntries: ['/'] },
  );
  render(
    <QueryClientProvider client={client}>
      <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { api, client, router };
}

describe('chip do vencimento (fase 5, I1)', () => {
  it('chama o item de conta, usa a carteira e a área das Finanças', () => {
    renderBillItem(new FakeApi(), bill);
    const item = screen.getByRole('button', { name: 'dia inteiro, Aluguel, conta' });
    expect(item).toHaveAttribute('data-kind', 'bill');
    expect(item).toHaveAttribute('data-icon', 'wallet');
    expect(item).toHaveAttribute('data-area', 'finance');
  });

  it('o resumo conta os vencimentos como contas', () => {
    expect(agendaSummary([bill], t)).toBe('1 conta');
    expect(agendaSummary([bill, bill], t)).toBe('2 contas');
  });
});

const birthday: AgendaOccurrence = {
  kind: 'person',
  id: '0199c0de-0000-7000-8000-0000000000d1',
  occurrenceAt: sp(12, 0),
  title: 'Ana · 34 anos',
  start: sp(12, 0),
  end: sp(13, 0),
  allDay: true,
  timeZone: SP,
  palette: 'magenta',
  icon: 'users-round',
  sourceId: null,
  navigable: true,
  meta: {
    personId: '0199c0de-0000-7000-8000-0000000000d1',
    personName: 'Ana',
    personItem: 'birthday',
    age: 34,
  },
};

const anniversaryDate: AgendaOccurrence = {
  kind: 'person',
  id: '0199c0de-0000-7000-8000-0000000000d2',
  occurrenceAt: sp(12, 0),
  title: 'Ana · Casamento',
  start: sp(12, 0),
  end: sp(13, 0),
  allDay: true,
  timeZone: SP,
  palette: 'magenta',
  icon: 'users-round',
  sourceId: null,
  navigable: true,
  meta: {
    personId: '0199c0de-0000-7000-8000-0000000000d1',
    personName: 'Ana',
    personItem: 'date',
    dateId: '0199c0de-0000-7000-8000-0000000000d2',
    label: 'Casamento',
  },
};

describe('marcador de pessoa (fase 7, 2.5 e 7.12)', () => {
  it('o aniversário é dia inteiro, na paleta magenta, com o ícone de pessoas e a idade', () => {
    render(<AgendaItem occurrence={birthday} displayTimeZone={SP} />);

    const item = screen.getByRole('button', {
      name: 'dia inteiro, Ana · 34 anos, aniversário',
    });
    expect(item).toHaveAttribute('data-kind', 'person');
    expect(item).toHaveAttribute('data-icon', 'users-round');
    expect(item).toHaveAttribute('data-palette', 'magenta');
    expect(within(item).getByText('Ana · 34 anos')).toBeInTheDocument();
  });

  it('a data personalizada leva o rótulo da pessoa e o tipo data', () => {
    render(<AgendaItem occurrence={anniversaryDate} displayTimeZone={SP} />);

    const item = screen.getByRole('button', {
      name: 'dia inteiro, Ana · Casamento, data',
    });
    expect(item).toHaveAttribute('data-icon', 'users-round');
    expect(within(item).getByText('Ana · Casamento')).toBeInTheDocument();
  });

  it('a contagem do dia diz "1 aniversário" e "2 aniversários"', () => {
    expect(agendaSummary([birthday], t)).toBe('1 aniversário');
    expect(
      agendaSummary([birthday, { ...birthday, id: '0199c0de-0000-7000-8000-0000000000d3' }], t),
    ).toBe('2 aniversários');
  });

  it('o rótulo puro segue o contrato, sem depender do React', () => {
    expect(agendaItemLabel({ occurrence: birthday, displayTimeZone: SP, t })).toBe(
      'dia inteiro, Ana · 34 anos, aniversário',
    );
    expect(agendaItemLabel({ occurrence: anniversaryDate, displayTimeZone: SP, t })).toBe(
      'dia inteiro, Ana · Casamento, data',
    );
  });
});

describe('fonte Viagens (fase 8, I1)', () => {
  const trip: AgendaOccurrence = {
    kind: 'trip',
    id: '0199c0de-0000-7000-8000-0000000000f1',
    occurrenceAt: Date.UTC(2027, 2, 3),
    title: 'Lisboa e Porto 2027',
    start: Date.UTC(2027, 2, 3),
    end: Date.UTC(2027, 2, 10),
    allDay: true,
    timeZone: LISBOA,
    palette: 'teal',
    icon: 'plane',
    sourceId: null,
    navigable: true,
    meta: { tripId: '0199c0de-0000-7000-8000-0000000000f1', tripName: 'Lisboa e Porto 2027' },
  };

  it('a faixa da viagem é dia inteiro, turquesa, com o avião e o tipo viagem', () => {
    render(<AgendaItem occurrence={trip} displayTimeZone={SP} />);

    const item = screen.getByRole('button', {
      name: 'dia inteiro, Lisboa e Porto 2027, viagem',
    });
    expect(item).toHaveAttribute('data-kind', 'trip');
    expect(item).toHaveAttribute('data-icon', 'plane');
    expect(item).toHaveAttribute('data-palette', 'teal');
    expect(item).toHaveAttribute('data-area', 'travel');
    expect(within(item).getByText('Lisboa e Porto 2027')).toBeInTheDocument();
    expect(agendaSummary([trip], t)).toBe('1 viagem');
  });

  it('a reserva e o item do roteiro têm tipo e contagem próprios', () => {
    const reservation: AgendaOccurrence = {
      ...trip,
      kind: 'trip_reservation',
      id: '0199c0de-0000-7000-8000-0000000000f2',
      title: 'Voo TP1234 · Lisboa',
      start: Date.UTC(2027, 2, 3, 21, 40),
      end: Date.UTC(2027, 2, 4, 6, 30),
      allDay: false,
      icon: 'ticket',
      meta: {
        tripId: trip.id,
        reservationId: '0199c0de-0000-7000-8000-0000000000f2',
        reservationType: 'flight',
      },
    };
    const item: AgendaOccurrence = {
      ...trip,
      kind: 'trip_item',
      id: '0199c0de-0000-7000-8000-0000000000f3',
      title: 'Torre de Belém',
      start: Date.UTC(2027, 2, 4, 9, 30),
      end: Date.UTC(2027, 2, 4, 10, 30),
      allDay: false,
      icon: 'map-pin',
      meta: { tripId: trip.id, itemId: '0199c0de-0000-7000-8000-0000000000f3' },
    };
    expect(agendaItemLabel({ occurrence: reservation, displayTimeZone: SP, t })).toContain(
      'Voo TP1234 · Lisboa, reserva',
    );
    expect(agendaItemLabel({ occurrence: item, displayTimeZone: SP, t })).toContain(
      'Torre de Belém, item de roteiro',
    );
    expect(agendaSummary([reservation, item], t)).toBe('1 reserva, 1 item de roteiro');
  });
});

describe('ação do vencimento (fase 5, I1)', () => {
  it('confirma o lançamento previsto pelo clear', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const transaction = api.addFinanceTransaction('Aluguel', {
      accountId: account.id,
      amountCents: 150_000,
      status: 'planned',
    });
    const planned: AgendaOccurrence = {
      ...bill,
      id: transaction.id,
      meta: {
        billOrigin: 'planned',
        transactionId: transaction.id,
        accountId: account.id,
        amountCents: 150_000,
        kind: 'expense',
      },
    };
    renderBillItem(api, planned);

    await user.click(screen.getByRole('button', { name: 'Pagar Aluguel' }));
    expect(await screen.findByText('Conta confirmada')).toBeInTheDocument();
    expect(api.callsTo('POST', `/finance/transactions/${transaction.id}/clear`)).toHaveLength(1);
  });

  it('receita prevista se chama Receber', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const transaction = api.addFinanceTransaction('Salário', {
      kind: 'income',
      accountId: account.id,
      amountCents: 500_000,
      status: 'planned',
    });
    renderBillItem(api, {
      ...bill,
      id: transaction.id,
      title: 'Salário',
      meta: {
        billOrigin: 'planned',
        transactionId: transaction.id,
        accountId: account.id,
        amountCents: 500_000,
        kind: 'income',
      },
    });

    await user.click(screen.getByRole('button', { name: 'Receber Salário' }));
    expect(await screen.findByText('Conta confirmada')).toBeInTheDocument();
  });

  it('a ocorrência ainda virtual abre a recorrência em vez de efetivar', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const recurrence = api.addFinanceRecurrence('Aluguel', {
      accountId: account.id,
      amountCents: 150_000,
    });
    renderBillItem(api, {
      ...bill,
      meta: {
        billOrigin: 'recurrence',
        recurrenceId: recurrence.id,
        accountId: account.id,
        amountCents: 150_000,
        kind: 'expense',
      },
    });

    await user.click(screen.getByRole('button', { name: 'Pagar Aluguel' }));
    expect(
      await screen.findByText(`rota:/financas/recorrencias?recorrencia=${recurrence.id}`),
    ).toBeVisible();
    expect(api.callsTo('POST', `/finance/recurrences/${recurrence.id}/clear`)).toHaveLength(0);
  });

  it('o vencimento da fatura abre o cartão no mês do vencimento', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const card = api.addFinanceAccount('Visa', 'credit_card', { closingDay: 10, dueDay: 20 });
    const due = Date.UTC(2026, 11, 10);
    renderBillItem(api, {
      ...bill,
      id: card.id,
      title: 'Fatura Visa',
      occurrenceAt: due,
      start: due,
      end: due + 86_400_000,
      meta: {
        billOrigin: 'statement',
        accountId: card.id,
        amountCents: 60_000,
        kind: 'expense',
      },
    });

    expect(screen.queryByRole('button', { name: 'Pagar Fatura Visa' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'dia inteiro, Fatura Visa, conta' }));
    expect(await screen.findByText(`rota:/financas/contas/${card.id}?mes=2026-12`)).toBeVisible();
  });
});
