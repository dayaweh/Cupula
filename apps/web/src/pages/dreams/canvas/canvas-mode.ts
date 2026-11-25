import { zoomIn, zoomOut } from './canvas-geometry.ts';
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
