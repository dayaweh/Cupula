import type { DreamBoardItem } from '@cupula/contracts';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../api/client.ts';
import { createCanvasHistory, layoutPayload, saveCanvasStep } from './canvas-history.ts';

function item(id: string, x: number): DreamBoardItem {
  return {
    id,
    kind: 'text',
    text: 'frase',
    textStyle: 'phrase',
    x,
    y: 10,
    width: 200,
    height: 80,
    rotation: 0,
    z: 1,
    mosaicPosition: 0,
    revision: 1,
  };
}

describe('pilha de desfazer da área livre', () => {
  it('volta ao estado anterior e refaz', () => {
    const history = createCanvasHistory();
    history.reset([item('a', 0)]);
    history.commit([item('a', 10)]);
    history.commit([item('a', 20)]);
    expect(history.undo()?.items[0]?.x).toBe(10);
    expect(history.undo()?.items[0]?.x).toBe(0);
    expect(history.undo()).toBeNull();
    expect(history.redo()?.items[0]?.x).toBe(10);
    expect(history.redo()?.items[0]?.x).toBe(20);
    expect(history.redo()).toBeNull();
  });

  it('guarda no máximo 100 passos', () => {
    const history = createCanvasHistory();
    history.reset([item('a', 0)]);
    for (let step = 1; step <= 150; step += 1) history.commit([item('a', step)]);
    let undone = 0;
    while (history.undo() !== null) undone += 1;
    expect(undone).toBe(100);
    expect(history.canUndo).toBe(false);
  });

  it('descarta o futuro quando um novo passo entra depois de desfazer', () => {
    const history = createCanvasHistory();
    history.reset([item('a', 0)]);
    history.commit([item('a', 10)]);
    history.commit([item('a', 20)]);
    history.undo();
    history.commit([item('a', 99)]);
    expect(history.canRedo).toBe(false);
    expect(history.undo()?.items[0]?.x).toBe(10);
  });

  it('guarda os ids apagados para restaurar e apagar de novo', () => {
    const history = createCanvasHistory();
    history.reset([item('a', 0), item('b', 0)]);
    history.commit([item('a', 0)], ['b']);
    const undone = history.undo();
    expect(undone?.items.map((entry) => entry.id)).toEqual(['a', 'b']);
    expect(undone?.deletions).toEqual(['b']);
    const redone = history.redo();
    expect(redone?.items.map((entry) => entry.id)).toEqual(['a']);
    expect(redone?.deletions).toEqual(['b']);
  });

  it('zera ao sair do quadro', () => {
    const history = createCanvasHistory();
    history.reset([item('a', 0)]);
    history.commit([item('a', 10)]);
    history.clear();
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
    expect(history.undo()).toBeNull();
  });
});

describe('gravação do layout', () => {
  it('manda só a geometria dos itens com a revisão do quadro', () => {
    const payload = layoutPayload([item('a', 12), item('b', -3)], 7);
    expect(payload).toEqual({
      layoutRevision: 7,
      items: [
        { id: 'a', x: 12, y: 10, width: 200, height: 80, rotation: 0, z: 1 },
        { id: 'b', x: -3, y: 10, width: 200, height: 80, rotation: 0, z: 1 },
      ],
    });
  });

  it('grava o passo e devolve "saved"', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const result = await saveCanvasStep(
      { save, reload: vi.fn(), onConflict: vi.fn() },
      [item('a', 12)],
      7,
    );
    expect(result).toBe('saved');
    expect(save).toHaveBeenCalledWith({
      layoutRevision: 7,
      items: [{ id: 'a', x: 12, y: 10, width: 200, height: 80, rotation: 0, z: 1 }],
    });
  });

  it('em 409 recarrega o quadro e avisa em vez de insistir', async () => {
    const save = vi
      .fn()
      .mockRejectedValue(new ApiError({ status: 409, code: 'conflict', message: 'Vencida.' }));
    const reload = vi.fn().mockResolvedValue(undefined);
    const onConflict = vi.fn();
    const result = await saveCanvasStep({ save, reload, onConflict }, [item('a', 1)], 3);
    expect(result).toBe('reloaded');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(onConflict).toHaveBeenCalledTimes(1);
  });

  it('propaga erro que não é conflito', async () => {
    const save = vi
      .fn()
      .mockRejectedValue(new ApiError({ status: 500, code: 'internal_error', message: 'Erro.' }));
    const reload = vi.fn();
    await expect(
      saveCanvasStep({ save, reload, onConflict: vi.fn() }, [item('a', 1)], 3),
    ).rejects.toThrow('Erro.');
    expect(reload).not.toHaveBeenCalled();
  });
});
