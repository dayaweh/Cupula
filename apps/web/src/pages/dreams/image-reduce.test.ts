import { describe, expect, it, vi } from 'vitest';
import {
  DREAM_IMAGE_MAX_SIDE,
  DREAM_THUMB_SIDE,
  DreamImageError,
  fitWithin,
  reduceDreamImage,
  type DreamCanvas,
  type ReduceDreamImageDeps,
} from './image-reduce.ts';

interface CanvasCall {
  readonly width: number;
  readonly height: number;
  readonly type: string | undefined;
  readonly quality: number | undefined;
}

function fakeDeps(
  options: {
    readonly width?: number;
    readonly height?: number;
    readonly webp?: boolean;
  } = {},
): { readonly deps: ReduceDreamImageDeps; readonly calls: CanvasCall[] } {
  const calls: CanvasCall[] = [];
  const width = options.width ?? 6_000;
  const height = options.height ?? 4_000;
  return {
    calls,
    deps: {
      load: vi.fn(() =>
        Promise.resolve({ width, height, source: new File([new Uint8Array([9])], 'origem.png') }),
      ),
      createCanvas: (canvasWidth, canvasHeight): DreamCanvas => ({
        width: canvasWidth,
        height: canvasHeight,
        getContext: () => ({
          drawImage: () => undefined,
        }),
        toBlob: (callback, type, quality) => {
          calls.push({ width: canvasWidth, height: canvasHeight, type, quality });
          callback(new Blob([new Uint8Array([1])], { type: type ?? 'image/webp' }));
        },
      }),
      supportsWebp: () => options.webp ?? true,
      makeFile: (blob, name, type) => new File([blob], name, { type }),
    },
  };
}

function image(name = 'foto.png'): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type: 'image/png' });
}

describe('redução da imagem no navegador', () => {
  it('reduz a imagem principal para 2 560 px no maior lado', async () => {
    const { deps, calls } = fakeDeps();
    const result = await reduceDreamImage(image(), deps);

    expect(calls[0]).toEqual({
      width: DREAM_IMAGE_MAX_SIDE,
      height: 1_707,
      type: 'image/webp',
      quality: 0.9,
    });
    expect(result.file.name).toBe('foto.webp');
    expect(result.file.type).toBe('image/webp');
  });

  it('gera a miniatura de 480 px no maior lado', async () => {
    const { deps, calls } = fakeDeps();
    const result = await reduceDreamImage(image(), deps);

    expect(calls[1]).toEqual({
      width: DREAM_THUMB_SIDE,
      height: 320,
      type: 'image/webp',
      quality: 0.9,
    });
    expect(result.thumb.name).toBe('foto-thumb.webp');
    expect(result.thumb.type).toBe('image/webp');
  });

  it('codifica em WEBP e cai para JPEG quando o navegador não tem WEBP', async () => {
    const webp = fakeDeps();
    await reduceDreamImage(image(), webp.deps);
    expect(webp.calls.map((call) => call.type)).toEqual(['image/webp', 'image/webp']);

    const jpeg = fakeDeps({ webp: false });
    const result = await reduceDreamImage(image(), jpeg.deps);
    expect(jpeg.calls.map((call) => call.type)).toEqual(['image/jpeg', 'image/jpeg']);
    expect(jpeg.calls.map((call) => call.quality)).toEqual([0.9, 0.9]);
    expect(result.file.name).toBe('foto.jpg');
    expect(result.thumb.name).toBe('foto-thumb.jpg');
  });

  it('recusa acima de 15 MiB com erro por arquivo sem decodificar', async () => {
    const { deps } = fakeDeps();
    const big = image('enorme.jpg');
    Object.defineProperty(big, 'size', { value: 15 * 1024 * 1024 + 1 });

    await expect(reduceDreamImage(big, deps)).rejects.toMatchObject({
      name: 'DreamImageError',
      code: 'too_large',
      fileName: 'enorme.jpg',
    });
    await expect(reduceDreamImage(big, deps)).rejects.toBeInstanceOf(DreamImageError);
    expect(deps.load).not.toHaveBeenCalled();
  });

  it('não amplia uma imagem menor que os limites', async () => {
    const { deps, calls } = fakeDeps({ width: 800, height: 600 });
    await reduceDreamImage(image(), deps);

    expect(calls[0]).toMatchObject({ width: 800, height: 600 });
    expect(calls[1]).toMatchObject({ width: 480, height: 360 });
    expect(fitWithin(800, 600, 2_560)).toEqual({ width: 800, height: 600 });
  });
});
