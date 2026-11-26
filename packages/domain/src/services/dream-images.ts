import { createHash } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { DREAM_LICENSES, LIMITS } from '@cupula/contracts';
import type {
  CursorQuery,
  DreamAppPhoto,
  DreamAppPhotoList,
  DreamCredit,
  DreamFilePair,
  DreamImagePair,
  DreamImageSearch,
  DreamImageSearchItem,
  DreamImageSource,
  DreamLicense,
} from '@cupula/contracts';
import { decryptBlob, encryptBlob } from '@cupula/crypto';
import {
  attachments,
  cupolaMembers,
  cupolas,
  files,
  newId,
  pages,
  travelPhotos,
  travelTrips,
} from '@cupula/db';
import type { FileRecord } from '@cupula/db';
import type { Core } from '../core.ts';
import { encodeCursor } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ExternalError } from '../external/http.ts';
import { OpenverseRateLimitedError } from '../external/openverse.ts';
import {
  InvalidStateError,
  NotFoundError,
  PayloadTooLargeError,
  ValidationError,
} from '../errors.ts';
import { cleanPlaceTerm } from '../external/parse.ts';
import type { ImageAsset, ImageSearchClient, ImageSearchItem } from '../external/types.ts';
import { assertScopeEdit } from '../dreams/access.ts';
import { cachedSettings } from './settings.ts';
import {
  hasActiveMarkup,
  imageDimensions,
  rasterMimeFromMagic,
  sanitizeFileName,
} from './file-type.ts';

const MISSING_IMAGE_MESSAGE = 'Imagem não encontrada.';
const MISSING_FILE_MESSAGE = 'Arquivo não encontrado.';
const EMPTY_MESSAGE = 'A imagem está vazia.';
const TYPE_MESSAGE = 'A imagem precisa ser PNG, JPG ou WEBP.';
const READ_MESSAGE = 'Não foi possível ler a imagem.';
const MAIN_SIZE_MESSAGE = 'A imagem passa de 15 MB.';
const THUMB_SIZE_MESSAGE = 'A miniatura passa de 1 MB.';
const PIXELS_MESSAGE = 'A imagem passa de 12 megapixels.';
const SIDE_MESSAGE = 'A imagem passa de 4096 px no maior lado.';
const THUMB_SIDE_MESSAGE = 'A miniatura passa de 480 px no maior lado.';
const OFFLINE_MESSAGE = 'Recursos online desligados nos Ajustes.';
const CURSOR_MESSAGE = 'Cursor de paginação inválido.';
const CACHE_HOURS_MS = LIMITS.dreamOpenverseCacheHours * 60 * 60 * 1_000;
const CACHE_MAX_SEARCHES = 200;
const CACHE_MAX_IMAGES = CACHE_MAX_SEARCHES * LIMITS.dreamSearchResults;
const REQUEST_INTERVAL_MS = Math.ceil(1_000 / LIMITS.dreamOpenversePerSecond);
const RASTER_TYPES: ReadonlySet<string> = new Set(['image/png', 'image/jpeg', 'image/webp']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

export interface DreamImageScope {
  readonly cupolaId: string | null;
}

export interface DreamImageContent {
  readonly bytes: Buffer;
  readonly mime: string;
  readonly fullSize: boolean;
}

export interface DreamImagesDeps {
  readonly client: ImageSearchClient;
  readonly now?: (() => number) | undefined;
  readonly wait?: ((ms: number) => Promise<void>) | undefined;
}

export interface DreamImagesService {
  upload(
    ctx: Ctx,
    scope: DreamImageScope,
    file: Uint8Array,
    thumb: Uint8Array,
    source: DreamImageSource,
    openverseId?: string | null,
  ): Promise<DreamImagePair>;
  appPhotos(ctx: Ctx, query: CursorQuery): DreamAppPhotoList;
  search(ctx: Ctx, term: string, page: number): Promise<DreamImageSearch>;
  proxyThumb(ctx: Ctx, imageId: string): Promise<DreamImageContent>;
  proxyImage(ctx: Ctx, imageId: string): Promise<DreamImageContent>;
  copyPair(ctx: Ctx, pair: DreamFilePair, targetScope: DreamImageScope): Promise<DreamFilePair>;
}

interface PreparedImage {
  readonly bytes: Buffer;
  readonly mime: string;
  readonly width: number;
  readonly height: number;
  readonly name: string;
}

interface SearchCacheEntry {
  readonly at: number;
  readonly page: number;
  readonly hasMore: boolean;
  readonly items: readonly ImageSearchItem[];
}

interface ImageCacheEntry {
  readonly at: number;
  readonly item: ImageSearchItem;
}

interface AppPhotoRow {
  readonly fileId: string;
  readonly createdAt: number;
  readonly group: 'travel' | 'note';
  readonly title: string;
  readonly cupolaId: string | null;
  readonly ownerId: string;
}

function prepareImage(input: Uint8Array, kind: 'main' | 'thumb', name: string): PreparedImage {
  const limit = kind === 'main' ? LIMITS.dreamImageMaxBytes : LIMITS.dreamThumbMaxBytes;
  if (input.byteLength > limit) {
    throw new PayloadTooLargeError(kind === 'main' ? MAIN_SIZE_MESSAGE : THUMB_SIZE_MESSAGE);
  }
  if (input.byteLength === 0) {
    throw new ValidationError(EMPTY_MESSAGE);
  }
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const mime = rasterMimeFromMagic(bytes);
  if (mime === null || hasActiveMarkup(bytes)) {
    throw new ValidationError(TYPE_MESSAGE);
  }
  const dimensions = imageDimensions(mime, bytes);
  if (dimensions === null) {
    throw new ValidationError(READ_MESSAGE);
  }
  if (dimensions.width * dimensions.height > LIMITS.dreamImageMaxPixels) {
    throw new ValidationError(PIXELS_MESSAGE);
  }
  const maxSide = Math.max(dimensions.width, dimensions.height);
  if (kind === 'main' && maxSide > LIMITS.dreamImageMaxSide) {
    throw new ValidationError(SIDE_MESSAGE);
  }
  if (kind === 'thumb' && maxSide > LIMITS.dreamThumbSide) {
    throw new ValidationError(THUMB_SIDE_MESSAGE);
  }
  const extension = EXTENSIONS[mime] ?? 'png';
  return {
    bytes,
    mime,
    width: dimensions.width,
    height: dimensions.height,
    name: sanitizeFileName(`${name}.${extension}`),
  };
}

function normalize(term: string): string {
  return term.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ').trim();
}

function defaultWait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function licenseOf(value: string): DreamLicense | null {
  return (DREAM_LICENSES as readonly string[]).includes(value) ? (value as DreamLicense) : null;
}

function toSearchItem(item: ImageSearchItem): DreamImageSearchItem | null {
  if (item.mature || !UUID.test(item.id)) {
    return null;
  }
  const license = licenseOf(item.license);
  if (license === null) {
    return null;
  }
  return {
    id: item.id,
    title: item.title,
    creator: item.creator,
    license,
    licenseVersion: item.licenseVersion,
    width: item.width,
    height: item.height,
  };
}

function toCredit(item: ImageSearchItem): DreamCredit {
  const license = licenseOf(item.license);
  if (license === null) {
    throw new ValidationError(TYPE_MESSAGE);
  }
  return {
    creator: item.creator,
    creatorUrl: item.creatorUrl,
    license,
    licenseVersion: item.licenseVersion,
    licenseUrl: item.licenseUrl,
    landingUrl: item.landingUrl,
    sourceId: item.id,
  };
}

function decodeCursor(cursor: string): { createdAt: number; id: string } {
  const text = Buffer.from(cursor, 'base64url').toString('utf8');
  const match = /^(\d{1,16})\.([0-9a-f-]{36})$/u.exec(text);
  const createdAt = Number(match?.[1]);
  const id = match?.[2];
  if (id === undefined || !Number.isSafeInteger(createdAt)) {
    throw new ValidationError(CURSOR_MESSAGE);
  }
  return { createdAt, id };
}

function isAfter(
  row: { readonly createdAt: number; readonly fileId: string },
  position: { readonly createdAt: number; readonly id: string },
): boolean {
  if (row.createdAt !== position.createdAt) {
    return row.createdAt < position.createdAt;
  }
  return row.fileId < position.id;
}

export function createDreamImagesService(core: Core, deps: DreamImagesDeps): DreamImagesService {
  const { db } = core;
  const clock = deps.now ?? Date.now;
  const wait = deps.wait ?? defaultWait;
  const searchCache = new Map<string, SearchCacheEntry>();
  const imageCache = new Map<string, ImageCacheEntry>();
  let tail: Promise<unknown> = Promise.resolve();
  let lastStartedAt: number | null = null;

  function assertOnline(ctx: Ctx): void {
    if (!cachedSettings(core, ctx.userId).online.enabled) {
      throw new InvalidStateError(OFFLINE_MESSAGE);
    }
  }

  function limited<T>(run: () => Promise<T>): Promise<T> {
    const next = tail.then(async () => {
      const current = clock();
      if (lastStartedAt !== null) {
        const remaining = REQUEST_INTERVAL_MS - (current - lastStartedAt);
        if (remaining > 0) {
          await wait(remaining);
        }
      }
      lastStartedAt = clock();
      return run();
    });
    tail = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  function resolveScope(ctx: Ctx, scope: DreamImageScope): string {
    assertScopeEdit(db, ctx, scope.cupolaId);
    return ctx.userId;
  }

  function liveFile(id: string): FileRecord {
    const row = db
      .select()
      .from(files)
      .where(and(eq(files.id, id), isNull(files.deletedAt)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_FILE_MESSAGE);
    }
    return row;
  }

  async function persistPair(
    ownerId: string,
    main: PreparedImage,
    thumb: PreparedImage,
    now: number,
  ): Promise<DreamFilePair> {
    const fileId = newId();
    const thumbFileId = newId();
    const mainBlob = encryptBlob(core.filesKey, main.bytes, fileId);
    const thumbBlob = encryptBlob(core.filesKey, thumb.bytes, thumbFileId);
    await core.fileStore.put(fileId, mainBlob);
    try {
      await core.fileStore.put(thumbFileId, thumbBlob);
    } catch (error) {
      await core.fileStore.delete(fileId).catch(() => undefined);
      throw error;
    }
    try {
      core.transaction(() => {
        db.insert(files)
          .values({
            id: fileId,
            userId: ownerId,
            createdAt: now,
            updatedAt: now,
            storageKey: fileId,
            sha256: createHash('sha256').update(main.bytes).digest('hex'),
            mime: main.mime,
            size: main.bytes.length,
            originalName: main.name,
            width: main.width,
            height: main.height,
            extractedText: null,
          })
          .run();
        db.insert(files)
          .values({
            id: thumbFileId,
            userId: ownerId,
            createdAt: now,
            updatedAt: now,
            storageKey: thumbFileId,
            sha256: createHash('sha256').update(thumb.bytes).digest('hex'),
            mime: thumb.mime,
            size: thumb.bytes.length,
            originalName: thumb.name,
            width: thumb.width,
            height: thumb.height,
            extractedText: null,
          })
          .run();
      });
    } catch (error) {
      await core.fileStore.delete(fileId).catch(() => undefined);
      await core.fileStore.delete(thumbFileId).catch(() => undefined);
      throw error;
    }
    return { fileId, thumbFileId };
  }

  function storedSearch(key: string, at: number): SearchCacheEntry | null {
    const entry = searchCache.get(key);
    if (entry === undefined) {
      return null;
    }
    if (at - entry.at > CACHE_HOURS_MS) {
      searchCache.delete(key);
      return null;
    }
    searchCache.delete(key);
    searchCache.set(key, entry);
    return entry;
  }

  function storedImage(userId: string, imageId: string, at: number): ImageSearchItem | null {
    const key = `${userId}|${imageId}`;
    const entry = imageCache.get(key);
    if (entry === undefined) {
      return null;
    }
    if (at - entry.at > CACHE_HOURS_MS) {
      imageCache.delete(key);
      return null;
    }
    return entry.item;
  }

  function pruneImages(at: number): void {
    for (const [key, entry] of imageCache) {
      if (at - entry.at > CACHE_HOURS_MS) {
        imageCache.delete(key);
      }
    }
    while (imageCache.size > CACHE_MAX_IMAGES) {
      const oldest = imageCache.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      imageCache.delete(oldest);
    }
  }

  function storeSearch(
    userId: string,
    key: string,
    page: number,
    at: number,
    items: readonly ImageSearchItem[],
    hasMore: boolean,
  ): void {
    searchCache.set(key, { at, page, hasMore, items });
    while (searchCache.size > CACHE_MAX_SEARCHES) {
      const oldest = searchCache.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      searchCache.delete(oldest);
    }
    for (const item of items) {
      imageCache.delete(`${userId}|${item.id}`);
      imageCache.set(`${userId}|${item.id}`, { at, item });
    }
    pruneImages(at);
  }

  function requireCachedImage(ctx: Ctx, imageId: string): ImageSearchItem {
    const item = UUID.test(imageId)
      ? storedImage(ctx.userId, imageId.toLowerCase(), ctx.now())
      : null;
    if (item === null) {
      throw new NotFoundError(MISSING_IMAGE_MESSAGE);
    }
    return item;
  }

  function checkAsset(asset: ImageAsset): DreamImageContent {
    const bytes = Buffer.from(asset.bytes);
    if (bytes.length > LIMITS.dreamImageMaxBytes) {
      throw new ExternalError('network');
    }
    const mime = rasterMimeFromMagic(bytes);
    if (mime === null || hasActiveMarkup(bytes)) {
      throw new ExternalError('network');
    }
    return { bytes, mime, fullSize: asset.fullSize };
  }

  function readableCupolaIds(ctx: Ctx): Set<string> {
    const rows = db
      .select({ cupolaId: cupolaMembers.cupolaId })
      .from(cupolaMembers)
      .innerJoin(cupolas, and(eq(cupolaMembers.cupolaId, cupolas.id), isNull(cupolas.deletedAt)))
      .where(and(eq(cupolaMembers.userId, ctx.userId), isNull(cupolaMembers.deletedAt)))
      .all();
    return new Set(rows.map((row) => row.cupolaId));
  }

  function travelPhotoRows(cupolaIds: ReadonlySet<string>, ctx: Ctx): AppPhotoRow[] {
    const rows = db
      .select({
        fileId: travelPhotos.fileId,
        createdAt: travelPhotos.createdAt,
        title: travelTrips.name,
        cupolaId: travelTrips.cupolaId,
        ownerId: travelTrips.userId,
        mime: files.mime,
      })
      .from(travelPhotos)
      .innerJoin(travelTrips, eq(travelPhotos.tripId, travelTrips.id))
      .innerJoin(files, eq(travelPhotos.fileId, files.id))
      .where(
        and(isNull(travelPhotos.deletedAt), isNull(travelTrips.deletedAt), isNull(files.deletedAt)),
      )
      .all();
    return rows
      .filter((row) => RASTER_TYPES.has(row.mime))
      .filter((row) =>
        row.cupolaId === null ? row.ownerId === ctx.userId : cupolaIds.has(row.cupolaId),
      )
      .map((row) => ({
        fileId: row.fileId,
        createdAt: row.createdAt,
        group: 'travel',
        title: row.title,
        cupolaId: row.cupolaId,
        ownerId: row.ownerId,
      }));
  }

  function notePhotoRows(cupolaIds: ReadonlySet<string>, ctx: Ctx): AppPhotoRow[] {
    const rows = db
      .select({
        fileId: attachments.fileId,
        createdAt: attachments.createdAt,
        title: pages.title,
        cupolaId: pages.cupolaId,
        ownerId: pages.userId,
        mime: files.mime,
      })
      .from(attachments)
      .innerJoin(files, eq(attachments.fileId, files.id))
      .innerJoin(pages, and(eq(attachments.entityId, pages.id), eq(attachments.entityType, 'page')))
      .where(
        and(
          eq(attachments.entityType, 'page'),
          isNull(attachments.deletedAt),
          isNull(files.deletedAt),
          isNull(pages.deletedAt),
        ),
      )
      .all();
    return rows
      .filter((row) => RASTER_TYPES.has(row.mime))
      .filter((row) =>
        row.cupolaId === null ? row.ownerId === ctx.userId : cupolaIds.has(row.cupolaId),
      )
      .map((row) => ({
        fileId: row.fileId,
        createdAt: row.createdAt,
        group: 'note',
        title: row.title,
        cupolaId: row.cupolaId,
        ownerId: row.ownerId,
      }));
  }

  function toAppPhoto(row: AppPhotoRow): DreamAppPhoto {
    return {
      fileId: row.fileId,
      thumbFileId: row.fileId,
      group: row.group,
      title: row.title,
    };
  }

  return {
    async upload(ctx, scope, file, thumb, source, openverseId) {
      const ownerId = resolveScope(ctx, scope);
      const main = prepareImage(file, 'main', 'imagem-do-sonho');
      const mini = prepareImage(thumb, 'thumb', 'miniatura-do-sonho');
      let credit: DreamCredit | null = null;
      if (source === 'openverse') {
        if (openverseId === undefined || openverseId === null || openverseId === '') {
          throw new ValidationError('Informe a imagem do Openverse.');
        }
        const item = requireCachedImage(ctx, openverseId);
        credit = toCredit(item);
      } else if (openverseId !== undefined && openverseId !== null) {
        throw new ValidationError('Crédito só vale para imagem do Openverse.');
      }
      const pair = await persistPair(ownerId, main, mini, ctx.now());
      return { ...pair, source, credit };
    },

    appPhotos(ctx, query) {
      const cupolaIds = readableCupolaIds(ctx);
      const rows = [...travelPhotoRows(cupolaIds, ctx), ...notePhotoRows(cupolaIds, ctx)].sort(
        (left, right) => {
          if (left.createdAt !== right.createdAt) {
            return right.createdAt - left.createdAt;
          }
          if (left.fileId === right.fileId) {
            return 0;
          }
          return left.fileId < right.fileId ? 1 : -1;
        },
      );
      const seen = new Set<string>();
      const unique = rows.filter((row) => {
        if (seen.has(row.fileId)) {
          return false;
        }
        seen.add(row.fileId);
        return true;
      });
      const position = query.cursor === undefined ? null : decodeCursor(query.cursor);
      const remaining = position === null ? unique : unique.filter((row) => isAfter(row, position));
      const items = remaining.slice(0, query.limit).map(toAppPhoto);
      const last = remaining[Math.min(query.limit, remaining.length) - 1];
      const nextCursor =
        remaining.length > query.limit && last !== undefined
          ? encodeCursor({ createdAt: last.createdAt, id: last.fileId })
          : null;
      return { items, nextCursor };
    },

    async search(ctx, term, page) {
      assertOnline(ctx);
      const query = cleanPlaceTerm(term);
      if (!Number.isInteger(page) || page < 1 || page > LIMITS.dreamSearchPage) {
        throw new ValidationError('Página de busca inválida.');
      }
      const at = ctx.now();
      const key = `${ctx.userId}|${page}|${normalize(query)}`;
      const entry = storedSearch(key, at);
      if (entry !== null) {
        return {
          items: entry.items.map((item) => toSearchItem(item)).filter((item) => item !== null),
          page: entry.page,
          hasMore: entry.hasMore,
        };
      }
      const result = await limited(() => deps.client.search(query, page));
      const valid = result.items
        .filter((item) => !item.mature)
        .filter((item) => licenseOf(item.license) !== null)
        .slice(0, LIMITS.dreamSearchResults);
      storeSearch(ctx.userId, key, page, at, valid, result.hasMore);
      return {
        items: valid.map((item) => toSearchItem(item)).filter((item) => item !== null),
        page,
        hasMore: result.hasMore,
      };
    },

    async proxyThumb(ctx, imageId) {
      assertOnline(ctx);
      const item = requireCachedImage(ctx, imageId);
      const asset = await limited(() => deps.client.thumb(item.id));
      return checkAsset(asset);
    },

    async proxyImage(ctx, imageId) {
      assertOnline(ctx);
      const item = requireCachedImage(ctx, imageId);
      let asset: ImageAsset;
      try {
        asset = await limited(() => deps.client.thumb(item.id, { fullSize: true }));
      } catch (error) {
        if (error instanceof OpenverseRateLimitedError) {
          throw error;
        }
        asset = await limited(() => deps.client.thumb(item.id, { fullSize: false }));
      }
      return checkAsset(asset);
    },

    async copyPair(ctx, pair, targetScope) {
      const ownerId = resolveScope(ctx, targetScope);
      const mainRow = liveFile(pair.fileId);
      const thumbRow = liveFile(pair.thumbFileId);
      const mainBytes = decryptBlob(
        core.filesKey,
        await core.fileStore.get(mainRow.storageKey),
        mainRow.id,
      );
      const thumbBytes = decryptBlob(
        core.filesKey,
        await core.fileStore.get(thumbRow.storageKey),
        thumbRow.id,
      );
      const main: PreparedImage = {
        bytes: mainBytes,
        mime: mainRow.mime,
        width: mainRow.width ?? 0,
        height: mainRow.height ?? 0,
        name: mainRow.originalName,
      };
      const mini: PreparedImage = {
        bytes: thumbBytes,
        mime: thumbRow.mime,
        width: thumbRow.width ?? 0,
        height: thumbRow.height ?? 0,
        name: thumbRow.originalName,
      };
      return persistPair(ownerId, main, mini, ctx.now());
    },
  };
}
