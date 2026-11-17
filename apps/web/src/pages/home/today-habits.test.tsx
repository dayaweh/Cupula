import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';
import { TodayHabits } from './today-habits.tsx';

/*
 * Cartão "Hábitos de hoje" da Início (contrato da fase 4, seções 7.3, 7.4 e I2).
 *
 * O que este teste protege: o estado vazio com o atalho de criação, o registro rápido no
 * cartão, o toque no título abrindo o detalhe e a invalidação cruzada — registrar na Início
 * atualiza a agenda e a aba Hoje do mesmo jeito que registrar lá (I2).
 *
 * O relógio do navegador fica no instante do fake: a tela pede o dia no fuso do usuário
 * (REV-4-03 e REV-4-20), então o "hoje" do teste precisa coincidir com o do servidor falso.
 */

const FAKE_NOW = Date.UTC(2026, 10, 13, 15, 0);

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(FAKE_NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderCard(api: FakeApi) {
  const router = createMemoryRouter(
    [
      { path: '/', element: <TodayHabits /> },
      { path: '/metas/habitos/:habitId', element: <p>detalhe do hábito</p> },
    ],
    { initialEntries: ['/'] },
  );
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { api, router, ...view };
}

/** Segura as respostas de rede até o teste liberar, para observar o retrato otimista. */
function holdFetch(): () => void {
  const inner = globalThis.fetch;
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    await gate;
    return inner(input, init);
  });
  return () => {
    release();
    vi.stubGlobal('fetch', inner);
  };
}

describe('cartão de hábitos da Início', () => {
  it('sem hábito hoje, convida a criar o primeiro', async () => {
    const api = new FakeApi().install();
    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Hábitos de hoje' });
    expect(await within(card).findByText('Nenhum hábito para hoje')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Criar hábito' })).toHaveAttribute(
      'href',
      '/metas/habitos?novo=1',
    );
  });

  it('com hábito agendado, mostra o registro rápido e soma no toque', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    api.addHabit('Água', { kind: 'quantity', target: 1_000, unit: 'ml', step: 250 });

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Hábitos de hoje' });
    expect(await within(card).findByText('0/1.000 ml')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Registrar 250 ml em Água' }));
    expect(await within(card).findByText('250/1.000 ml')).toBeInTheDocument();
  });

  it('aplica o toque antes da resposta (REV-4-03)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    api.addHabit('Água', { kind: 'quantity', target: 1_000, unit: 'ml', step: 250 });

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Hábitos de hoje' });
    expect(await within(card).findByText('0/1.000 ml')).toBeInTheDocument();

    // A chave do dia é a mesma do registro: o valor aparece antes de a API responder.
    const release = holdFetch();
    try {
      await user.click(within(card).getByRole('button', { name: 'Registrar 250 ml em Água' }));
      expect(await within(card).findByText('250/1.000 ml')).toBeInTheDocument();
    } finally {
      release();
    }

    await waitFor(() => {
      expect(api.habitLogs[0]?.value).toBe(250);
    });
    expect(within(card).getByText('250/1.000 ml')).toBeInTheDocument();
  });

  it('o título abre o detalhe do hábito', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    const agua = api.addHabit('Água', { kind: 'check' });

    const { router } = renderCard(api);
    const card = await screen.findByRole('region', { name: 'Hábitos de hoje' });
    await user.click(await within(card).findByRole('button', { name: 'Água' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/metas/habitos/${agua.id}`);
    });
  });

  it('registrar na Início atualiza a agenda e a aba Hoje (I2)', async () => {
    const user = userEvent.setup();
    // O fake nasce em 13/11/2026; fixar o relógio do navegador no mesmo instante faz o dia do
    // cartão (servidor), o da agenda (Início) e o do feed coincidirem, como no app real.
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 10, 13, 15));
    try {
      const api = new FakeApi();
      api.addHabit('Água', { kind: 'quantity', target: 1_000, unit: 'ml', step: 250 });
      const { router } = renderApp('/', { api });

      const card = await screen.findByRole('region', { name: 'Hábitos de hoje' });
      await user.click(
        await within(card).findByRole('button', { name: 'Registrar 250 ml em Água' }),
      );
      expect(await within(card).findByText('250/1.000 ml')).toBeInTheDocument();

      // A agenda da Início lê o mesmo feed e refaz depois do registro (I1/I2).
      const agenda = screen.getByRole('region', { name: 'Agenda de hoje' });
      expect(
        await within(agenda).findByRole('button', { name: /Água.*250\/1\.000 ml/ }),
      ).toBeInTheDocument();

      // E a aba Hoje lê a mesma chave `['habits','today']`: o valor já chega lá.
      const metas = await screen.findAllByRole('link', { name: 'Metas e Hábitos' });
      const first = metas[0];
      if (first === undefined) return;
      await user.click(first);

      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/metas');
      });
      expect(
        await screen.findByRole('heading', { name: 'Hoje', level: 2 }, { timeout: 10_000 }),
      ).toBeInTheDocument();
      expect(await screen.findByText('250/1.000 ml')).toBeInTheDocument();
    } finally {
      now.mockRestore();
    }
  });
});
