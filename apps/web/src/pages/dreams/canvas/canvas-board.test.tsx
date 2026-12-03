import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../../app.tsx';
import { FakeApi } from '../../../test/fake-api.ts';
import { DreamBoardPage } from '../dream-boards-page.tsx';

vi.mock('react-konva', async () => {
  const React = await import('react');
  const numeric = (value: unknown, fallback: number): string =>
    String(typeof value === 'number' ? value : fallback);

  const Group = React.forwardRef<HTMLDivElement, Record<string, unknown>>(
    function Group(props, ref) {
      return React.createElement(
        'div',
        {
          ref,
          'data-konva': 'Group',
          'data-draggable': props['draggable'] === true ? 'true' : 'false',
          onClick: (event: { nativeEvent: { shiftKey: boolean } }) => {
            (props['onClick'] as ((value: unknown) => void) | undefined)?.({
              evt: event.nativeEvent,
            });
          },
          onDoubleClick: () => {
            (props['onDblClick'] as (() => void) | undefined)?.();
          },
        },
        props['children'] as React.ReactNode,
      );
    },
  );

  const Rect = () => React.createElement('div', { 'data-konva': 'Rect' });
  const Image = () => React.createElement('div', { 'data-konva': 'Image' });
  const Text = (props: Record<string, unknown>) =>
    React.createElement('div', { 'data-konva': 'Text' }, props['text'] as React.ReactNode);
  const Layer = (props: Record<string, unknown>) =>
    React.createElement('div', null, props['children'] as React.ReactNode);
  const Stage = React.forwardRef<HTMLDivElement, Record<string, unknown>>(
    function Stage(props, ref) {
      return React.createElement(
        'div',
        {
          ref,
          'data-konva': 'Stage',
          'data-draggable': props['draggable'] === true ? 'true' : 'false',
          'data-scale': numeric(props['scaleX'], 1),
          'data-x': numeric(props['x'], 0),
          'data-y': numeric(props['y'], 0),
          onClick: (event: { target: EventTarget; currentTarget: EventTarget }) => {
            if (event.target !== event.currentTarget) return;
            const target: Record<string, unknown> = {};
            target['getStage'] = () => target;
            (props['onClick'] as ((value: unknown) => void) | undefined)?.({ target });
          },
        },
        props['children'] as React.ReactNode,
      );
    },
  );
  const Transformer = React.forwardRef<unknown, Record<string, unknown>>(
    function Transformer(_props, ref) {
      React.useImperativeHandle(ref, () => ({ nodes: () => undefined, getLayer: () => null }));
      return React.createElement('div', { 'data-konva': 'Transformer' });
    },
  );

  return { Group, Rect, Image, Text, Layer, Stage, Transformer };
});

function seed(api: FakeApi) {
  const board = api.ensureMainDreamBoard();
  const dream = api.addDream('Casa de pedra com vista para o mar', {
    horizon: { kind: 'year', year: 2027 },
  });
  const item = api.addDreamBoardItem(board.id, {
    kind: 'dream',
    dreamId: dream.id,
    geometry: { x: 100, y: 100, width: 256, height: 300, rotation: 0, z: 1 },
  });
  return { board, dream, item };
}

function renderBoard(api: FakeApi, path: string) {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/sonhos/quadros/:boardId" element={<DreamBoardPage />} />
        </Routes>
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('área livre na página do quadro', () => {
  it('mostra o link de pular e esconde o palco do leitor de tela', async () => {
    const api = new FakeApi();
    const { board } = seed(api);
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    expect(await screen.findByRole('link', { name: 'Ver como mosaico' })).toBeVisible();
    const region = screen.getByRole('region', { name: 'Área livre do quadro' });
    expect(region.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  it('prende a área livre na largura da coluna (o palco não estica a página)', async () => {
    const api = new FakeApi();
    const { board } = seed(api);
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    await screen.findByText('Casa de pedra com vista para o mar');
    const region = screen
      .getAllByRole('region', { name: 'Área livre do quadro' })
      .find((element) => element.querySelector('[data-konva="Stage"]') !== null);
    expect(region?.className).toContain('min-w-0');
    const stage = region?.querySelector('[data-konva="Stage"]')?.closest('.relative');
    expect(stage?.className).toContain('min-w-0');
  });

  it('põe o link do mosaico e a barra de zoom fora do palco, numa linha acima dele', async () => {
    const api = new FakeApi();
    const { board } = seed(api);
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    const link = await screen.findByRole('link', { name: 'Ver como mosaico' });
    const fit = screen.getByRole('button', { name: 'Ajustar à tela' });
    const region = screen
      .getAllByRole('region', { name: 'Área livre do quadro' })
      .find((element) => element.querySelector('[data-konva="Stage"]') !== null);
    const canvas = region?.querySelector('[aria-hidden="true"]') as HTMLElement;

    expect(canvas).not.toBeNull();
    expect(canvas.contains(link)).toBe(false);
    expect(canvas.contains(fit)).toBe(false);
    expect(link.parentElement).toBe(fit.parentElement?.parentElement);
    expect(link.compareDocumentPosition(canvas) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(fit.compareDocumentPosition(canvas) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('cria o primeiro sonho já no centro do quadro, não no canto', async () => {
    const api = new FakeApi();
    const board = api.ensureMainDreamBoard();
    const user = userEvent.setup();
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    await user.click(await screen.findByRole('button', { name: 'Criar o primeiro sonho' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo sonho' });
    await user.type(within(dialog).getByLabelText('Título', { exact: true }), 'Casa de pedra');
    await user.click(within(dialog).getByRole('button', { name: 'Criar sonho' }));

    await waitFor(() => {
      const call = api.calls.find((entry) => entry.method === 'POST' && entry.path === '/dreams');
      expect(call?.body).toMatchObject({ at: { x: 520, y: 260 } });
    });
  });

  it('põe a frase nova no centro da vista, com a camada do topo', async () => {
    const api = new FakeApi();
    const { board } = seed(api);
    const user = userEvent.setup();
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    await user.click(await screen.findByRole('button', { name: 'Adicionar frase' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar frase' });
    await user.type(
      within(dialog).getByLabelText('Frase', { exact: true }),
      '2027 é o ano da casa',
    );
    await user.click(within(dialog).getByRole('button', { name: /^Adicionar$/u }));
    await waitFor(() => {
      const call = api.calls.find(
        (entry) => entry.method === 'POST' && entry.path === `/dreams/boards/${board.id}/items`,
      );
      expect(call?.body).toMatchObject({
        geometry: { x: 520, y: 260, width: 240, height: 180, rotation: 0, z: 2 },
      });
    });
  });

  it('vai para o mosaico pelo link de pular', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { board } = seed(api);
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    await user.click(await screen.findByRole('link', { name: 'Ver como mosaico' }));
    expect(await screen.findByRole('region', { name: 'Mosaico do quadro' })).toBeVisible();
  });

  it('liga Exportar e deixa Desfazer e Refazer desligados no começo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { board } = seed(api);
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    const exportButton = await screen.findByRole('button', { name: 'Exportar' });
    expect(exportButton).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Desfazer' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Refazer' })).toBeDisabled();

    await user.click(exportButton);
    expect(await screen.findByRole('dialog', { name: 'Exportar o quadro' })).toBeVisible();
  });

  it('muda o zoom pelos botões e ajusta à tela', async () => {
    const api = new FakeApi();
    const { board } = seed(api);
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    await screen.findByText('Casa de pedra com vista para o mar');
    expect(screen.getByText('100%')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar o zoom' }));
    expect(screen.getByText('150%')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Diminuir o zoom' }));
    expect(screen.getByText('100%')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Ajustar à tela' }));
    expect(screen.getByText('191%')).toBeVisible();
    const region = screen.getByRole('region', { name: 'Área livre do quadro' });
    const canvas = region.querySelector('[aria-hidden="true"]') as HTMLElement;
    canvas.dispatchEvent(
      new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, cancelable: true, bubbles: true }),
    );
    expect(await screen.findByText('200%')).toBeVisible();
  });

  it('seleciona o cartão e mostra a mini-barra', async () => {
    const api = new FakeApi();
    const { board } = seed(api);
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    const title = await screen.findByText('Casa de pedra com vista para o mar');
    (title.closest('[data-konva="Group"]') as HTMLElement).click();
    expect(await screen.findByRole('toolbar', { name: 'Ações do item selecionado' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    expect(await screen.findByRole('complementary', { name: 'Detalhe do sonho' })).toBeVisible();
  });

  it('clique no vazio desseleciona', async () => {
    const api = new FakeApi();
    const { board } = seed(api);
    const { container } = renderBoard(api, `/sonhos/quadros/${board.id}`);

    const title = await screen.findByText('Casa de pedra com vista para o mar');
    fireEvent.click(title);
    await screen.findByRole('toolbar', { name: 'Ações do item selecionado' });
    const stage = container.querySelector('[data-konva="Stage"]') as HTMLElement;
    fireEvent.click(stage);
    expect(screen.queryByRole('toolbar', { name: 'Ações do item selecionado' })).toBeNull();
    expect(await screen.findByText('Seleção limpa')).toBeTruthy();
  });

  it('move com a seta e grava o layout com a revisão do quadro', async () => {
    const api = new FakeApi();
    const { board } = seed(api);
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    const title = await screen.findByText('Casa de pedra com vista para o mar');
    fireEvent.click(title.closest('[data-konva="Group"]') as HTMLElement);
    await screen.findByRole('toolbar', { name: 'Ações do item selecionado' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });

    await waitFor(() => {
      expect(api.callsTo('PUT', `/dreams/boards/${board.id}/layout`)).toHaveLength(1);
    });
    const body = api.callsTo('PUT', `/dreams/boards/${board.id}/layout`)[0]?.body as {
      layoutRevision: number;
      items: { id: string; x: number }[];
    };
    expect(body.layoutRevision).toBe(1);
    expect(body.items[0]).toMatchObject({ x: 101 });
    expect(await screen.findByText('Cartão movido')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Desfazer' })).toBeEnabled();
  });

  it('soma as setas seguidas sem perder nenhuma ação', async () => {
    const api = new FakeApi();
    const { board } = seed(api);
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    const title = await screen.findByText('Casa de pedra com vista para o mar');
    fireEvent.click(title.closest('[data-konva="Group"]') as HTMLElement);
    await screen.findByRole('toolbar', { name: 'Ações do item selecionado' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });

    await waitFor(() => {
      expect(api.callsTo('PUT', `/dreams/boards/${board.id}/layout`)).toHaveLength(1);
    });
    const body = api.callsTo('PUT', `/dreams/boards/${board.id}/layout`)[0]?.body as {
      items: { x: number }[];
    };
    expect(body.items[0]).toMatchObject({ x: 103 });
  });

  it('gira oito vezes seguidas e chega a oito graus', async () => {
    const api = new FakeApi();
    const { board } = seed(api);
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    const title = await screen.findByText('Casa de pedra com vista para o mar');
    fireEvent.click(title.closest('[data-konva="Group"]') as HTMLElement);
    await screen.findByRole('toolbar', { name: 'Ações do item selecionado' });
    for (let step = 0; step < 8; step += 1) fireEvent.keyDown(window, { key: ']' });

    await waitFor(() => {
      expect(api.callsTo('PUT', `/dreams/boards/${board.id}/layout`)).toHaveLength(1);
    });
    const body = api.callsTo('PUT', `/dreams/boards/${board.id}/layout`)[0]?.body as {
      items: { rotation: number }[];
    };
    expect(body.items[0]).toMatchObject({ rotation: 8 });
    expect(screen.getByText('Girado 1°')).toBeTruthy();
  });

  it('desfaz com Ctrl+Z e devolve a posição', async () => {
    const api = new FakeApi();
    const { board, item } = seed(api);
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    const title = await screen.findByText('Casa de pedra com vista para o mar');
    fireEvent.click(title.closest('[data-konva="Group"]') as HTMLElement);
    await screen.findByRole('toolbar', { name: 'Ações do item selecionado' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() => {
      expect(api.callsTo('PUT', `/dreams/boards/${board.id}/layout`)).toHaveLength(1);
    });

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await waitFor(() => {
      expect(api.callsTo('PUT', `/dreams/boards/${board.id}/layout`)).toHaveLength(2);
    });
    const body = api.callsTo('PUT', `/dreams/boards/${board.id}/layout`)[1]?.body as {
      items: { id: string; x: number }[];
    };
    expect(body.items[0]).toMatchObject({ id: item.id, x: 100 });
    expect(screen.getByText('Desfeito')).toBeTruthy();
  });

  it('apaga o item selecionado com Delete', async () => {
    const api = new FakeApi();
    const { board, item } = seed(api);
    const other = api.addDream('Aprender a velejar');
    api.addDreamBoardItem(board.id, {
      kind: 'dream',
      dreamId: other.id,
      geometry: { x: 400, y: 100, width: 200, height: 260, rotation: 0, z: 2 },
    });
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    const title = await screen.findByText('Casa de pedra com vista para o mar');
    fireEvent.click(title.closest('[data-konva="Group"]') as HTMLElement);
    await screen.findByRole('toolbar', { name: 'Ações do item selecionado' });
    fireEvent.keyDown(window, { key: 'Delete' });

    await waitFor(() => {
      expect(api.callsTo('DELETE', `/dreams/boards/${board.id}/items/${item.id}`)).toHaveLength(1);
    });
    expect(await screen.findByText('Item apagado')).toBeTruthy();
  });

  it('refaz a exclusão apagando de novo no servidor', async () => {
    const api = new FakeApi();
    const { board, item } = seed(api);
    const other = api.addDream('Aprender a velejar');
    api.addDreamBoardItem(board.id, {
      kind: 'dream',
      dreamId: other.id,
      geometry: { x: 400, y: 100, width: 200, height: 260, rotation: 0, z: 2 },
    });
    renderBoard(api, `/sonhos/quadros/${board.id}`);
    const path = `/dreams/boards/${board.id}/items/${item.id}`;

    const title = await screen.findByText('Casa de pedra com vista para o mar');
    fireEvent.click(title.closest('[data-konva="Group"]') as HTMLElement);
    await screen.findByRole('toolbar', { name: 'Ações do item selecionado' });
    fireEvent.keyDown(window, { key: 'Delete' });
    await waitFor(() => {
      expect(api.callsTo('DELETE', path)).toHaveLength(1);
    });

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await waitFor(() => {
      expect(api.callsTo('GET', '/activity').length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true });
    await waitFor(() => {
      expect(api.callsTo('DELETE', path)).toHaveLength(2);
    });
    expect(api.dreamBoardItems.find((entry) => entry.id === item.id)?.deletedAt).not.toBeNull();
    expect(screen.queryByText('Casa de pedra com vista para o mar')).toBeNull();
  });

  it('abre o detalhe em painel lateral com clique duplo', async () => {
    const api = new FakeApi();
    const { board, dream } = seed(api);
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    const title = await screen.findByText('Casa de pedra com vista para o mar');
    fireEvent.doubleClick(title);
    const panel = await screen.findByRole('complementary', { name: 'Detalhe do sonho' });
    expect(within(panel).getByRole('link', { name: 'Abrir detalhe' })).toHaveAttribute(
      'href',
      `/sonhos/sonho/${dream.id}`,
    );
  });

  it('em 360 px a área livre é só leitura', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      media: query,
      matches: query.includes('max-width'),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const api = new FakeApi();
    const { board } = seed(api);
    renderBoard(api, `/sonhos/quadros/${board.id}?visao=livre`);

    expect(await screen.findByText('Edite a área livre no computador.')).toBeVisible();
    const region = screen.getByRole('region', { name: 'Área livre do quadro' });
    const title = within(region).getByText('Casa de pedra com vista para o mar');
    (title.closest('[data-konva="Group"]') as HTMLElement).click();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.queryByRole('toolbar', { name: 'Ações do item selecionado' })).toBeNull();
    expect(api.callsTo('PUT', `/dreams/boards/${board.id}/layout`)).toHaveLength(0);
  });
});

describe('correções da área livre', () => {
  const layoutPath = (api: FakeApi, boardId: string) =>
    api.callsTo('PUT', `/dreams/boards/${boardId}/layout`);

  function touch(type: string, points: readonly { x: number; y: number }[]): Event {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'touches', {
      value: points.map((point) => ({ clientX: point.x, clientY: point.y })),
    });
    return event;
  }

  function surfaceOf(): HTMLElement {
    const region = screen.getByRole('region', { name: 'Área livre do quadro' });
    return region.querySelector('[aria-hidden="true"]') as HTMLElement;
  }

  function addSecondDream(api: FakeApi, board: { id: string }) {
    const other = api.addDream('Aprender a velejar');
    return api.addDreamBoardItem(board.id, {
      kind: 'dream',
      dreamId: other.id,
      geometry: { x: 400, y: 100, width: 200, height: 260, rotation: 0, z: 2 },
    });
  }

  async function selectCard(title: string) {
    const heading = await screen.findByText(title);
    fireEvent.click(heading.closest('[data-konva="Group"]') as HTMLElement);
    await screen.findByRole('toolbar', { name: 'Ações do item selecionado' });
  }

  it('grava só o cartão que o usuário mexeu', async () => {
    const api = new FakeApi();
    const { board } = seed(api);
    const second = addSecondDream(api, board);
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    await selectCard('Aprender a velejar');
    fireEvent.keyDown(window, { key: 'ArrowRight' });

    await waitFor(() => {
      expect(layoutPath(api, board.id)).toHaveLength(1);
    });
    const body = layoutPath(api, board.id)[0]?.body as { items: { id: string; x: number }[] };
    expect(body.items.map((entry) => entry.id)).toEqual([second.id]);
    expect(body.items[0]).toMatchObject({ x: 401 });
  });

  it('em 409 reancora no servidor e o desfazer não reescreve o cartão do outro editor', async () => {
    const api = new FakeApi();
    const { board, item } = seed(api);
    addSecondDream(api, board);
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    const elsewhere = api.dreamBoardItems.find((entry) => entry.id === item.id);
    if (elsewhere === undefined) throw new Error('cartão ausente');
    elsewhere.x = 900;
    const boardRecord = api.dreamBoards.find((entry) => entry.id === board.id);
    if (boardRecord === undefined) throw new Error('quadro ausente');
    boardRecord.layoutRevision += 1;

    await selectCard('Aprender a velejar');
    fireEvent.keyDown(window, { key: 'ArrowRight' });

    expect(
      await screen.findByText('O quadro foi movido em outro lugar. Recarregue e tente de novo.'),
    ).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Desfazer' })).toBeDisabled();
    });

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await new Promise((resolve) => setTimeout(resolve, 600));

    expect(layoutPath(api, board.id)).toHaveLength(1);
    expect(api.dreamBoardItems.find((entry) => entry.id === item.id)?.x).toBe(900);
  });

  it('o item novo entra no centro da vista, com z no topo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { board } = seed(api);
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    await user.click(await screen.findByRole('button', { name: 'Adicionar frase' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar frase' });
    await user.type(within(dialog).getByLabelText('Frase'), '2027 é o ano da casa');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar' }));

    expect(await screen.findByText('Frase adicionada ao quadro')).toBeTruthy();
    const created = api.dreamBoardItems.find((entry) => entry.kind === 'text');
    if (created === undefined) throw new Error('frase ausente');
    const call = api.calls.find(
      (entry) => entry.method === 'POST' && entry.path === `/dreams/boards/${board.id}/items`,
    );
    expect(call?.body).toMatchObject({
      geometry: {
        x: 640 - created.width / 2,
        y: 350 - created.height / 2,
        width: created.width,
        height: created.height,
        rotation: 0,
        z: 2,
      },
    });
    expect(await screen.findByText('2027 é o ano da casa')).toBeTruthy();
  });

  it('o sonho criado no quadro entra no centro da vista, com z no topo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { board, item } = seed(api);
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    await user.click(await screen.findByRole('button', { name: 'Novo sonho' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo sonho' });
    await user.type(within(dialog).getByLabelText('Título'), 'Aprender a velejar');
    await user.click(within(dialog).getByRole('button', { name: 'Criar sonho' }));

    await waitFor(() => {
      expect(layoutPath(api, board.id)).toHaveLength(1);
    });
    const created = api.dreamBoardItems.find(
      (entry) => entry.kind === 'dream' && entry.id !== item.id,
    );
    if (created === undefined) throw new Error('cartão do sonho ausente');
    const body = layoutPath(api, board.id)[0]?.body as {
      items: { id: string; x: number; y: number; z: number }[];
    };
    expect(body.items).toEqual([
      {
        id: created.id,
        x: 640 - created.width / 2,
        y: 350 - created.height / 2,
        width: created.width,
        height: created.height,
        rotation: 0,
        z: 2,
      },
    ]);
  });

  it('o item criado no diálogo não some no próximo Ctrl+Z', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { board } = seed(api);
    renderBoard(api, `/sonhos/quadros/${board.id}`);

    await selectCard('Casa de pedra com vista para o mar');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() => {
      expect(layoutPath(api, board.id)).toHaveLength(1);
    });

    await user.click(await screen.findByRole('button', { name: 'Adicionar frase' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar frase' });
    await user.type(within(dialog).getByLabelText('Frase'), '2027 é o ano da casa');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar' }));
    expect(await screen.findByText('2027 é o ano da casa')).toBeTruthy();
    await waitFor(() => {
      expect(layoutPath(api, board.id)).toHaveLength(1);
    });

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await new Promise((resolve) => setTimeout(resolve, 600));

    expect(layoutPath(api, board.id)).toHaveLength(1);
    expect(await screen.findByText('2027 é o ano da casa')).toBeTruthy();
    expect(api.dreamBoardItems.filter((entry) => entry.deletedAt === null)).toHaveLength(2);
  });

  it('no modo de edição, o espaço liga a panorâmica e solta o arrasto dos cartões', async () => {
    const api = new FakeApi();
    const { board } = seed(api);
    const { container } = renderBoard(api, `/sonhos/quadros/${board.id}`);

    const title = await screen.findByText('Casa de pedra com vista para o mar');
    const stage = container.querySelector('[data-konva="Stage"]') as HTMLElement;
    const card = title.closest('[data-konva="Group"]') as HTMLElement;
    expect(stage.dataset['draggable']).toBe('false');
    expect(card.dataset['draggable']).toBe('true');

    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    await waitFor(() => {
      expect(stage.dataset['draggable']).toBe('true');
    });
    expect(card.dataset['draggable']).toBe('false');

    fireEvent.keyUp(window, { key: ' ', code: 'Space' });
    await waitFor(() => {
      expect(stage.dataset['draggable']).toBe('false');
    });
    expect(card.dataset['draggable']).toBe('true');
  });

  it('move a vista com dois dedos e aproxima com a pinça', async () => {
    const api = new FakeApi();
    const { board } = seed(api);
    const { container } = renderBoard(api, `/sonhos/quadros/${board.id}`);
    await screen.findByText('Casa de pedra com vista para o mar');
    const stage = container.querySelector('[data-konva="Stage"]') as HTMLElement;

    surfaceOf().dispatchEvent(
      touch('touchstart', [
        { x: 100, y: 100 },
        { x: 200, y: 100 },
      ]),
    );
    surfaceOf().dispatchEvent(
      touch('touchmove', [
        { x: 150, y: 100 },
        { x: 250, y: 100 },
      ]),
    );
    await waitFor(() => {
      expect(stage.dataset['x']).toBe('50');
      expect(stage.dataset['y']).toBe('0');
      expect(stage.dataset['scale']).toBe('1');
    });

    surfaceOf().dispatchEvent(
      touch('touchstart', [
        { x: 100, y: 100 },
        { x: 200, y: 100 },
      ]),
    );
    surfaceOf().dispatchEvent(
      touch('touchmove', [
        { x: 50, y: 100 },
        { x: 250, y: 100 },
      ]),
    );
    await waitFor(() => {
      expect(stage.dataset['scale']).toBe('2');
      expect(stage.dataset['x']).toBe('-50');
      expect(stage.dataset['y']).toBe('-100');
    });
  });
});
