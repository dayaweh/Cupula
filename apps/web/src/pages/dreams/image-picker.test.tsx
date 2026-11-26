import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { DreamImagePair } from '@cupula/contracts';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { DreamBoardPage } from './dream-boards-page.tsx';
import { DreamDetailPage } from './dream-detail.tsx';
import { ImagePicker, type ImagePickerIo } from './image-picker.tsx';
import { RealizeDreamDialog } from './realize-dialog.tsx';

function fakeIo(overrides: Partial<ImagePickerIo> = {}): ImagePickerIo {
  return {
    reduce: vi.fn(() =>
      Promise.resolve({
        file: new File([new Uint8Array([1, 2, 3])], 'reduzida.webp', { type: 'image/webp' }),
        thumb: new File([new Uint8Array([4, 5])], 'reduzida-thumb.webp', { type: 'image/webp' }),
      }),
    ),
    download: vi.fn(() =>
      Promise.resolve({
        file: new File([new Uint8Array([6, 7])], 'baixada.png', { type: 'image/png' }),
        fullSize: true,
      }),
    ),
    ...overrides,
  };
}

function setup(
  api: FakeApi,
  io: ImagePickerIo = fakeIo(),
  onPicked?: (pair: DreamImagePair) => void,
) {
  api.install();
  const onOpenChange = vi.fn();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <ImagePicker
          open
          onOpenChange={onOpenChange}
          scope={null}
          io={io}
          {...(onPicked === undefined ? {} : { onPicked })}
        />
      </MemoryRouter>
    </AppProviders>,
  );
  return { onOpenChange };
}

describe('seletor de imagem', () => {
  it('mostra as três abas do seletor', async () => {
    const api = new FakeApi();
    setup(api);

    expect(await screen.findByRole('dialog', { name: 'Escolher imagem' })).toBeVisible();
    const tabs = screen.getByRole('tablist', { name: 'Fontes de imagem' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['Do computador', 'Fotos do app', 'Buscar online']);
    expect(screen.getByRole('tab', { name: 'Do computador' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByText('PNG, JPG ou WEBP — até 15 MB — reduzida a 2 560 px')).toBeVisible();
  });

  it('envia do computador com progresso e devolve o par', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const io = fakeIo();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slowIo: ImagePickerIo = {
      ...io,
      reduce: vi.fn(async () => {
        await gate;
        return {
          file: new File([new Uint8Array([1, 2, 3])], 'foto.webp', { type: 'image/webp' }),
          thumb: new File([new Uint8Array([4])], 'foto-thumb.webp', { type: 'image/webp' }),
        };
      }),
    };
    const picked: DreamImagePair[] = [];
    setup(api, slowIo, (pair) => picked.push(pair));

    const input = await screen.findByLabelText('Escolher do computador');
    await user.upload(
      input,
      new File([new Uint8Array([9, 9])], 'foto.jpg', { type: 'image/jpeg' }),
    );
    expect(await screen.findByText('Enviando imagem…')).toBeVisible();
    release();

    await waitFor(() => {
      expect(api.callsTo('POST', '/dreams/images')).toHaveLength(1);
    });
    const form = api.callsTo('POST', '/dreams/images')[0]?.form;
    expect(form?.get('source')).toBe('upload');
    expect(form?.get('scope')).toBe('personal');
    await waitFor(() => {
      expect(picked).toHaveLength(1);
    });
    expect(picked[0]?.source).toBe('upload');
    expect(picked[0]?.fileId).not.toBe('');
  });

  it('mostra a prévia da imagem escolhida antes de enviar', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const io: ImagePickerIo = {
      ...fakeIo(),
      reduce: async () => {
        await gate;
        return {
          file: new File([new Uint8Array([1])], 'foto.webp', { type: 'image/webp' }),
          thumb: new File([new Uint8Array([2])], 'foto-thumb.webp', { type: 'image/webp' }),
        };
      },
    };
    const hadCreate = 'createObjectURL' in URL;
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: () => 'blob:previa',
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => undefined });
    try {
      setup(api, io);
      const input = await screen.findByLabelText('Escolher do computador');
      await user.upload(input, new File([new Uint8Array([7])], 'foto.jpg', { type: 'image/jpeg' }));
      const preview = await screen.findByRole('img', { name: 'Prévia da imagem' });
      expect(preview).toHaveAttribute('src', 'blob:previa');
      release();
      await waitFor(() => {
        expect(api.callsTo('POST', '/dreams/images')).toHaveLength(1);
      });
    } finally {
      if (!hadCreate) {
        Reflect.deleteProperty(URL, 'createObjectURL');
      }
      Reflect.deleteProperty(URL, 'revokeObjectURL');
    }
  });

  it('aceita arrastar uma foto para a área tracejada', async () => {
    const api = new FakeApi();
    setup(api);

    const drop = (await screen.findByText('Arraste uma foto aqui')).closest('label') as HTMLElement;
    fireEvent.drop(drop, {
      dataTransfer: {
        files: [new File([new Uint8Array([5])], 'arrastada.png', { type: 'image/png' })],
      },
    });

    await waitFor(() => {
      expect(api.callsTo('POST', '/dreams/images')).toHaveLength(1);
    });
    expect(api.callsTo('POST', '/dreams/images')[0]?.form?.get('source')).toBe('upload');
  });

  it('recusa arquivo acima de 15 MiB com erro por arquivo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const io = fakeIo();
    setup(api, io);

    const input = await screen.findByLabelText('Escolher do computador');
    const big = new File([new Uint8Array([1])], 'enorme.jpg', { type: 'image/jpeg' });
    Object.defineProperty(big, 'size', { value: 16 * 1024 * 1024 });
    await user.upload(input, big);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'enorme.jpg: a imagem passa de 15 MB',
    );
    expect(io.reduce).not.toHaveBeenCalled();
    expect(api.callsTo('POST', '/dreams/images')).toHaveLength(0);
  });

  it('lista as fotos do app agrupadas e envia uma cópia', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = api.addTravelTrip('Lisboa 2027');
    const photo = api.addTravelPhoto(trip.id, { caption: 'Alfama' });
    const io = fakeIo();
    setup(api, io);

    await user.click(await screen.findByRole('tab', { name: 'Fotos do app' }));
    expect(await screen.findByRole('heading', { name: 'Viagens' })).toBeVisible();
    expect(screen.getByText('A foto é sempre copiada.')).toBeVisible();
    await user.click(await screen.findByRole('button', { name: 'Usar Lisboa 2027' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/dreams/images')).toHaveLength(1);
    });
    expect(io.download).toHaveBeenCalledWith(`/api/v1/files/${photo.fileId}`);
    expect(api.callsTo('POST', '/dreams/images')[0]?.form?.get('source')).toBe('app');
  });

  it('busca no Openverse com autor e licença em texto', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    setup(api);

    await user.click(await screen.findByRole('tab', { name: 'Buscar online' }));
    await user.type(await screen.findByLabelText('Buscar imagens'), 'farol{Enter}');

    const results = await screen.findByRole('list', { name: 'Resultados da busca' });
    expect(within(results).getAllByRole('listitem')).toHaveLength(3);
    const farol = within(results).getByText('Farol na costa').closest('li') as HTMLElement;
    expect(within(farol).getByText('Ana Prado')).toBeVisible();
    expect(within(farol).getByText('CC BY 4.0')).toBeVisible();
    expect(api.callsTo('GET', '/dreams/openverse')[0]?.query.get('q')).toBe('farol');
  });

  it('pede mais resultados até a página 5', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    setup(api);

    await user.click(await screen.findByRole('tab', { name: 'Buscar online' }));
    await user.type(await screen.findByLabelText('Buscar imagens'), 'mar{Enter}');
    await screen.findByText('Página 1 de 5');

    for (const page of [2, 3, 4]) {
      await user.click(screen.getByRole('button', { name: 'Mais resultados' }));
      expect(await screen.findByText(`Página ${String(page)} de 5`)).toBeVisible();
    }
    await user.click(screen.getByRole('button', { name: 'Mais resultados' }));
    expect(await screen.findByText('Página 5 de 5')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Mais resultados' })).toBeNull();
    expect(api.callsTo('GET', '/dreams/openverse').map((call) => call.query.get('page'))).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
    ]);
  });

  it('escolhe uma imagem online e envia com a fonte e o id', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const io = fakeIo();
    const picked: DreamImagePair[] = [];
    setup(api, io, (pair) => picked.push(pair));

    await user.click(await screen.findByRole('tab', { name: 'Buscar online' }));
    await user.type(await screen.findByLabelText('Buscar imagens'), 'farol{Enter}');
    await user.click(await screen.findByRole('button', { name: 'Usar Farol na costa' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/dreams/images')).toHaveLength(1);
    });
    expect(io.download).toHaveBeenCalledWith(
      '/api/v1/dreams/openverse/11111111-1111-4111-8111-111111111111/image',
    );
    const form = api.callsTo('POST', '/dreams/images')[0]?.form;
    expect(form?.get('source')).toBe('openverse');
    expect(form?.get('openverseId')).toBe('11111111-1111-4111-8111-111111111111');
    await waitFor(() => {
      expect(picked[0]?.source).toBe('openverse');
    });
    expect(picked[0]?.credit?.creator).toBe('Ana Prado');
  });

  it('avisa quando o repasse entrega a imagem em resolução menor', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const io = fakeIo({
      download: vi.fn(() =>
        Promise.resolve({
          file: new File([new Uint8Array([6, 7])], 'menor.png', { type: 'image/png' }),
          fullSize: false,
        }),
      ),
    });
    setup(api, io);

    await user.click(await screen.findByRole('tab', { name: 'Buscar online' }));
    await user.type(await screen.findByLabelText('Buscar imagens'), 'farol{Enter}');
    await user.click(await screen.findByRole('button', { name: 'Usar Farol na costa' }));

    expect(await screen.findByText('Imagem em resolução menor')).toBeVisible();
    await waitFor(() => {
      expect(api.callsTo('POST', '/dreams/images')).toHaveLength(1);
    });
  });

  it('com Recursos online desligado mostra o aviso e não busca', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.settings.online.enabled = false;
    setup(api);

    await user.click(await screen.findByRole('tab', { name: 'Buscar online' }));
    expect(await screen.findByText('Busca de imagens desligada nos Ajustes')).toBeVisible();
    expect(screen.getByText(/Recursos online/)).toBeVisible();
    expect(screen.queryByLabelText('Buscar imagens')).toBeNull();
    expect(api.callsTo('GET', '/dreams/openverse')).toHaveLength(0);
  });
});

describe('seletor ligado às telas da F2', () => {
  it('abre pelo botão Adicionar imagem do quadro', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const board = api.ensureMainDreamBoard();
    const dream = api.addDream('Casa de pedra');
    api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });
    api.install();
    render(
      <AppProviders initialStatus={api.status()}>
        <MemoryRouter initialEntries={[`/sonhos/quadros/${board.id}?visao=mosaico`]}>
          <Routes>
            <Route path="/sonhos/quadros/:boardId" element={<DreamBoardPage />} />
          </Routes>
        </MemoryRouter>
      </AppProviders>,
    );

    await user.click(await screen.findByRole('button', { name: 'Adicionar imagem' }));
    expect(await screen.findByRole('dialog', { name: 'Escolher imagem' })).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Do computador' })).toBeVisible();
  });

  it('abre pelo botão Escolher imagem do detalhe', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const dream = api.addDream('Casa de pedra');
    api.install();
    render(
      <AppProviders initialStatus={api.status()}>
        <MemoryRouter initialEntries={[`/sonhos/sonho/${dream.id}`]}>
          <Routes>
            <Route path="/sonhos/sonho/:dreamId" element={<DreamDetailPage />} />
          </Routes>
        </MemoryRouter>
      </AppProviders>,
    );

    await user.click(await screen.findByRole('button', { name: 'Escolher imagem' }));
    expect(await screen.findByRole('dialog', { name: 'Escolher imagem' })).toBeVisible();
  });

  it('abre pelo botão Escolher foto de marcar como realizado', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const dream = api.addDream('Casa de pedra');
    api.install();
    render(
      <AppProviders initialStatus={api.status()}>
        <MemoryRouter>
          <RealizeDreamDialog open onOpenChange={() => undefined} dream={dream} />
        </MemoryRouter>
      </AppProviders>,
    );

    await user.click(await screen.findByRole('button', { name: 'Escolher foto' }));
    expect(await screen.findByRole('dialog', { name: 'Escolher imagem' })).toBeVisible();
  });
});
