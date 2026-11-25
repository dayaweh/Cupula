import { describe, expect, it } from 'vitest';
import { canvasKeyAction } from './canvas-keyboard.ts';

describe('teclado da área livre', () => {
  it('move 1 px com as setas', () => {
    expect(canvasKeyAction({ key: 'ArrowLeft' })).toEqual({ type: 'move', dx: -1, dy: 0 });
    expect(canvasKeyAction({ key: 'ArrowRight' })).toEqual({ type: 'move', dx: 1, dy: 0 });
    expect(canvasKeyAction({ key: 'ArrowUp' })).toEqual({ type: 'move', dx: 0, dy: -1 });
    expect(canvasKeyAction({ key: 'ArrowDown' })).toEqual({ type: 'move', dx: 0, dy: 1 });
  });

  it('move 10 px com Shift', () => {
    expect(canvasKeyAction({ key: 'ArrowLeft', shiftKey: true })).toEqual({
      type: 'move',
      dx: -10,
      dy: 0,
    });
    expect(canvasKeyAction({ key: 'ArrowDown', shiftKey: true })).toEqual({
      type: 'move',
      dx: 0,
      dy: 10,
    });
  });

  it('gira 1° com [ e ] e 15° com Shift', () => {
    expect(canvasKeyAction({ key: '[' })).toEqual({ type: 'rotate', degrees: -1 });
    expect(canvasKeyAction({ key: ']' })).toEqual({ type: 'rotate', degrees: 1 });
    expect(canvasKeyAction({ key: '[', shiftKey: true })).toEqual({ type: 'rotate', degrees: -15 });
    expect(canvasKeyAction({ key: ']', shiftKey: true })).toEqual({ type: 'rotate', degrees: 15 });
  });

  it('muda o tamanho em 5% com + e -', () => {
    expect(canvasKeyAction({ key: '+' })).toEqual({ type: 'resize', factor: 1.05 });
    expect(canvasKeyAction({ key: '=' })).toEqual({ type: 'resize', factor: 1.05 });
    expect(canvasKeyAction({ key: '-' })).toEqual({ type: 'resize', factor: 0.95 });
  });

  it('apaga com Delete e limpa a seleção com Esc', () => {
    expect(canvasKeyAction({ key: 'Delete' })).toEqual({ type: 'delete' });
    expect(canvasKeyAction({ key: 'Backspace' })).toEqual({ type: 'delete' });
    expect(canvasKeyAction({ key: 'Escape' })).toEqual({ type: 'deselect' });
  });

  it('desfaz com Ctrl+Z e refaz com Ctrl+Shift+Z', () => {
    expect(canvasKeyAction({ key: 'z', ctrlKey: true })).toEqual({ type: 'undo' });
    expect(canvasKeyAction({ key: 'z', metaKey: true })).toEqual({ type: 'undo' });
    expect(canvasKeyAction({ key: 'z', ctrlKey: true, shiftKey: true })).toEqual({ type: 'redo' });
    expect(canvasKeyAction({ key: 'y', ctrlKey: true })).toEqual({ type: 'redo' });
  });

  it('não interfere em campo de texto nem em atalho com Alt', () => {
    expect(canvasKeyAction({ key: 'Delete', editable: true })).toEqual({ type: 'none' });
    expect(canvasKeyAction({ key: 'ArrowLeft', editable: true })).toEqual({ type: 'none' });
    expect(canvasKeyAction({ key: 'ArrowLeft', altKey: true })).toEqual({ type: 'none' });
    expect(canvasKeyAction({ key: 'a' })).toEqual({ type: 'none' });
  });
});
