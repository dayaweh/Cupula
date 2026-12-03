import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { SearchPage } from './search-page.tsx';

function renderSearch(api: FakeApi, url = '/busca') {
  const router = createMemoryRouter([{ path: '/busca', element: <SearchPage /> }], {
    initialEntries: [url],
  });
  return {
    router,
    ...render(
      <AppProviders initialStatus={api.status()}>
        <RouterProvider router={router} />
      </AppProviders>,
    ),
  };
}

function hit(
  api: FakeApi,
  entityType: string,
  title: string,
  options: { special?: 'journal' | 'review'; lifeAreaId?: string; day?: string } = {},
) {
  api.searchHits.push({
    entityType,
    entityId: api.id(),
    title,
    snippet: title,
    ...(options.special === undefined ? {} : { special: options.special }),
    ...(options.lifeAreaId === undefined ? {} : { lifeAreaId: options.lifeAreaId }),
    ...(options.day === undefined ? {} : { day: options.day }),
  });
}

function searchCall(api: FakeApi) {
  return api.callsTo('GET', '/search').at(-1);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Busca: resultados e agrupamento (2.10)', () => {
  it('prende o título do resultado na largura da coluna', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    hit(api, 'page', 'Projeto Cúpula');
    api.install();

    renderSearch(api);
    await user.type(screen.getByLabelText('Buscar em tudo'), 'projeto');
    await user.click(screen.getByRole('button', { name: 'Buscar' }));

    const titles = await screen.findAllByText('Projeto Cúpula');
    const title = titles.find((element) => element.className.includes('truncate'));
    if (title === undefined) throw new Error('sem o título truncável do resultado');
    expect(title.classList.contains('w-0')).toBe(true);
    expect(title.classList.contains('min-w-0')).toBe(true);
    expect(title.classList.contains('truncate')).toBe(true);
  });

  it('busca pelo texto e agrupa por tipo na ordem do contrato', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    hit(api, 'page', 'Projeto Cúpula');
    hit(api, 'task', 'Comprar piso');
    hit(api, 'event', 'Visita do arquiteto');
    hit(api, 'dream', 'Casa de pedra');
    api.install();
    renderSearch(api);

    await user.type(screen.getByLabelText('Buscar em tudo'), 'a');
    await user.click(screen.getByRole('button', { name: 'Buscar' }));

    const groups = await screen.findAllByRole('region', {
      name: /^(Notas|Tarefas|Eventos|Sonhos)$/,
    });
    expect(groups.map((group) => group.getAttribute('aria-label'))).toEqual([
      'Notas',
      'Tarefas',
      'Eventos',
      'Sonhos',
    ]);
    expect(searchCall(api)?.query.get('q')).toBe('a');
  });

  it('mostra cinco por grupo e "Ver mais" filtra pelo tipo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    for (let index = 1; index <= 7; index += 1) {
      hit(api, 'page', `Nota ${String(index)}`);
    }
    api.install();
    renderSearch(api, '/busca?q=Nota');

    const notes = await screen.findByRole('region', { name: 'Notas' });
    await waitFor(() => {
      expect(within(notes).getAllByRole('link')).toHaveLength(5);
    });

    await user.click(within(notes).getByRole('button', { name: 'Ver mais' }));

    await waitFor(() => {
      expect(searchCall(api)?.query.get('entityTypes')).toBe('page');
    });
    const filtered = await screen.findByRole('region', { name: 'Notas' });
    await waitFor(() => {
      expect(within(filtered).getAllByRole('link')).toHaveLength(7);
    });
    expect(within(filtered).queryByRole('button', { name: 'Ver mais' })).toBeNull();
  });

  it('usa o ícone e o texto de diário e de revisão pelo special', async () => {
    const api = new FakeApi();
    hit(api, 'page', 'Diário: 30 de novembro', { special: 'journal' });
    hit(api, 'page', 'Revisão: novembro', { special: 'review' });
    api.install();
    renderSearch(api, '/busca?q=novembro');

    const journal = await screen.findByRole('link', { name: /Diário: 30 de novembro/ });
    expect(within(journal).getByText('Diário')).toHaveClass('sr-only');
    expect(journal.querySelector('.lucide-book-heart')).not.toBeNull();

    const review = await screen.findByRole('link', { name: /Revisão: novembro/ });
    expect(within(review).getByText('Revisão')).toHaveClass('sr-only');
    expect(review.querySelector('.lucide-calendar-check')).not.toBeNull();
  });

  it('mostra o estado vazio quando nada casa com a busca', async () => {
    const api = new FakeApi();
    api.install();
    renderSearch(api, '/busca?q=inexistente');

    expect(await screen.findByText('Nada encontrado')).toBeInTheDocument();
    expect(screen.getByText('Tente outra palavra ou tire um filtro.')).toBeInTheDocument();
  });
});

describe('Busca: filtros (2.10)', () => {
  it('filtra por tipo pelo seletor', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    hit(api, 'page', 'Nota do mês');
    hit(api, 'task', 'Tarefa do mês');
    api.install();
    renderSearch(api, '/busca?q=mês');

    await screen.findAllByRole('region', { name: /Notas|Tarefas/ });
    await user.selectOptions(screen.getAllByLabelText('Tipo')[0] as HTMLElement, 'tasks');

    await waitFor(() => {
      expect(searchCall(api)?.query.get('entityTypes')).toBe('task');
    });
    expect(screen.queryByRole('region', { name: 'Notas' })).toBeNull();
  });

  it('filtra por área e some com os tipos sem área', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const lar = api.addLifeArea('Lar');
    hit(api, 'goal', 'Montar a horta', { lifeAreaId: lar.id });
    hit(api, 'page', 'Nota solta');
    api.install();
    renderSearch(api, '/busca?q=a');

    await screen.findByRole('region', { name: 'Metas' });
    await user.selectOptions(screen.getAllByLabelText('Área')[0] as HTMLElement, lar.id);

    await waitFor(() => {
      expect(searchCall(api)?.query.get('lifeAreaId')).toBe(lar.id);
    });
    expect(screen.queryByRole('region', { name: 'Notas' })).toBeNull();
    expect(await screen.findByRole('link', { name: /Montar a horta/ })).toBeInTheDocument();
  });

  it('filtra por data de atualização com "De" e "Até"', async () => {
    const api = new FakeApi();
    hit(api, 'page', 'Nota de outubro');
    api.install();
    renderSearch(api, '/busca?q=Nota');

    await screen.findByRole('region', { name: 'Notas' });
    fireEvent.change(screen.getAllByLabelText('De')[0] as HTMLElement, {
      target: { value: '2026-10-01' },
    });
    fireEvent.change(screen.getAllByLabelText('Até')[0] as HTMLElement, {
      target: { value: '2026-10-31' },
    });

    await waitFor(() => {
      expect(searchCall(api)?.query.get('from')).toBe('2026-10-01');
      expect(searchCall(api)?.query.get('to')).toBe('2026-10-31');
    });
  });

  it('filtra pelo escopo pessoal ou de uma cúpula', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const cupola = api.addCupola('Casa');
    hit(api, 'task', 'Tarefa pessoal');
    api.install();
    renderSearch(api, '/busca?q=Tarefa');

    await screen.findByRole('region', { name: 'Tarefas' });
    const scope = screen.getAllByLabelText('Escopo')[0] as HTMLElement;
    await user.selectOptions(scope, 'personal');
    await waitFor(() => {
      expect(searchCall(api)?.query.get('scope')).toBe('personal');
    });

    await user.selectOptions(scope, cupola.id);
    await waitFor(() => {
      expect(searchCall(api)?.query.get('scope')).toBe(cupola.id);
    });
  });

  it('no celular abre os filtros numa gaveta', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      media: query,
      matches: query.includes('max-width: 639px'),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const user = userEvent.setup();
    const api = new FakeApi();
    api.install();
    renderSearch(api, '/busca?q=a');

    await user.click(await screen.findByRole('button', { name: 'Filtros' }));
    const drawer = await screen.findByRole('dialog', { name: 'Filtros da busca' });
    expect(within(drawer).getByLabelText('Tipo')).toBeInTheDocument();
    expect(within(drawer).getByLabelText('Área')).toBeInTheDocument();
    expect(within(drawer).getByLabelText('Escopo')).toBeInTheDocument();
  });
});

describe('Busca: recentes (2.10)', () => {
  it('grava a busca nos recentes ao enviar', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.install();
    renderSearch(api);

    await user.type(screen.getByLabelText('Buscar em tudo'), 'cerâmica');
    await user.click(screen.getByRole('button', { name: 'Buscar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/search/recents')).toHaveLength(1);
    });
    expect(api.callsTo('POST', '/search/recents')[0]?.body).toEqual({ query: 'cerâmica' });
  });

  it('mostra as buscas recentes e "Limpar" apaga todas', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.searchRecents.push(
      { id: api.id(), query: 'cerâmica', queryKey: 'ceramica', usedAt: api.now },
      { id: api.id(), query: 'lisboa', queryKey: 'lisboa', usedAt: api.now - 1 },
    );
    api.install();
    renderSearch(api);

    const recents = await screen.findByRole('region', { name: 'Buscas recentes' });
    expect(await within(recents).findByRole('link', { name: 'cerâmica' })).toBeInTheDocument();
    expect(await within(recents).findByRole('link', { name: 'lisboa' })).toBeInTheDocument();

    await user.click(within(recents).getByRole('button', { name: 'Limpar' }));

    await waitFor(() => {
      expect(api.callsTo('DELETE', '/search/recents')).toHaveLength(1);
    });
    expect(await within(recents).findByText('Nenhuma busca recente')).toBeInTheDocument();
  });

  it('remove uma busca recente só', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const first = api.id();
    api.searchRecents.push(
      { id: first, query: 'cerâmica', queryKey: 'ceramica', usedAt: api.now },
      { id: api.id(), query: 'lisboa', queryKey: 'lisboa', usedAt: api.now - 1 },
    );
    api.install();
    renderSearch(api);

    const recents = await screen.findByRole('region', { name: 'Buscas recentes' });
    await user.click(
      await within(recents).findByRole('button', { name: 'Remover a busca cerâmica' }),
    );

    await waitFor(() => {
      expect(api.callsTo('DELETE', `/search/recents/${first}`)).toHaveLength(1);
    });
    await waitFor(() => {
      expect(within(recents).queryByRole('link', { name: 'cerâmica' })).toBeNull();
    });
    expect(within(recents).getByRole('link', { name: 'lisboa' })).toBeInTheDocument();
  });

  it('clicar numa recente busca de novo pelo texto', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    hit(api, 'page', 'Cerâmica na varanda');
    api.searchRecents.push({
      id: api.id(),
      query: 'cerâmica',
      queryKey: 'ceramica',
      usedAt: api.now,
    });
    api.install();
    renderSearch(api);

    const recents = await screen.findByRole('region', { name: 'Buscas recentes' });
    await user.click(await within(recents).findByRole('link', { name: 'cerâmica' }));

    expect(await screen.findByRole('link', { name: /Cerâmica na varanda/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Buscar em tudo')).toHaveValue('cerâmica');
  });
});
