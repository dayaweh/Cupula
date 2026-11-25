import type {
  ImageAsset,
  ImageSearchClient,
  ImageSearchItem,
  ImageSearchPage,
} from '../external/types.ts';
import { ExternalError } from '../external/http.ts';
import { OpenverseRateLimitedError } from '../external/openverse.ts';

export const FAKE_OPENVERSE_BY = '0f0a1f5e-0a70-4a2b-9e51-0e8a3f0fa001';
export const FAKE_OPENVERSE_CC0 = '0f0a1f5e-0a70-4a2b-9e51-0e8a3f0fa002';
export const FAKE_OPENVERSE_BY_SA = '0f0a1f5e-0a70-4a2b-9e51-0e8a3f0fa003';
export const FAKE_OPENVERSE_MATURE = '0f0a1f5e-0a70-4a2b-9e51-0e8a3f0fa004';
export const FAKE_OPENVERSE_BY_NC = '0f0a1f5e-0a70-4a2b-9e51-0e8a3f0fa005';

export const FAKE_OPENVERSE_PNG = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  ),
);

export const FAKE_OPENVERSE_IMAGES: readonly ImageSearchItem[] = Object.freeze([
  {
    id: FAKE_OPENVERSE_BY,
    title: 'Farol na costa',
    creator: 'Ana Fotógrafa',
    creatorUrl: 'https://exemplo.org/ana',
    license: 'by',
    licenseVersion: '4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    landingUrl: 'https://exemplo.org/farol',
    width: 1_024,
    height: 768,
    filetype: 'jpg',
    mature: false,
  },
  {
    id: FAKE_OPENVERSE_CC0,
    title: 'Mar calmo',
    creator: null,
    creatorUrl: null,
    license: 'cc0',
    licenseVersion: '1.0',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    landingUrl: 'https://exemplo.org/mar',
    width: 800,
    height: 600,
    filetype: 'png',
    mature: false,
  },
  {
    id: FAKE_OPENVERSE_BY_SA,
    title: 'Casa de pedra',
    creator: 'Beto Arquiteto',
    creatorUrl: 'https://exemplo.org/beto',
    license: 'by-sa',
    licenseVersion: '4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    landingUrl: 'https://exemplo.org/casa',
    width: 1_600,
    height: 1_200,
    filetype: 'webp',
    mature: false,
  },
  {
    id: FAKE_OPENVERSE_MATURE,
    title: 'Conteúdo adulto',
    creator: 'Anônimo',
    creatorUrl: null,
    license: 'cc0',
    licenseVersion: '1.0',
    licenseUrl: null,
    landingUrl: null,
    width: 640,
    height: 480,
    filetype: 'jpg',
    mature: true,
  },
  {
    id: FAKE_OPENVERSE_BY_NC,
    title: 'Uso não comercial',
    creator: 'Carla',
    creatorUrl: null,
    license: 'by-nc',
    licenseVersion: '4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-nc/4.0/',
    landingUrl: null,
    width: 900,
    height: 600,
    filetype: 'jpg',
    mature: false,
  },
]);

export interface FakeImageSearchCall {
  readonly term: string;
  readonly page: number;
}

export interface FakeImageThumbCall {
  readonly id: string;
  readonly fullSize: boolean;
}

export interface FakeImageSearchClientOptions {
  readonly items?: readonly ImageSearchItem[] | undefined;
  readonly asset?: Uint8Array | undefined;
  readonly fail?: 'network' | 'timeout' | 'rate_limited' | undefined;
}

export interface FakeImageSearchClient {
  readonly client: ImageSearchClient;
  readonly searches: FakeImageSearchCall[];
  readonly thumbs: FakeImageThumbCall[];
  readonly callCount: () => number;
  readonly reset: () => void;
}

export function createFakeImageSearchClient(
  options: FakeImageSearchClientOptions = {},
): FakeImageSearchClient {
  const searches: FakeImageSearchCall[] = [];
  const thumbs: FakeImageThumbCall[] = [];
  const items = options.items ?? FAKE_OPENVERSE_IMAGES;
  const asset = options.asset ?? FAKE_OPENVERSE_PNG;

  function failure(): Promise<never> | null {
    if (options.fail === undefined) {
      return null;
    }
    return Promise.reject(
      options.fail === 'rate_limited'
        ? new OpenverseRateLimitedError()
        : new ExternalError(options.fail),
    );
  }

  const client: ImageSearchClient = {
    search(term, page): Promise<ImageSearchPage> {
      searches.push({ term, page });
      return (
        failure() ??
        Promise.resolve({
          items: items.map((item) => ({ ...item })),
          page,
          hasMore: page < 2,
        })
      );
    },
    thumb(id, thumbOptions = {}): Promise<ImageAsset> {
      const fullSize = thumbOptions.fullSize === true;
      thumbs.push({ id, fullSize });
      return failure() ?? Promise.resolve({ bytes: asset, fullSize });
    },
  };

  return {
    client,
    searches,
    thumbs,
    callCount: () => searches.length + thumbs.length,
    reset: () => {
      searches.length = 0;
      thumbs.length = 0;
    },
  };
}
