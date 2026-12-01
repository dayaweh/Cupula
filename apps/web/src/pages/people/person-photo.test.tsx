import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { PersonForm } from './person-form.tsx';
import { cropPhotoSquare, validatePhotoFile } from './person-photo.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

let canvasWidth = 0;

beforeEach(() => {
  canvasWidth = 0;
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(() => Promise.resolve({ width: 800, height: 600, close: () => undefined })),
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
    this: HTMLCanvasElement,
    callback: BlobCallback,
  ) {
    canvasWidth = this.width;
    callback(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' }));
  });
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
});

function renderForm(api: FakeApi, personId?: string) {
  api.install();
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <PersonForm
          open
          onOpenChange={() => undefined}
          {...(personId === undefined ? {} : { personId })}
        />
      </MemoryRouter>
    </AppProviders>,
  );
  return { api, ...view };
}

function photoFile(type = 'image/png', size = 1_000): File {
  return new File([new Uint8Array(Math.max(1, size))], 'foto.png', { type });
}

describe('foto da pessoa', () => {
  it('recusa tipo fora da lista e arquivo acima de 5 MiB', () => {
    const text = photoFile('text/plain');
    expect(validatePhotoFile(text)).toBe('invalidType');
    const huge = photoFile('image/png', 5 * 1024 * 1024 + 1);
    expect(validatePhotoFile(huge)).toBe('tooLarge');
    expect(validatePhotoFile(photoFile('image/webp'))).toBe(null);
  });

  it('recorta em quadrado 512 no navegador', async () => {
    const blob = await cropPhotoSquare(photoFile(), {
      zoom: 2,
      horizontal: 0,
      vertical: 100,
    });
    expect(blob.type).toBe('image/webp');
    expect(canvasWidth).toBe(512);
  });

  it('avisa o tipo errado sem abrir o recorte', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    renderForm(api);

    const dialog = await screen.findByRole('dialog', { name: 'Nova pessoa' });
    fireEvent.change(within(dialog).getByLabelText('Enviar foto'), {
      target: { files: [photoFile('text/plain')] },
    });

    expect(await within(dialog).findByText('Use uma imagem PNG, JPG ou WEBP.')).toBeVisible();
    expect(screen.queryByRole('dialog', { name: 'Recortar foto' })).toBeNull();
  });

  it('recorta, envia e cria a pessoa já com a foto', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    renderForm(api);

    const dialog = await screen.findByRole('dialog', { name: 'Nova pessoa' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Helena Prado');
    await user.upload(within(dialog).getByLabelText('Enviar foto'), photoFile());

    const crop = await screen.findByRole('dialog', { name: 'Recortar foto' });
    await user.click(within(crop).getByRole('button', { name: 'Usar foto' }));

    await user.click(within(dialog).getByRole('button', { name: 'Criar pessoa' }));

    await waitFor(() => {
      expect(api.people).toHaveLength(1);
      expect(api.people[0]?.photoFileId).not.toBeNull();
    });
    const uploadCalls = api.calls.filter(
      (call) => call.method === 'PUT' && call.path.endsWith('/photo'),
    );
    expect(uploadCalls).toHaveLength(1);
    const sent = uploadCalls[0]?.form?.get('file');
    expect(sent).toBeInstanceOf(File);
    expect((sent as File).type).toBe('image/webp');
  });

  it('remove a foto da pessoa com a revisão atual', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado', { photoFileId: api.id() });
    renderForm(api, helena.id);

    const dialog = await screen.findByRole('dialog', { name: 'Editar pessoa' });
    await user.click(await within(dialog).findByRole('button', { name: 'Remover foto' }));

    await waitFor(() => {
      expect(api.callsTo('DELETE', `/people/${helena.id}/photo`)).toHaveLength(1);
    });
    expect(api.callsTo('DELETE', `/people/${helena.id}/photo`)[0]?.query.get('baseRevision')).toBe(
      '1',
    );
    expect(await screen.findByText('Foto removida')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Desfazer' })).toBeNull();
    await user.click(
      await within(dialog).findByRole('button', { name: 'Desfazer remoção da foto' }),
    );
    await waitFor(() => {
      expect(api.people.find((item) => item.id === helena.id)?.photoFileId).not.toBeNull();
    });
    expect(await within(dialog).findByRole('button', { name: 'Remover foto' })).toBeVisible();
  });
});
