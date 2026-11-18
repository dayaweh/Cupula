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

/*
 * "Agenda de hoje" da Início (contrato da fase 2, seções 2.7, 7.8, 9.5/E5 e os testes de
 * integração I2 e I10).
 *
 * O cartão lê o **feed único** (`GET /agenda/feed`), então evento, tarefa com hora, rotina
 * e lembrete de hoje — inclusive o lembrete de bloco de nota — aparecem juntos, cada um com o
 * ícone da fonte. A tarefa de dia inteiro fica no cartão de tarefas (7.8) e o lembrete de
 * bloco abre a nota no bloco (I2).
 */

const TIME_ZONE = 'America/Sao_Paulo';
const HOUR = 3_600_000;

/** O dia de hoje no fuso do produto: o mesmo que a tela usa. */
const CLOCK = todayClock(Date.now(), TIME_ZONE);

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

/** Lembrete como o feed o entrega, para conferir os destinos sem montar a tela. */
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
    // O link do evento é para o diálogo (6.3), não para navegar fora da agenda.
    expect(occurrenceDestination(event, '2026-11-15')).toBe(
      '/calendario?view=day&evento=0199c0de-0000-7000-8000-0000000000c1&data=2026-11-15',
    );
    // `//host` é protocolo relativo: não é caminho do app e é ignorado.
    expect(
      occurrenceDestination({ ...REMINDER, meta: { link: '//evil.test/x' } }, '2026-11-15'),
    ).toBeNull();
  });

  it('o vencimento leva ao cartão, à recorrência ou à conta (fase 5, I1)', () => {
    const base: AgendaOccurrence = {
      ...REMINDER,
      kind: 'bill',
      palette: 'green',
      icon: 'wallet',
      meta: { billOrigin: 'planned', amountCents: 4_590, kind: 'expense' },
    };
    // Conta prevista sem cartão: abre a conta dela.
    expect(
      occurrenceDestination(
        { ...base, meta: { ...base.meta, accountId: '0199c0de-0000-7000-8000-0000000000a1' } },
        '2026-11-15',
      ),
    ).toBe('/financas/contas/0199c0de-0000-7000-8000-0000000000a1');
    // Ocorrência ainda virtual: abre a recorrência para confirmar.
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
    // Vencimento de fatura: abre o cartão no mês do vencimento.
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
    // Brasil (UTC−3) e o dia em que Nova York entra no horário de verão (UTC−4).
    expect(dayStartOf('2026-11-15', 'America/Sao_Paulo')).toBe(Date.UTC(2026, 10, 15, 3));
    expect(dayStartOf('2026-03-08', 'America/New_York')).toBe(Date.UTC(2026, 2, 8, 5));
    expect(todayClock(Date.UTC(2026, 10, 15, 15), 'America/Sao_Paulo')).toEqual({
      day: '2026-11-15',
      from: Date.UTC(2026, 10, 15, 3),
      to: Date.UTC(2026, 10, 16, 3),
    });
  });

  it('um instante depois da meia-noite local já é o dia seguinte', () => {
    // 02:00 UTC do dia 16 é 23:00 do dia 15 em São Paulo.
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
    // O resumo conta as quatro fontes, como o `aria-live` do calendário (7.6).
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
    // A ação não tira a pessoa da Início.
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
