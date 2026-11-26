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

function sameGeometry(left: DreamBoardItem, right: DreamBoardItem): boolean {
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
  before: readonly DreamBoardItem[],
  after: readonly DreamBoardItem[],
): DreamBoardItem[] {
  const previous = new Map(before.map((item) => [item.id, item]));
  return after.filter((item) => {
    const prior = previous.get(item.id);
    return prior === undefined || !sameGeometry(prior, item);
  });
}

export function sameLayout(
  left: readonly DreamBoardItem[],
  right: readonly DreamBoardItem[],
): boolean {
  if (left.length !== right.length) return false;
  const byId = new Map(left.map((item) => [item.id, item]));
  return right.every((item) => {
    const other = byId.get(item.id);
    return other !== undefined && sameGeometry(other, item);
  });
}

export interface CanvasStepDeps {
  save(input: DreamLayoutInput): Promise<unknown>;
  reload(): Promise<unknown>;
  onConflict(): void;
}

export async function saveCanvasStep(
  deps: CanvasStepDeps,
  before: readonly DreamBoardItem[],
  after: readonly DreamBoardItem[],
  layoutRevision: number,
): Promise<'saved' | 'reloaded' | 'unchanged'> {
  const changed = diffLayout(before, after);
  if (changed.length === 0) return 'unchanged';
  try {
    await deps.save(layoutPayload(changed, layoutRevision));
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
