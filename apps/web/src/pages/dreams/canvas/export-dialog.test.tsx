import type { Dream, DreamBoardDetail } from '@cupula/contracts';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ExportDialog } from './export-dialog.tsx';

function makeDream(overrides: Partial<Dream> = {}): Dream {
  return {
    id: 'dream-1',
    title: 'Casa de pedra',
    phrase: null,
    cupolaId: null,
    myRole: null,
    status: 'dreaming',
    horizon: { kind: 'year', year: 2027, day: null },
    image: null,
    credit: {
      creator: 'Ana Lima',
      creatorUrl: null,
      license: 'by',
      licenseVersion: '4.0',
      licenseUrl: null,
      landingUrl: null,
      sourceId: 'source-1',
    },
    lifeAreaId: null,
    tagIds: [],
    page: null,
    boardIds: ['board-1'],
    progress: [],
    realizedSuggestion: null,
    realized: null,
    position: 0,
    revision: 1,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

function makeBoard(): DreamBoardDetail {
  return {
    id: 'board-1',
    name: 'Meu quadro',
    cupolaId: null,
    myRole: null,
    isMain: true,
    background: 'paper',
    backgroundImage: null,
    layoutRevision: 3,
    position: 0,
    counts: { dreams: 1, items: 1 },
    revision: 1,
    items: [
      {
        id: 'item-1',
        kind: 'dream',
        dreamId: 'dream-1',
        x: 0,
        y: 0,
        width: 256,
        height: 300,
        rotation: 0,
        z: 1,
        mosaicPosition: 0,
        revision: 1,
      },
    ],
    dreams: [makeDream()],
  };
}

const BOUNDS = { x: 0, y: 0, width: 1_308, height: 768 };

function setup(
  options: { readOnly?: boolean; board?: DreamBoardDetail; bounds?: typeof BOUNDS } = {},
) {
  const onExport = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <ExportDialog
      open
      onOpenChange={onOpenChange}
      board={options.board ?? makeBoard()}
      bounds={options.bounds ?? BOUNDS}
      readOnly={options.readOnly ?? false}
      onExport={onExport}
    />,
  );
  return { onExport, onOpenChange };
}

describe('diálogo de exportar', () => {
  it('oferece o quadro inteiro com o tamanho estimado', () => {
    setup();
    const dialog = screen.getByRole('dialog', { name: 'Exportar o quadro' });
    expect(dialog).toBeVisible();
    expect(screen.getByText('Quadro inteiro')).toBeVisible();
    expect(screen.getAllByText('≈ 4308 × 2688 px').length).toBeGreaterThan(0);
    expect(screen.getByText('Nada é enviado ao servidor.')).toBeVisible();
  });

  it('troca para papel de parede 9:16 e mostra a medida', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('radio', { name: 'Papel de parede' }));
    await user.click(screen.getByRole('radio', { name: /^9:16/ }));
    expect(screen.getAllByText('2160 × 3840 px').length).toBeGreaterThan(0);
  });

  it('mostra o rodapé de crédito do Openverse na prévia', () => {
    setup();
    expect(screen.getByText(/Imagens: Ana Lima \(CC BY 4.0\)/)).toBeVisible();
  });

  it('no papel de parede, o rodapé só lista o crédito do que cruza o recorte', async () => {
    const user = userEvent.setup();
    const creditOf = (creator: string) => ({
      creator,
      creatorUrl: null,
      license: 'by' as const,
      licenseVersion: '4.0',
      licenseUrl: null,
      landingUrl: null,
      sourceId: 'source-1',
    });
    const board: DreamBoardDetail = {
      ...makeBoard(),
      items: [
        {
          id: 'item-a',
          kind: 'dream',
          dreamId: 'dream-a',
          x: 520,
          y: 0,
          width: 240,
          height: 180,
          rotation: 0,
          z: 1,
          mosaicPosition: 0,
          revision: 1,
        },
        {
          id: 'item-b',
          kind: 'dream',
          dreamId: 'dream-b',
          x: 900,
          y: 0,
          width: 240,
          height: 180,
          rotation: 0,
          z: 2,
          mosaicPosition: 1,
          revision: 1,
        },
      ],
      dreams: [
        makeDream({ id: 'dream-a', credit: creditOf('Ana Lima') }),
        makeDream({ id: 'dream-b', credit: creditOf('Tomás Reis') }),
      ],
    };
    setup({ board, bounds: { x: 0, y: 0, width: 1_200, height: 300 } });

    expect(screen.getByText(/Ana Lima/)).toBeVisible();
    expect(screen.getByText(/Tomás Reis/)).toBeVisible();

    await user.click(screen.getByRole('radio', { name: 'Papel de parede' }));
    await user.click(screen.getByRole('radio', { name: /^9:16/ }));
    expect(screen.getByText(/Ana Lima/)).toBeVisible();
    expect(screen.queryByText(/Tomás Reis/)).toBeNull();
  });

  it('baixa o quadro inteiro com a área calculada', async () => {
    const user = userEvent.setup();
    const { onExport } = setup();
    await user.click(screen.getByRole('button', { name: 'Baixar PNG' }));
    expect(onExport).toHaveBeenCalledWith({ mode: 'board', crop: null });
  });

  it('baixa o papel de parede 9:16 com o recorte centralizado', async () => {
    const user = userEvent.setup();
    const { onExport } = setup();
    await user.click(screen.getByRole('radio', { name: 'Papel de parede' }));
    await user.click(screen.getByRole('radio', { name: /^9:16/ }));
    await user.click(screen.getByRole('button', { name: 'Baixar PNG' }));
    const call = onExport.mock.calls[0]?.[0] as {
      mode: string;
      ratio: string;
      crop: { x: number };
    };
    expect(call.mode).toBe('wallpaper');
    expect(call.ratio).toBe('9:16');
    expect(call.crop.x).toBeCloseTo(438);
  });

  it('no celular o recorte fica centralizado e sem arrastar', async () => {
    const user = userEvent.setup();
    setup({ readOnly: true });
    await user.click(screen.getByRole('radio', { name: 'Papel de parede' }));
    expect(screen.getByText('No celular o recorte fica centralizado.')).toBeVisible();
    expect(screen.queryByLabelText('Recorte')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Baixar PNG' }));
  });
});
