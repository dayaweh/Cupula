import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../../app.tsx';
import { FakeApi } from '../../../test/fake-api.ts';
import { DreamBoardPage } from '../dream-boards-page.tsx';

vi.mock('react-konva', async () => {
  const React = await import('react');

  const Group = React.forwardRef<HTMLDivElement, Record<string, unknown>>(
    function Group(props, ref) {
      return React.createElement(
        'div',
        {
          ref,
          'data-konva': 'Group',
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
