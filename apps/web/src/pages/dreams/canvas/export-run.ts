import type { DreamBoardDetail, DreamBoardItem, DreamCredit } from '@cupula/contracts';
import type Konva from 'konva';
import type { CanvasPalette } from './canvas-colors.ts';
import {
  boardExportConfig,
  downloadBlob,
  exportCredits,
  exportFileName,
  requestStageBlob,
  wallpaperConfig,
  type ExportConfig,
  type ExportRequest,
  type ExportRect,
} from './export-render.ts';
import { boundsOf } from './canvas-geometry.ts';

export interface StageExportInput {
  readonly stage: Konva.Stage;
  readonly board: DreamBoardDetail;
  readonly items: readonly DreamBoardItem[];
  readonly palette: CanvasPalette;
  readonly request: ExportRequest;
  readonly day: string;
}

export interface StageExportResult {
  readonly config: ExportConfig;
  readonly filename: string;
  readonly creditsFile: string | null;
}

function creditsOf(board: DreamBoardDetail): { text: string | null; file: string | null } {
  const credits: { readonly credit: DreamCredit | null }[] = [
    ...board.items.flatMap((item) => (item.kind === 'image' ? [{ credit: item.credit }] : [])),
    ...board.dreams.flatMap((dream) => [{ credit: dream.credit }]),
  ];
  return exportCredits(credits);
}

async function footerLayer(
  stage: Konva.Stage,
  text: string,
  rect: ExportRect,
  palette: CanvasPalette,
): Promise<Konva.Layer> {
  const KonvaModule = await import('konva');
  const KonvaApi = KonvaModule.default;
  const height = Math.max(28, Math.round(rect.height * 0.05));
  const layer = new KonvaApi.Layer({ listening: false });
  layer.add(
    new KonvaApi.Rect({
      x: rect.x,
      y: rect.y + rect.height - height,
      width: rect.width,
      height,
      fill: palette.ink,
      opacity: 0.66,
    }),
  );
  layer.add(
    new KonvaApi.Text({
      x: rect.x + 12,
      y: rect.y + rect.height - height + height / 2 - 8,
      width: rect.width - 24,
      text,
      fontFamily: palette.fontSans,
      fontSize: 16,
      fill: palette.paper,
      ellipsis: true,
      wrap: 'none',
    }),
  );
  stage.add(layer);
  layer.batchDraw();
  return layer;
}

export async function runStageExport(input: StageExportInput): Promise<StageExportResult> {
  const { stage, board, items, palette, request, day } = input;
  const bounds = boundsOf(items);
  if (bounds === null) throw new Error('Quadro vazio');
  const config =
    request.mode === 'board'
      ? boardExportConfig(bounds)
      : wallpaperConfig(request.crop, request.ratio);
  if (config === null) throw new Error('Quadro vazio');

  const scale = stage.scaleX();
  const position = stage.position();
  stage.scale({ x: 1, y: 1 });
  stage.position({ x: 0, y: 0 });
  stage.batchDraw();

  const credits = creditsOf(board);
  let footer: Konva.Layer | null = null;
  try {
    if (credits.text !== null) {
      footer = await footerLayer(stage, credits.text, config.rect, palette);
    }
    const blob = await requestStageBlob(stage, {
      x: config.rect.x,
      y: config.rect.y,
      width: config.rect.width,
      height: config.rect.height,
      pixelRatio: config.pixelRatio,
    });
    const filename = exportFileName(board.name, day);
    downloadBlob(blob, filename);
    if (credits.file !== null) {
      downloadBlob(
        new Blob([credits.file], { type: 'text/plain;charset=utf-8' }),
        filename.replace(/\.png$/, '-creditos.txt'),
      );
    }
    return { config, filename, creditsFile: credits.file };
  } finally {
    footer?.destroy();
    stage.scale({ x: scale, y: scale });
    stage.position(position);
    stage.batchDraw();
  }
}
