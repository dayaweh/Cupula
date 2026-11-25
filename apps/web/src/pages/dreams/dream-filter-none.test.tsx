import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { listDreams } from '../../api/dreams.ts';
import { FakeApi } from '../../test/fake-api.ts';
import { DreamLibraryPage } from './dream-library.tsx';

function seed(api: FakeApi) {
  const board = api.ensureMainDreamBoard();
  const inBoard = api.addDream('Casa de pedra com vista para o mar');
  const loose = api.addDream('Aprender a velejar');
  api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: inBoard.id });
  return { board, inBoard, loose };
}

function renderLibrary(api: FakeApi) {
  api.install();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={['/sonhos/todos']}>
        <DreamLibraryPage />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('filtro "em nenhum quadro"', () => {
  it('pede boardId=none à API em vez de filtrar no cliente', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seed(api);
    renderLibrary(api);

    await screen.findByRole('link', { name: 'Casa de pedra com vista para o mar' });
    await user.selectOptions(screen.getByLabelText('Quadro'), 'none');

    await waitFor(() => {
      const last = api.callsTo('GET', '/dreams').at(-1);
      expect(last?.query.get('boardId')).toBe('none');
    });
    expect(screen.getByRole('link', { name: 'Aprender a velejar' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Casa de pedra com vista para o mar' })).toBeNull();
    expect(seeded.loose.id).not.toBe(seeded.inBoard.id);
  });

  it('a fake-api devolve só os sonhos sem item vivo em quadro', async () => {
    const api = new FakeApi();
    const seeded = seed(api);
    api.install();

    const list = await listDreams({ boardId: 'none' });
    expect(list.items.map((dream) => dream.id)).toEqual([seeded.loose.id]);
  });
});
