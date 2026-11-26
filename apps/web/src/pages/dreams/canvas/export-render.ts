import type { DreamBoardDetail, DreamCredit, DreamLicense } from '@cupula/contracts';
import { LIMITS } from '@cupula/contracts';
import { boundsOf, type ItemBounds, type LayoutNode } from './canvas-geometry.ts';

export type WallpaperRatio = '16:9' | '9:16';

export interface ExportRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type ExportRequest =
  | { readonly mode: 'board'; readonly crop: null }
  | {
      readonly mode: 'wallpaper';
      readonly crop: ExportRect;
      readonly ratio: WallpaperRatio;
    };

export interface ExportConfig {
  readonly rect: ExportRect;
  readonly pixelRatio: number;
  readonly width: number;
  readonly height: number;
  readonly capped: boolean;
}

export const BOARD_EXPORT_MARGIN = 64;
export const BOARD_EXPORT_RATIO = 3;
export const EXPORT_MAX_SIDE = LIMITS.dreamExportMaxSide;

const WALLPAPER: Record<WallpaperRatio, { readonly width: number; readonly height: number }> = {
  '16:9': { width: 3_840, height: 2_160 },
  '9:16': { width: 2_160, height: 3_840 },
};

const LICENSE_NAMES: Record<DreamLicense, string> = {
  cc0: 'CC0',
  by: 'CC BY',
  'by-sa': 'CC BY-SA',
};

function creatorOf(credit: DreamCredit): string | null {
  const creator = credit.creator?.trim() ?? '';
  return creator === '' ? null : creator;
}

export function licenseLabel(credit: DreamCredit): string {
  const name = LICENSE_NAMES[credit.license];
  const version = credit.licenseVersion?.trim() ?? '';
  return version === '' ? name : `${name} ${version}`;
}

export function creditText(credit: DreamCredit): string {
  const creator = creatorOf(credit);
  if (creator !== null) return `${creator} (${licenseLabel(credit)})`;
  return credit.license === 'cc0' ? 'Domínio público (CC0)' : licenseLabel(credit);
}

function creditList(items: readonly { readonly credit: DreamCredit | null }[]): string[] {
  const unique: string[] = [];
  for (const item of items) {
    if (item.credit === null) continue;
    if (item.credit.license === 'cc0' && creatorOf(item.credit) === null) continue;
    const text = creditText(item.credit);
    if (!unique.includes(text)) unique.push(text);
  }
  return unique;
}

export interface ExportCredits {
  readonly text: string | null;
  readonly file: string | null;
}

export function footerFontSize(
  measure: (fontSize: number) => number,
  maxWidth: number,
  max = 16,
  min = 9,
): number {
  for (let size = max; size >= min; size -= 1) {
    if (measure(size) <= maxWidth) return size;
  }
  return min;
}

export function intersectsRect(bounds: ItemBounds, rect: ExportRect): boolean {
  return (
    bounds.x < rect.x + rect.width &&
    rect.x < bounds.x + bounds.width &&
    bounds.y < rect.y + rect.height &&
    rect.y < bounds.y + bounds.height
  );
}

export function itemsInRect<T extends LayoutNode>(
  items: readonly T[],
  rect: ExportRect,
): readonly T[] {
  return items.filter((item) => {
    const bounds = boundsOf([item]);
    return bounds !== null && intersectsRect(bounds, rect);
  });
}

export function exportCredits(
  items: readonly { readonly credit: DreamCredit | null }[],
  max = 3,
): ExportCredits {
  const unique = creditList(items);
  if (unique.length === 0) return { text: null, file: null };
  const shown = unique.slice(0, max);
  const extra = unique.length - shown.length;
  const text = `Imagens: ${shown.join(', ')}${extra > 0 ? ` +${String(extra)}` : ''}`;
  const file = extra > 0 ? ['Imagens do Quadro dos Sonhos', '', ...unique, ''].join('\n') : null;
  return { text, file };
}

export function boardCredits(
  board: Pick<DreamBoardDetail, 'items' | 'dreams'>,
  rect: ExportRect,
): ExportCredits {
  const dreams = new Map(board.dreams.map((dream) => [dream.id, dream]));
  const credits = itemsInRect(board.items, rect).flatMap((item) => {
    if (item.kind === 'image') return [{ credit: item.credit }];
    if (item.kind === 'dream') {
      return [{ credit: dreams.get(item.dreamId)?.credit ?? null }];
    }
    return [];
  });
  return exportCredits(credits);
}

export function boardExportConfig(bounds: ItemBounds | null): ExportConfig | null {
  if (bounds === null) return null;
  const rect: ExportRect = {
    x: bounds.x - BOARD_EXPORT_MARGIN,
    y: bounds.y - BOARD_EXPORT_MARGIN,
    width: bounds.width + BOARD_EXPORT_MARGIN * 2,
    height: bounds.height + BOARD_EXPORT_MARGIN * 2,
  };
  const longest = Math.max(rect.width, rect.height);
  const pixelRatio = Math.min(BOARD_EXPORT_RATIO, EXPORT_MAX_SIDE / longest);
  return {
    rect,
    pixelRatio,
    width: Math.round(rect.width * pixelRatio),
    height: Math.round(rect.height * pixelRatio),
    capped: pixelRatio < BOARD_EXPORT_RATIO,
  };
}

export function wallpaperSize(ratio: WallpaperRatio): {
  readonly width: number;
  readonly height: number;
} {
  return WALLPAPER[ratio];
}

export function wallpaperCrop(ratio: WallpaperRatio, bounds: ItemBounds): ExportRect {
  const target = WALLPAPER[ratio];
  const targetRatio = target.width / target.height;
  const width = Math.min(bounds.width, bounds.height * targetRatio);
  const height = width / targetRatio;
  return {
    x: bounds.x + (bounds.width - width) / 2,
    y: bounds.y + (bounds.height - height) / 2,
    width,
    height,
  };
}

export function wallpaperConfig(crop: ExportRect, ratio: WallpaperRatio): ExportConfig {
  const target = WALLPAPER[ratio];
  return {
    rect: crop,
    pixelRatio: target.width / crop.width,
    width: target.width,
    height: target.height,
    capped: false,
  };
}

export function moveCrop(crop: ExportRect, dx: number, dy: number, bounds: ItemBounds): ExportRect {
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
  return {
    ...crop,
    x: clamp(crop.x + dx, bounds.x, bounds.x + Math.max(0, bounds.width - crop.width)),
    y: clamp(crop.y + dy, bounds.y, bounds.y + Math.max(0, bounds.height - crop.height)),
  };
}

export function resizeCrop(crop: ExportRect, factor: number, bounds: ItemBounds): ExportRect {
  const ratio = crop.width / crop.height;
  const maxWidth = Math.min(bounds.width, bounds.height * ratio);
  const width = Math.min(maxWidth, Math.max(120, crop.width * factor));
  const height = width / ratio;
  const centerX = crop.x + crop.width / 2;
  const centerY = crop.y + crop.height / 2;
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
  return {
    x: clamp(centerX - width / 2, bounds.x, bounds.x + bounds.width - width),
    y: clamp(centerY - height / 2, bounds.y, bounds.y + bounds.height - height),
    width,
    height,
  };
}

export interface StageBlobConfig extends ExportRect {
  readonly pixelRatio: number;
  readonly mimeType: 'image/png';
}

export interface StageLike {
  toBlob(
    config: StageBlobConfig & { readonly callback: (blob: Blob | null) => void },
  ): Promise<Blob> | undefined;
}

export function requestStageBlob(
  stage: StageLike,
  config: ExportRect & { readonly pixelRatio: number },
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (blob: Blob | null): void => {
      if (settled) return;
      settled = true;
      if (blob === null) {
        reject(new Error('PNG vazio'));
        return;
      }
      resolve(blob);
    };
    const result = stage.toBlob({
      x: config.x,
      y: config.y,
      width: config.width,
      height: config.height,
      pixelRatio: config.pixelRatio,
      mimeType: 'image/png',
      callback: done,
    });
    if (result instanceof Promise) {
      result.then(done, (error: unknown) => {
        if (settled) return;
        settled = true;
        reject(error instanceof Error ? error : new Error('PNG vazio'));
      });
    }
  });
}

export function exportFileName(boardName: string, day: string): string {
  const slug = boardName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug === '' ? `quadro-${day}.png` : `quadro-${slug}-${day}.png`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.click();
  URL.revokeObjectURL(url);
}
