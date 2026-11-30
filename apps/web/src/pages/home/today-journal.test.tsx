import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { TodayJournal } from './today-journal.tsx';

const FAKE_NOW = Date.UTC(2026, 10, 13, 15, 0);
const DAY = '2026-11-13';

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(FAKE_NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderCard(api: FakeApi) {
  const router = createMemoryRouter(
    [
      { path: '/', element: <TodayJournal /> },
      { path: '/diario/:day', element: <p>diário</p> },
    ],
    { initialEntries: ['/'] },
  );
  render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

describe('cartão do diário de hoje', () => {
  it('mostra o dia, os cinco humores, a estrela e o link para o diário', async () => {
    const api = new FakeApi().install();

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Diário de hoje' });
    expect(await within(card).findByText(/13 de novembro de 2026/)).toBeInTheDocument();
    const group = within(card).getByRole('radiogroup', { name: 'Como você está hoje?' });
    expect(within(group).getAllByRole('radio')).toHaveLength(5);
    for (const label of ['Péssimo', 'Ruim', 'Ok', 'Bom', 'Ótimo']) {
      expect(within(group).getByRole('radio', { name: label })).toBeInTheDocument();
    }
    expect(within(card).getByRole('button', { name: 'Marcar o dia com estrela' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(within(card).getByRole('link', { name: 'Abrir diário' })).toHaveAttribute(
      'href',
      `/diario/${DAY}`,
    );
  });

  it('marcar o humor grava na hora e não cria a nota do dia', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Diário de hoje' });
    await user.click(await within(card).findByRole('radio', { name: 'Bom' }));

    await waitFor(() => {
      const calls = api.callsTo('PUT', `/journal/${DAY}`);
      expect(calls).toHaveLength(1);
      expect(JSON.parse(calls[0]?.rawBody ?? '{}')).toEqual({ mood: 4 });
    });
    expect(api.callsTo('POST', `/journal/${DAY}/open`)).toHaveLength(0);
    expect(within(card).getByRole('radio', { name: 'Bom' })).toBeChecked();
  });

  it('marcar o humor oferece desfazer e volta ao humor anterior', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Diário de hoje' });
    await user.click(await within(card).findByRole('radio', { name: 'Ótimo' }));
    expect(await screen.findByText('Humor do dia salvo')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Desfazer' }));

    await waitFor(() => {
      const calls = api.callsTo('PUT', `/journal/${DAY}`);
      expect(calls).toHaveLength(2);
      expect(JSON.parse(calls[1]?.rawBody ?? '{}')).toEqual({ mood: null });
    });
  });

  it('as setas mudam o humor no grupo de rádio', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Diário de hoje' });
    const ok = await within(card).findByRole('radio', { name: 'Ok' });
    await user.click(ok);
    ok.focus();
    await user.keyboard('{ArrowRight}');

    await waitFor(() => {
      expect(within(card).getByRole('radio', { name: 'Bom' })).toBeChecked();
      expect(JSON.parse(api.callsTo('PUT', `/journal/${DAY}`).at(-1)?.rawBody ?? '{}')).toEqual({
        mood: 4,
      });
    });
  });

  it('o Espaço marca o humor em foco', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Diário de hoje' });
    const radio = await within(card).findByRole('radio', { name: 'Ruim' });
    radio.focus();
    await user.keyboard(' ');

    await waitFor(() => {
      expect(radio).toBeChecked();
      expect(JSON.parse(api.callsTo('PUT', `/journal/${DAY}`).at(-1)?.rawBody ?? '{}')).toEqual({
        mood: 2,
      });
    });
  });

  it('a estrela alterna e mostra o destaque guardado', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    api.journalDays.push({
      id: api.id(),
      day: DAY,
      pageId: null,
      mood: 3,
      starred: false,
      highlight: 'Um dia de mar e caderno.',
      createdAt: api.now,
      updatedAt: api.now,
    });

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Diário de hoje' });
    expect(await within(card).findByText('Um dia de mar e caderno.')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Marcar o dia com estrela' }));

    await waitFor(() => {
      const calls = api.callsTo('PUT', `/journal/${DAY}`);
      expect(calls).toHaveLength(1);
      expect(JSON.parse(calls[0]?.rawBody ?? '{}')).toEqual({ starred: true });
    });
    expect(
      await within(card).findByRole('button', { name: 'Tirar a estrela do dia' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('mostra o esqueleto enquanto carrega', () => {
    const api = new FakeApi().install();

    renderCard(api);

    expect(screen.getByRole('status', { name: 'Carregando o diário de hoje' })).toBeInTheDocument();
  });

  it('com erro, mostra "Tentar de novo"', async () => {
    const api = new FakeApi().install();
    api.force(`GET /journal/${DAY}`, 500, 'internal_error');

    renderCard(api);

    expect(await screen.findByText('Não deu para carregar o diário de hoje')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});
