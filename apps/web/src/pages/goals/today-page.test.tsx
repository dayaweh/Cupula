import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { GoalsTodayPage } from './today-page.tsx';

/*
 * Aba Hoje de Metas e Hábitos (contrato da fase 4, seções 7.1, 7.3 e 7.4).
 *
 * O que este teste protege: o registro rápido com um toque, o retorno otimista com reversão
 * quando a API falha, o aviso "Desfazer" que escreve a inversa, o bloco de metas ativas com
 * percentual e status, os estados vazio/carregando/erro e o texto com HTML aparecendo literal.
 *
 * O relógio do navegador fica no instante do fake: o dia da tela vem do fuso do usuário
 * (REV-4-03 e REV-4-20) e precisa coincidir com o "hoje" do servidor falso.
 */

/** O fake nasce em 2026-11-13: é o dia que `GET /habits/today` devolve para esse instante. */
const DAY = '2026-11-13';
const FAKE_NOW = Date.UTC(2026, 10, 13, 15, 0);

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(FAKE_NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderToday(api: FakeApi) {
  const router = createMemoryRouter(
    [
      { path: '/metas', element: <GoalsTodayPage /> },
      { path: '/metas/habitos/:habitId', element: <p>detalhe do hábito</p> },
    ],
    { initialEntries: ['/metas'] },
  );
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { api, router, ...view };
}

describe('aba Hoje: registro rápido', () => {
  it('soma com um toque e desfaz pelo aviso de 5 s', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    const agua = api.addHabit('Água', { kind: 'quantity', target: 1_000, unit: 'ml', step: 250 });

    renderToday(api);

    expect(await screen.findByText('0/1.000 ml')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Registrar 250 ml em Água' }));

    expect(await screen.findByText('250/1.000 ml')).toBeInTheDocument();
    expect(api.habitLogs[0]?.value).toBe(250);
    expect(api.callsTo('POST', `/habits/${agua.id}/logs/${DAY}/increment`)[0]?.body).toEqual({
      delta: 250,
    });

    // O aviso segura o desfazer por cinco segundos e o desfazer é a escrita inversa.
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(() => {
      expect(api.habitLogs).toEqual([]);
    });
    expect(
      api.callsTo('POST', `/habits/${agua.id}/logs/${DAY}/increment`).map((call) => call.body),
    ).toEqual([{ delta: 250 }, { delta: -250 }]);
    expect(await screen.findByText('0/1.000 ml')).toBeInTheDocument();
  });

  it('reverte o valor quando a API falha e avisa o erro', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    const agua = api.addHabit('Água', { kind: 'quantity', target: 1_000, unit: 'ml', step: 250 });
    api.force(`POST /habits/${agua.id}/logs/${DAY}/increment`, 500, 'internal_error');

    renderToday(api);

    expect(await screen.findByText('0/1.000 ml')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Registrar 250 ml em Água' }));

    expect(await screen.findByText('Não deu para registrar o hábito')).toBeInTheDocument();
    // O retrato otimista volta ao que o servidor tem: nada foi somado.
    expect(await screen.findByText('0/1.000 ml')).toBeInTheDocument();
    expect(api.habitLogs).toEqual([]);
  });

  it('hábito de caixa usa a caixa de marcar e anuncia o cumprido', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    api.addHabit('Ler', { kind: 'check' });

    renderToday(api);

    const box = await screen.findByRole('checkbox', { name: 'Marcar Ler como feito' });
    expect(box).not.toBeChecked();
    await user.click(box);

    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: 'Marcar Ler como feito' })).toBeChecked();
    });
    expect(screen.getByText('Cumprido')).toBeInTheDocument();
    expect(api.habitLogs[0]?.value).toBe(1);
  });

  it('título com HTML aparece literal, nunca como marcação (6.6)', async () => {
    const api = new FakeApi().install();
    api.addHabit('<b>Água</b>', { kind: 'check' });

    const { container } = renderToday(api);

    const region = await screen.findByRole('region', { name: 'Hábitos de hoje' });
    expect(await within(region).findByText('<b>Água</b>')).toBeInTheDocument();
    expect(container.querySelector('b')).toBeNull();
  });

  it('abre o detalhe ao tocar no título', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    const agua = api.addHabit('Água', { kind: 'check' });

    const { router } = renderToday(api);
    await user.click(await screen.findByRole('button', { name: 'Água' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/metas/habitos/${agua.id}`);
    });
  });
});

describe('aba Hoje: metas ativas', () => {
  it('mostra título, percentual e status, com o caminho para o detalhe', async () => {
    const api = new FakeApi().install();
    const goal = api.addGoal('Ler 600 páginas', { startValue: 0, targetValue: 600 });
    api.addGoalCheckin(goal.id, DAY, 300);

    const { router } = renderToday(api);

    const link = await screen.findByRole('link', { name: /Ler 600 páginas/ });
    expect(within(link).getByText('50%')).toBeInTheDocument();
    expect(within(link).getByText('Sem prazo')).toBeInTheDocument();
    expect(link).toHaveAttribute('href', `/metas/metas/${goal.id}`);
    expect(router.state.location.pathname).toBe('/metas');
  });

  it('sem meta ativa, o bloco explica e aponta para a lista', async () => {
    const api = new FakeApi().install();
    renderToday(api);

    expect(await screen.findByText('Nenhuma meta ativa')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Criar meta' })).toHaveAttribute(
      'href',
      '/metas/metas',
    );
  });

  it('sem hábito hoje, o vazio convida a criar o primeiro', async () => {
    const api = new FakeApi().install();
    renderToday(api);

    expect(await screen.findByText('Nenhum hábito para hoje')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Criar hábito' })).toHaveAttribute(
      'href',
      '/metas/habitos?novo=1',
    );
  });

  it('erro dos hábitos mostra o aviso com tentar de novo', async () => {
    const api = new FakeApi();
    api.force('GET /habits/today', 500, 'internal_error');
    renderToday(api);

    expect(
      await screen.findByRole('heading', { name: 'Não deu para carregar os hábitos de hoje' }),
    ).toBeInTheDocument();
    const region = screen.getByRole('region', { name: 'Hábitos de hoje' });
    expect(within(region).getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});
