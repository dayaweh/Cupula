import { clampZoom, zoomIn, zoomOut } from './canvas-geometry.ts';
import { useEffect, useState } from 'react';

export interface ReadOnlyInput {
  readonly narrow: boolean;
  readonly coarsePointer: boolean;
  readonly canEdit: boolean;
}

export function readOnlyMode(input: ReadOnlyInput): boolean {
  if (!input.canEdit) return true;
  return input.narrow || input.coarsePointer;
}

export function wheelZoom(zoom: number, deltaY: number): number {
  return deltaY < 0 ? zoomIn(zoom) : zoomOut(zoom);
}

export interface TouchPoint {
  readonly clientX: number;
  readonly clientY: number;
}

export interface PinchStart {
  readonly zoom: number;
  readonly pan: { readonly x: number; readonly y: number };
  readonly center: { readonly x: number; readonly y: number };
  readonly distance: number;
}

export interface PinchTransform {
  readonly zoom: number;
  readonly pan: { readonly x: number; readonly y: number };
}

export function touchDistance(first: TouchPoint, second: TouchPoint): number {
  return Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY);
}

export function touchCenter(
  first: TouchPoint,
  second: TouchPoint,
): { readonly x: number; readonly y: number } {
  return {
    x: (first.clientX + second.clientX) / 2,
    y: (first.clientY + second.clientY) / 2,
  };
}

export function pinchTransform(
  start: PinchStart,
  center: { readonly x: number; readonly y: number },
  distance: number,
): PinchTransform {
  const ratio = start.distance <= 0 ? 1 : distance / start.distance;
  const zoom = clampZoom(start.zoom * ratio);
  const worldX = (start.center.x - start.pan.x) / start.zoom;
  const worldY = (start.center.y - start.pan.y) / start.zoom;
  return {
    zoom,
    pan: {
      x: Math.round(center.x - worldX * zoom),
      y: Math.round(center.y - worldY * zoom),
    },
  };
}

export function coarsePointerQuery(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(pointer: coarse)').matches;
}

export function canEditRole(role: 'owner' | 'editor' | 'viewer' | null): boolean {
  return role !== 'viewer';
}

export function useCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState(coarsePointerQuery);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(pointer: coarse)');
    const onChange = () => {
      setCoarse(query.matches);
    };
    query.addEventListener('change', onChange);
    return () => {
      query.removeEventListener('change', onChange);
    };
  }, []);
  return coarse;
}
