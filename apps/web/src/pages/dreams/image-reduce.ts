import { LIMITS } from '@cupula/contracts';

export type DreamImageFailure = 'too_large' | 'unreadable';

export class DreamImageError extends Error {
  readonly code: DreamImageFailure;
  readonly fileName: string;

  constructor(code: DreamImageFailure, fileName: string) {
    super(code);
    this.name = 'DreamImageError';
    this.code = code;
    this.fileName = fileName;
  }
}

export interface DreamReducedImage {
  readonly file: File;
  readonly thumb: File;
}

export interface DreamImageSource {
  readonly width: number;
  readonly height: number;
  readonly source: unknown;
}

export interface DreamCanvas2D {
  drawImage(source: unknown, dx: number, dy: number, dw: number, dh: number): void;
}

export interface DreamCanvas {
  readonly width: number;
  readonly height: number;
  getContext(type: '2d'): DreamCanvas2D | null;
  toBlob(callback: (blob: Blob | null) => void, type?: string, quality?: number): void;
}

export interface ReduceDreamImageDeps {
  readonly load: (file: File) => Promise<DreamImageSource>;
  readonly createCanvas: (width: number, height: number) => DreamCanvas;
  readonly supportsWebp: () => boolean;
  readonly makeFile: (blob: Blob, name: string, type: string) => File;
}

export const DREAM_IMAGE_MAX_SIDE = LIMITS.dreamImageMaxSide;
export const DREAM_THUMB_SIDE = LIMITS.dreamThumbSide;
export const DREAM_IMAGE_QUALITY = 0.9;

export function fitWithin(
  width: number,
  height: number,
  maxSide: number,
): { readonly width: number; readonly height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxSide) return { width, height };
  const scale = maxSide / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function extensionFor(type: string): string {
  return type === 'image/webp' ? 'webp' : 'jpg';
}

function outputName(file: File, type: string, suffix = ''): string {
  const base = file.name.replace(/\.[^.]+$/, '');
  return `${base}${suffix}.${extensionFor(type)}`;
}

function encode(canvas: DreamCanvas, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob === null) {
          reject(new Error('encode_failed'));
          return;
        }
        resolve(blob);
      },
      type,
      quality,
    );
  });
}

function draw(
  image: DreamImageSource,
  size: { readonly width: number; readonly height: number },
  deps: ReduceDreamImageDeps,
): DreamCanvas {
  const canvas = deps.createCanvas(size.width, size.height);
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('canvas_unavailable');
  context.drawImage(image.source, 0, 0, size.width, size.height);
  return canvas;
}

async function loadImage(file: File): Promise<DreamImageSource> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    return { width: bitmap.width, height: bitmap.height, source: bitmap };
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: image.naturalWidth, height: image.naturalHeight, source: image });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('image_unreadable'));
    };
    image.src = url;
  });
}

function probeWebp(): boolean {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    return canvas.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    return false;
  }
}

const DEFAULT_DEPS: ReduceDreamImageDeps = {
  load: loadImage,
  createCanvas: (width, height) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return {
      width,
      height,
      getContext: (type) => {
        const context = canvas.getContext(type);
        if (context === null) return null;
        return {
          drawImage: (source, dx, dy, dw, dh) => {
            context.drawImage(source as CanvasImageSource, dx, dy, dw, dh);
          },
        };
      },
      toBlob: (callback, type, quality) => {
        canvas.toBlob(callback, type, quality);
      },
    };
  },
  supportsWebp: probeWebp,
  makeFile: (blob, name, type) => new File([blob], name, { type }),
};

export async function reduceDreamImage(
  file: File,
  deps: ReduceDreamImageDeps = DEFAULT_DEPS,
): Promise<DreamReducedImage> {
  if (file.size > LIMITS.dreamImageMaxBytes) {
    throw new DreamImageError('too_large', file.name);
  }
  let image: DreamImageSource;
  try {
    image = await deps.load(file);
  } catch {
    throw new DreamImageError('unreadable', file.name);
  }
  const type = deps.supportsWebp() ? 'image/webp' : 'image/jpeg';
  try {
    const main = draw(image, fitWithin(image.width, image.height, DREAM_IMAGE_MAX_SIDE), deps);
    const thumb = draw(image, fitWithin(image.width, image.height, DREAM_THUMB_SIDE), deps);
    const mainBlob = await encode(main, type, DREAM_IMAGE_QUALITY);
    const thumbBlob = await encode(thumb, type, DREAM_IMAGE_QUALITY);
    return {
      file: deps.makeFile(mainBlob, outputName(file, type), type),
      thumb: deps.makeFile(thumbBlob, outputName(file, type, '-thumb'), type),
    };
  } catch {
    throw new DreamImageError('unreadable', file.name);
  }
}
