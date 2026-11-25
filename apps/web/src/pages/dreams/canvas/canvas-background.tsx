import type { DreamBoardBackground, DreamBoardDetail } from '@cupula/contracts';
import { useTheme } from '@cupula/ui';
import { useEffect, useState } from 'react';
import { Image as KonvaImage, Layer, Rect } from 'react-konva';
import { meanLuminanceOf, veilAlpha, type CanvasPalette } from './canvas-colors.ts';
import { dreamFileSrc } from '../dream-format.tsx';

const SURFACE = { x: -4_000, y: -4_000, width: 12_000, height: 12_000 };
const IMAGE_FRAME = { x: 0, y: 0, width: 2_400, height: 1_500 };

function useHtmlImage(src: string | undefined): HTMLImageElement | null {
  const [loaded, setLoaded] = useState<{
    readonly src: string;
    readonly image: HTMLImageElement;
  } | null>(null);
  useEffect(() => {
    if (src === undefined) return;
    let alive = true;
    const next = new window.Image();
    next.onload = () => {
      if (alive) setLoaded({ src, image: next });
    };
    next.src = src;
    return () => {
      alive = false;
      next.onload = null;
    };
  }, [src]);
  return loaded !== null && loaded.src === src ? loaded.image : null;
}

function luminanceOf(image: HTMLImageElement): number {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    const context = canvas.getContext('2d');
    if (context === null) return 0.5;
    context.drawImage(image, 0, 0, 32, 32);
    return meanLuminanceOf(context.getImageData(0, 0, 32, 32).data);
  } catch {
    return 0.5;
  }
}

export interface CanvasBackgroundProps {
  readonly board: DreamBoardDetail;
  readonly palette: CanvasPalette;
}

export function CanvasBackground({ board, palette }: CanvasBackgroundProps) {
  const theme = useTheme();
  const src = dreamFileSrc(board.backgroundImage?.thumbFileId ?? null);
  const image = useHtmlImage(board.background === 'image' ? src : undefined);
  const alpha =
    image === null ? 0.55 : veilAlpha(luminanceOf(image), theme.resolved === 'dark' ? 0.9 : 0.1);
  const background: DreamBoardBackground = board.background;

  return (
    <Layer listening={false}>
      <Rect {...SURFACE} fill={palette.paper} />
      {background === 'paper' ? null : background === 'image' ? (
        <>
          {image === null ? (
            <Rect {...IMAGE_FRAME} fill={palette.areaSoft} />
          ) : (
            <KonvaImage
              image={image}
              x={IMAGE_FRAME.x}
              y={IMAGE_FRAME.y}
              width={IMAGE_FRAME.width}
              height={IMAGE_FRAME.height}
            />
          )}
          <Rect {...IMAGE_FRAME} fill={palette.wash} opacity={alpha} />
        </>
      ) : (
        <Rect
          {...SURFACE}
          fillLinearGradientStartPoint={{ x: SURFACE.x, y: SURFACE.y }}
          fillLinearGradientEndPoint={{
            x: SURFACE.x + SURFACE.width,
            y: SURFACE.y + SURFACE.height,
          }}
          fillLinearGradientColorStops={
            background === 'night'
              ? [0, palette.areaDeep, 0.55, palette.areaMid, 1, palette.paper]
              : background === 'mist'
                ? [0, palette.areaSoft, 0.5, palette.paper, 1, palette.areaSoft]
                : [0, palette.areaSoft, 0.55, palette.wash, 1, palette.paper]
          }
        />
      )}
    </Layer>
  );
}
