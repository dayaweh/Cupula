import { describe, expect, it } from 'vitest';
import { getDreamBoard, removeDreamBoardItem } from '../../api/dream-boards.ts';
import { FakeApi } from '../../test/fake-api.ts';
import { undoLatestActivity } from './dream-undo.ts';

describe('desfazer do item apagado na fake-api', () => {
  it('restaura o item no quadro e deixa apagar de novo', async () => {
    const api = new FakeApi();
    const board = api.ensureMainDreamBoard();
    const dream = api.addDream('Casa de pedra');
    const item = api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });
    api.install();

    await removeDreamBoardItem(board.id, item.id);
    const gone = await getDreamBoard(board.id);
    expect(gone.items.map((entry) => entry.id)).not.toContain(item.id);

    expect(await undoLatestActivity(['dream_board_item_delete'], item.id)).toBe(true);
    const restored = await getDreamBoard(board.id);
    const itemAgain = restored.items.find((entry) => entry.id === item.id);
    expect(itemAgain).toEqual(item);

    await expect(removeDreamBoardItem(board.id, item.id)).resolves.toEqual({ ok: true });
  });
});
