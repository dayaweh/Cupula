import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { DreamLibraryPage } from './dream-library.tsx';

function renderLibrary(api = new FakeApi(), path = '/sonhos/todos') {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[path]}>
        <DreamLibraryPage />
      </MemoryRouter>
    </AppProviders>,
  );
}

function seedDreams(api: FakeApi) {
  const lar = api.addLifeArea('Lar');
  const lazer = api.addLifeArea('Lazer');
  const tag = {
    id: api.id(),
    name: 'mar',
    color: null,
    createdAt: api.now,
    updatedAt: api.now,
  };
  api.tags.push(tag);
  const board = api.ensureMainDreamBoard();
  const casa = api.addDream('Casa de pedra com vista para o mar', {
    phrase: 'Acordar com o mar ao fundo e a manhã inteira pela frente.',
    lifeAreaId: lar.id,
    horizon: { kind: 'year', year: 2027 },
    status: 'on_the_way',
    tagIds: [tag.id],
  });
  const velejar = api.addDream('Aprender a velejar', {
    lifeAreaId: lazer.id,
    horizon: { kind: 'someday' },
  });
  const atelie = api.addDream('Um ateliê com janela grande', {
    lifeAreaId: lar.id,
    horizon: { kind: 'date', day: '2027-03-15' },
  });
  api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: casa.id });
  return { lar, lazer, tag, board, casa, velejar, atelie };
}

describe('biblioteca de sonhos', () => {
  it('lista os sonhos ativos com título, frase, área e horizonte', async () => {
    const api = new FakeApi();
    seedDreams(api);
    renderLibrary(api);

    const link = await screen.findByRole('link', {
      name: 'Casa de pedra com vista para o mar',
    });
    expect(link).toHaveAttribute('href', `/sonhos/sonho/${api.dreams[0]?.id ?? ''}`);
    expect(
      screen.getByText('Acordar com o mar ao fundo e a manhã inteira pela frente.'),
    ).toBeVisible();
    expect(screen.getByText('3 sonhos')).toBeVisible();
    const card = link.closest('[role="article"]') as HTMLElement;
    expect(within(card).getByText('a caminho')).toBeVisible();
    expect(screen.getByText('Lar · 2027')).toBeVisible();
    expect(screen.getByText('Lazer · Algum dia')).toBeVisible();
  });

  it('deixa os realizados fora da biblioteca e aponta para o mural', async () => {
    const api = new FakeApi();
    seedDreams(api);
    api.addDream('Correr 10 km sem parar', {
      status: 'realized',
      realized: { day: '2025-05-18' },
    });
    renderLibrary(api);

    await screen.findByRole('link', { name: 'Casa de pedra com vista para o mar' });
    expect(screen.queryByRole('link', { name: 'Correr 10 km sem parar' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Ver realizados' })).toHaveAttribute(
      'href',
      '/sonhos/realizados',
    );
  });

  it('busca pelo título e pela frase com debounce', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    seedDreams(api);
    renderLibrary(api);

    await screen.findByRole('link', { name: 'Aprender a velejar' });
    await user.type(screen.getByLabelText('Buscar sonhos'), 'manhã inteira');
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Aprender a velejar' })).toBeNull();
    });
    expect(
      await screen.findByRole('link', { name: 'Casa de pedra com vista para o mar' }),
    ).toBeVisible();
    expect(screen.getByText('1 sonho')).toBeVisible();
  });

  it('filtra por status, área, tag, horizonte e quadro', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedDreams(api);
    renderLibrary(api);

    await screen.findByRole('link', { name: 'Aprender a velejar' });
    await user.selectOptions(screen.getByLabelText('Área'), seeded.lazer.id);
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Um ateliê com janela grande' })).toBeNull();
    });
    expect(screen.getByRole('link', { name: 'Aprender a velejar' })).toBeVisible();

    await user.selectOptions(screen.getByLabelText('Área'), '');
    await user.selectOptions(screen.getByLabelText('Tag'), seeded.tag.id);
    await waitFor(() => {
      expect(
        screen.getByRole('link', { name: 'Casa de pedra com vista para o mar' }),
      ).toBeVisible();
      expect(screen.queryByRole('link', { name: 'Aprender a velejar' })).toBeNull();
    });

    await user.selectOptions(screen.getByLabelText('Tag'), '');
    await user.selectOptions(screen.getByLabelText('Horizonte'), 'date');
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Um ateliê com janela grande' })).toBeVisible();
      expect(screen.queryByRole('link', { name: 'Aprender a velejar' })).toBeNull();
    });

    await user.selectOptions(screen.getByLabelText('Horizonte'), '');
    await user.selectOptions(screen.getByLabelText('Quadro'), 'none');
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Casa de pedra com vista para o mar' })).toBeNull();
    });
    expect(screen.getByRole('link', { name: 'Aprender a velejar' })).toBeVisible();

    await user.selectOptions(screen.getByLabelText('Quadro'), '');
    await user.selectOptions(screen.getByLabelText('Status'), 'dreaming');
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Aprender a velejar' })).toBeVisible();
      expect(screen.queryByRole('link', { name: 'Casa de pedra com vista para o mar' })).toBeNull();
    });
  });

  it('mostra o vazio e o vazio filtrado', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderLibrary(api);

    expect(await screen.findByText('Nenhum sonho ainda')).toBeVisible();
    await user.type(screen.getByLabelText('Buscar sonhos'), 'fada');
    expect(await screen.findByText('Nenhum sonho com esses filtros')).toBeVisible();
  });

  it('mostra erro com tentar de novo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.force('GET /dreams', 500, 'internal_error', 'Falha simulada.');
    renderLibrary(api);

    expect(await screen.findByText('Não foi possível carregar os sonhos')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => {
      expect(api.callsTo('GET', '/dreams').length).toBeGreaterThanOrEqual(2);
    });
  });

  it('abre as ações do sonho no cartão', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    seedDreams(api);
    renderLibrary(api);

    await screen.findByRole('link', { name: 'Casa de pedra com vista para o mar' });
    await user.click(
      screen.getByRole('button', {
        name: 'Ações de Casa de pedra com vista para o mar',
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Marcar como realizado' }));
    expect(await screen.findByRole('dialog', { name: 'Marcar como realizado' })).toBeVisible();
    await user.keyboard('{Escape}');

    await user.click(
      screen.getByRole('button', {
        name: 'Ações de Casa de pedra com vista para o mar',
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Pôr no quadro…' }));
    expect(await screen.findByRole('dialog', { name: 'Pôr no quadro' })).toBeVisible();
    await user.keyboard('{Escape}');

    await user.click(
      screen.getByRole('button', {
        name: 'Ações de Casa de pedra com vista para o mar',
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Editar' }));
    expect(await screen.findByRole('dialog', { name: 'Editar sonho' })).toBeVisible();
    await user.keyboard('{Escape}');

    await user.click(
      screen.getByRole('button', {
        name: 'Ações de Casa de pedra com vista para o mar',
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Apagar' }));
    expect(await screen.findByRole('alertdialog')).toBeVisible();
  });

  it('oferece "Ligar a…" no cartão da biblioteca', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    seedDreams(api);
    renderLibrary(api);

    await screen.findByRole('link', { name: 'Casa de pedra com vista para o mar' });
    await user.click(
      screen.getByRole('button', {
        name: 'Ações de Casa de pedra com vista para o mar',
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Ligar a…' }));
    expect(await screen.findByRole('dialog', { name: 'Ligar a…' })).toBeVisible();
  });

  it('seleciona sonhos e os põe no quadro em lote', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const board = api.ensureMainDreamBoard();
    api.addDream('Casa de pedra');
    api.addDream('Aprender a velejar');
    renderLibrary(api);

    await screen.findByRole('link', { name: 'Casa de pedra' });
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    await user.click(screen.getByRole('checkbox', { name: 'Selecionar Casa de pedra' }));
    await user.click(screen.getByRole('checkbox', { name: 'Selecionar Aprender a velejar' }));
    expect(await screen.findByText('2 selecionados')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Pôr no quadro…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Pôr no quadro' });
    await user.click(within(dialog).getByRole('checkbox', { name: 'Meu quadro' }));
    await user.click(within(dialog).getByRole('button', { name: 'Pôr no quadro' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/dreams/boards/${board.id}/items`)).toHaveLength(2);
    });
  });

  it('limpa a seleção da biblioteca', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addDream('Casa de pedra');
    api.addDream('Aprender a velejar');
    renderLibrary(api);

    await screen.findByRole('link', { name: 'Casa de pedra' });
    await user.click(screen.getByRole('checkbox', { name: 'Selecionar Casa de pedra' }));
    expect(await screen.findByText('1 selecionado')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Limpar seleção' }));
    expect(screen.queryByText('1 selecionado')).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Selecionar Casa de pedra' })).not.toBeChecked();
  });

  it('para de selecionar no teto de 50 sonhos', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    for (let index = 1; index <= 51; index += 1) {
      api.addDream(`Sonho ${String(index)}`);
    }
    renderLibrary(api);

    await screen.findByRole('link', { name: 'Sonho 1' }, { timeout: 15_000 });
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(50);
    for (const box of boxes) {
      fireEvent.click(box);
    }
    await waitFor(
      () => {
        expect(screen.getByText('50 selecionados')).toBeVisible();
      },
      { timeout: 15_000 },
    );

    await user.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(
      await screen.findByRole('checkbox', { name: 'Selecionar Sonho 51' }, { timeout: 15_000 }),
    ).toBeDisabled();
  }, 40_000);

  it('navega entre os quadros, todos e realizados', async () => {
    const api = new FakeApi();
    seedDreams(api);
    renderLibrary(api);

    const nav = await screen.findByRole('navigation', { name: 'Seções do Quadro dos Sonhos' });
    expect(within(nav).getByRole('link', { name: 'Quadros' })).toHaveAttribute(
      'href',
      '/sonhos/quadros',
    );
    expect(within(nav).getByRole('link', { name: 'Todos os sonhos' })).toHaveAttribute(
      'href',
      '/sonhos/todos',
    );
    expect(within(nav).getByRole('link', { name: 'Realizados' })).toHaveAttribute(
      'href',
      '/sonhos/realizados',
    );
  });
});
