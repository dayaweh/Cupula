import { LIMITS } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import {
  downloadDreamImage,
  dreamOpenverseImageUrl,
  dreamOpenverseThumbUrl,
  listDreamAppPhotos,
  searchDreamImages,
  uploadDreamImage,
} from './dream-images.ts';

function setup(): FakeApi {
  return new FakeApi().install();
}

function pair(fileName = 'foto.webp'): { file: File; thumb: File } {
  return {
    file: new File(['imagem'], fileName, { type: 'image/webp' }),
    thumb: new File(['miniatura'], `miniatura-${fileName}`, { type: 'image/webp' }),
  };
}

describe('cliente de Imagens: upload', () => {
  it('envia o par em multipart e devolve o par gravado', async () => {
    const api = setup();
    const { file, thumb } = pair();

    const par = await uploadDreamImage({
      ...pair(),
      file,
      thumb,
      cupolaId: null,
      source: 'upload',
    });

    expect(par.source).toBe('upload');
    expect(par.credit).toBeNull();
    expect(par.fileId).not.toBe(par.thumbFileId);
    expect(api.files.map((item) => item.id)).toContain(par.fileId);

    const call = api.callsTo('POST', '/dreams/images')[0];
    expect(call?.form?.get('scope')).toBe('personal');
    expect(call?.form?.get('source')).toBe('upload');
    expect(call?.form?.get('file')).toBeInstanceOf(File);
    expect(call?.form?.get('thumb')).toBeInstanceOf(File);
  });

  it('usa a cúpula como escopo', async () => {
    const api = setup();
    const cupola = api.addCupola('Casa');

    await uploadDreamImage({ ...pair(), cupolaId: cupola.id, source: 'app' });

    expect(api.callsTo('POST', '/dreams/images')[0]?.form?.get('scope')).toBe(cupola.id);
  });

  it('recusa imagem acima de 15 MiB e miniatura acima de 1 MiB', async () => {
    const api = setup();
    const send = (file: Blob, thumb: Blob) => {
      const form = new FormData();
      form.set('file', file, 'foto.webp');
      form.set('thumb', thumb, 'miniatura.webp');
      form.set('scope', 'personal');
      form.set('source', 'upload');
      return fetch('/api/v1/dreams/images', {
        method: 'POST',
        headers: { 'X-Cupula-Request': '1' },
        body: form,
      });
    };
    const { thumb, file } = pair();

    const grande = new File([new Uint8Array(LIMITS.dreamImageMaxBytes + 1)], 'grande.webp', {
      type: 'image/webp',
    });
    expect((await send(grande, thumb)).status).toBe(413);

    const miniaturaGrande = new File(
      [new Uint8Array(LIMITS.dreamThumbMaxBytes + 1)],
      'miniatura.webp',
      { type: 'image/webp' },
    );
    expect((await send(file, miniaturaGrande)).status).toBe(413);
    expect(api.files).toHaveLength(0);
  });

  it('upload do Openverse exige imagem da busca e devolve o crédito', async () => {
    setup();
    const busca = await searchDreamImages('farol');
    const primeira = busca.items[0];
    if (primeira === undefined) throw new Error('Busca vazia no fake.');

    const par = await uploadDreamImage({
      ...pair(),
      cupolaId: null,
      source: 'openverse',
      openverseId: primeira.id,
    });

    expect(par.source).toBe('openverse');
    expect(par.credit?.license).toBe(primeira.license);
    expect(par.credit?.creator).toBe(primeira.creator);
    expect(par.credit?.sourceId).toBe(primeira.id);

    await expect(
      uploadDreamImage({
        ...pair(),
        cupolaId: null,
        source: 'openverse',
        openverseId: '00000000-0000-7000-8000-999999999999',
      }),
    ).rejects.toMatchObject({ status: 404, code: 'not_found' });
  });
});

describe('cliente de Imagens: fotos do app', () => {
  it('lista fotos de viagens e anexos de notas que o usuário lê', async () => {
    const api = setup();
    const trip = api.addTravelTrip('Lisboa', { startDay: '2027-03-03', endDay: '2027-03-06' });
    api.addTravelPhoto(trip.id, { fileName: 'praca.jpg' });
    const page = api.addPage('Nota com foto');
    const meta = {
      id: api.id(),
      mime: 'image/jpeg',
      size: 2_048,
      sha256: 'a'.repeat(64),
      originalName: 'anexo.jpg',
      safeName: 'anexo.jpg',
      disposition: 'inline' as const,
      width: 1_200,
      height: 800,
      createdAt: api.now,
      updatedAt: api.now,
    };
    api.files.push(meta);
    api.attachments.push({ fileId: meta.id, pageId: page.id });

    const fotos = await listDreamAppPhotos();

    expect(fotos.items.map((item) => item.group)).toEqual(['travel', 'note']);
    expect(fotos.items[0]?.title).toBe('Lisboa');
    expect(fotos.items[1]?.title).toBe('Nota com foto');
    expect(fotos.nextCursor).toBeNull();
  });

  it('pagina as fotos do app', async () => {
    const api = setup();
    const trip = api.addTravelTrip('Lisboa');
    for (const name of ['a.jpg', 'b.jpg', 'c.jpg']) api.addTravelPhoto(trip.id, { fileName: name });

    const primeira = await listDreamAppPhotos({ limit: 2 });
    const segunda = await listDreamAppPhotos({
      limit: 2,
      ...(primeira.nextCursor === null ? {} : { cursor: primeira.nextCursor }),
    });

    expect(primeira.items).toHaveLength(2);
    expect(primeira.nextCursor).toBe('2');
    expect(segunda.items).toHaveLength(1);
  });
});

describe('cliente de Imagens: Openverse', () => {
  it('busca sem rede e devolve as licenças e a paginação', async () => {
    const api = setup();

    const primeira = await searchDreamImages('farol');
    const ultima = await searchDreamImages('farol', 5);

    expect(primeira.items).toHaveLength(3);
    expect(primeira.items.map((item) => item.license)).toEqual(['by', 'by-sa', 'cc0']);
    expect(primeira.page).toBe(1);
    expect(primeira.hasMore).toBe(true);
    expect(ultima.hasMore).toBe(false);
    expect(api.dreamOpenverseSearches).toBe(2);
  });

  it('recusa a busca com recursos online desligados sem chamar o Openverse', async () => {
    const api = setup();
    api.settings.online.enabled = false;

    await expect(searchDreamImages('farol')).rejects.toMatchObject({
      status: 409,
      code: 'invalid_state',
    });
    expect(api.dreamOpenverseSearches).toBe(0);
  });

  it('lê o cabeçalho do repasse quando a imagem cai para resolução menor', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = () =>
      Promise.resolve(
        new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { 'content-type': 'image/png', 'X-Dream-Image-Full-Size': '0' },
        }),
      );
    try {
      const download = await downloadDreamImage('/api/v1/dreams/openverse/x/image');

      expect(download.fullSize).toBe(false);
      expect(download.file.type).toBe('image/png');
    } finally {
      globalThis.fetch = original;
    }
  });

  it('trata o repasse sem o cabeçalho como imagem no tamanho cheio', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = () =>
      Promise.resolve(
        new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { 'content-type': 'image/png' },
        }),
      );
    try {
      const download = await downloadDreamImage('/api/v1/files/foto');

      expect(download.fullSize).toBe(true);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('monta as URLs do repasse e responde 409 desligado', async () => {
    const api = setup();
    const imageId = '11111111-1111-4111-8111-111111111111';

    expect(dreamOpenverseThumbUrl(imageId)).toBe(`/api/v1/dreams/openverse/${imageId}/thumb`);
    expect(dreamOpenverseImageUrl(imageId)).toBe(`/api/v1/dreams/openverse/${imageId}/image`);

    const thumb = await fetch(dreamOpenverseThumbUrl(imageId));
    expect(thumb.status).toBe(200);
    expect(thumb.headers.get('Content-Type')).toBe('image/png');

    const desconhecida = await fetch(
      dreamOpenverseThumbUrl('00000000-0000-7000-8000-999999999999'),
    );
    expect(desconhecida.status).toBe(404);

    api.settings.online.enabled = false;
    const desligada = await fetch(dreamOpenverseImageUrl(imageId));
    expect(desligada.status).toBe(409);
  });
});
