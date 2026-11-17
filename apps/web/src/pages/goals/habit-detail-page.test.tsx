import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { HabitDetailPage } from './habit-detail-page.tsx';

/*
 * Detalhe do hábito (contrato da fase 4, seções 4.1, 5.1, 7.2 e 7.5).
 *
 * O que este teste protege: o calendário de calor navegável por setas com o valor anunciado,
 * a sequência e o recorde, as taxas por semana/mês/ano, a listagem de metas ligadas e o
 * registro retroativo — que aceita dia passado e **recusa** dia futuro antes de chamar a API.
 *
 * O relógio é fixado no mesmo instante do fake (`2026-11-13 15:00 UTC`): as telas de hábito
 * resolvem o "hoje" no fuso do usuário (REV-4-20), então sem isso o dia padrão do registro
 * retroativo andaria com a data real.
 */

const DAY = '2026-11-13';
const FAKE_NOW = Date.UTC(2026, 10, 13, 15, 0);

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(FAKE_NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderDetail(api: FakeApi, habitId: string) {
  const router = createMemoryRouter(
    [
      { path: '/metas/habitos', element: <p>lista</p> },
      { path: '/metas/habitos/:habitId', element: <HabitDetailPage /> },
      { path: '/metas/metas/:goalId', element: <p>detalhe da meta</p> },
    ],
    { initialEntries: [`/metas/habitos/${habitId}`] },
  );
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { api, router, ...view };
}

describe('detalhe do hábito: calor', () => {
  it('desenha 12 meses, anuncia o valor do dia e navega com as setas', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    const agua = api.addHabit('Água', { kind: 'quantity', target: 3, unit: 'L', step: 0.5 });
    api.addHabitLog(agua.id, '2026-11-10', 2);

    const { container } = renderDetail(api, agua.id);

    // O calor espera a estatística: o rótulo do dia com valor só existe depois dela.
    const withValue = await waitFor(() => {
      const cell = container.querySelector<SVGRectElement>('rect[aria-label*="2 de 3 L"]');
      expect(cell).not.toBeNull();
      return cell;
    });
    expect(withValue).not.toBeNull();

    const cells = container.querySelectorAll<SVGRectElement>('rect[aria-label]');
    expect(cells.length).toBeGreaterThan(350);
    const first = cells[0];
    expect(first).toBeDefined();
    if (first === undefined) return;

    first.focus();
    expect(first.getAttribute('tabindex')).toBe('0');
    await user.keyboard('{ArrowRight}');

    const active = document.activeElement;
    expect(active?.getAttribute('data-week')).toBe('1');
    expect(active?.getAttribute('aria-label')).toMatch(/\d{4}/);
  });

  it('pede duas estatísticas: a principal traz calor, sequência e taxas (REV-4-21)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    const agua = api.addHabit('Água', {
      kind: 'quantity',
      target: 1,
      unit: 'L',
      startDay: '2026-11-09',
    });
    api.addHabitLog(agua.id, '2026-11-11', 1);
    api.addHabitLog(agua.id, '2026-11-12', 1);
    api.addHabitLog(agua.id, DAY, 1);

    renderDetail(api, agua.id);

    await screen.findByText('Sequência atual');
    const statsCalls = () =>
      api.calls.filter((call) => call.method === 'GET' && call.path === `/habits/${agua.id}/stats`);
    await waitFor(() => {
      expect(statsCalls()).toHaveLength(2);
    });
    // Uma chamada principal (calor, sequência e taxas) e uma do balde do gráfico.
    expect(
      statsCalls()
        .map((call) => call.query.get('bucket'))
        .sort(),
    ).toEqual(['day', 'week']);

    // Trocar o balde refaz só a chamada do gráfico: o calor e a sequência não são relidos.
    await user.selectOptions(screen.getByLabelText('Agrupar por'), 'month');
    await waitFor(() => {
      expect(statsCalls().filter((call) => call.query.get('bucket') === 'month')).toHaveLength(1);
    });
    expect(statsCalls().filter((call) => call.query.get('bucket') === 'day')).toHaveLength(1);
    expect(statsCalls()).toHaveLength(3);
  });

  it('mostra sequência, recorde e taxas das três janelas', async () => {
    const api = new FakeApi().install();
    const agua = api.addHabit('Água', {
      kind: 'quantity',
      target: 1,
      unit: 'L',
      startDay: '2026-11-09',
    });
    api.addHabitLog(agua.id, '2026-11-11', 1);
    api.addHabitLog(agua.id, '2026-11-12', 1);
    api.addHabitLog(agua.id, DAY, 1);

    renderDetail(api, agua.id);

    expect(await screen.findByText('Sequência atual')).toBeInTheDocument();
    expect(screen.getByText('Recorde')).toBeInTheDocument();
    expect((await screen.findAllByText('3 dias')).length).toBeGreaterThan(0);
    expect(screen.getByText('Esta semana')).toBeInTheDocument();
    expect(screen.getByText('Este mês')).toBeInTheDocument();
    expect(screen.getByText('Este ano')).toBeInTheDocument();
  });

  it('usa as taxas do servidor: em hábito semanal a semana conta pela meta (2.5)', async () => {
    // Sábado no fuso do usuário: a semana de 08/11 a 14/11 está inteira.
    const saturday = Date.UTC(2026, 10, 14, 15, 0);
    vi.mocked(Date.now).mockReturnValue(saturday);
    const api = new FakeApi();
    api.now = saturday;
    api.install();
    // Meta de 4 dias por semana, 3 cumpridos nesta semana e nenhum na anterior.
    const ler = api.addHabit('Ler', {
      kind: 'check',
      frequency: 'weekly',
      timesPerWeek: 4,
      startDay: '2026-11-01',
    });
    api.addHabitLog(ler.id, '2026-11-08', 1);
    api.addHabitLog(ler.id, '2026-11-09', 1);
    api.addHabitLog(ler.id, '2026-11-10', 1);

    renderDetail(api, ler.id);

    expect(await screen.findByText('Sequência atual')).toBeInTheDocument();
    // Somar os pontos diários da série daria 0 de 0; a taxa correta vem do servidor (3 de 4).
    expect(await screen.findByText('75%')).toBeInTheDocument();
    expect(screen.getByText('3 de 4')).toBeInTheDocument();
  });
});

describe('detalhe do hábito: registro retroativo', () => {
  it('recusa dia futuro sem chamar a API', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    const agua = api.addHabit('Água', { kind: 'quantity', target: 1, unit: 'L', step: 0.25 });

    renderDetail(api, agua.id);

    const day = await screen.findByLabelText('Dia');
    fireEvent.change(day, { target: { value: '2026-11-20' } });
    await user.type(screen.getByLabelText('Valor do dia'), '0.5');
    await user.click(screen.getByRole('button', { name: 'Salvar o dia' }));

    expect(await screen.findByText('Não dá para registrar um dia futuro.')).toBeInTheDocument();
    expect(api.callsTo('PUT', `/habits/${agua.id}/logs/2026-11-20`)).toHaveLength(0);
  });

  it('recusa dia anterior ao início do hábito', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    const agua = api.addHabit('Água', {
      kind: 'quantity',
      target: 1,
      unit: 'L',
      step: 0.25,
      startDay: '2026-11-10',
    });

    renderDetail(api, agua.id);

    fireEvent.change(await screen.findByLabelText('Dia'), { target: { value: '2026-11-02' } });
    await user.type(screen.getByLabelText('Valor do dia'), '0.5');
    await user.click(screen.getByRole('button', { name: 'Salvar o dia' }));

    expect(await screen.findByText('Esse dia é anterior ao início do hábito.')).toBeInTheDocument();
    expect(api.callsTo('PUT', `/habits/${agua.id}/logs/2026-11-02`)).toHaveLength(0);
  });

  it('grava o valor absoluto de um dia passado', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    const agua = api.addHabit('Água', {
      kind: 'quantity',
      target: 1,
      unit: 'L',
      step: 0.25,
      startDay: '2026-11-01',
    });

    renderDetail(api, agua.id);

    await screen.findByLabelText('Dia');
    await user.type(screen.getByLabelText('Valor do dia'), '0.5');
    await user.click(screen.getByRole('button', { name: 'Salvar o dia' }));

    await waitFor(() => {
      expect(api.callsTo('PUT', `/habits/${agua.id}/logs/2026-11-12`)[0]?.body).toEqual({
        value: 0.5,
      });
    });
    expect((await screen.findAllByText('Dia registrado')).length).toBeGreaterThan(0);
  });
});

describe('detalhe do hábito: metas ligadas', () => {
  it('lista as metas alimentadas pelo hábito com o caminho para o detalhe', async () => {
    const api = new FakeApi().install();
    const agua = api.addHabit('Água', { kind: 'quantity', target: 2, unit: 'L' });
    const goal = api.addGoal('Beber 300 L no ano', {
      startValue: 0,
      targetValue: 300,
      source: 'habit',
      habitId: agua.id,
      habitMetric: 'sum',
    });

    renderDetail(api, agua.id);

    const link = await screen.findByRole('link', { name: /Beber 300 L no ano/ });
    expect(link).toHaveAttribute('href', `/metas/metas/${goal.id}`);
    expect(within(link).getByText('Sem prazo')).toBeInTheDocument();
  });

  it('sem meta ligada, diz isso em vez de deixar o bloco vazio', async () => {
    const api = new FakeApi().install();
    const agua = api.addHabit('Água', { kind: 'check' });
    renderDetail(api, agua.id);

    expect(await screen.findByText('Nenhuma meta alimentada por este hábito.')).toBeInTheDocument();
  });
});
