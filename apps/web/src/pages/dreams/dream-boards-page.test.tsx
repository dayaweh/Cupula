import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { DreamBoardPage, DreamBoardsPage } from './dream-boards-page.tsx';

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderBoards(api = new FakeApi(), path = '/sonhos/quadros') {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[path]}>
        <DreamBoardsPage />
        <LocationProbe />
      </MemoryRouter>
    </AppProviders>,
  );
}

function renderBoard(api = new FakeApi(), path = '/sonhos/quadros/board-1') {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/sonhos/quadros/:boardId" element={<DreamBoardPage />} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>
    </AppProviders>,
  );
}

function seedBoards(api: FakeApi) {
  const casa = api.addCupola('Casa');
  const main = api.ensureMainDreamBoard();
  const family = api.addDreamBoard('Família', { cupolaId: casa.id });
  const friends = api.addDreamBoard('Amigos', { cupolaId: casa.id });
  const dream = api.addDream('Casa de pedra com vista para o mar', {
    horizon: { kind: 'year', year: 2027 },
  });
  api.addDreamBoardItem(main.id, { kind: 'dream', dreamId: dream.id });
  return { casa, main, family, friends, dream };
}

describe('lista de quadros', () => {
  it('mostra nome, contagem, principal e cúpula', async () => {
    const api = new FakeApi();
    const seeded = seedBoards(api);
    renderBoards(api);

    const mainLink = await screen.findByRole('link', { name: 'Abrir Meu quadro' });
    expect(mainLink).toHaveAttribute('href', `/sonhos/quadros/${seeded.main.id}`);
    expect(screen.getByText('3 quadros')).toBeVisible();
    const mainCard = mainLink.closest('[role="article"]') as HTMLElement;
    expect(within(mainCard).getByText('Principal')).toBeVisible();
    expect(within(mainCard).getByText(/1 sonho · 1 item/)).toBeVisible();

    const friendsCard = screen
      .getByRole('link', { name: 'Abrir Amigos' })
      .closest('[role="article"]') as HTMLElement;
    expect(within(friendsCard).getByText('Casa')).toBeVisible();
    expect(within(friendsCard).queryByText('Principal')).toBeNull();
  });

  it('cria um quadro pessoal pela tela', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    seedBoards(api);
    renderBoards(api);

    await screen.findByRole('link', { name: 'Abrir Meu quadro' });
    await user.click(screen.getByRole('button', { name: 'Novo quadro' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo quadro' });
    await user.type(within(dialog).getByLabelText('Nome do quadro'), 'Viagens de 2030');
    await user.click(within(dialog).getByRole('button', { name: 'Criar quadro' }));

    expect(await screen.findByRole('link', { name: 'Abrir Viagens de 2030' })).toBeVisible();
    expect(screen.getByText('4 quadros')).toBeVisible();
  });

  it('mostra erro com tentar de novo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.force('GET /dreams/boards', 500, 'internal_error', 'Falha simulada.');
    renderBoards(api);

    expect(await screen.findByText('Não foi possível carregar os quadros')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => {
      expect(api.callsTo('GET', '/dreams/boards').length).toBeGreaterThanOrEqual(2);
    });
  });
});

describe('página do quadro', () => {
  it('mostra a barra, o vazio e a visão padrão da área livre', async () => {
    const api = new FakeApi();
    const seeded = seedBoards(api);
    renderBoard(api, `/sonhos/quadros/${seeded.main.id}`);

    expect(await screen.findByRole('heading', { name: 'Meu quadro' })).toBeVisible();
    expect(screen.getByLabelText('Escolher quadro')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Novo sonho' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Adicionar frase' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Adicionar imagem' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Trazer de Viagens' })).toBeVisible();
    expect(screen.getByRole('group', { name: 'Visão do quadro' })).toBeVisible();
    expect(await screen.findByRole('region', { name: 'Área livre do quadro' })).toBeVisible();
    expect(api.callsTo('POST', '/dreams/visit').length).toBeGreaterThanOrEqual(1);
  });

  it('troca para o mosaico e guarda a visão na URL', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedBoards(api);
    renderBoard(api, `/sonhos/quadros/${seeded.main.id}`);

    await screen.findByRole('region', { name: 'Área livre do quadro' });
    await user.click(screen.getByRole('button', { name: 'Mosaico' }));
    expect(await screen.findByRole('region', { name: 'Mosaico do quadro' })).toBeVisible();
    expect(screen.getByTestId('location')).toHaveTextContent(
      `/sonhos/quadros/${seeded.main.id}?visao=mosaico`,
    );
    expect(screen.queryByRole('region', { name: 'Área livre do quadro' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Área livre' }));
    expect(await screen.findByRole('region', { name: 'Área livre do quadro' })).toBeVisible();
    expect(screen.getByTestId('location')).toHaveTextContent(
      `/sonhos/quadros/${seeded.main.id}?visao=livre`,
    );
  });

  it('abre a visão pedida pela URL', async () => {
    const api = new FakeApi();
    const seeded = seedBoards(api);
    renderBoard(api, `/sonhos/quadros/${seeded.main.id}?visao=mosaico`);

    expect(await screen.findByRole('region', { name: 'Mosaico do quadro' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Área livre do quadro' })).toBeNull();
  });

  it('mostra o vazio do quadro sem nenhum item', async () => {
    const api = new FakeApi();
    const seeded = seedBoards(api);
    renderBoard(api, `/sonhos/quadros/${seeded.friends.id}`);

    expect(await screen.findByText('Seu quadro está vazio')).toBeVisible();
    expect(screen.getByText('Crie um sonho ou traga de Viagens.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Criar o primeiro sonho' })).toBeVisible();
  });

  it('cria o primeiro sonho pelo vazio do quadro', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedBoards(api);
    renderBoard(api, `/sonhos/quadros/${seeded.friends.id}`);

    await user.click(await screen.findByRole('button', { name: 'Criar o primeiro sonho' }));
    expect(await screen.findByRole('dialog', { name: 'Novo sonho' })).toBeVisible();
  });

  it('adiciona uma frase ao quadro pelo diálogo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedBoards(api);
    renderBoard(api, `/sonhos/quadros/${seeded.main.id}`);

    await screen.findByRole('region', { name: 'Área livre do quadro' });
    await user.click(screen.getByRole('button', { name: 'Adicionar frase' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar frase' });
    await user.type(within(dialog).getByLabelText('Frase'), '2027 é o ano da casa');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/dreams/boards/${seeded.main.id}/items`).length).toBe(1);
    });
  });

  it('renomeia e apaga o quadro pelo menu', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedBoards(api);
    renderBoard(api, `/sonhos/quadros/${seeded.main.id}`);

    await screen.findByRole('region', { name: 'Área livre do quadro' });
    await user.click(screen.getByRole('button', { name: 'Menu do quadro' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Renomear' }));
    const dialog = await screen.findByRole('dialog', { name: 'Renomear quadro' });
    const name = within(dialog).getByLabelText('Nome do quadro');
    await user.clear(name);
    await user.type(name, 'Família e amigos');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar nome' }));

    expect(await screen.findByRole('heading', { name: 'Família e amigos' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Menu do quadro' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Apagar quadro' }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Apagar quadro' }));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/sonhos/quadros');
    });
    expect(await screen.findByText('Quadro apagado')).toBeVisible();
  });

  it('avisa qual quadro virou principal ao apagar o principal', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedBoards(api);
    renderBoard(api, `/sonhos/quadros/${seeded.family.id}`);

    await screen.findByRole('heading', { name: 'Família' });
    await user.click(screen.getByRole('button', { name: 'Menu do quadro' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Apagar quadro' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText(/o mais antigo do escopo vira principal/u)).toBeVisible();
    await user.click(
      within(confirm).getByRole('button', {
        name: 'Apagar quadro',
      }),
    );

    expect(await screen.findByText('Agora o quadro principal é "Amigos".')).toBeVisible();
  });

  it('mostra erro com voltar para os quadros', async () => {
    const api = new FakeApi();
    api.force('GET /dreams/boards/ausente', 404, 'not_found', 'Quadro não encontrado.');
    renderBoard(api, '/sonhos/quadros/ausente');

    expect(await screen.findByText('Não foi possível carregar o quadro')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ver todos os quadros' })).toHaveAttribute(
      'href',
      '/sonhos/quadros',
    );
  });
});
