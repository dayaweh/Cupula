import type { DreamBoardDetail } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@cupula/ui';
import { useRef, useState } from 'react';
import type { ItemBounds } from './canvas-geometry.ts';
import type { ExportRequest, ExportRect, WallpaperRatio } from './export-render.ts';
import {
  boardExportConfig,
  exportCredits,
  moveCrop,
  resizeCrop,
  wallpaperConfig,
  wallpaperCrop,
  wallpaperSize,
} from './export-render.ts';

export interface ExportDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly board: DreamBoardDetail;
  readonly bounds: ItemBounds | null;
  readonly readOnly: boolean;
  readonly onExport: (request: ExportRequest) => void;
}

function percent(value: number, total: number): number {
  if (total <= 0) return 0;
  return (value / total) * 100;
}

export function ExportDialog({
  open,
  onOpenChange,
  board,
  bounds,
  readOnly,
  onExport,
}: ExportDialogProps) {
  const t = useT();
  const [mode, setMode] = useState<'board' | 'wallpaper'>('board');
  const [ratio, setRatio] = useState<WallpaperRatio>('9:16');
  const [crop, setCrop] = useState<ExportRect | null>(null);
  const dragRef = useRef<{
    readonly kind: 'move' | 'resize';
    readonly clientX: number;
    readonly clientY: number;
    readonly crop: ExportRect;
    readonly rect: DOMRect;
  } | null>(null);

  const area = bounds ?? { x: 0, y: 0, width: 1_308, height: 768 };
  const boardConfig = boardExportConfig(bounds);
  const activeCrop = crop ?? wallpaperCrop(ratio, area);
  const wallpaper = wallpaperConfig(activeCrop, ratio);
  const size = mode === 'board' ? boardConfig : wallpaper;
  const credits = exportCredits([
    ...board.items.flatMap((item) => (item.kind === 'image' ? [{ credit: item.credit }] : [])),
    ...board.dreams.flatMap((dream) => [{ credit: dream.credit }]),
  ]);

  const changeRatio = (next: WallpaperRatio) => {
    setRatio(next);
    setCrop(wallpaperCrop(next, area));
  };

  const startDrag = (event: React.PointerEvent<HTMLElement>, kind: 'move' | 'resize'): void => {
    if (readOnly) return;
    const rect =
      event.currentTarget.parentElement?.getBoundingClientRect() ??
      event.currentTarget.getBoundingClientRect();
    dragRef.current = {
      kind,
      clientX: event.clientX,
      clientY: event.clientY,
      crop: activeCrop,
      rect,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const drag = (event: React.PointerEvent<HTMLElement>): void => {
    const state = dragRef.current;
    if (state === null) return;
    const dx = ((event.clientX - state.clientX) / Math.max(1, state.rect.width)) * area.width;
    const dy = ((event.clientY - state.clientY) / Math.max(1, state.rect.height)) * area.height;
    setCrop(
      state.kind === 'move'
        ? moveCrop(state.crop, dx, dy, area)
        : resizeCrop(state.crop, 1 + dx / Math.max(1, state.crop.width), area),
    );
  };

  const endDrag = (): void => {
    dragRef.current = null;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} size="lg">
        <DialogHeader>
          <DialogTitle>{t('dreamCanvas.exportTitle')}</DialogTitle>
          <DialogDescription>{t('dreamCanvas.exportDescription')}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <label className="flex items-start gap-2 rounded-md border border-line bg-surface-2 p-3">
            <input
              type="radio"
              name="export-mode"
              value="board"
              checked={mode === 'board'}
              onChange={() => {
                setMode('board');
              }}
              className="mt-0.5 size-4 accent-[var(--action)]"
            />
            <span className="grid gap-0.5">
              <span className="font-medium text-ink">{t('dreamCanvas.exportBoard')}</span>
              <span className="text-sm text-ink-2">{t('dreamCanvas.exportBoardHint')}</span>
              {boardConfig === null ? null : (
                <span className="text-sm text-ink-3">
                  {t('dreamCanvas.exportBoardSize', {
                    width: String(boardConfig.width),
                    height: String(boardConfig.height),
                  })}
                </span>
              )}
            </span>
          </label>

          <div className="grid gap-2 rounded-md border border-line bg-surface-2 p-3">
            <label className="flex items-start gap-2">
              <input
                type="radio"
                name="export-mode"
                value="wallpaper"
                checked={mode === 'wallpaper'}
                onChange={() => {
                  setMode('wallpaper');
                  setCrop(wallpaperCrop(ratio, area));
                }}
                className="mt-0.5 size-4 accent-[var(--action)]"
              />
              <span className="font-medium text-ink">{t('dreamCanvas.exportWallpaper')}</span>
            </label>
            {mode === 'wallpaper' ? (
              <div className="grid gap-2 pl-6">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-1.5 text-sm text-ink">
                    <input
                      type="radio"
                      name="export-ratio"
                      value="16:9"
                      checked={ratio === '16:9'}
                      onChange={() => {
                        changeRatio('16:9');
                      }}
                      className="size-4 accent-[var(--action)]"
                    />
                    {t('dreamCanvas.export169')}
                    <span className="text-ink-3">{t('dreamCanvas.exportWallpaperSize')}</span>
                  </label>
                  <label className="flex items-center gap-1.5 text-sm text-ink">
                    <input
                      type="radio"
                      name="export-ratio"
                      value="9:16"
                      checked={ratio === '9:16'}
                      onChange={() => {
                        changeRatio('9:16');
                      }}
                      className="size-4 accent-[var(--action)]"
                    />
                    {t('dreamCanvas.export916')}
                    <span className="text-ink-3">
                      {t('dreamCanvas.exportWallpaperSizePortrait')}
                    </span>
                  </label>
                </div>
                <p className="text-sm text-ink-2">
                  {readOnly
                    ? t('dreamCanvas.exportCropHintReadOnly')
                    : t('dreamCanvas.exportCropHint')}
                </p>
                {readOnly ? null : (
                  <div
                    className="relative max-h-48 w-full overflow-hidden rounded-md border border-line bg-area-soft/60"
                    style={{ aspectRatio: `${String(area.width)} / ${String(area.height)}` }}
                  >
                    <span aria-hidden="true" className="absolute inset-0 bg-ink/30" />
                    <span
                      aria-label={t('dreamCanvas.exportCropLabel')}
                      role="group"
                      className="absolute cursor-move border-2 border-area-mid bg-surface/20 shadow-2 motion-reduce:transition-none"
                      style={{
                        left: `${String(percent(activeCrop.x - area.x, area.width))}%`,
                        top: `${String(percent(activeCrop.y - area.y, area.height))}%`,
                        width: `${String(percent(activeCrop.width, area.width))}%`,
                        height: `${String(percent(activeCrop.height, area.height))}%`,
                      }}
                      onPointerDown={(event) => {
                        startDrag(event, 'move');
                      }}
                      onPointerMove={drag}
                      onPointerUp={endDrag}
                      onPointerCancel={endDrag}
                    >
                      <span
                        data-testid="export-crop-handle"
                        className="absolute right-0 bottom-0 block size-4 translate-x-1/2 translate-y-1/2 cursor-se-resize rounded-sm border border-line bg-surface"
                        onPointerDown={(event) => {
                          startDrag(event, 'resize');
                        }}
                        onPointerMove={drag}
                        onPointerUp={endDrag}
                        onPointerCancel={endDrag}
                      />
                    </span>
                  </div>
                )}
                <p className="text-sm text-ink-3">
                  {ratio === '16:9'
                    ? t('dreamCanvas.exportWallpaperSize')
                    : t('dreamCanvas.exportWallpaperSizePortrait')}
                  {' · '}
                  {String(wallpaperSize(ratio).width)} × {String(wallpaperSize(ratio).height)}
                </p>
              </div>
            ) : null}
          </div>
        </div>

        <div className="grid gap-1.5">
          <p className="text-sm font-medium text-ink">{t('dreamCanvas.exportPreview')}</p>
          <div
            aria-label={t('dreamCanvas.exportPreview')}
            className="relative grid w-40 justify-self-start overflow-hidden rounded-sm border border-line bg-paper shadow-1"
            style={{
              aspectRatio:
                mode === 'board'
                  ? `${String(area.width)} / ${String(area.height)}`
                  : `${String(wallpaperSize(ratio).width)} / ${String(wallpaperSize(ratio).height)}`,
            }}
          >
            <span aria-hidden="true" className="block bg-area-soft/70" />
            {credits.text === null ? null : (
              <span className="absolute inset-x-0 bottom-0 bg-ink/70 px-1 py-0.5 text-[8px] leading-tight text-paper">
                {credits.text}
              </span>
            )}
          </div>
          {size === null ? null : (
            <p className="text-sm text-ink-3">
              {t('dreamCanvas.exportBoardSize', {
                width: String(size.width),
                height: String(size.height),
              })}
              {size.capped ? ` · ${t('dreamCanvas.exportTooLarge')}` : ''}
            </p>
          )}
          {credits.file === null ? null : (
            <p className="text-sm text-ink-3">{t('dreamCanvas.exportExtraCredits')}</p>
          )}
        </div>

        <DialogFooter>
          <p className="mr-auto text-sm text-ink-3">{t('dreamCanvas.exportNoServer')}</p>
          <Button
            variant="secondary"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button
            onClick={() => {
              onExport(
                mode === 'wallpaper'
                  ? { mode: 'wallpaper', crop: activeCrop, ratio }
                  : { mode: 'board', crop: null },
              );
            }}
          >
            {t('dreamCanvas.exportDownload')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
