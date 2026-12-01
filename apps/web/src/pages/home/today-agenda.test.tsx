import type { AgendaOccurrence } from '@cupula/contracts';
import { I18nProvider } from '@cupula/i18n/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';
import { TodayAgenda, dayStartOf, occurrenceDestination, todayClock } from './today-agenda.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

const TIME_ZONE = 'America/Sao_Paulo';
const HOUR = 3_600_000;

const CLOCK = todayClock(FIXED_NOW, TIME_ZONE);

function renderAgenda(api: FakeApi) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/']}>
          <TodayAgenda />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return api;
}

function agendaRegion(): Promise<HTMLElement> {
  return screen.findByRole('region', { name: 'Agenda de hoje' });
}

const REMINDER: AgendaOccurrence = {
  kind: 'reminder',
  id: '0199c0de-0000-7000-8000-0000000000c1',
  occurrenceAt: Date.UTC(2026, 10, 15, 18),
  title: 'Tomar remédio',
  start: Date.UTC(2026, 10, 15, 18),
  end: Date.UTC(2026, 10, 15, 18, 30),
  allDay: false,
  timeZone: 'America/Sao_Paulo',
  palette: 'amber',
  icon: 'alarm-clock',
  sourceId: null,
  navigable: true,
  meta: {},
};

describe('destino do item do feed', () => {
  it('usa o link interno que o servidor montou para o lembrete avulso (QA-2-08)', () => {
    expect(
      occurrenceDestination({ ...REMINDER, meta: { link: '/?lembrete=0199c0de-1' } }, '2026-11-15'),
    ).toBe('/?lembrete=0199c0de-1');
  });

  it('o hábito abre o detalhe dele (fase 4, I1)', () => {
    expect(
      occurrenceDestination(
        {
          ...REMINDER,
          kind: 'habit',
          id: '0199c0de-0000-7000-8000-0000000000c4',
          palette: 'orange',
          icon: 'list-checks',
          meta: { habitId: '0199c0de-0000-7000-8000-0000000000c4' },
        },
        '2026-11-15',
      ),
    ).toBe('/metas/habitos/0199c0de-0000-7000-8000-0000000000c4');
  });

  it('não tira a pessoa do app com o link http do evento nem com protocolo relativo', () => {
    const event: AgendaOccurrence = {
      ...REMINDER,
      kind: 'event',
      palette: 'blue',
      icon: 'calendar-days',
      meta: { link: 'https://meet.example.com/sala' },
    };
    expect(occurrenceDestination(event, '2026-11-15')).toBe(
      '/calendario?view=day&evento=0199c0de-0000-7000-8000-0000000000c1&data=2026-11-15',
    );
    expect(
      occurrenceDestination({ ...REMINDER, meta: { link: '//evil.test/x' } }, '2026-11-15'),
    ).toBeNull();
  });

  it('o aniversário abre o detalhe da pessoa na aba Datas (fase 7, 2.5)', () => {
    expect(
      occurrenceDestination(
        {
          ...REMINDER,
          kind: 'person',
          id: '0199c0de-0000-7000-8000-0000000000e1',
          title: 'Ana · 34 anos',
          allDay: true,
          palette: 'magenta',
          icon: 'users-round',
          meta: {
            personId: '0199c0de-0000-7000-8000-0000000000e1',
            personName: 'Ana',
            personItem: 'birthday',
            age: 34,
          },
        },
        '2026-11-15',
      ),
    ).toBe('/pessoas/0199c0de-0000-7000-8000-0000000000e1?aba=datas');
  });

  it('a viagem abre a viagem, a reserva e o roteiro na aba certa (fase 8, I1)', () => {
    const trip: AgendaOccurrence = {
      ...REMINDER,
      kind: 'trip',
      id: '0199c0de-0000-7000-8000-0000000000f1',
      title: 'Lisboa e Porto 2027',
      allDay: true,
      palette: 'teal',
      icon: 'plane',
      meta: { tripId: '0199c0de-0000-7000-8000-0000000000f1' },
    };
    expect(occurrenceDestination(trip, '2026-11-15')).toBe(
      '/viagens/0199c0de-0000-7000-8000-0000000000f1',
    );
    expect(
      occurrenceDestination(
        {
          ...trip,
          kind: 'trip_reservation',
          icon: 'ticket',
          allDay: false,
          meta: {
            tripId: trip.id,
            reservationId: '0199c0de-0000-7000-8000-0000000000f2',
            reservationType: 'flight',
          },
        },
        '2026-11-15',
      ),
    ).toBe(
      '/viagens/0199c0de-0000-7000-8000-0000000000f1?aba=reservas&reserva=0199c0de-0000-7000-8000-0000000000f2',
    );
    expect(
      occurrenceDestination(
        {
          ...trip,
          kind: 'trip_item',
          icon: 'map-pin',
          allDay: false,
          meta: { tripId: trip.id, itemId: '0199c0de-0000-7000-8000-0000000000f3' },
        },
        '2026-11-15',
      ),
    ).toBe('/viagens/0199c0de-0000-7000-8000-0000000000f1?aba=roteiro&dia=2026-11-15');
    expect(occurrenceDestination({ ...trip, meta: { tripName: 'Sem origem' } }, '2026-11-15')).toBe(
      '/viagens/0199c0de-0000-7000-8000-0000000000f1',
    );
  });

  it('o vencimento leva ao cartão, à recorrência ou à conta (fase 5, I1)', () => {
    const base: AgendaOccurrence = {
      ...REMINDER,
      kind: 'bill',
      palette: 'green',
      icon: 'wallet',
      meta: { billOrigin: 'planned', amountCents: 4_590, kind: 'expense' },
    };
    expect(
      occurrenceDestination(
        { ...base, meta: { ...base.meta, accountId: '0199c0de-0000-7000-8000-0000000000a1' } },
        '2026-11-15',
      ),
    ).toBe('/financas/contas/0199c0de-0000-7000-8000-0000000000a1');
    expect(
      occurrenceDestination(
        {
          ...base,
          meta: {
            billOrigin: 'recurrence',
            recurrenceId: '0199c0de-0000-7000-8000-0000000000a2',
            amountCents: 150_000,
            kind: 'expense',
          },
        },
        '2026-11-15',
      ),
    ).toBe('/financas/recorrencias?recorrencia=0199c0de-0000-7000-8000-0000000000a2');
    expect(
      occurrenceDestination(
        {
          ...base,
          start: Date.UTC(2026, 11, 10),
          meta: {
            billOrigin: 'statement',
            accountId: '0199c0de-0000-7000-8000-0000000000a3',
            amountCents: 60_000,
            kind: 'expense',
          },
        },
        '2026-11-15',
      ),
    ).toBe('/financas/contas/0199c0de-0000-7000-8000-0000000000a3?mes=2026-12');
  });
});

describe('janela do dia local', () => {
  it('vai da meia-noite local à meia-noite seguinte, nos dois fusos com horário de verão', () => {
    expect(dayStartOf('2026-11-15', 'America/Sao_Paulo')).toBe(Date.UTC(2026, 10, 15, 3));
    expect(dayStartOf('2026-03-08', 'America/New_York')).toBe(Date.UTC(2026, 2, 8, 5));
    expect(todayClock(Date.UTC(2026, 10, 15, 15), 'America/Sao_Paulo')).toEqual({
      day: '2026-11-15',
      from: Date.UTC(2026, 10, 15, 3),
      to: Date.UTC(2026, 10, 16, 3),
    });
  });

  it('um instante depois da meia-noite local já é o dia seguinte', () => {
    expect(todayClock(Date.UTC(2026, 10, 16, 2), 'America/Sao_Paulo').day).toBe('2026-11-15');
    expect(todayClock(Date.UTC(2026, 10, 16, 4), 'America/Sao_Paulo').day).toBe('2026-11-16');
  });
});

describe('agenda de hoje na Início', () => {
  it('mostra evento, tarefa com hora, rotina e lembrete de hoje pelo feed (I10)', async () => {
    const api = new FakeApi();
    api.addCalendar('Pessoal');
    api.addEvent({
      title: 'Dentista',
      startAt: CLOCK.from + 10 * HOUR,
      endAt: CLOCK.from + 11 * HOUR,
      timeZone: TIME_ZONE,
    });
    api.addTask('Revisar metas', { dueAt: CLOCK.from + 14 * HOUR });
    api.addRoutine('Rotina da manhã', { daysOfWeek: [0, 1, 2, 3, 4, 5, 6], steps: ['Beber água'] });
    api.addReminder('Pagar a luz', CLOCK.from + 16 * HOUR);
    renderAgenda(api);

    const agenda = await agendaRegion();
    expect(await within(agenda).findByRole('button', { name: /Dentista/ })).toBeInTheDocument();
    expect(within(agenda).getByRole('button', { name: /Revisar metas/ })).toBeInTheDocument();
    expect(within(agenda).getByRole('button', { name: /Rotina da manhã/ })).toBeInTheDocument();
    expect(within(agenda).getByRole('button', { name: /Pagar a luz/ })).toBeInTheDocument();
    expect(within(agenda).getByText(/1 evento/)).toBeInTheDocument();
    expect(within(agenda).getByText(/1 lembrete/)).toBeInTheDocument();
  });

  it('lembrete de bloco de nota abre a nota no bloco (I2)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Leituras');
    const blockId = '00000000-0000-7000-8000-0000000000b1';
    api.addReminder('Terminar o capítulo', CLOCK.from + 15 * HOUR, 'pending', {
      entityType: 'page',
      entityId: page.id,
      blockId,
    });
    const { router } = renderApp('/', { api });

    const agenda = await agendaRegion();
    await user.click(await within(agenda).findByRole('button', { name: /Terminar o capítulo/ }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/anotacoes/${page.id}`);
    });
    expect(router.state.location.hash).toBe(`#b-${blockId}`);
  });

  it('a tarefa de dia inteiro fica no cartão de tarefas, não na agenda (7.8)', async () => {
    const api = new FakeApi();
    api.addTask('Sem hora marcada', { dueDate: CLOCK.day });
    renderApp('/', { api });

    const agenda = await agendaRegion();
    expect(
      await within(agenda).findByRole('heading', { name: 'O dia está livre' }),
    ).toBeInTheDocument();
    const tasks = screen.getByRole('region', { name: 'Tarefas e rotinas do dia' });
    expect(
      await within(tasks).findByRole('button', { name: 'Sem hora marcada' }),
    ).toBeInTheDocument();
  });

  it('dia vazio convida a ver o calendário, sem tela em branco (7.5)', async () => {
    renderAgenda(new FakeApi());
    const agenda = await agendaRegion();
    expect(
      await within(agenda).findByRole('heading', { name: 'O dia está livre' }),
    ).toBeInTheDocument();
    expect(
      within(agenda).getByText(/Nenhum evento, tarefa com hora, rotina ou lembrete/),
    ).toBeInTheDocument();
  });

  it('hábito agendado aparece com o valor do dia e abre o detalhe (fase 4, I1)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const agua = api.addHabit('Água', { kind: 'quantity', target: 1_000, unit: 'ml', step: 250 });
    api.addHabitLog(agua.id, CLOCK.day, 500);
    const { router } = renderApp('/', { api });

    const agenda = await agendaRegion();
    const item = await within(agenda).findByRole('button', { name: /Água.*500\/1\.000 ml/ });
    await user.click(item);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/metas/habitos/${agua.id}`);
    });
  });

  it('o aniversário de hoje aparece na agenda da Início e abre a pessoa (fase 7, I1)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const ana = '0199c0de-0000-7000-8000-0000000000e1';
    api.personFeedItems.push({
      kind: 'person',
      id: ana,
      occurrenceAt: CLOCK.from,
      title: 'Ana · 34 anos',
      start: CLOCK.from,
      end: CLOCK.from + 24 * HOUR,
      allDay: true,
      timeZone: TIME_ZONE,
      palette: 'magenta',
      icon: 'users-round',
      sourceId: null,
      navigable: true,
      meta: { personId: ana, personName: 'Ana', personItem: 'birthday', age: 34 },
    });
    const { router } = renderApp('/', { api });

    const agenda = await agendaRegion();
    const item = await within(agenda).findByRole('button', {
      name: 'dia inteiro, Ana · 34 anos, aniversário',
    });
    expect(within(agenda).getByText('1 aniversário')).toBeInTheDocument();

    await user.click(item);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/pessoas/${ana}`);
    });
  });

  it('o vencimento do dia tem "Pagar" e confirma o lançamento previsto (fase 5, I1)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const transaction = api.addFinanceTransaction('Conta de luz', {
      accountId: account.id,
      amountCents: 12_000,
      day: CLOCK.day,
      status: 'planned',
    });
    const { router } = renderApp('/', { api });

    const agenda = await agendaRegion();
    const item = await within(agenda).findByRole('button', {
      name: 'dia inteiro, Conta de luz, conta',
    });
    expect(item).toHaveAttribute('data-kind', 'bill');
    expect(within(agenda).getByRole('button', { name: 'Pagar Conta de luz' })).toBeVisible();

    await user.click(within(agenda).getByRole('button', { name: 'Pagar Conta de luz' }));
    expect(await screen.findByText('Conta confirmada')).toBeInTheDocument();
    expect(api.callsTo('POST', `/finance/transactions/${transaction.id}/clear`)).toHaveLength(1);
    await waitFor(() => {
      expect(
        within(agenda).queryByRole('button', { name: 'dia inteiro, Conta de luz, conta' }),
      ).toBeNull();
    });
    expect(router.state.location.pathname).toBe('/');
  });

  it('erro do feed mostra o aviso com tentar de novo dentro do cartão (7.5)', async () => {
    const api = new FakeApi();
    api.force('GET /agenda/feed', 500, 'internal_error');
    renderAgenda(api);

    const agenda = await agendaRegion();
    expect(
      await within(agenda).findByRole('heading', {
        name: 'Não deu para carregar a agenda de hoje',
      }),
    ).toBeInTheDocument();
    expect(within(agenda).getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});
