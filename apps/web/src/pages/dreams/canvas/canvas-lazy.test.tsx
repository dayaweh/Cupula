import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../../app.tsx';
import { CanvasLazy } from './canvas-lazy.tsx';

vi.mock('./board-canvas.tsx', () => ({
  default: () => <section data-testid="board-canvas" />,
}));

function makeBoard() {
  return {
    id: 'board-1',
    name: 'Meu quadro',
    cupolaId: null,
    myRole: null,
    isMain: true,
    background: 'paper' as const,
    backgroundImage: null,
    layoutRevision: 1,
    position: 0,
    counts: { dreams: 0, items: 0 },
    revision: 1,
    items: [],
    dreams: [],
  };
}

function makeController() {
  return {
    items: [],
    selectedIds: [],
    canUndo: false,
    canRedo: false,
    readOnly: false,
    announcement: null,
    transform: { zoom: 1, pan: { x: 0, y: 0 } },
    select: vi.fn(),
    clearSelection: vi.fn(),
    commit: vi.fn(),
    nudge: vi.fn(),
    rotate: vi.fn(),
    resize: vi.fn(),
    bringForward: vi.fn(),
    sendBack: vi.fn(),
    removeSelected: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    setZoom: vi.fn(),
    setPan: vi.fn(),
    nextGeometry: vi.fn(),
    announce: vi.fn(),
  };
}

describe('carregamento preguiçoso da área livre', () => {
  it('espera as fontes antes do primeiro desenho', async () => {
    let resolveFonts: () => void = () => undefined;
    const ready = new Promise<void>((resolve) => {
      resolveFonts = resolve;
    });
    Object.defineProperty(document, 'fonts', { value: { ready }, configurable: true });
    render(
      <AppProviders>
        <CanvasLazy
          board={makeBoard()}
          controller={makeController()}
          onShowMosaic={vi.fn()}
          exportOpen={false}
          onExportOpenChange={vi.fn()}
        />
      </AppProviders>,
    );
    expect(screen.getByText('Carregando a área livre')).toBeVisible();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByTestId('board-canvas')).toBeNull();
    resolveFonts();
    expect(await screen.findByTestId('board-canvas')).toBeVisible();
  });

  it('sem a API de fontes, desenha direto', async () => {
    Object.defineProperty(document, 'fonts', { value: undefined, configurable: true });
    render(
      <AppProviders>
        <CanvasLazy
          board={makeBoard()}
          controller={makeController()}
          onShowMosaic={vi.fn()}
          exportOpen={false}
          onExportOpenChange={vi.fn()}
        />
      </AppProviders>,
    );
    expect(await screen.findByTestId('board-canvas')).toBeVisible();
  });
});
