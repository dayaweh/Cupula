import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../../app.tsx';
import { CanvasLazy } from './canvas-lazy.tsx';

vi.mock('./board-canvas.tsx', () => ({
  default: () => {
    throw new Error('canvas indisponível');
  },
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
    counts: { dreams: 1, items: 1 },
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

describe('falha ao desenhar a área livre', () => {
  it('mantém o link para o mosaico e avisa', async () => {
    const onShowMosaic = vi.fn();
    render(
      <AppProviders>
        <CanvasLazy
          board={makeBoard()}
          controller={makeController()}
          onShowMosaic={onShowMosaic}
          exportOpen={false}
          onExportOpenChange={vi.fn()}
        />
      </AppProviders>,
    );
    expect(await screen.findByText('Não foi possível carregar a área livre')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ver como mosaico' })).toBeVisible();
  });
});
