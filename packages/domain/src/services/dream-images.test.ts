import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIMITS } from '@cupula/contracts';
import { attachments, newId, pages, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import {
  ForbiddenError,
  InvalidStateError,
  NotFoundError,
  PayloadTooLargeError,
  ValidationError,
} from '../errors.ts';
import { ExternalError } from '../external/http.ts';
import type { ImageSearchClient } from '../external/types.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import {
  createFakeImageSearchClient,
  FAKE_OPENVERSE_BY,
  FAKE_OPENVERSE_CC0,
  FAKE_OPENVERSE_MATURE,
  FAKE_OPENVERSE_PNG,
} from '../test-support/dreams-fake-openverse.ts';
import type { FakeImageSearchClient } from '../test-support/dreams-fake-openverse.ts';
import { createCupolasService } from './cupolas.ts';
import type { CupolasService } from './cupolas.ts';
import { createDreamImagesService } from './dream-images.ts';
import type { DreamImagesService } from './dream-images.ts';
import { createFilesService } from './files.ts';
import type { FilesService } from './files.ts';
import { createPagesService } from './pages.ts';
import type { PagesService } from './pages.ts';
import { createSettingsService } from './settings.ts';
import type { SettingsService } from './settings.ts';
import { createTravelPhotosService } from './travel-photos.ts';
import type { TravelPhotosService } from './travel-photos.ts';
import { createTravelTripsService } from './travel-trips.ts';
import type { TravelTripsService } from './travel-trips.ts';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngWithSize(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(24);
  PNG_SIGNATURE.copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12, 'latin1');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

interface Fixture {
  readonly env: OpenVault;
  readonly handle: DatabaseHandle;
  readonly core: Core;
  readonly ctx: Ctx;
  readonly fake: FakeImageSearchClient;
  readonly images: DreamImagesService;
  readonly files: FilesService;
  readonly pages: PagesService;
  readonly cupolas: CupolasService;
  readonly settings: SettingsService;
  readonly trips: TravelTripsService;
  readonly photos: TravelPhotosService;
}

let fixture: Fixture;

async function openFixture(): Promise<Fixture> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-sonhos-teste')),
    filesKey: Buffer.alloc(32, 117),
    dbKey: Buffer.alloc(32, 118),
    logger: silentLogger,
    now: env.clock.now,
  });
  const fake = createFakeImageSearchClient();
  return {
    env,
    handle,
    core,
    ctx: env.ctx,
    fake,
    images: createDreamImagesService(core, {
      client: fake.client,
      wait: () => Promise.resolve(),
    }),
    files: createFilesService(core),
    pages: createPagesService(core),
    cupolas: createCupolasService(core),
    settings: createSettingsService(core),
    trips: createTravelTripsService(core),
    photos: createTravelPhotosService(core),
  };
}

beforeEach(async () => {
  fixture = await openFixture();
});

afterEach(() => {
  fixture.handle.close();
  cleanup();
});

function syntheticUser(displayName: string): Ctx {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return userCtx(id, 'req-outra-pessoa', fixture.env.clock.now);
}

function personal(): { cupolaId: null } {
  return { cupolaId: null };
}

describe('imagens do sonho: cópia entre escopos (2.12)', () => {
  it('recifra o par com ids novos no dono do destino e deixa o original intacto', async () => {
    const original = await fixture.images.upload(
      fixture.ctx,
      personal(),
      PNG,
      pngWithSize(40, 30),
      'upload',
    );
    const cupolaId = fixture.cupolas.create(fixture.ctx, { name: 'Casa' }).id;
    const editor = syntheticUser('Edu Editor');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, editor.userId, 'editor');

    const copy = await fixture.images.copyPair(editor, original, { cupolaId });
    expect(copy.fileId).not.toBe(original.fileId);
    expect(copy.thumbFileId).not.toBe(original.thumbFileId);

    const copiedMain = await fixture.files.getContent(editor, copy.fileId);
    expect(copiedMain.bytes.equals(PNG)).toBe(true);
    const copiedThumb = await fixture.files.getContent(editor, copy.thumbFileId);
    expect(copiedThumb.bytes.equals(pngWithSize(40, 30))).toBe(true);

    const originalBlob = await fixture.core.fileStore.get(original.fileId);
    const copyBlob = await fixture.core.fileStore.get(copy.fileId);
    expect(copyBlob.equals(originalBlob)).toBe(false);
    expect(() => fixture.files.getMeta(fixture.ctx, copy.fileId)).toThrow(NotFoundError);

    await expect(fixture.files.getContent(fixture.ctx, original.fileId)).resolves.toMatchObject({
      mime: 'image/png',
    });
  });

  it('copia de cúpula para pessoal no dono de quem copiou e exige editor no destino', async () => {
    const cupolaId = fixture.cupolas.create(fixture.ctx, { name: 'Casa' }).id;
    const editor = syntheticUser('Edu Editor');
    const viewer = syntheticUser('Vera Viewer');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, editor.userId, 'editor');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, viewer.userId, 'viewer');
    const shared = await fixture.images.upload(fixture.ctx, { cupolaId }, PNG, PNG, 'upload');

    const copy = await fixture.images.copyPair(editor, shared, personal());
    const content = await fixture.files.getContent(editor, copy.fileId);
    expect(content.bytes.equals(PNG)).toBe(true);

    await expect(fixture.images.copyPair(viewer, shared, { cupolaId })).rejects.toThrow(
      ForbiddenError,
    );
    await expect(
      fixture.images.copyPair(
        syntheticUser('De fora'),
        { fileId: newId(), thumbFileId: newId() },
        { cupolaId },
      ),
    ).rejects.toThrow(NotFoundError);
  });
});

describe('imagens do sonho: fotos do app (4.5 e 2.10)', () => {
  async function notePhoto(
    title: string,
    ctx: Ctx = fixture.ctx,
    cupolaId: string | null = null,
    bytes: Buffer = PNG,
  ): Promise<string> {
    const page = fixture.pages.create(ctx, { title });
    if (cupolaId !== null) {
      fixture.handle.db
        .update(pages)
        .set({ cupolaId, parentId: null })
        .where(eq(pages.id, page.id))
        .run();
    }
    const meta = await fixture.files.upload(ctx, { bytes, originalName: 'anexo.png' });
    const now = fixture.env.clock.now();
    fixture.handle.db
      .insert(attachments)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        fileId: meta.id,
        entityType: 'page',
        entityId: page.id,
        position: 0,
      })
      .run();
    return meta.id;
  }

  it('lista a galeria das viagens e os anexos de imagem das notas legíveis', async () => {
    const tripId = fixture.trips.create(fixture.ctx, {
      name: 'Lisboa 2027',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    }).id;
    const photo = await fixture.photos.upload(fixture.ctx, tripId, PNG, 'praia.png');
    const noteFile = await notePhoto('Reforma da cozinha');

    const list = fixture.images.appPhotos(fixture.ctx, { limit: 10 });
    expect(list.items).toHaveLength(2);
    expect(list.items).toEqual(
      expect.arrayContaining([
        {
          fileId: photo.fileId,
          thumbFileId: photo.fileId,
          group: 'travel',
          title: 'Lisboa 2027',
        },
        {
          fileId: noteFile,
          thumbFileId: noteFile,
          group: 'note',
          title: 'Reforma da cozinha',
        },
      ]),
    );
    expect(list.nextCursor).toBeNull();
  });

  it('não devolve foto de nota que não é imagem nem de escopo que o usuário não lê', async () => {
    const cupolaId = fixture.cupolas.create(fixture.ctx, { name: 'Casa' }).id;
    const editor = syntheticUser('Edu Editor');
    const viewer = syntheticUser('Vera Viewer');
    const outsider = syntheticUser('De fora');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, editor.userId, 'editor');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, viewer.userId, 'viewer');

    const sharedTrip = fixture.trips.create(fixture.ctx, {
      name: 'Serra da Canastra',
      cupolaId,
      startDay: '2027-07-01',
      endDay: '2027-07-05',
    }).id;
    const sharedPhoto = await fixture.photos.upload(fixture.ctx, sharedTrip, PNG, 'serra.png');
    const sharedNote = await notePhoto('Casa da praia', fixture.ctx, cupolaId);
    const personalPhoto = await fixture.photos.upload(
      editor,
      fixture.trips.create(editor, {
        name: 'Sozinho',
        startDay: '2027-01-01',
        endDay: '2027-01-02',
      }).id,
      PNG,
      'eu.png',
    );
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
    const notImage = await notePhoto('Contrato', fixture.ctx, null, pdf);

    const ownerList = fixture.images.appPhotos(fixture.ctx, { limit: 20 });
    expect(ownerList.items.map((item) => item.fileId)).toEqual(
      expect.arrayContaining([sharedPhoto.fileId, sharedNote]),
    );
    expect(ownerList.items.map((item) => item.fileId)).not.toContain(personalPhoto.fileId);
    expect(ownerList.items.map((item) => item.fileId)).not.toContain(notImage);

    const viewerList = fixture.images.appPhotos(viewer, { limit: 20 });
    expect(viewerList.items.map((item) => item.fileId)).toEqual(
      expect.arrayContaining([sharedPhoto.fileId, sharedNote]),
    );
    expect(viewerList.items.map((item) => item.fileId)).not.toContain(personalPhoto.fileId);

    const outsiderList = fixture.images.appPhotos(outsider, { limit: 20 });
    expect(outsiderList.items).toEqual([]);
  });

  it('pagina por cursor, do mais novo para o mais antigo', async () => {
    const tripId = fixture.trips.create(fixture.ctx, {
      name: 'Patagônia',
      startDay: '2027-11-01',
      endDay: '2027-11-20',
    }).id;
    const first = await fixture.photos.upload(fixture.ctx, tripId, PNG, 'a.png');
    fixture.env.clock.advance(1_000);
    const second = await fixture.photos.upload(fixture.ctx, tripId, PNG, 'b.png');
    fixture.env.clock.advance(1_000);
    const third = await fixture.photos.upload(fixture.ctx, tripId, PNG, 'c.png');
    const fourth = await fixture.photos.upload(fixture.ctx, tripId, PNG, 'd.png');
    const tied = [third.fileId, fourth.fileId].sort().reverse();

    const pageOne = fixture.images.appPhotos(fixture.ctx, { limit: 2 });
    expect(pageOne.items.map((item) => item.fileId)).toEqual(tied);
    expect(pageOne.nextCursor).not.toBeNull();

    const pageTwo = fixture.images.appPhotos(fixture.ctx, {
      limit: 2,
      cursor: pageOne.nextCursor ?? '',
    });
    expect(pageTwo.items.map((item) => item.fileId)).toEqual([second.fileId, first.fileId]);
    expect(pageTwo.nextCursor).toBeNull();
  });
});

describe('imagens do sonho: busca no Openverse (4.5 e 2.11)', () => {
  it('filtra mature e licença fora da lista, corta em 20 e devolve a página', async () => {
    const result = await fixture.images.search(fixture.ctx, '  farol  ', 1);
    expect(fixture.fake.searches).toEqual([{ term: 'farol', page: 1 }]);
    expect(result.page).toBe(1);
    expect(result.hasMore).toBe(true);
    expect(result.items.map((item) => item.license)).toEqual(['by', 'cc0', 'by-sa']);
    expect(result.items.map((item) => item.id)).toEqual([
      FAKE_OPENVERSE_BY,
      FAKE_OPENVERSE_CC0,
      '0f0a1f5e-0a70-4a2b-9e51-0e8a3f0fa003',
    ]);

    const second = await fixture.images.search(fixture.ctx, 'farol', 2);
    expect(second.page).toBe(2);
    expect(second.hasMore).toBe(false);
  });

  it('guarda no cache por 24 h, por termo normalizado e por usuário', async () => {
    await fixture.images.search(fixture.ctx, 'Farol', 1);
    await fixture.images.search(fixture.ctx, '  FAROL ', 1);
    expect(fixture.fake.callCount()).toBe(1);

    await fixture.images.search(syntheticUser('Outra Pessoa'), 'farol', 1);
    expect(fixture.fake.callCount()).toBe(2);

    fixture.env.clock.advance(24 * 60 * 60 * 1_000 + 1);
    await fixture.images.search(fixture.ctx, 'farol', 1);
    expect(fixture.fake.callCount()).toBe(3);
  });

  it('guarda no máximo 200 buscas e descarta a mais antiga', async () => {
    const fake = createFakeImageSearchClient();
    const service = createDreamImagesService(fixture.core, {
      client: fake.client,
      wait: () => Promise.resolve(),
    });
    for (let index = 0; index < 201; index += 1) {
      await service.search(fixture.ctx, `termo ${String(index)}`, 1);
    }
    expect(fake.callCount()).toBe(201);
    await service.search(fixture.ctx, 'termo 0', 1);
    expect(fake.callCount()).toBe(202);
    await service.search(fixture.ctx, 'termo 200', 1);
    expect(fake.callCount()).toBe(202);
  });

  it('recusa termo inválido e página fora de 1 a 5 antes de chamar o Openverse', async () => {
    for (const term of ['', 'a'.repeat(121), 'farol\ncosta', 'farol <b>']) {
      await expect(fixture.images.search(fixture.ctx, term, 1)).rejects.toBeInstanceOf(
        ValidationError,
      );
    }
    await expect(fixture.images.search(fixture.ctx, 'farol', 0)).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(fixture.images.search(fixture.ctx, 'farol', 6)).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(fixture.fake.callCount()).toBe(0);
  });

  it('propaga a falha do Openverse sem esconder o código', async () => {
    const failing = createFakeImageSearchClient({ fail: 'rate_limited' });
    const service = createDreamImagesService(fixture.core, {
      client: failing.client,
      wait: () => Promise.resolve(),
    });
    await expect(service.search(fixture.ctx, 'farol', 1)).rejects.toMatchObject({
      code: 'rate_limited',
    });
    await expect(service.search(fixture.ctx, 'farol', 1)).rejects.toMatchObject({
      code: 'rate_limited',
    });
    expect(failing.searches).toHaveLength(2);
  });
});

describe('imagens do sonho: repasse fechado ao cache (2.11 e 6.10)', () => {
  it('serve miniatura e original só do id que veio da busca do usuário', async () => {
    await fixture.images.search(fixture.ctx, 'farol', 1);

    const thumb = await fixture.images.proxyThumb(fixture.ctx, FAKE_OPENVERSE_BY);
    expect(thumb.mime).toBe('image/png');
    expect(thumb.bytes.equals(Buffer.from(FAKE_OPENVERSE_PNG))).toBe(true);
    expect(thumb.fullSize).toBe(false);

    const full = await fixture.images.proxyImage(fixture.ctx, FAKE_OPENVERSE_BY);
    expect(full.fullSize).toBe(true);
    expect(fixture.fake.thumbs).toEqual([
      { id: FAKE_OPENVERSE_BY, fullSize: false },
      { id: FAKE_OPENVERSE_BY, fullSize: true },
    ]);
  });

  it('responde 404 para id desconhecido, de outra pessoa, vencido ou malformado', async () => {
    const other = syntheticUser('Outra Pessoa');
    await fixture.images.search(fixture.ctx, 'farol', 1);

    expect(fixture.fake.callCount()).toBe(1);
    await expect(fixture.images.proxyThumb(other, FAKE_OPENVERSE_BY)).rejects.toThrow(
      NotFoundError,
    );
    await expect(fixture.images.proxyImage(fixture.ctx, newId())).rejects.toThrow(NotFoundError);
    await expect(fixture.images.proxyThumb(fixture.ctx, 'não-é-uuid')).rejects.toThrow(
      NotFoundError,
    );
    await expect(fixture.images.proxyThumb(fixture.ctx, FAKE_OPENVERSE_MATURE)).rejects.toThrow(
      NotFoundError,
    );
    expect(fixture.fake.thumbs).toHaveLength(0);

    fixture.env.clock.advance(24 * 60 * 60 * 1_000 + 1);
    await expect(fixture.images.proxyThumb(fixture.ctx, FAKE_OPENVERSE_BY)).rejects.toThrow(
      NotFoundError,
    );
    expect(fixture.fake.thumbs).toHaveLength(0);
  });

  it('recusa resposta que não é raster, acima do teto ou que falha', async () => {
    const svg = createFakeImageSearchClient({
      asset: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
    });
    const svgService = createDreamImagesService(fixture.core, {
      client: svg.client,
      wait: () => Promise.resolve(),
    });
    await svgService.search(fixture.ctx, 'farol', 1);
    await expect(svgService.proxyThumb(fixture.ctx, FAKE_OPENVERSE_BY)).rejects.toMatchObject({
      code: 'network',
    });

    const huge = createFakeImageSearchClient({
      asset: Buffer.alloc(LIMITS.dreamImageMaxBytes + 1, 0x41),
    });
    const hugeService = createDreamImagesService(fixture.core, {
      client: huge.client,
      wait: () => Promise.resolve(),
    });
    await hugeService.search(fixture.ctx, 'farol', 1);
    await expect(hugeService.proxyImage(fixture.ctx, FAKE_OPENVERSE_BY)).rejects.toMatchObject({
      code: 'network',
    });

    const failing = createFakeImageSearchClient({ fail: 'network' });
    const failingService = createDreamImagesService(fixture.core, {
      client: failing.client,
      wait: () => Promise.resolve(),
    });
    await failingService.search(fixture.ctx, 'farol', 1).catch(() => undefined);
    await expect(failingService.proxyThumb(fixture.ctx, FAKE_OPENVERSE_BY)).rejects.toThrow(
      NotFoundError,
    );
  });

  it('a imagem do crédito também vence em 24 h', async () => {
    await fixture.images.search(fixture.ctx, 'farol', 1);
    fixture.env.clock.advance(24 * 60 * 60 * 1_000 + 1);
    await expect(
      fixture.images.upload(
        fixture.ctx,
        personal(),
        FAKE_OPENVERSE_PNG,
        FAKE_OPENVERSE_PNG,
        'openverse',
        FAKE_OPENVERSE_BY,
      ),
    ).rejects.toThrow(NotFoundError);
  });
});

describe('imagens do sonho: fila de 1 por segundo e recursos desligados (2.11)', () => {
  it('espera um segundo entre pedidos e divide a fila entre busca e repasse', async () => {
    const fake = createFakeImageSearchClient();
    const waits: number[] = [];
    const service = createDreamImagesService(fixture.core, {
      client: fake.client,
      now: () => 0,
      wait: (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
    });

    await service.search(fixture.ctx, 'farol', 1);
    await service.search(fixture.ctx, 'mar', 1);
    expect(waits).toEqual([1_000]);

    await service.proxyImage(fixture.ctx, FAKE_OPENVERSE_BY);
    expect(waits).toEqual([1_000, 1_000]);
    expect(fake.callCount()).toBe(3);
  });

  it('a queda para a miniatura grande passa duas vezes pela fila de 1 por segundo', async () => {
    const attempts: { readonly at: number; readonly fullSize: boolean }[] = [];
    const waits: number[] = [];
    let clock = 0;
    const base = createFakeImageSearchClient();
    const client: ImageSearchClient = {
      search: (term, page) => base.client.search(term, page),
      thumb(_id, options = {}) {
        const fullSize = options.fullSize === true;
        attempts.push({ at: clock, fullSize });
        if (fullSize) {
          return Promise.reject(new ExternalError('network'));
        }
        return Promise.resolve({ bytes: FAKE_OPENVERSE_PNG, fullSize: false });
      },
    };
    const service = createDreamImagesService(fixture.core, {
      client,
      now: () => clock,
      wait: (ms) => {
        waits.push(ms);
        clock += ms;
        return Promise.resolve();
      },
    });

    await service.search(fixture.ctx, 'farol', 1);
    const before = waits.length;
    const asset = await service.proxyImage(fixture.ctx, FAKE_OPENVERSE_BY);

    expect(asset.fullSize).toBe(false);
    expect(attempts.map((attempt) => attempt.fullSize)).toEqual([true, false]);
    expect(waits.slice(before)).toEqual([1_000, 1_000]);
    expect(attempts[1]?.at).toBeGreaterThanOrEqual(1_000);
  });

  it('recusa busca e repasse com online.enabled = false sem chamar o fake', async () => {
    await fixture.images.search(fixture.ctx, 'farol', 1);
    const before = fixture.fake.callCount();
    fixture.settings.patch(fixture.ctx, { online: { enabled: false } });

    await expect(fixture.images.search(fixture.ctx, 'farol', 1)).rejects.toThrow(InvalidStateError);
    await expect(fixture.images.proxyThumb(fixture.ctx, FAKE_OPENVERSE_BY)).rejects.toThrow(
      InvalidStateError,
    );
    await expect(fixture.images.proxyImage(fixture.ctx, FAKE_OPENVERSE_BY)).rejects.toThrow(
      InvalidStateError,
    );
    expect(fixture.fake.callCount()).toBe(before);
  });
});

describe('imagens do sonho: upload (4.5 e 2.10)', () => {
  it('cifra os dois arquivos, grava os dois pares e devolve a fonte sem crédito', async () => {
    const pair = await fixture.images.upload(
      fixture.ctx,
      personal(),
      PNG,
      pngWithSize(40, 30),
      'upload',
    );

    expect(pair.source).toBe('upload');
    expect(pair.credit).toBeNull();
    expect(pair.fileId).not.toBe(pair.thumbFileId);

    const main = await fixture.files.getContent(fixture.ctx, pair.fileId);
    expect(main.mime).toBe('image/png');
    expect(main.bytes.equals(PNG)).toBe(true);

    const thumb = await fixture.files.getContent(fixture.ctx, pair.thumbFileId);
    expect(thumb.mime).toBe('image/png');
    expect(thumb.bytes.equals(pngWithSize(40, 30))).toBe(true);

    const other = syntheticUser('Outra Pessoa');
    expect(() => fixture.files.getMeta(other, pair.fileId)).toThrow(NotFoundError);
    expect(() => fixture.files.getMeta(other, pair.thumbFileId)).toThrow(NotFoundError);
  });

  it('na cúpula quem envia é o dono do arquivo e o papel manda no upload', async () => {
    const cupolaId = fixture.cupolas.create(fixture.ctx, { name: 'Casa' }).id;
    const editor = syntheticUser('Edu Editor');
    const viewer = syntheticUser('Vera Viewer');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, editor.userId, 'editor');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, viewer.userId, 'viewer');

    const pair = await fixture.images.upload(editor, { cupolaId }, PNG, PNG, 'app');
    expect(pair.source).toBe('app');
    await expect(fixture.files.getContent(editor, pair.fileId)).resolves.toMatchObject({
      mime: 'image/png',
    });
    expect(() => fixture.files.getMeta(fixture.ctx, pair.fileId)).toThrow(NotFoundError);

    await expect(fixture.images.upload(viewer, { cupolaId }, PNG, PNG, 'upload')).rejects.toThrow(
      ForbiddenError,
    );
    await expect(
      fixture.images.upload(syntheticUser('De fora'), { cupolaId }, PNG, PNG, 'upload'),
    ).rejects.toThrow(NotFoundError);
    await expect(
      fixture.images.upload(editor, { cupolaId: newId() }, PNG, PNG, 'upload'),
    ).rejects.toThrow(NotFoundError);
  });

  it('recusa arquivo grande, miniatura grande, vazio, SVG, HTML e poliglota', async () => {
    const huge = Buffer.alloc(LIMITS.dreamImageMaxBytes + 1, 0x41);
    PNG_SIGNATURE.copy(huge);
    await expect(
      fixture.images.upload(fixture.ctx, personal(), huge, PNG, 'upload'),
    ).rejects.toThrow(PayloadTooLargeError);

    const hugeThumb = Buffer.alloc(LIMITS.dreamThumbMaxBytes + 1, 0x41);
    PNG_SIGNATURE.copy(hugeThumb);
    await expect(
      fixture.images.upload(fixture.ctx, personal(), PNG, hugeThumb, 'upload'),
    ).rejects.toThrow(PayloadTooLargeError);

    await expect(
      fixture.images.upload(fixture.ctx, personal(), Buffer.alloc(0), PNG, 'upload'),
    ).rejects.toThrow(ValidationError);
    await expect(
      fixture.images.upload(
        fixture.ctx,
        personal(),
        Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
        PNG,
        'upload',
      ),
    ).rejects.toThrow(ValidationError);
    await expect(
      fixture.images.upload(
        fixture.ctx,
        personal(),
        Buffer.from('<!doctype html><html></html>'),
        PNG,
        'upload',
      ),
    ).rejects.toThrow(ValidationError);
    await expect(
      fixture.images.upload(
        fixture.ctx,
        personal(),
        Buffer.concat([PNG, Buffer.from('<!doctype html><html><script>x</script></html>')]),
        PNG,
        'upload',
      ),
    ).rejects.toThrow(ValidationError);
  });

  it('recusa imagem acima de 12 MP ou 4096 px e miniatura acima de 480 px', async () => {
    await expect(
      fixture.images.upload(fixture.ctx, personal(), pngWithSize(4_000, 4_000), PNG, 'upload'),
    ).rejects.toThrow(ValidationError);
    await expect(
      fixture.images.upload(fixture.ctx, personal(), pngWithSize(4_097, 100), PNG, 'upload'),
    ).rejects.toThrow(ValidationError);
    await expect(
      fixture.images.upload(fixture.ctx, personal(), PNG, pngWithSize(481, 100), 'upload'),
    ).rejects.toThrow(ValidationError);
    await expect(
      fixture.images.upload(fixture.ctx, personal(), PNG, PNG, 'openverse'),
    ).rejects.toThrow(ValidationError);
    await expect(
      fixture.images.upload(fixture.ctx, personal(), PNG, PNG, 'openverse', newId()),
    ).rejects.toThrow(NotFoundError);
  });

  it('com openverse grava o crédito que está no cache da busca, não o do navegador', async () => {
    await fixture.images.search(fixture.ctx, 'farol', 1);
    const pair = await fixture.images.upload(
      fixture.ctx,
      personal(),
      FAKE_OPENVERSE_PNG,
      FAKE_OPENVERSE_PNG,
      'openverse',
      FAKE_OPENVERSE_BY,
    );
    expect(pair.source).toBe('openverse');
    expect(pair.credit).toEqual({
      creator: 'Ana Fotógrafa',
      creatorUrl: 'https://exemplo.org/ana',
      license: 'by',
      licenseVersion: '4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      landingUrl: 'https://exemplo.org/farol',
      sourceId: FAKE_OPENVERSE_BY,
    });

    const cc0 = await fixture.images.upload(
      fixture.ctx,
      personal(),
      FAKE_OPENVERSE_PNG,
      FAKE_OPENVERSE_PNG,
      'openverse',
      FAKE_OPENVERSE_CC0,
    );
    expect(cc0.credit).toMatchObject({ creator: null, license: 'cc0', licenseVersion: '1.0' });
  });
});
