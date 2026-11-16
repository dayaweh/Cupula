import type { AgendaOccurrence } from '@cupula/contracts';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MonthView, monthDays } from './views/month-view.tsx';

/*
 * Grade de mês (contrato da fase 2, seções 7.3, 7.5, 7.6 e 7.7).
 *
 * A grade vem do FullCalendar pelo adaptador; o que este teste protege é o que é nosso:
 * dia inteiro e item com hora aparecem juntos, a hora sai em pt-BR, o período é
 * anunciado no `aria-live`, os estados vazio/carregando/erro ficam dentro da grade e a
 * lista de 360 px (um dia por linha) é navegável por setas, Home e End.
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

const allDay: AgendaOccurrence = {
  kind: 'event',
  id: '0199c0de-0000-7000-8000-000000000012',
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

// A rotina é bloco de horário (decisão 4 do dono, 2.5): entra na grade com hora, e não
// como item solto do dia.
const routine: AgendaOccurrence = {
  kind: 'routine',
  id: '0199c0de-0000-7000-8000-000000000014',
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

const items: readonly AgendaOccurrence[] = [event, allDay, task];

function dayButtons(container: HTMLElement): HTMLButtonElement[] {
  return [...container.querySelectorAll<HTMLButtonElement>('button[data-day]')];
}

describe('grade de mês', () => {
  it('a hora do chip é a do fuso do usuário, com a marca do fuso de origem (QA-2-09)', () => {
    // 09:00 em Lisboa (UTC+0 em novembro) são 06:00 em São Paulo: a hora mostrada é a mesma
    // em que o bloco é posicionado, e o chip diz de onde ela vem.
    const lisbon: AgendaOccurrence = {
      ...event,
      id: '0199c0de-0000-7000-8000-000000000015',
      occurrenceAt: Date.UTC(2026, 10, 16, 9),
      start: Date.UTC(2026, 10, 16, 9),
      end: Date.UTC(2026, 10, 16, 10),
      title: 'Consulta',
      timeZone: 'Europe/Lisbon',
    };
    const view = render(<MonthView items={[lisbon]} date="2026-11-15" timeZone={SP} />);

    const chip = [...view.container.querySelectorAll<HTMLElement>('.fc-event')].find((element) =>
      element.textContent.includes('Consulta'),
    );
    expect(chip?.textContent).toContain('06:00 Consulta · Lisbon');
    expect(chip?.textContent).not.toContain('09:00');
    // QA-2-09: o nome lido acompanha o texto e a posição — hora do usuário com a marca do
    // fuso do evento, sem a hora de parede de Lisboa solta.
    expect(chip?.getAttribute('aria-label')).toBe('06:00–07:00 (Europe/Lisbon), Consulta, evento');
  });

  it('mostra dia inteiro e item com hora, com a hora em pt-BR (7.3)', () => {
    const view = render(<MonthView items={items} date="2026-11-15" timeZone={SP} />);

    const events = [...view.container.querySelectorAll('.fc-event')];
    expect(events.length).toBe(3);
    const texts = events.map((element) => element.textContent);
    expect(texts.some((text) => text.includes('09:00 Dentista'))).toBe(true);
    expect(texts.some((text) => text.includes('Viagem'))).toBe(true);
    // As classes do adaptador são o gancho da identidade por fonte (7.4).
    expect(view.container.querySelector('.fc-agenda-item')).not.toBeNull();
    expect(view.container.querySelector('.fc-agenda-palette-blue')).not.toBeNull();
    expect(view.container.querySelector('.fc-agenda-palette-orange')).not.toBeNull();
  });

  it('a rotina ocupa bloco de horário na grade, com hora em pt-BR (2.5)', () => {
    const view = render(<MonthView items={[routine]} date="2026-11-15" timeZone={SP} />);

    const chip = view.container.querySelector('.fc-agenda-routine');
    expect(chip).not.toBeNull();
    expect(chip?.className).toContain('fc-agenda-palette-green');
    expect(chip?.textContent).toContain('07:00 Rotina da manhã');
    // A fonte entra no resumo lido pelo leitor de tela (7.4/7.6).
    expect(view.container.querySelector('[aria-live="polite"]')?.textContent).toBe(
      'novembro de 2026: 1 rotina.',
    );
  });

  it('anuncia o período e a contagem no aria-live (7.6)', () => {
    const view = render(<MonthView items={items} date="2026-11-15" timeZone={SP} />);
    const live = view.container.querySelector('[aria-live="polite"]');
    expect(live?.textContent).toBe('novembro de 2026: 2 eventos, 1 tarefa.');
  });

  it('lista de 360 px tem um dia por linha, com pontos de cor (7.7)', async () => {
    const user = userEvent.setup();
    const onOpenDay = vi.fn();
    const view = render(
      <MonthView items={items} date="2026-11-15" timeZone={SP} onOpenDay={onOpenDay} />,
    );

    expect(dayButtons(view.container)).toHaveLength(30);
    const day15 = screen.getByRole('button', {
      name: 'domingo, 15 de novembro de 2026: 1 evento',
    });
    expect(day15.className).toContain('min-h-11');

    const day17 = screen.getByRole('button', {
      name: 'terça-feira, 17 de novembro de 2026: 1 evento, 1 tarefa',
    });
    expect(day17.querySelectorAll('[data-kind]')).toHaveLength(2);

    await user.click(day15);
    expect(onOpenDay).toHaveBeenCalledWith('2026-11-15');
  });

  it('setas, Home e End percorrem os dias com foco único (7.6)', async () => {
    const user = userEvent.setup();
    const view = render(<MonthView items={items} date="2026-11-15" timeZone={SP} />);
    const buttons = dayButtons(view.container);
    const roving = buttons.filter((button) => button.tabIndex === 0);
    expect(roving).toHaveLength(1);

    roving[0]?.focus();
    const focusedDay = roving[0]?.getAttribute('data-day') ?? '';
    expect(focusedDay).not.toBe('');

    await user.keyboard('{ArrowDown}');
    const afterDown = document.activeElement?.getAttribute('data-day') ?? '';
    expect(afterDown > focusedDay).toBe(true);

    await user.keyboard('{Home}');
    expect(document.activeElement?.getAttribute('data-day')).toBe('2026-11-01');

    await user.keyboard('{End}');
    expect(document.activeElement?.getAttribute('data-day')).toBe('2026-11-30');
  });

  it('a grade entrega nome acessível nos eventos e nas células, e as contagens (7.6, REV-2-07)', () => {
    const onOpenAgenda = vi.fn();
    const labels = new Map<string, string>([[CALENDAR_ID, 'Pessoal']]);
    const view = render(
      <MonthView
        items={items}
        date="2026-11-15"
        timeZone={SP}
        sourceLabels={labels}
        onOpenAgenda={onOpenAgenda}
      />,
    );

    const chip = [...view.container.querySelectorAll<HTMLElement>('.fc-event')].find((element) =>
      element.textContent.includes('09:00 Dentista'),
    );
    expect(chip?.getAttribute('role')).toBe('button');
    expect(chip?.getAttribute('aria-label')).toBe(
      '09:00–10:00, Dentista, evento do calendário Pessoal',
    );

    const cell = view.container.querySelector<HTMLElement>('td[data-date="2026-11-17"]');
    expect(cell?.getAttribute('role')).toBe('gridcell');
    expect(cell?.getAttribute('aria-label')).toBe(
      'terça-feira, 17 de novembro de 2026: 1 evento, 1 tarefa',
    );

    const table = view.container.querySelector('table.fc-scrollgrid');
    expect(Number(table?.getAttribute('aria-rowcount'))).toBeGreaterThan(0);
    expect(Number(table?.getAttribute('aria-colcount'))).toBeGreaterThanOrEqual(7);

    // As células não têm setas no FullCalendar: o atalho para a agenda é o caminho declarado.
    expect(
      screen.getByRole('button', { name: 'Abrir a visão de agenda acessível' }),
    ).toBeInTheDocument();
  });

  it('evento do Google diz "do Google" no nome acessível do chip da grade (fase 3, 7.4)', () => {
    const google: AgendaOccurrence = {
      ...event,
      meta: { calendarId: CALENDAR_ID, origin: 'google' },
    };
    const view = render(
      <MonthView
        items={[google]}
        date="2026-11-15"
        timeZone={SP}
        sourceLabels={new Map([[CALENDAR_ID, 'Pessoal']])}
      />,
    );

    // A grade do FullCalendar desenha o título; a marca chega pelo nome acessível do chip.
    const chip = [...view.container.querySelectorAll<HTMLElement>('.fc-event')].find((element) =>
      element.textContent.includes('09:00 Dentista'),
    );
    expect(chip?.getAttribute('aria-label')).toBe(
      '09:00–10:00, Dentista, evento do calendário Pessoal, do Google',
    );
  });

  it('clique no evento da grade abre a ocorrência certa', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const view = render(
      <MonthView items={items} date="2026-11-15" timeZone={SP} onOpen={onOpen} />,
    );

    const chip = [...view.container.querySelectorAll<HTMLElement>('.fc-event')].find((element) =>
      element.textContent.includes('09:00 Dentista'),
    );
    expect(chip).toBeDefined();
    if (chip !== undefined) await user.click(chip);
    expect(onOpen).toHaveBeenCalledWith(event);
  });

  it('a janela visível é repassada para o feed', async () => {
    const onWindowChange = vi.fn();
    render(
      <MonthView items={items} date="2026-11-15" timeZone={SP} onWindowChange={onWindowChange} />,
    );

    await waitFor(() => {
      expect(onWindowChange).toHaveBeenCalled();
    });
    const window = onWindowChange.mock.calls[0]?.[0] as { from: number; to: number };
    expect(window.to).toBeGreaterThan(window.from);
  });

  it('estado vazio mostra a dica e o botão de novo evento (7.5)', async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn();
    render(<MonthView items={[]} date="2026-11-15" timeZone={SP} onCreate={onCreate} />);

    expect(screen.getByText('Clique num dia para criar.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Novo evento' }));
    expect(onCreate).toHaveBeenCalledWith('2026-11-15');
  });

  it('carregando mostra esqueleto anunciado no lugar da grade (7.5)', () => {
    const view = render(<MonthView items={[]} date="2026-11-15" timeZone={SP} loading />);

    expect(screen.getByRole('status', { name: 'Carregando a agenda…' })).toBeInTheDocument();
    expect(view.container.querySelector('.fc')).toBeNull();
    expect(screen.queryByText('Clique num dia para criar.')).not.toBeInTheDocument();
  });

  it('erro de feed fica dentro da grade, com "tentar de novo" (7.5)', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(
      <MonthView
        items={items}
        date="2026-11-15"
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
    render(
      <MonthView
        items={items}
        date="2026-11-15"
        timeZone={SP}
        truncated
        onOpenAgenda={onOpenAgenda}
      />,
    );

    expect(screen.getByText('Há mais itens neste período do que cabem aqui.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ver na agenda' }));
    expect(onOpenAgenda).toHaveBeenCalledTimes(1);
  });
});

describe('dias do mês', () => {
  it('vai do dia 1 ao último dia do mês, com fevereiro bissexto', () => {
    expect(monthDays('2026-11-15')).toHaveLength(30);
    expect(monthDays('2026-11-15')[0]).toBe('2026-11-01');
    expect(monthDays('2026-11-15')[29]).toBe('2026-11-30');
    expect(monthDays('2026-11-15')).toContain('2026-11-30');
    expect(monthDays('2028-02-10')).toHaveLength(29);
    expect(monthDays('2026-02-10')).toHaveLength(28);
  });
});
