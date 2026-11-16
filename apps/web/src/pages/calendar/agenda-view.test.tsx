import type { AgendaOccurrence } from '@cupula/contracts';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AgendaView, groupByDay } from './views/agenda-view.tsx';

/*
 * Visão de agenda (contrato da fase 2, seções 7.5, 7.6 e 7.7).
 *
 * É a visão acessível oficial do calendário: lista por dia, itens em ordem cronológica,
 * anúncio no `aria-live` e os três estados dentro da área do feed (vazio, carregando e
 * erro), sem tirar a barra de ferramentas do ar.
 */

const SP = 'America/Sao_Paulo';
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

const task: AgendaOccurrence = {
  kind: 'task',
  id: '0199c0de-0000-7000-8000-000000000003',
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
  id: '0199c0de-0000-7000-8000-000000000004',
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
  meta: { checkedSteps: 1, totalSteps: 3 },
};

const reminder: AgendaOccurrence = {
  kind: 'reminder',
  id: '0199c0de-0000-7000-8000-000000000005',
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

const items: readonly AgendaOccurrence[] = [event, allDay, task, routine, reminder];

function itemButtons(): HTMLElement[] {
  return screen.getAllByRole('button').filter((button) => button.hasAttribute('data-kind'));
}

describe('visão de agenda', () => {
  it('agrupa por dia, em ordem cronológica, com cabeçalho por dia', () => {
    render(<AgendaView items={items} timeZone={SP} />);

    const headings = screen.getAllByRole('heading', { level: 3 }).map((node) => node.textContent);
    expect(headings).toEqual([
      'domingo, 15 de novembro de 2026',
      'terça-feira, 17 de novembro de 2026',
      'quarta-feira, 18 de novembro de 2026',
      'quinta-feira, 19 de novembro de 2026',
    ]);

    // Dentro do dia 17, o dia inteiro vem antes do item com hora.
    expect(itemButtons().map((button) => button.getAttribute('aria-label'))).toEqual([
      '09:00–10:00, Dentista, evento',
      'dia inteiro, Viagem, evento',
      '09:00–09:30, Pagar conta, tarefa',
      '07:00–08:00, Rotina da manhã, rotina, 1 de 3 passos',
      '08:00–08:15, Tomar remédio, lembrete',
    ]);
  });

  it('anuncia o período e a contagem no aria-live (7.6)', () => {
    const view = render(<AgendaView items={items} timeZone={SP} periodLabel="Novembro de 2026" />);
    const live = view.container.querySelector('[aria-live="polite"]');
    expect(live).not.toBeNull();
    expect(live?.textContent).toBe('Novembro de 2026: 2 eventos, 1 tarefa, 1 rotina, 1 lembrete.');
  });

  it('usa o nome do calendário no nome acessível quando a tela o informa', () => {
    render(
      <AgendaView
        items={[event]}
        timeZone={SP}
        sourceLabels={new Map([[CALENDAR_ID, 'Pessoal']])}
      />,
    );
    expect(
      screen.getByRole('button', { name: '09:00–10:00, Dentista, evento do calendário Pessoal' }),
    ).toBeInTheDocument();
  });

  it('evento espelhado mostra a marca e diz de onde veio no nome (fase 3, 7.4)', () => {
    const google: AgendaOccurrence = {
      ...event,
      meta: { calendarId: CALENDAR_ID, origin: 'google' },
    };
    render(
      <AgendaView
        items={[google]}
        timeZone={SP}
        sourceLabels={new Map([[CALENDAR_ID, 'Pessoal']])}
      />,
    );

    const item = screen.getByRole('button', {
      name: '09:00–10:00, Dentista, evento do calendário Pessoal, do Google',
    });
    expect(within(item).getByRole('img', { name: 'do Google' })).toBeInTheDocument();
  });

  it('estado vazio convida a criar, sem tela em branco (7.5)', async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn();
    render(<AgendaView items={[]} timeZone={SP} onCreate={onCreate} />);

    expect(screen.getByText('Nada neste período')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Novo evento' }));
    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it('estado de carregamento é um esqueleto anunciado, não uma tela vazia', () => {
    render(<AgendaView items={[]} timeZone={SP} loading />);

    expect(screen.getByRole('status', { name: 'Carregando a agenda…' })).toBeInTheDocument();
    expect(screen.queryByText('Nada neste período')).not.toBeInTheDocument();
  });

  it('carregando um período novo mantém os itens anteriores visíveis (7.5)', () => {
    render(<AgendaView items={[event]} timeZone={SP} loading />);

    expect(screen.getByText('Dentista')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Carregando a agenda…');
  });

  it('erro de feed mostra o estado com "tentar de novo" (7.5)', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(
      <AgendaView items={items} timeZone={SP} error={new Error('sem rede')} onRetry={onRetry} />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('A agenda não carregou');
    expect(screen.queryByText('Dentista')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('pagina por cursor com "Carregar mais" (5.1)', async () => {
    const user = userEvent.setup();
    const onLoadMore = vi.fn();
    render(<AgendaView items={[event]} timeZone={SP} onLoadMore={onLoadMore} />);

    await user.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it('truncated avisa e leva para a agenda completa (7.5)', async () => {
    const user = userEvent.setup();
    const onOpenAgenda = vi.fn();
    render(<AgendaView items={items} timeZone={SP} truncated onOpenAgenda={onOpenAgenda} />);

    expect(screen.getByText('Há mais itens neste período do que cabem aqui.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ver na agenda' }));
    expect(onOpenAgenda).toHaveBeenCalledTimes(1);
  });

  it('a área é uma seção nomeada e o item é o caminho de teclado (7.6)', () => {
    render(<AgendaView items={items} timeZone={SP} />);

    expect(screen.getByRole('region', { name: 'Agenda por dia' })).toBeInTheDocument();
    // Tab percorre em ordem cronológica, sem parar em nada entre os itens.
    expect(itemButtons().map((button) => button.getAttribute('data-kind'))).toEqual([
      'event',
      'event',
      'task',
      'routine',
      'reminder',
    ]);
    const day = screen.getByRole('region', { name: 'Agenda por dia' });
    expect(within(day).getAllByRole('list').length).toBe(4);
  });
});

describe('agrupamento por dia', () => {
  it('dia inteiro usa a própria data; item com hora usa o fuso do usuário (2.2)', () => {
    const lateEvent: AgendaOccurrence = {
      ...event,
      occurrenceAt: sp(15, 22),
      start: sp(15, 22),
      end: sp(15, 23),
    };
    const groups = groupByDay([lateEvent, allDay], 'UTC');

    // 22:00 em São Paulo é 01:00 UTC do dia seguinte.
    expect(groups.map((group) => group.day)).toEqual(['2026-11-16', '2026-11-17']);
    // O dia inteiro não "anda" de dia quando o fuso do usuário é outro.
    expect(groups[1]?.items).toEqual([allDay]);
    expect(groupByDay([lateEvent], SP)[0]?.day).toBe('2026-11-15');
  });
});
