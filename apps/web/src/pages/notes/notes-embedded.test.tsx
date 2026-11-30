import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { NotesPageView } from './index.ts';

const LAZY_TIMEOUT = 10_000;

function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

Range.prototype.getClientRects = emptyRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
Element.prototype.getClientRects = emptyRectList;
Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
document.elementFromPoint = () => null;

function renderView(api: FakeApi, element: ReactNode) {
  api.install();
  const router = createMemoryRouter([{ path: '/diario/:day', element }], {
    initialEntries: ['/diario/2026-11-30'],
  });
  return render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

describe('NotesPageView com página por prop', () => {
  it('abre a nota pelo pageId e mantém a árvore de Anotações', async () => {
    const api = new FakeApi();
    const page = api.addPage('Nota comum');
    renderView(api, <NotesPageView pageId={page.id} />);

    expect(
      await screen.findByRole('textbox', { name: 'Título da nota' }, { timeout: LAZY_TIMEOUT }),
    ).toHaveValue('Nota comum');
    expect(screen.getByRole('navigation', { name: 'Navegação das Anotações' })).toBeInTheDocument();
  });

  it('embutida, some com a árvore e com o título próprio', async () => {
    const api = new FakeApi();
    const page = api.addPage('Nota embutida');
    renderView(api, <NotesPageView pageId={page.id} embedded />);

    expect(
      await screen.findByRole('textbox', { name: 'Nota embutida' }, { timeout: LAZY_TIMEOUT }),
    ).toHaveAttribute('contenteditable', 'true');
    expect(screen.queryByRole('textbox', { name: 'Título da nota' })).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Navegação das Anotações' })).toBeNull();
  });
});
