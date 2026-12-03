import type { DreamBoardDetail } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { useTheme } from '@cupula/ui';
import type Konva from 'konva';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Layer, Stage, Transformer } from 'react-konva';
import { CanvasBackground } from './canvas-background.tsx';
import type { CanvasController } from './canvas-controller.ts';
import { CanvasDreamPanel } from './canvas-dream-panel.tsx';
import {
  boundsOf,
  clampGeometry,
  fitPan,
  fitZoom,
  rotationSnaps,
  stagePanAfterDrag,
  toolbarPosition,
  zoomIn,
  zoomOut,
} from './canvas-geometry.ts';
import { CanvasItem } from './canvas-item.tsx';
import { isEditableTarget, useCanvasKeyboard } from './canvas-keyboard.ts';
import {
  pinchTransform,
  touchCenter,
  touchDistance,
  wheelZoom,
  type PinchStart,
} from './canvas-mode.ts';
import { paletteForTheme } from './canvas-colors.ts';
import { CanvasToolbar } from './canvas-toolbar.tsx';

function useViewportSize(ref: RefObject<HTMLDivElement | null>) {
  const [size, setSize] = useState({ width: 1_280, height: 700 });
  useEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const update = () => {
      setSize({
        width: element.clientWidth > 0 ? element.clientWidth : 1_280,
        height: element.clientHeight > 0 ? element.clientHeight : 700,
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [ref]);
  return size;
}

function useShiftHeld(): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.key === 'Shift') setHeld(true);
    };
    const up = (event: KeyboardEvent) => {
      if (event.key === 'Shift') setHeld(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);
  return held;
}

function useSpaceHeld(): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat) return;
      const active = document.activeElement;
      if (
        isEditableTarget(event.target) ||
        (active instanceof HTMLElement && (active.tagName === 'BUTTON' || active.tagName === 'A'))
      ) {
        return;
      }
      event.preventDefault();
      setHeld(true);
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === 'Space') setHeld(false);
    };
    const blur = () => {
      setHeld(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, []);
  return held;
}

export interface BoardCanvasProps {
  readonly board: DreamBoardDetail;
  readonly controller: CanvasController;
  readonly onShowMosaic: () => void;
  readonly stageRef: RefObject<Konva.Stage | null>;
}

export default function BoardCanvas({
  board,
  controller,
  onShowMosaic,
  stageRef,
}: BoardCanvasProps) {
  const t = useT();
  const containerRef = useRef<HTMLDivElement>(null);
  const transformerRef = useRef<Konva.Transformer>(null);
  const theme = useTheme();
  const [panelDreamId, setPanelDreamId] = useState<string | null>(null);
  const viewport = useViewportSize(containerRef);
  const shift = useShiftHeld();
  const spaceHeld = useSpaceHeld();
  const gestureRef = useRef<PinchStart | null>(null);
  const readOnly = controller.readOnly;
  const panning = spaceHeld && !readOnly;
  const locked = readOnly || panning;
  const { zoom, pan } = controller.transform;
  const items = controller.items;
  const palette = useMemo(() => paletteForTheme(theme.resolved), [theme.resolved]);

  useCanvasKeyboard(controller);

  useEffect(() => {
    controller.setViewport?.(viewport);
  }, [controller, viewport]);

  useEffect(() => {
    const element = containerRef.current;
    if (element === null) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      controller.setZoom(wheelZoom(controller.transform.zoom, event.deltaY));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      element.removeEventListener('wheel', onWheel);
    };
  }, [controller]);

  useEffect(() => {
    const element = containerRef.current;
    if (element === null) return;
    const begin = (event: TouchEvent) => {
      if (event.touches.length !== 2) {
        gestureRef.current = null;
        return;
      }
      const first = event.touches[0];
      const second = event.touches[1];
      if (first === undefined || second === undefined) return;
      event.stopPropagation();
      gestureRef.current = {
        zoom: controller.transform.zoom,
        pan: controller.transform.pan,
        center: touchCenter(first, second),
        distance: touchDistance(first, second),
      };
    };
    const move = (event: TouchEvent) => {
      const start = gestureRef.current;
      if (start === null || event.touches.length !== 2) return;
      const first = event.touches[0];
      const second = event.touches[1];
      if (first === undefined || second === undefined) return;
      event.stopPropagation();
      event.preventDefault();
      const next = pinchTransform(start, touchCenter(first, second), touchDistance(first, second));
      controller.setZoom(next.zoom);
      controller.setPan(next.pan);
    };
    const end = () => {
      gestureRef.current = null;
    };
    element.addEventListener('touchstart', begin, { capture: true });
    element.addEventListener('touchmove', move, { capture: true, passive: false });
    element.addEventListener('touchend', end);
    element.addEventListener('touchcancel', end);
    return () => {
      element.removeEventListener('touchstart', begin, { capture: true });
      element.removeEventListener('touchmove', move, { capture: true });
      element.removeEventListener('touchend', end);
      element.removeEventListener('touchcancel', end);
    };
  }, [controller]);

  useEffect(() => {
    const transformer = transformerRef.current;
    const stage = stageRef.current;
    if (transformer === null || stage === null) return;
    if (typeof stage.findOne !== 'function') return;
    const nodes = controller.selectedIds.flatMap((id) => {
      const node = stage.findOne(`#${id}`);
      return node === undefined ? [] : [node];
    });
    transformer.nodes(nodes);
    transformer.getLayer()?.batchDraw();
  }, [controller.selectedIds, controller.items, stageRef]);

  const sorted = [...items].sort(
    (left, right) => left.z - right.z || left.id.localeCompare(right.id),
  );
  const selected = items.filter((item) => controller.selectedIds.includes(item.id));
  const primary = selected[0] ?? null;
  const panelDream =
    panelDreamId === null
      ? null
      : (board.dreams.find((dream) => dream.id === panelDreamId) ?? null);

  const fit = () => {
    const bounds = boundsOf(items);
    if (bounds === null) return;
    const nextZoom = fitZoom(bounds, viewport, 64);
    controller.setZoom(nextZoom);
    controller.setPan(fitPan(bounds, viewport, nextZoom));
  };

  const openPanel = (dreamId: string) => {
    setPanelDreamId(dreamId);
  };

  return (
    <section
      aria-label={t('dreamCanvas.regionLabel')}
      data-area="dreams"
      className="grid min-w-0 gap-2"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 pt-3">
        <a
          href="?visao=mosaico"
          className="inline-flex min-h-6 items-center rounded-sm text-sm underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          onClick={(event) => {
            event.preventDefault();
            onShowMosaic();
          }}
        >
          {t('dreamCanvas.skipToMosaic')}
        </a>
        {items.length === 0 ? null : (
          <div className="ml-auto flex items-center gap-1 rounded-md border border-line bg-surface p-0.5 shadow-1">
            <button
              type="button"
              aria-label={t('dreamCanvas.zoomOut')}
              className="grid size-7 place-items-center rounded-sm text-ink-2 hover:bg-surface-2"
              onClick={() => {
                controller.setZoom(zoomOut(zoom));
              }}
            >
              −
            </button>
            <span className="min-w-12 text-center text-xs text-ink-2 tabular-nums">
              {t('dreamCanvas.zoomValue', { percent: Math.round(zoom * 100) })}
            </span>
            <button
              type="button"
              aria-label={t('dreamCanvas.zoomIn')}
              className="grid size-7 place-items-center rounded-sm text-ink-2 hover:bg-surface-2"
              onClick={() => {
                controller.setZoom(zoomIn(zoom));
              }}
            >
              +
            </button>
            <button
              type="button"
              className="rounded-sm px-2 py-1 text-xs text-ink-2 hover:bg-surface-2"
              onClick={fit}
            >
              {t('dreamCanvas.fitToScreen')}
            </button>
          </div>
        )}
      </div>

      {items.length === 0 ? (
        <div className="mx-3 mb-3 grid gap-1 rounded-lg border border-dashed border-line-strong bg-surface-2 p-6 text-center">
          <p className="font-display text-lg text-ink">{t('dreamCanvas.emptyTitle')}</p>
          <p className="text-sm text-ink-2">{t('dreamCanvas.emptyDescription')}</p>
        </div>
      ) : (
        <div className="relative min-w-0">
          <div
            ref={containerRef}
            aria-hidden="true"
            className="h-[70vh] min-h-80 w-full overflow-hidden rounded-t-none rounded-b-xl border border-line bg-paper motion-reduce:transition-none"
          >
            <Stage
              ref={stageRef}
              width={viewport.width}
              height={viewport.height}
              x={pan.x}
              y={pan.y}
              scaleX={zoom}
              scaleY={zoom}
              draggable={readOnly || panning}
              onDragEnd={(event) => {
                const next = stagePanAfterDrag(
                  event.target,
                  typeof event.target.getStage === 'function' ? event.target.getStage() : null,
                );
                if (next !== null) controller.setPan(next);
              }}
              onClick={(event) => {
                if (event.target === event.target.getStage()) controller.clearSelection();
              }}
            >
              <CanvasBackground board={board} palette={palette} />
              <Layer>
                {sorted.map((item) => (
                  <CanvasItem
                    key={item.id}
                    item={item}
                    dream={
                      item.kind === 'dream'
                        ? (board.dreams.find((dream) => dream.id === item.dreamId) ?? null)
                        : null
                    }
                    palette={palette}
                    selected={controller.selectedIds.includes(item.id)}
                    readOnly={locked}
                    onSelect={(id, additive) => {
                      controller.select(id, additive);
                    }}
                    onOpen={openPanel}
                    onCommit={(id, geometry) => {
                      controller.commit(id, geometry);
                    }}
                  />
                ))}
              </Layer>
              {locked ? null : (
                <Layer>
                  <Transformer
                    ref={transformerRef}
                    rotationSnaps={rotationSnaps(shift)}
                    rotateAnchorOffset={45}
                    anchorSize={10}
                    borderStroke={palette.areaMid}
                    borderStrokeWidth={1.5}
                    anchorStroke={palette.areaMid}
                    anchorFill={palette.surface}
                    boundBoxFunc={(_oldBox, newBox) => {
                      const clamped = clampGeometry({
                        x: newBox.x,
                        y: newBox.y,
                        width: newBox.width,
                        height: newBox.height,
                        rotation: newBox.rotation,
                        z: 0,
                      });
                      return { ...newBox, width: clamped.width, height: clamped.height };
                    }}
                  />
                </Layer>
              )}
            </Stage>
          </div>

          {readOnly ? (
            <p className="absolute bottom-2 left-2 rounded-sm bg-surface/90 px-2 py-1 text-xs text-ink-2">
              {t('dreamCanvas.readOnly')}
            </p>
          ) : null}

          {!readOnly && !panning && primary !== null ? (
            <CanvasToolbar
              hasDream={primary.kind === 'dream'}
              position={toolbarPosition(primary, zoom, pan)}
              onBringForward={() => {
                controller.bringForward(primary.id);
              }}
              onSendBack={() => {
                controller.sendBack(primary.id);
              }}
              onDelete={() => {
                controller.removeSelected();
              }}
              onOpen={() => {
                if (primary.kind === 'dream') openPanel(primary.dreamId);
              }}
            />
          ) : null}

          {panelDream === null ? null : (
            <div className="absolute inset-y-2 right-2 z-20 max-h-[calc(100%-1rem)]">
              <CanvasDreamPanel
                dream={panelDream}
                onClose={() => {
                  setPanelDreamId(null);
                }}
              />
            </div>
          )}
        </div>
      )}

      <p aria-live="polite" className="sr-only">
        {controller.announcement ?? ''}
      </p>
    </section>
  );
}
