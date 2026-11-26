import type { Dream, DreamBoardItem } from '@cupula/contracts';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CanvasItem } from './canvas-item.tsx';
import type { CanvasPalette } from './canvas-colors.ts';

vi.mock('react-konva', async () => {
  const React = await import('react');
  const text = (value: unknown): string =>
    typeof value === 'string' || typeof value === 'number' ? String(value) : '';

  const Group = React.forwardRef<HTMLDivElement, Record<string, unknown>>(
    function Group(props, ref) {
      const children = props['children'] as React.ReactNode;
      return React.createElement(
        'div',
        {
          ref,
          'data-konva': 'Group',
          id: text(props['id']),
          'data-width': text(props['width']),
          'data-height': text(props['height']),
          onClick: (event: { nativeEvent: { shiftKey: boolean } }) => {
            (props['onClick'] as ((value: unknown) => void) | undefined)?.({
              evt: event.nativeEvent,
            });
          },
          onDoubleClick: () => {
            (props['onDblClick'] as (() => void) | undefined)?.();
          },
        },
        children,
      );
    },
  );

  const Rect = () => React.createElement('div', { 'data-konva': 'Rect' });
  const Image = () => React.createElement('div', { 'data-konva': 'Image' });
  const Text = (props: Record<string, unknown>) =>
    React.createElement(
      'div',
      {
        'data-konva': 'Text',
        'data-font-size': props['fontSize'],
        'data-font-style': props['fontStyle'],
      },
      props['text'] as React.ReactNode,
    );
  const Layer = (props: Record<string, unknown>) =>
    React.createElement('div', null, props['children'] as React.ReactNode);
  const Stage = (props: Record<string, unknown>) =>
    React.createElement('div', null, props['children'] as React.ReactNode);
  const Transformer = React.forwardRef<unknown, Record<string, unknown>>(
    function Transformer(_props, ref) {
      React.useImperativeHandle(ref, () => ({ nodes: () => undefined, getLayer: () => null }));
      return React.createElement('div', { 'data-konva': 'Transformer' });
    },
  );

  return { Group, Rect, Image, Text, Layer, Stage, Transformer };
});

const PALETTE: CanvasPalette = {
  paper: 'paper',
  surface: 'surface',
  surface2: 'surface2',
  line: 'line',
  ink: 'ink',
  ink2: 'ink2',
  ink3: 'ink3',
  areaSoft: 'areaSoft',
  areaMid: 'areaMid',
  areaDeep: 'areaDeep',
  wash: 'wash',
  fontDisplay: 'display',
  fontSans: 'sans',
};

function makeDream(overrides: Partial<Dream> = {}): Dream {
  return {
    id: 'dream-1',
    title: 'Casa de pedra com vista para o mar',
    phrase: 'Acordar com o mar ao fundo.',
    cupolaId: null,
    myRole: null,
    status: 'on_the_way',
    horizon: { kind: 'year', year: 2027, day: null },
    image: null,
    credit: null,
    lifeAreaId: null,
    tagIds: [],
    page: null,
    boardIds: ['board-1'],
    progress: [
      {
        linkId: 'link-1',
        targetType: 'goal',
        targetId: 'goal-1',
        title: 'Juntar a entrada',
        label: 'meta 40%',
        percent: 40,
        fulfilled: false,
      },
    ],
    realizedSuggestion: null,
    realized: null,
    position: 0,
    revision: 1,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

function dreamItem(overrides: Partial<DreamBoardItem> = {}): DreamBoardItem {
  return {
    id: 'item-1',
    kind: 'dream',
    dreamId: 'dream-1',
    x: 118,
    y: 390,
    width: 256,
    height: 300,
    rotation: -4,
    z: 4,
    mosaicPosition: 0,
    revision: 1,
    ...overrides,
  } as DreamBoardItem;
}

function textItem(overrides: Partial<DreamBoardItem> = {}): DreamBoardItem {
  return {
    id: 'item-2',
    kind: 'text',
    text: '2027 é o ano da casa',
    textStyle: 'title',
    x: 96,
    y: 46,
    width: 340,
    height: 120,
    rotation: -2,
    z: 2,
    mosaicPosition: 1,
    revision: 1,
    ...overrides,
  } as DreamBoardItem;
}

function imageItem(overrides: Partial<DreamBoardItem> = {}): DreamBoardItem {
  return {
    id: 'item-3',
    kind: 'image',
    image: { fileId: 'file-1', thumbFileId: 'thumb-1', source: 'upload' },
    credit: null,
    x: 706,
    y: 348,
    width: 176,
    height: 132,
    rotation: 4,
    z: 1,
    mosaicPosition: 2,
    revision: 1,
    ...overrides,
  } as DreamBoardItem;
}

function renderItem(item: DreamBoardItem, dream: Dream | null = makeDream(), overrides = {}) {
  const onSelect = vi.fn();
  const onOpen = vi.fn();
  const onCommit = vi.fn();
  render(
    <CanvasItem
      item={item}
      dream={dream}
      palette={PALETTE}
      selected={false}
      readOnly={false}
      onSelect={onSelect}
      onOpen={onOpen}
      onCommit={onCommit}
      {...overrides}
    />,
  );
  return { onSelect, onOpen, onCommit };
}

describe('itens desenhados na área livre', () => {
  it('o grupo do cartão carrega a largura e a altura, senão arrastar zera o tamanho', () => {
    const { container } = render(
      <CanvasItem
        item={dreamItem()}
        dream={makeDream()}
        palette={PALETTE}
        selected={false}
        readOnly={false}
        onSelect={vi.fn()}
        onOpen={vi.fn()}
        onCommit={vi.fn()}
      />,
    );
    const group = container.querySelector('[data-konva="Group"]') as HTMLElement;
    expect(group.dataset['width']).toBe('256');
    expect(group.dataset['height']).toBe('300');
    expect(group.id).toBe('item-1');
  });

  it('desenha o cartão de sonho com título, selo e progresso', () => {
    renderItem(dreamItem());
    expect(screen.getByText('Casa de pedra com vista para o mar')).toBeInTheDocument();
    expect(screen.getByText('a caminho')).toBeInTheDocument();
    expect(screen.getByText('meta 40%')).toBeInTheDocument();
  });

  it('não desenha selo no sonho que ainda sonha', () => {
    renderItem(dreamItem(), makeDream({ status: 'dreaming', progress: [] }));
    expect(screen.queryByText('a caminho')).toBeNull();
    expect(screen.queryByText('meta 40%')).toBeNull();
  });

  it('desenha o selo "Marcar como realizado?" e abre o painel ao clicar nele', () => {
    const { onOpen } = renderItem(
      dreamItem(),
      makeDream({
        realizedSuggestion: { targetType: 'goal', targetId: 'goal-1', title: 'Juntar a entrada' },
      }),
    );
    const badge = screen.getByText('Marcar como realizado?');
    fireEvent.click(badge);
    expect(onOpen).toHaveBeenCalledWith('dream-1');
  });

  it('desenha a frase-título na serifa e a frase na cursiva', () => {
    renderItem(textItem());
    const title = screen.getByText('2027 é o ano da casa');
    expect(title).toHaveAttribute('data-font-size', '38');
    expect(title).toHaveAttribute('data-font-style', 'normal');
  });

  it('desenha a frase curta em itálico', () => {
    renderItem(textItem({ text: 'e o mar, sempre', textStyle: 'phrase', width: 250 }));
    const phrase = screen.getByText('e o mar, sempre');
    expect(phrase).toHaveAttribute('data-font-size', '21');
    expect(phrase).toHaveAttribute('data-font-style', 'italic');
  });

  it('desenha a imagem decorativa com o retângulo de apoio', () => {
    const { container } = render(
      <CanvasItem
        item={imageItem()}
        dream={null}
        palette={PALETTE}
        selected={false}
        readOnly={false}
        onSelect={vi.fn()}
        onOpen={vi.fn()}
        onCommit={vi.fn()}
      />,
    );
    expect(container.querySelectorAll('[data-konva="Rect"]').length).toBeGreaterThan(0);
  });

  it('abre o detalhe com clique duplo no cartão de sonho', () => {
    const { onOpen } = renderItem(dreamItem());
    fireEvent.doubleClick(screen.getByText('Casa de pedra com vista para o mar'));
    expect(onOpen).toHaveBeenCalledWith('dream-1');
  });

  it('seleciona com clique e soma com Shift', () => {
    const { onSelect } = renderItem(dreamItem());
    const group = screen.getByText('Casa de pedra com vista para o mar');
    fireEvent.click(group);
    fireEvent.click(group, { shiftKey: true });
    expect(onSelect).toHaveBeenNthCalledWith(1, 'item-1', false);
    expect(onSelect).toHaveBeenNthCalledWith(2, 'item-1', true);
  });

  it('não seleciona em modo de leitura, mas ainda abre o detalhe', () => {
    const { onOpen, onSelect } = renderItem(dreamItem(), makeDream(), { readOnly: true });
    const group = screen.getByText('Casa de pedra com vista para o mar');
    fireEvent.click(group);
    fireEvent.doubleClick(group);
    expect(onSelect).not.toHaveBeenCalled();
    expect(onOpen).toHaveBeenCalled();
  });
});
