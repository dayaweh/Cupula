import type { CalendarSummary, TaskSummary } from '@cupula/contracts';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  BLOCK_MAX_MINUTES,
  BLOCK_MIN_MINUTES,
  TimeBlockDialog,
  TaskSchedulePanel,
  blockWindowFromDrop,
  blockWindowFromMenu,
  clampBlockMinutes,
  localCalendars,
} from './task-schedule.tsx';

/*
 * Painel "Tarefas para agendar" e diálogo do bloco de tempo (contrato da fase 6, 2.7 e 7.7).
 *
 * O gesto de arrastar é do `Draggable` do FullCalendar; o que este teste protege é a política:
 * só tarefa aberta entra na lista, a duração cai sempre na janela de 5 a 480 minutos, o bloco
 * no mês cai às 09:00, e o diálogo só oferece calendário local — nunca o espelho do Google.
 */

const SP = 'America/Sao_Paulo';

function sp(day: number, hour: number, minute = 0): number {
  return Date.UTC(2026, 10, day, hour + 3, minute);
}

function task(overrides: Partial<TaskSummary> = {}): TaskSummary {
  return {
    id: '0199c0de-0000-7000-8000-0000000000c1',
    title: 'Comprar tinta',
    dueAt: null,
    dueDate: null,
    priority: 'none',
    status: 'open',
    completedAt: null,
    rrule: null,
    estimateMinutes: null,
    parentId: null,
    position: 0,
    pageId: null,
    lifeAreaId: null,
    projectId: null,
    milestoneId: null,
    revision: 1,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

function calendar(overrides: Partial<CalendarSummary> = {}): CalendarSummary {
  return {
    id: '0199c0de-0000-7000-8000-0000000000d1',
    name: 'Pessoal',
    palette: 'blue',
    position: 0,
    isVisible: true,
    isDefault: true,
    origin: 'local',
    googleCalendarId: null,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

describe('janela do bloco de tempo (2.7)', () => {
  it('limita a duração à janela de 5 a 480 minutos', () => {
    expect(BLOCK_MIN_MINUTES).toBe(5);
    expect(BLOCK_MAX_MINUTES).toBe(480);
    expect(clampBlockMinutes(null)).toBe(30);
    expect(clampBlockMinutes(undefined)).toBe(30);
    expect(clampBlockMinutes(1)).toBe(5);
    expect(clampBlockMinutes(45)).toBe(45);
    expect(clampBlockMinutes(600)).toBe(480);
  });

  it('usa a estimativa da tarefa e cai em 30 min quando ela não existe', () => {
    expect(blockWindowFromMenu(task({ estimateMinutes: 90 }), '2026-11-16', SP)).toEqual({
      startAt: sp(16, 9),
      endAt: sp(16, 10, 30),
    });
    expect(blockWindowFromMenu(task(), '2026-11-16', SP)).toEqual({
      startAt: sp(16, 9),
      endAt: sp(16, 9, 30),
    });
  });

  it('o menu sempre abre às 09:00, com dia e hora editáveis', () => {
    expect(blockWindowFromMenu(task(), '2026-11-20', SP).startAt).toBe(sp(20, 9));
  });

  it('soltar no mês (dia inteiro) cai às 09:00 com a duração padrão', () => {
    const window = blockWindowFromDrop(
      { taskId: task().id, date: sp(16, 0), allDay: true },
      task({ estimateMinutes: 45 }),
      SP,
    );
    expect(window).toEqual({ startAt: sp(16, 9), endAt: sp(16, 9, 45) });
  });

  it('soltar na grade mantém o horário e aplica a duração padrão', () => {
    const window = blockWindowFromDrop(
      { taskId: task().id, date: sp(16, 14, 30), allDay: false },
      task({ estimateMinutes: 600 }),
      SP,
    );
    expect(window).toEqual({ startAt: sp(16, 14, 30), endAt: sp(16, 22, 30) });
  });

  it('só calendários locais podem receber um bloco (2.7 e 6.4)', () => {
    const google = calendar({
      id: '0199c0de-0000-7000-8000-0000000000d2',
      name: 'Trabalho',
      origin: 'google',
      googleCalendarId: 'cal-1',
    });
    expect(localCalendars([calendar(), google]).map((item) => item.name)).toEqual(['Pessoal']);
  });
});

describe('painel "Tarefas para agendar" (7.7)', () => {
  it('lista só as tarefas abertas e deixa o arrastar pelo item', async () => {
    const user = userEvent.setup();
    const onSchedule = vi.fn();
    const open = task();
    const done = task({
      id: '0199c0de-0000-7000-8000-0000000000c2',
      title: 'Já feita',
      status: 'done',
    });
    const cancelled = task({
      id: '0199c0de-0000-7000-8000-0000000000c3',
      title: 'Cancelada',
      status: 'cancelled',
    });

    render(
      <TaskSchedulePanel
        tasks={[open, done, cancelled]}
        loading={false}
        error={null}
        onRetry={vi.fn()}
        onSchedule={onSchedule}
      />,
    );

    expect(screen.getByText('Comprar tinta')).toBeInTheDocument();
    expect(screen.queryByText('Já feita')).toBeNull();
    expect(screen.queryByText('Cancelada')).toBeNull();

    const row = screen.getByText('Comprar tinta').closest('li');
    expect(row).toHaveAttribute('data-task-drag', open.id);

    // O caminho de teclado e do celular: o botão abre o diálogo com dia, hora e duração.
    await user.click(screen.getByRole('button', { name: 'Agendar bloco: Comprar tinta' }));
    expect(onSchedule).toHaveBeenCalledWith(open);
  });

  it('explica o vazio e o erro, sem sumir da barra lateral', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const view = render(
      <TaskSchedulePanel
        tasks={[]}
        loading={false}
        error={null}
        onRetry={onRetry}
        onSchedule={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Tarefas para agendar' })).toBeInTheDocument();
    expect(screen.getByText('Nenhuma tarefa aberta para agendar.')).toBeInTheDocument();

    view.rerender(
      <TaskSchedulePanel
        tasks={[]}
        loading={false}
        error={new Error('sem rede')}
        onRetry={onRetry}
        onSchedule={vi.fn()}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('diálogo do bloco de tempo (2.7 e 7.7)', () => {
  function renderDialog(overrides: Partial<Parameters<typeof TimeBlockDialog>[0]> = {}) {
    const onSubmit = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <TimeBlockDialog
        task={task({ title: 'Comprar tinta' })}
        timeZone={SP}
        calendars={[
          calendar(),
          calendar({
            id: '0199c0de-0000-7000-8000-0000000000d2',
            name: 'Trabalho',
            origin: 'google',
            googleCalendarId: 'cal-1',
            isDefault: false,
          }),
        ]}
        initial={{ startAt: sp(16, 10), endAt: sp(16, 11) }}
        busy={false}
        onOpenChange={onOpenChange}
        onSubmit={onSubmit}
        {...overrides}
      />,
    );
    return { onSubmit, onOpenChange };
  }

  it('abre com o dia, a hora e a duração do pedido', () => {
    renderDialog();

    const dialog = screen.getByRole('dialog', { name: 'Agendar bloco' });
    expect(within(dialog).getByLabelText('Tarefa')).toHaveDisplayValue('Comprar tinta');
    expect(within(dialog).getByLabelText('Dia')).toHaveValue('2026-11-16');
    expect(within(dialog).getByLabelText('Início')).toHaveValue('10:00');
    expect(within(dialog).getByLabelText('Duração (minutos)')).toHaveValue(60);
  });

  it('só oferece calendário local, nunca o espelho do Google', () => {
    renderDialog();

    const select = screen.getByLabelText('Calendário');
    expect(within(select).getByRole('option', { name: 'Pessoal' })).toBeInTheDocument();
    expect(within(select).queryByRole('option', { name: 'Trabalho' })).toBeNull();
  });

  it('pré-seleciona o calendário padrão quando ele é local (2.7)', () => {
    const extra = calendar({
      id: '0199c0de-0000-7000-8000-0000000000d3',
      name: 'Casa',
      isDefault: false,
    });
    renderDialog({
      calendars: [calendar({ isDefault: false }), extra],
      defaultCalendarId: extra.id,
    });

    expect(screen.getByLabelText('Calendário')).toHaveValue(extra.id);
  });

  it('recusa duração fora de 5–480 sem chamar a rota de bloco', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderDialog();
    const duration = screen.getByLabelText('Duração (minutos)');

    await user.clear(duration);
    await user.type(duration, '600');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(screen.getByText('A duração precisa ficar entre 5 e 480 minutos.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('cria o bloco com o horário calculado no fuso do usuário e o calendário local', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderDialog();
    const duration = screen.getByLabelText('Duração (minutos)');

    await user.clear(duration);
    await user.type(duration, '45');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(onSubmit).toHaveBeenCalledWith({
      startAt: sp(16, 10),
      endAt: sp(16, 10, 45),
      calendarId: calendar().id,
    });
  });
});
