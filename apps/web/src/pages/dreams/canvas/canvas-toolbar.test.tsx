import type { Dream } from '@cupula/contracts';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../../app.tsx';
import { FakeApi } from '../../../test/fake-api.ts';
import { CanvasCardScopeProvider, useCanvasCardScope } from './canvas-scope.tsx';
import { CanvasToolbar } from './canvas-toolbar.tsx';

function setup(overrides: { hasDream?: boolean; dream?: Dream | null } = {}) {
  const actions = {
    onBringForward: vi.fn(),
    onSendBack: vi.fn(),
    onDelete: vi.fn(),
    onOpen: vi.fn(),
  };
  render(
    <CanvasToolbar
      hasDream={overrides.hasDream ?? true}
      position={{ x: 118, y: 292 }}
      {...actions}
    />,
  );
  return actions;
}

function SelectDream({ dream }: { readonly dream: Dream }) {
  const scope = useCanvasCardScope();
  useEffect(() => {
    scope?.setSelectedDream(dream);
  }, [scope, dream]);
  return null;
}

function setupWithDream(api: FakeApi) {
  const dream = api.addDream('Casa de pedra', { horizon: { kind: 'year', year: 2027 } });
  api.install();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <CanvasCardScopeProvider>
          <SelectDream dream={dream} />
          <CanvasToolbar
            hasDream
            position={{ x: 0, y: 0 }}
            onBringForward={vi.fn()}
            onSendBack={vi.fn()}
            onDelete={vi.fn()}
            onOpen={vi.fn()}
          />
        </CanvasCardScopeProvider>
      </MemoryRouter>
    </AppProviders>,
  );
  return { dream };
}

describe('mini-barra do item selecionado', () => {
  it('mostra as quatro ações do cartão de sonho', () => {
    setup();
    expect(screen.getByRole('toolbar', { name: 'Ações do item selecionado' })).toBeVisible();
    for (const name of ['Trazer para frente', 'Enviar para trás', 'Apagar', 'Abrir']) {
      expect(screen.getByRole('button', { name })).toBeVisible();
    }
  });

  it('sem sonho, não oferece Abrir', () => {
    setup({ hasDream: false });
    expect(screen.queryByRole('button', { name: 'Abrir' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Apagar' })).toBeVisible();
  });

  it('cada ação chama o seu comando', async () => {
    const user = userEvent.setup();
    const actions = setup();
    await user.click(screen.getByRole('button', { name: 'Trazer para frente' }));
    await user.click(screen.getByRole('button', { name: 'Enviar para trás' }));
    await user.click(screen.getByRole('button', { name: 'Apagar' }));
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    expect(actions.onBringForward).toHaveBeenCalledTimes(1);
    expect(actions.onSendBack).toHaveBeenCalledTimes(1);
    expect(actions.onDelete).toHaveBeenCalledTimes(1);
    expect(actions.onOpen).toHaveBeenCalledTimes(1);
  });

  it('fica em espaço de tela, na posição calculada', () => {
    setup();
    const toolbar = screen.getByRole('toolbar', { name: 'Ações do item selecionado' });
    expect(toolbar).toHaveStyle({ left: '118px', top: '292px' });
  });

  it('oferece o menu do cartão com Transformar em… e Ligar a…', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    setupWithDream(api);

    await user.click(await screen.findByRole('button', { name: 'Ações de Casa de pedra' }));
    expect(await screen.findByRole('menuitem', { name: 'Transformar em…' })).toBeVisible();
    expect(screen.getByRole('menuitem', { name: 'Ligar a…' })).toBeVisible();
  });
});
