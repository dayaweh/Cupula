import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { DreamBoardDetail } from '@cupula/contracts';
import { AppProviders } from '../../app.tsx';
import { getDreamBoard } from '../../api/dream-boards.ts';
import { FakeApi } from '../../test/fake-api.ts';
import { BackgroundDialog } from './background-dialog.tsx';
import { DreamBoardPage } from './dream-boards-page.tsx';
import type { ImagePickerIo } from './image-picker.tsx';
import { Veil, veilAlpha } from './veil.tsx';

const pickerIo: ImagePickerIo = {
  reduce: () =>
    Promise.resolve({
      file: new File([new Uint8Array([1])], 'fundo.webp', { type: 'image/webp' }),
      thumb: new File([new Uint8Array([2])], 'fundo-thumb.webp', { type: 'image/webp' }),
    }),
  download: () =>
    Promise.resolve({
      file: new File([new Uint8Array([3])], 'baixada.png', { type: 'image/png' }),
      fullSize: true,
    }),
};

async function setupDialog(api: FakeApi, boardId: string) {
  api.install();
  const board = await getDreamBoard(boardId);
  const onOpenChange = vi.fn();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <BackgroundDialog
          open
          onOpenChange={onOpenChange}
          board={board}
          measure={() => Promise.resolve(0.5)}
          pickerIo={pickerIo}
        />
      </MemoryRouter>
    </AppProviders>,
  );
  return { board, onOpenChange };
}

function setupPage(api: FakeApi, boardId: string) {
  api.install();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[`/sonhos/quadros/${boardId}?visao=mosaico`]}>
        <Routes>
          <Route path="/sonhos/quadros/:boardId" element={<DreamBoardPage />} />
        </Routes>
      </MemoryRouter>
    </AppProviders>,
  );
}

function seed(api: FakeApi, options: { background?: DreamBoardDetail['background'] } = {}) {
  const board = api.ensureMainDreamBoard();
  if (options.background === 'image') {
    const fileId = api.id();
    const thumbFileId = api.id();
    const record = api.dreamBoards.find((item) => item.id === board.id);
    if (record !== undefined) {
      record.background = 'image';
      record.backgroundFileId = fileId;
      record.backgroundThumbFileId = thumbFileId;
    }
  }
  const dream = api.addDream('Casa de pedra');
  api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });
  return { board, dream };
}

describe('fundo do quadro', () => {
  it('mostra os quatro fundos prontos e "Sua imagem" marcando o atual', async () => {
    const api = new FakeApi();
    const seeded = seed(api);
    await setupDialog(api, seeded.board.id);

    const group = await screen.findByRole('radiogroup', { name: 'Fundo do quadro' });
    const options = within(group).getAllByRole('radio');
    expect(options.map((option) => option.textContent)).toEqual([
      'Papel',
      'Lavanda',
      'Céu da noite',
      'Névoa',
      'Sua imagem',
    ]);
    expect(within(group).getByRole('radio', { name: 'Papel' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('troca para o céu da noite', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seed(api);
    const { onOpenChange } = await setupDialog(api, seeded.board.id);

    await user.click(await screen.findByRole('radio', { name: 'Céu da noite' }));

    await waitFor(() => {
      expect(api.callsTo('PUT', `/dreams/boards/${seeded.board.id}/background`)).toHaveLength(1);
    });
    expect(api.callsTo('PUT', `/dreams/boards/${seeded.board.id}/background`)[0]?.body).toEqual({
      background: 'night',
    });
    expect(await screen.findByText('Fundo alterado')).toBeVisible();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('usa "Sua imagem" pelo seletor e grava o par com o fundo de imagem', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seed(api);
    await setupDialog(api, seeded.board.id);

    await user.click(await screen.findByRole('radio', { name: 'Sua imagem' }));
    const picker = await screen.findByRole('dialog', { name: 'Escolher imagem' });
    await user.upload(
      within(picker).getByLabelText('Escolher do computador'),
      new File([new Uint8Array([9])], 'minha-foto.jpg', { type: 'image/jpeg' }),
    );

    await waitFor(() => {
      expect(api.callsTo('PUT', `/dreams/boards/${seeded.board.id}/background`)).toHaveLength(1);
    });
    const body = api.callsTo('PUT', `/dreams/boards/${seeded.board.id}/background`)[0]?.body;
    expect(body).toMatchObject({ background: 'image' });
    const upload = (body as { upload?: { fileId: string; thumbFileId: string } }).upload;
    expect(upload?.fileId).not.toBe('');
    expect(upload?.thumbFileId).not.toBe('');
    expect(upload?.thumbFileId).not.toBe(upload?.fileId);
  });

  it('mostra a imagem de fundo do quadro com o véu de contraste', async () => {
    const api = new FakeApi();
    const seeded = seed(api, { background: 'image' });
    setupPage(api, seeded.board.id);

    expect(await screen.findByRole('img', { name: 'Fundo do quadro' })).toBeVisible();
    expect(screen.getByTestId('dream-veil')).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('véu de contraste', () => {
  it('calcula o alfa que leva o texto a 4,5:1', () => {
    expect(veilAlpha(0.5, 0.95)).toBe(0.66);
  });

  it('fica entre 0,35 e 0,7', () => {
    expect(veilAlpha(0.1, 0.95)).toBe(0.35);
    expect(veilAlpha(0.9, 0.95)).toBe(0.7);
  });

  it('desenha o véu com a opacidade calculada e sem conteúdo para o leitor de tela', () => {
    const { rerender } = render(<Veil meanLuminance={0.5} textLuminance={0.95} />);
    const veil = screen.getByTestId('dream-veil');
    expect(veil).toHaveAttribute('aria-hidden', 'true');
    expect(veil.style.opacity).toBe('0.66');

    rerender(<Veil meanLuminance={0.1} textLuminance={0.95} />);
    expect(screen.getByTestId('dream-veil').style.opacity).toBe('0.35');
  });
});
