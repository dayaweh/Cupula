import type { DreamBoardItem, DreamLayoutInput } from '@cupula/contracts';
import { LIMITS } from '@cupula/contracts';
import { isApiError } from '../../../api/client.ts';

export interface CanvasHistoryEntry {
  readonly items: readonly DreamBoardItem[];
  readonly deletions: readonly string[];
}

export interface CanvasHistory {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly size: number;
  reset(items: readonly DreamBoardItem[]): void;
  commit(items: readonly DreamBoardItem[], deletions?: readonly string[]): void;
  undo(): CanvasHistoryEntry | null;
  redo(): CanvasHistoryEntry | null;
  clear(): void;
}

export function createCanvasHistory(limit: number = LIMITS.dreamUndoSteps): CanvasHistory {
  let states: CanvasHistoryEntry[] = [];
  let index = -1;

  return {
    get canUndo() {
      return index > 0;
    },
    get canRedo() {
      return index >= 0 && index < states.length - 1;
    },
    get size() {
      return states.length;
    },
    reset(items) {
      states = [{ items: [...items], deletions: [] }];
      index = 0;
    },
    commit(items, deletions = []) {
      states = states.slice(0, index + 1);
      states.push({ items: [...items], deletions: [...deletions] });
      if (states.length > limit + 1) {
        states.shift();
      }
      index = states.length - 1;
    },
    undo() {
      if (index <= 0) return null;
      const leaving = states[index];
      const target = states[index - 1];
      index -= 1;
      if (target === undefined) return null;
      return { items: target.items, deletions: leaving?.deletions ?? [] };
    },
    redo() {
      if (index < 0 || index >= states.length - 1) return null;
      index += 1;
      const target = states[index];
      if (target === undefined) return null;
      return { items: target.items, deletions: target.deletions };
    },
    clear() {
      states = [];
      index = -1;
    },
  };
}

export function layoutPayload(
  items: readonly DreamBoardItem[],
  layoutRevision: number,
): DreamLayoutInput {
  return {
    layoutRevision,
    items: items.map((item) => ({
      id: item.id,
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
      rotation: item.rotation,
      z: item.z,
    })),
  };
}

export interface CanvasStepDeps {
  save(input: DreamLayoutInput): Promise<unknown>;
  reload(): Promise<unknown>;
  onConflict(): void;
}

export async function saveCanvasStep(
  deps: CanvasStepDeps,
  items: readonly DreamBoardItem[],
  layoutRevision: number,
): Promise<'saved' | 'reloaded'> {
  try {
    await deps.save(layoutPayload(items, layoutRevision));
    return 'saved';
  } catch (error) {
    if (isApiError(error) && error.status === 409) {
      await deps.reload();
      deps.onConflict();
      return 'reloaded';
    }
    throw error;
  }
}
