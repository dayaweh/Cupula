import {
  dreamAppPhotoListSchema,
  dreamImagePairSchema,
  dreamImageSearchSchema,
  errorEnvelopeSchema,
  type DreamAppPhotoList,
  type DreamAppPhotoGroup,
  type DreamImagePair,
  type DreamImageSearch,
  type DreamImageSource,
} from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { ApiError, API_PREFIX, REQUEST_HEADER, apiRequest, type ResponseSchema } from './client.ts';

const encode = encodeURIComponent;

export const DREAM_APP_PHOTOS_PAGE_SIZE = 50;
export const DREAM_OPENVERSE_PAGE_SIZE = 20;

export interface DreamAppPhotosRequest {
  readonly cursor?: string;
  readonly limit?: number;
}

export interface DreamImageUploadRequest {
  readonly file: File;
  readonly thumb: File;
  readonly cupolaId: string | null;
  readonly source: DreamImageSource;
  readonly openverseId?: string;
}

export const dreamAppPhotosGroupLabel: Readonly<Record<DreamAppPhotoGroup, string>> = {
  travel: 'Viagens',
  note: 'Notas',
};

export const dreamOpenverseThumbUrl = (imageId: string): string =>
  `${API_PREFIX}/dreams/openverse/${encode(imageId)}/thumb`;

export const dreamOpenverseImageUrl = (imageId: string): string =>
  `${API_PREFIX}/dreams/openverse/${encode(imageId)}/image`;

export interface DreamImageDownload {
  readonly file: File;
  readonly fullSize: boolean;
}

export async function downloadDreamImage(url: string): Promise<DreamImageDownload> {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
  if (!response.ok) throw new Error('download_failed');
  const blob = await response.blob();
  const type = blob.type === '' ? 'image/png' : blob.type;
  const name = url.split('/').pop() ?? 'imagem';
  return {
    file: new File([blob], name, { type }),
    fullSize: response.headers.get('X-Dream-Image-Full-Size') !== '0',
  };
}

export const listDreamAppPhotos = (
  query: DreamAppPhotosRequest = {},
  signal?: AbortSignal,
): Promise<DreamAppPhotoList> =>
  apiRequest({
    path: '/dreams/images/app-photos',
    query: {
      cursor: query.cursor,
      limit: query.limit ?? DREAM_APP_PHOTOS_PAGE_SIZE,
    },
    schema: dreamAppPhotoListSchema,
    ...(signal ? { signal } : {}),
  });

export const searchDreamImages = (
  term: string,
  page = 1,
  signal?: AbortSignal,
): Promise<DreamImageSearch> =>
  apiRequest({
    path: '/dreams/openverse',
    query: { q: term, page },
    schema: dreamImageSearchSchema,
    ...(signal ? { signal } : {}),
  });

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

async function multipartError(response: Response): Promise<ApiError> {
  const parsed = errorEnvelopeSchema.safeParse(await readJson(response));
  if (!parsed.success) {
    return new ApiError({
      code: 'invalid_response',
      message: t('errors.invalidResponse'),
      status: response.status,
    });
  }
  return new ApiError({
    code: parsed.data.error.code,
    message: parsed.data.error.message,
    status: response.status,
    details: parsed.data.error.details,
  });
}

async function multipartRequest<T>(
  path: string,
  form: FormData,
  schema: ResponseSchema<T>,
  signal?: AbortSignal,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_PREFIX}${path}`, {
      method: 'POST',
      body: form,
      headers: { Accept: 'application/json', [REQUEST_HEADER]: '1' },
      credentials: 'same-origin',
      cache: 'no-store',
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError({ code: 'network_error', message: t('errors.network'), status: 0 });
  }
  if (!response.ok) throw await multipartError(response);
  const parsed = schema.safeParse(await readJson(response));
  if (!parsed.success) {
    throw new ApiError({
      code: 'invalid_response',
      message: t('errors.invalidResponse'),
      status: response.status,
    });
  }
  return parsed.data;
}

export const uploadDreamImage = (
  input: DreamImageUploadRequest,
  signal?: AbortSignal,
): Promise<DreamImagePair> => {
  const form = new FormData();
  form.set('file', input.file, input.file.name);
  form.set('thumb', input.thumb, input.thumb.name);
  form.set('scope', input.cupolaId ?? 'personal');
  form.set('source', input.source);
  if (input.openverseId !== undefined) form.set('openverseId', input.openverseId);
  return multipartRequest('/dreams/images', form, dreamImagePairSchema, signal);
};

export type { DreamAppPhotoList, DreamImagePair, DreamImageSearch };
