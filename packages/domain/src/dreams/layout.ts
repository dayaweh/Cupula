import type { DreamGeometry } from '@cupula/contracts';
import { LIMITS } from '@cupula/contracts';

export interface LayoutItem extends DreamGeometry {
  readonly id: string;
}

export interface ViewportRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Bounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type MosaicTarget = 'top' | 'up' | 'down' | 'end';

export interface MosaicMove {
  readonly previous: readonly string[];
  readonly order: readonly string[];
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

export function nextZ(items: readonly { readonly z: number }[]): number {
  if (items.length === 0) {
    return 0;
  }
  let top = items[0]?.z ?? 0;
  for (const item of items) {
    if (item.z > top) {
      top = item.z;
    }
  }
  return top + 1;
}

export function centerOf(viewport: ViewportRect): Point {
  return {
    x: Math.round(viewport.x + viewport.width / 2),
    y: Math.round(viewport.y + viewport.height / 2),
  };
}

export function boundsOf(items: readonly LayoutItem[]): Bounds | null {
  if (items.length === 0) {
    return null;
  }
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

function sameGeometry(left: LayoutItem, right: LayoutItem): boolean {
  return (
    left.x === right.x &&
    left.y === right.y &&
    left.width === right.width &&
    left.height === right.height &&
    left.rotation === right.rotation &&
    left.z === right.z
  );
}

export function diffLayout(
  before: readonly LayoutItem[],
  after: readonly LayoutItem[],
): LayoutItem[] {
  const previous = new Map(before.map((item) => [item.id, item]));
  return after.filter((item) => {
    const prior = previous.get(item.id);
    return prior === undefined || !sameGeometry(prior, item);
  });
}

export function mosaicMove(
  items: readonly string[],
  itemId: string,
  target: MosaicTarget,
): MosaicMove {
  const previous = [...items];
  const order = [...items];
  const index = order.indexOf(itemId);
  if (index === -1) {
    return { previous, order };
  }
  if (target === 'top') {
    order.splice(index, 1);
    order.unshift(itemId);
    return { previous, order };
  }
  if (target === 'end') {
    order.splice(index, 1);
    order.push(itemId);
    return { previous, order };
  }
  const destination = target === 'up' ? index - 1 : index + 1;
  if (destination < 0 || destination >= order.length) {
    return { previous, order };
  }
  const removed = order.splice(index, 1);
  order.splice(destination, 0, ...removed);
  return { previous, order };
}
