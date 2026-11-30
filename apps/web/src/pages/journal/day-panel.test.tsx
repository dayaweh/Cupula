import type { EditorBlock } from '@cupula/contracts';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { DayPanel } from './day-panel.tsx';

const FAKE_NOW = Date.UTC(2026, 10, 30, 15, 0);
const DAY = '2026-11-30';

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(FAKE_NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function seedDay(api: FakeApi): void {
  api.now = FAKE_NOW;
  api.addCalendar('Pessoal', { isDefault: true });
  api.addEvent({
    title: 'Consulta',
    startAt: Date.UTC(2026, 10, 30, 12, 0),
    endAt: Date.UTC(2026, 10, 30, 13, 0),
  });
  const task = api.addTask('Enviar proposta');
  const done = api.tasks.find((item) => item.id === task.id);
  if (done !== undefined) {
    done.status = 'done';
    done.completedAt = Date.UTC(2026, 10, 30, 9, 0);
  }
  const habit = api.addHabit('Alongar', { startDay: '2026-11-01' });
  api.addHabitLog(habit.id, DAY, 1);
  const account = api.addFinanceAccount('Conta', 'checking');
  const category = api.addFinanceCategory('Mercado', 'expense');
  api.addFinanceTransaction('Feira', {
    accountId: account.id,
    categoryId: category.id,
    amountCents: 3_200,
    day: DAY,
  });
  api.addFinanceTransaction('Padaria', {
    accountId: account.id,
    categoryId: category.id,
    amountCents: 1_200,
    day: DAY,
  });
  api.addTravelTrip('Lisboa', { startDay: DAY, endDay: '2026-12-10' });
  api.addDream('Ver o mar', {
    status: 'realized',
    realized: { day: DAY, note: null },
  });
}

function renderPanel(api: FakeApi, onInsert: (blocks: readonly EditorBlock[]) => void) {
  api.install();
  const router = createMemoryRouter(
    [{ path: '/', element: <DayPanel day={DAY} onInsert={onInsert} /> }],
    {
      initialEntries: ['/'],
    },
  );
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { api, router, ...view };
}

describe('painel "O dia"', () => {
  it('mostra agenda, tarefas feitas, hábitos, gastos e o que mais caiu no dia', async () => {
    const api = new FakeApi();
    seedDay(api);
    renderPanel(api, () => undefined);

    const panel = await screen.findByRole('complementary', { name: 'O dia' });

    const agenda = await within(panel).findByRole('region', { name: 'Agenda' });
    expect(within(agenda).getByText('Consulta')).toBeInTheDocument();
    expect(within(agenda).getByText('09:00')).toBeInTheDocument();

    const tasks = within(panel).getByRole('region', { name: 'Tarefas feitas' });
    expect(within(tasks).getByText('Enviar proposta')).toBeInTheDocument();

    const habits = within(panel).getByRole('region', { name: 'Hábitos marcados' });
    expect(within(habits).getByText('Alongar')).toBeInTheDocument();

    const money = within(panel).getByRole('region', { name: 'Gastos do dia' });
    expect(within(money).getByText('R$ 44,00')).toBeInTheDocument();
    expect(within(money).getByText('Feira')).toBeInTheDocument();
    expect(within(money).getByText('R$ 32,00')).toBeInTheDocument();
    expect(within(money).getByText('Padaria')).toBeInTheDocument();
    expect(within(money).getByText('R$ 12,00')).toBeInTheDocument();

    const also = within(panel).getByRole('region', { name: 'Também hoje' });
    expect(within(also).getByText('Lisboa começou hoje')).toBeInTheDocument();
    expect(within(also).getByText('Ver o mar ficou pronto')).toBeInTheDocument();
  });

  it('mostra os vazios de cada bloco quando o dia não tem nada', async () => {
    const api = new FakeApi();
    api.now = FAKE_NOW;
    renderPanel(api, () => undefined);

    const panel = await screen.findByRole('complementary', { name: 'O dia' });
    expect(await within(panel).findByText('Nada na agenda')).toBeInTheDocument();
    expect(within(panel).getByText('Nenhuma tarefa feita')).toBeInTheDocument();
    expect(within(panel).getByText('Nenhum hábito marcado')).toBeInTheDocument();
    expect(within(panel).getByText('Nenhum gasto hoje')).toBeInTheDocument();
    expect(within(panel).getByText('Nada além da rotina')).toBeInTheDocument();
  });

  it('monta o resumo do dia e entrega os blocos para o editor', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    seedDay(api);
    const onInsert = vi.fn<(blocks: readonly EditorBlock[]) => void>();
    renderPanel(api, onInsert);

    const panel = await screen.findByRole('complementary', { name: 'O dia' });
    await within(panel).findByText('Consulta');
    await user.click(within(panel).getByRole('button', { name: 'Inserir resumo' }));

    expect(onInsert).toHaveBeenCalledTimes(1);
    const blocks = onInsert.mock.calls[0]?.[0] ?? [];
    const text = textOfDoc(blocks);
    expect(text).toContain('Resumo do dia');
    expect(text).toContain('Agenda');
    expect(text).toContain('09:00 Consulta');
    expect(text).toContain('Tarefas feitas');
    expect(text).toContain('Enviar proposta');
    expect(text).toContain('Hábitos marcados');
    expect(text).toContain('Alongar');
    expect(text).toContain('Gastos do dia');
    expect(text).toContain('Total: R$ 44,00');
    expect(text).toContain('Feira: R$ 32,00');
    expect(text).toContain('Também hoje');
    expect(text).toContain('Lisboa começou hoje');

    expect(await screen.findByText('Resumo inserido na nota')).toBeInTheDocument();
  });
});

function textOfDoc(value: unknown): string {
  if (Array.isArray(value)) return value.map(textOfDoc).join(' ');
  if (typeof value !== 'object' || value === null) return '';
  const record = value as Record<string, unknown>;
  if (typeof record['text'] === 'string') return record['text'];
  return Object.values(record).map(textOfDoc).join(' ');
}
