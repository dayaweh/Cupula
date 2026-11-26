import type { DreamGeometry } from '@cupula/contracts';
import { LIMITS } from '@cupula/contracts';

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 4;
export const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4] as const;
export const TOOLBAR_OFFSET = 98;

export interface ViewTransform {
  readonly zoom: number;
  readonly pan: { readonly x: number; readonly y: number };
}

export interface ItemBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface LayoutNode extends DreamGeometry {
  readonly id: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function whole(value: number, min: number, max: number): number {
  return clamp(Math.round(value), min, max);
}

export function clampGeometry(geometry: DreamGeometry): DreamGeometry {
  return {
    x: whole(geometry.x, -LIMITS.dreamCoord, LIMITS.dreamCoord),
    y: whole(geometry.y, -LIMITS.dreamCoord, LIMITS.dreamCoord),
    width: whole(geometry.width, LIMITS.dreamSizeMin, LIMITS.dreamSizeMax),
    height: whole(geometry.height, LIMITS.dreamSizeMin, LIMITS.dreamSizeMax),
    rotation: whole(geometry.rotation, -180, 180),
    z: Math.round(geometry.z),
  };
}

export function moveGeometry(geometry: DreamGeometry, dx: number, dy: number): DreamGeometry {
  return clampGeometry({ ...geometry, x: geometry.x + dx, y: geometry.y + dy });
}

export function resizeGeometry(geometry: DreamGeometry, factor: number): DreamGeometry {
  return clampGeometry({
    ...geometry,
    width: geometry.width * factor,
    height: geometry.height * factor,
  });
}

export function normalizeRotation(value: number): number {
  return ((((Math.round(value) + 180) % 360) + 360) % 360) - 180;
}

export function rotateGeometry(geometry: DreamGeometry, degrees: number): DreamGeometry {
  return clampGeometry({ ...geometry, rotation: normalizeRotation(geometry.rotation + degrees) });
}

export function snapRotation(degrees: number, shift: boolean): number {
  if (!shift) return Math.round(degrees);
  return Math.round(degrees / 15) * 15;
}

export function rotationSnaps(shift: boolean): number[] {
  if (!shift) return [];
  return Array.from({ length: 24 }, (_, index) => index * 15);
}

export function transformGeometry(
  geometry: DreamGeometry,
  box: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly rotation: number;
  },
): DreamGeometry {
  return clampGeometry({ ...box, z: geometry.z });
}

export interface TransformNode {
  x(): number;
  y(): number;
  width(): number;
  height(): number;
  rotation(): number;
  scaleX(): number;
  scaleY(): number;
}

export function nodeGeometry(node: TransformNode, z: number): DreamGeometry {
  return clampGeometry({
    x: node.x(),
    y: node.y(),
    width: node.width() * node.scaleX(),
    height: node.height() * node.scaleY(),
    rotation: node.rotation(),
    z,
  });
}

export interface DragNode {
  x(): number;
  y(): number;
}

export function stagePanAfterDrag(
  target: DragNode,
  stage: DragNode | null,
): { readonly x: number; readonly y: number } | null {
  if (stage === null || target !== stage) return null;
  return { x: Math.round(target.x()), y: Math.round(target.y()) };
}

export function clampZoom(zoom: number): number {
  return Math.round(clamp(zoom, MIN_ZOOM, MAX_ZOOM) * 100) / 100;
}

export function zoomIn(zoom: number): number {
  const next = ZOOM_STEPS.find((step) => step > clampZoom(zoom));
  return clampZoom(next ?? MAX_ZOOM);
}

export function zoomOut(zoom: number): number {
  const previous = [...ZOOM_STEPS].reverse().find((step) => step < clampZoom(zoom));
  return clampZoom(previous ?? MIN_ZOOM);
}

export function fitZoom(
  bounds: { readonly width: number; readonly height: number },
  viewport: { readonly width: number; readonly height: number },
  padding: number,
): number {
  const width = Math.max(1, viewport.width - padding * 2);
  const height = Math.max(1, viewport.height - padding * 2);
  return clampZoom(Math.min(width / bounds.width, height / bounds.height));
}

export function toolbarPosition(
  item: { readonly x: number; readonly y: number },
  zoom: number,
  pan: { readonly x: number; readonly y: number },
): { readonly x: number; readonly y: number } {
  return {
    x: Math.round(pan.x + item.x * zoom),
    y: Math.round(pan.y + item.y * zoom - TOOLBAR_OFFSET),
  };
}

export function fitPan(
  bounds: ItemBounds,
  viewport: { readonly width: number; readonly height: number },
  zoom: number,
): { readonly x: number; readonly y: number } {
  return {
    x: Math.round((viewport.width - bounds.width * zoom) / 2 - bounds.x * zoom),
    y: Math.round((viewport.height - bounds.height * zoom) / 2 - bounds.y * zoom),
  };
}

export function viewCenter(
  viewport: { readonly width: number; readonly height: number },
  transform: ViewTransform,
): { readonly x: number; readonly y: number } {
  return {
    x: Math.round((viewport.width / 2 - transform.pan.x) / transform.zoom),
    y: Math.round((viewport.height / 2 - transform.pan.y) / transform.zoom),
  };
}

export function centeredGeometry(
  size: { readonly width: number; readonly height: number },
  center: { readonly x: number; readonly y: number },
): { readonly x: number; readonly y: number } {
  return {
    x: Math.round(center.x - size.width / 2),
    y: Math.round(center.y - size.height / 2),
  };
}

export function boundsOf(items: readonly LayoutNode[]): ItemBounds | null {
  if (items.length === 0) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const item of items) {
    const radians = (item.rotation * Math.PI) / 180;
    const cos = Math.abs(Math.cos(radians));
    const sin = Math.abs(Math.sin(radians));
    const halfWidth = (item.width / 2) * cos + (item.height / 2) * sin;
    const halfHeight = (item.width / 2) * sin + (item.height / 2) * cos;
    const centerX = item.x + item.width / 2;
    const centerY = item.y + item.height / 2;
    minX = Math.min(minX, centerX - halfWidth);
    minY = Math.min(minY, centerY - halfHeight);
    maxX = Math.max(maxX, centerX + halfWidth);
    maxY = Math.max(maxY, centerY + halfHeight);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
