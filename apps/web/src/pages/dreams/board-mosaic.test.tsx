import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { DreamBoardPage } from './dream-boards-page.tsx';

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function setup(api: FakeApi, boardId: string) {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[`/sonhos/quadros/${boardId}?visao=mosaico`]}>
        <Routes>
          <Route path="/sonhos/quadros/:boardId" element={<DreamBoardPage />} />
          <Route path="/sonhos/sonho/:dreamId" element={<p>Detalhe do sonho</p>} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>
    </AppProviders>,
  );
}

function seed(api: FakeApi) {
  const board = api.ensureMainDreamBoard();
  const casa = api.addDream('Casa de pedra', {
    status: 'on_the_way',
    phrase: 'Acordar com o mar ao fundo.',
    horizon: { kind: 'year', year: 2027 },
  });
  const goal = api.addGoal('Juntar a entrada');
  api.dreamLinks.push({
    id: api.id(),
    dreamId: casa.id,
    targetType: 'goal',
    targetId: goal.id,
    suggestionDismissedAt: null,
    revision: 1,
    deletedAt: null,
  });
  const farol = api.addDream('Morar perto de um farol', {
    horizon: { kind: 'someday' },
  });
  const first = api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: casa.id });
  const text = api.addDreamBoardItem(board.id, {
    kind: 'text',
    text: '2027 é o ano da casa',
    textStyle: 'title',
  });
  const second = api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: farol.id });
  setMosaicOrder(api, [text.id, second.id, first.id]);
  return { board, casa, farol, first, text, second, goal };
}

function setMosaicOrder(api: FakeApi, ids: readonly string[]) {
  for (const [index, id] of ids.entries()) {
    const record = api.dreamBoardItems.find((item) => item.id === id);
    if (record !== undefined) record.mosaicPosition = index;
  }
}

describe('mosaico do quadro', () => {
  it('mostra os cartões na ordem do mosaico e o fim do quadro', async () => {
    const api = new FakeApi();
    const seeded = seed(api);
    setup(api, seeded.board.id);

    const list = await screen.findByRole('list', { name: 'Itens do mosaico' });
    const cards = within(list).getAllByRole('article');
    expect(cards.map((card) => card.getAttribute('aria-label'))).toEqual([
      '2027 é o ano da casa, título de seção',
      'Morar perto de um farol, sonho, sonhando, Algum dia',
      'Casa de pedra, sonho, a caminho, meta 0%, 2027',
    ]);
    expect(screen.getByText('Fim do quadro — 3 itens')).toBeVisible();
  });

  it('recua o fim do quadro para não cortar a primeira letra na borda arredondada', async () => {
    const api = new FakeApi();
    const seeded = seed(api);
    setup(api, seeded.board.id);

    const end = await screen.findByText('Fim do quadro — 3 itens');
    expect(end.className).toContain('px-3');
  });

  it('dá foco e nome completo ao cartão do sonho', async () => {
    const api = new FakeApi();
    const seeded = seed(api);
    setup(api, seeded.board.id);

    const card = await screen.findByRole('article', {
      name: 'Casa de pedra, sonho, a caminho, meta 0%, 2027',
    });
    expect(card).toHaveAttribute('tabindex', '0');
    card.focus();
    expect(card).toHaveFocus();
    expect(within(card).getByText('Casa de pedra')).toBeVisible();
  });

  it('usa duas colunas no celular e quatro colunas em 1280', async () => {
    const api = new FakeApi();
    const seeded = seed(api);
    setup(api, seeded.board.id);

    const list = await screen.findByRole('list', { name: 'Itens do mosaico' });
    expect(list.className).toContain('columns-2');
    expect(list.className).toContain('lg:columns-4');
  });

  it('abre o menu do cartão com as ações do sonho e do quadro', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seed(api);
    setup(api, seeded.board.id);

    const trigger = await screen.findByRole('button', { name: 'Ações de Casa de pedra' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await user.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const menu = await screen.findByRole('menu');
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Abrir',
      'Transformar em…',
      'Ligar a…',
      'Pôr no quadro…',
      'Copiar para…',
      'Marcar como realizado',
      'Mover para…',
      'Tirar do quadro',
      'Apagar',
    ]);
  });

  it('abre "Transformar em…" e "Ligar a…" pelo cartão do mosaico', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seed(api);
    setup(api, seeded.board.id);

    await user.click(await screen.findByRole('button', { name: 'Ações de Casa de pedra' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Transformar em…' }));
    expect(await screen.findByRole('dialog', { name: 'Transformar em…' })).toBeVisible();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Ações de Casa de pedra' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Ligar a…' }));
    expect(await screen.findByRole('dialog', { name: 'Ligar a…' })).toBeVisible();
  });

  it('mostra a sugestão de realizado no cartão e acrescenta ao nome acessível', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seed(api);
    const goal = api.goals.find((item) => item.id === seeded.goal.id);
    if (goal !== undefined) goal.completedAt = api.now;
    setup(api, seeded.board.id);

    const card = await screen.findByRole('article', {
      name: /Casa de pedra, sonho, a caminho.*Marcar como realizado\?/u,
    });
    expect(
      within(card).getByText('Você concluiu "Juntar a entrada". Marcar como realizado?'),
    ).toBeVisible();
    await user.click(within(card).getByRole('button', { name: 'Marcar' }));
    expect(await screen.findByRole('dialog', { name: 'Marcar como realizado' })).toBeVisible();
  });

  it('move um cartão para o topo pelo teclado e oferece desfazer', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seed(api);
    setup(api, seeded.board.id);

    await user.click(await screen.findByRole('button', { name: 'Ações de Casa de pedra' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mover para…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Mover Casa de pedra' });
    await user.click(within(dialog).getByRole('button', { name: 'Para o topo' }));

    await waitFor(() => {
      expect(
        api.callsTo(
          'POST',
          `/dreams/boards/${seeded.board.id}/items/${seeded.first.id}/mosaic-move`,
        ),
      ).toHaveLength(1);
    });
    const call = api.callsTo(
      'POST',
      `/dreams/boards/${seeded.board.id}/items/${seeded.first.id}/mosaic-move`,
    )[0];
    expect(call?.body).toEqual({ beforeId: seeded.text.id, layoutRevision: 1 });

    const list = screen.getByRole('list', { name: 'Itens do mosaico' });
    await waitFor(() => {
      expect(within(list).getAllByRole('article')[0]).toHaveAttribute(
        'aria-label',
        'Casa de pedra, sonho, a caminho, meta 0%, 2027',
      );
    });
    expect((await screen.findAllByText('Movido')).length).toBeGreaterThan(0);

    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(() => {
      expect(api.calls.some((item) => item.path.startsWith('/activity/'))).toBe(true);
    });
  });

  it('reordena arrastando um cartão com o arrastar nativo do HTML', async () => {
    const api = new FakeApi();
    const seeded = seed(api);
    setup(api, seeded.board.id);

    const list = await screen.findByRole('list', { name: 'Itens do mosaico' });
    const cards = within(list).getAllByRole('article');
    const dragged = cards[2] as HTMLElement;
    const target = cards[0] as HTMLElement;
    const transfer = { setData: () => undefined, effectAllowed: 'move' };

    fireEvent.dragStart(dragged, { dataTransfer: transfer });
    fireEvent.dragOver(target, { dataTransfer: transfer });
    fireEvent.drop(target, { dataTransfer: transfer });

    await waitFor(() => {
      expect(
        api.callsTo(
          'POST',
          `/dreams/boards/${seeded.board.id}/items/${seeded.first.id}/mosaic-move`,
        ),
      ).toHaveLength(1);
    });
    expect(
      api.callsTo(
        'POST',
        `/dreams/boards/${seeded.board.id}/items/${seeded.first.id}/mosaic-move`,
      )[0]?.body,
    ).toEqual({ beforeId: seeded.text.id, layoutRevision: 1 });
  });

  it('tira o item do quadro pelo menu', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seed(api);
    setup(api, seeded.board.id);

    await user.click(await screen.findByRole('button', { name: 'Ações de 2027 é o ano da casa' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Tirar do quadro' }));

    await waitFor(() => {
      expect(
        api.callsTo('DELETE', `/dreams/boards/${seeded.board.id}/items/${seeded.text.id}`),
      ).toHaveLength(1);
    });
    await waitFor(() => {
      expect(
        screen.queryByRole('article', { name: '2027 é o ano da casa, título de seção' }),
      ).toBeNull();
    });
    expect(await screen.findByText('Fim do quadro — 2 itens')).toBeVisible();
  });

  it('apaga o sonho pelo menu com confirmação', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seed(api);
    setup(api, seeded.board.id);

    await user.click(await screen.findByRole('button', { name: 'Ações de Casa de pedra' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Apagar' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Apagar o sonho "Casa de pedra"?',
    });
    await user.click(within(dialog).getByRole('button', { name: 'Apagar sonho' }));

    await waitFor(() => {
      expect(api.callsTo('DELETE', `/dreams/${seeded.casa.id}`)).toHaveLength(1);
    });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Ações de Casa de pedra' })).toBeNull();
    });
  });

  it('desenha a frase-título, a frase curta e a imagem decorativa', async () => {
    const api = new FakeApi();
    const seeded = seed(api);
    api.addDreamBoardItem(seeded.board.id, {
      kind: 'text',
      text: 'Acordar com o mar',
      textStyle: 'phrase',
    });
    api.addDreamBoardItem(seeded.board.id, {
      kind: 'image',
      image: {
        fileId: api.id(),
        thumbFileId: api.id(),
        source: 'app',
      },
    });
    setup(api, seeded.board.id);

    const titleCard = await screen.findByRole('article', {
      name: '2027 é o ano da casa, título de seção',
    });
    expect(within(titleCard).getByText('2027 é o ano da casa').closest('p')?.className).toContain(
      'font-display',
    );
    const phraseCard = screen.getByRole('article', { name: 'Acordar com o mar, frase' });
    expect(within(phraseCard).getByText('Acordar com o mar').closest('p')?.className).toContain(
      'italic',
    );
    const imageCard = screen.getByRole('article', { name: 'Imagem decorativa' });
    expect(within(imageCard).getByRole('img', { name: 'Imagem decorativa' })).toBeVisible();
    expect(screen.getByText('Fim do quadro — 5 itens')).toBeVisible();
  });
});
