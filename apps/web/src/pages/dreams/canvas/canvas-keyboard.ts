import { useEffect } from 'react';
import type { CanvasController } from './canvas-controller.ts';

export interface CanvasKeyInput {
  readonly key: string;
  readonly shiftKey?: boolean | undefined;
  readonly ctrlKey?: boolean | undefined;
  readonly metaKey?: boolean | undefined;
  readonly altKey?: boolean | undefined;
  readonly editable?: boolean | undefined;
}

export type CanvasKeyAction =
  | { readonly type: 'move'; readonly dx: number; readonly dy: number }
  | { readonly type: 'rotate'; readonly degrees: number }
  | { readonly type: 'resize'; readonly factor: number }
  | { readonly type: 'delete' }
  | { readonly type: 'undo' }
  | { readonly type: 'redo' }
  | { readonly type: 'deselect' }
  | { readonly type: 'none' };

const NONE: CanvasKeyAction = { type: 'none' };

const ARROWS: Record<string, { readonly dx: number; readonly dy: number }> = {
  ArrowLeft: { dx: -1, dy: 0 },
  ArrowRight: { dx: 1, dy: 0 },
  ArrowUp: { dx: 0, dy: -1 },
  ArrowDown: { dx: 0, dy: 1 },
};

export function canvasKeyAction(input: CanvasKeyInput): CanvasKeyAction {
  if (input.editable === true) return NONE;
  const shift = input.shiftKey === true;
  const command = input.ctrlKey === true || input.metaKey === true;
  if (input.altKey === true) return NONE;

  if (command && input.key.toLowerCase() === 'z') {
    return { type: shift ? 'redo' : 'undo' };
  }
  if (command && input.key.toLowerCase() === 'y') {
    return { type: 'redo' };
  }
  if (command) return NONE;

  const arrow = ARROWS[input.key];
  if (arrow !== undefined) {
    const step = shift ? 10 : 1;
    return { type: 'move', dx: arrow.dx * step, dy: arrow.dy * step };
  }
  if (input.key === '[') return { type: 'rotate', degrees: shift ? -15 : -1 };
  if (input.key === ']') return { type: 'rotate', degrees: shift ? 15 : 1 };
  if (input.key === '+' || input.key === '=') return { type: 'resize', factor: 1.05 };
  if (input.key === '-' || input.key === '_') return { type: 'resize', factor: 0.95 };
  if (input.key === 'Delete' || input.key === 'Backspace') return { type: 'delete' };
  if (input.key === 'Escape') return { type: 'deselect' };
  return NONE;
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'OPTION';
}

export function useCanvasKeyboard(controller: CanvasController): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = canvasKeyAction({
        key: event.key,
        shiftKey: event.shiftKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        editable: isEditableTarget(event.target),
      });
      if (action.type === 'none') return;
      const needsSelection =
        action.type === 'move' ||
        action.type === 'rotate' ||
        action.type === 'resize' ||
        action.type === 'delete';
      if (needsSelection && controller.selectedIds.length === 0) return;
      event.preventDefault();
      switch (action.type) {
        case 'move':
          controller.nudge(action.dx, action.dy);
          return;
        case 'rotate':
          controller.rotate(action.degrees);
          return;
        case 'resize':
          controller.resize(action.factor);
          return;
        case 'delete':
          controller.removeSelected();
          return;
        case 'undo':
          controller.undo();
          return;
        case 'redo':
          controller.redo();
          return;
        case 'deselect':
          controller.clearSelection();
          return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [controller]);
}
