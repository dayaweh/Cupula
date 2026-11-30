import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { JournalPage } from './journal-page.tsx';

const FAKE_NOW = Date.UTC(2026, 10, 13, 15, 0);

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(FAKE_NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
});

interface SeedDayOptions {
  readonly mood?: number | null;
  readonly starred?: boolean;
  readonly page?: boolean;
}

function seedDay(api: FakeApi, day: string, options: SeedDayOptions = {}): void {
  const page = options.page === false ? null : api.addPage(`Diário: ${day}`);
  api.journalDays.push({
    id: api.id(),
    day,
    pageId: page?.id ?? null,
    mood: options.mood ?? null,
    starred: options.starred ?? false,
    highlight: null,
    createdAt: api.now,
    updatedAt: api.now,
  });
}

function renderJournal(api: FakeApi) {
  api.now = FAKE_NOW;
  api.install();
  const router = createMemoryRouter([{ path: '/diario', element: <JournalPage /> }], {
    initialEntries: ['/diario'],
  });
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { api, router, ...view };
}

describe('calendário do diário', () => {
  it('mostra o mês com diário, humor e estrela em cada dia, com o texto acessível', async () => {
    const api = new FakeApi();
    seedDay(api, '2026-11-03', { mood: 4, starred: true });
    seedDay(api, '2026-11-10', { mood: 2, page: false });
    seedDay(api, '2026-11-13', { mood: 5 });

    renderJournal(api);

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Novembro de 2026' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('link', {
        name: '3 de novembro de 2026, tem diário, humor bom, com estrela',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: '10 de novembro de 2026, sem diário, humor ruim' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: '13 de novembro de 2026, hoje, tem diário, humor ótimo' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: '12 de novembro de 2026, sem diário' }),
    ).toBeInTheDocument();
  });

  it('resume o mês em dias com diário, humor médio e estrelas', async () => {
    const api = new FakeApi();
    seedDay(api, '2026-11-03', { mood: 4, starred: true });
    seedDay(api, '2026-11-10', { mood: 2, page: false });
    seedDay(api, '2026-11-13', { mood: 5 });

    renderJournal(api);

    const summary = await screen.findByRole('group', { name: 'Resumo do mês' });
    expect(await within(summary).findByText('2 de 30')).toBeInTheDocument();
    expect(within(summary).getByText('3,7 de 5')).toBeInTheDocument();
    expect(within(summary).getByText('1 dia marcado')).toBeInTheDocument();
  });

  it('troca de mês pelas setas e volta para hoje', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();

    renderJournal(api);

    await screen.findByRole('heading', { level: 2, name: 'Novembro de 2026' });
    await user.click(screen.getByRole('button', { name: 'Mês anterior' }));
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Outubro de 2026' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Próximo mês' }));
    await user.click(screen.getByRole('button', { name: 'Próximo mês' }));
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Dezembro de 2026' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Hoje' }));
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Novembro de 2026' }),
    ).toBeInTheDocument();
  });

  it('anda pela grade com as setas do teclado', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();

    renderJournal(api);

    const day3 = await screen.findByRole('link', {
      name: '3 de novembro de 2026, sem diário',
    });
    day3.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('link', { name: '4 de novembro de 2026, sem diário' })).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('link', { name: '11 de novembro de 2026, sem diário' })).toHaveFocus();

    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('link', { name: '10 de novembro de 2026, sem diário' })).toHaveFocus();

    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('link', { name: '3 de novembro de 2026, sem diário' })).toHaveFocus();
  });

  it('não deixa clicar num dia futuro', async () => {
    const api = new FakeApi();

    renderJournal(api);

    await screen.findByRole('heading', { level: 2, name: 'Novembro de 2026' });
    const future = await screen.findByText('14', { selector: '[aria-disabled="true"] span' });
    expect(screen.queryByRole('link', { name: /14 de novembro de 2026/ })).toBeNull();
    expect(future.closest('[aria-disabled="true"]')).not.toBeNull();
  });

  it('leva ao diário de hoje, à revisão da semana e ao Meu ano', async () => {
    const api = new FakeApi();

    renderJournal(api);

    expect(await screen.findByRole('link', { name: 'Diário de hoje' })).toHaveAttribute(
      'href',
      '/diario/2026-11-13',
    );
    expect(screen.getByRole('link', { name: 'Revisão da semana' })).toHaveAttribute(
      'href',
      '/revisao',
    );
    expect(screen.getByRole('link', { name: 'Meu ano de 2026' })).toHaveAttribute(
      'href',
      '/meu-ano/2026',
    );
  });
});
