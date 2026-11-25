import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import {
  useAddDreamBoardItem,
  useDreamBoard,
  useDreamBoards,
  useSaveDreamBoardLayout,
  useSetDreamBoardMain,
} from './dream-board-hooks.ts';
import { dreamKeys } from './dream-hooks.ts';
import { getDreamBoard } from './dream-boards.ts';

function setup() {
  const api = new FakeApi().install();
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 0 },
      mutations: { retry: false },
    },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { api, client, wrapper };
}

function invalidated(client: QueryClient, key: Parameters<QueryClient['getQueryState']>[0]) {
  return client.getQueryState(key)?.isInvalidated;
}

describe('hooks de Quadros: consultas', () => {
  it('lê a lista e o detalhe do quadro', async () => {
    const { api, wrapper } = setup();
    const board = api.ensureMainDreamBoard();
    const dream = api.addDream('Casa de pedra');
    api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });

    const list = renderHook(() => useDreamBoards(), { wrapper });
    await waitFor(() => {
      expect(list.result.current.isSuccess).toBe(true);
    });
    expect(list.result.current.data?.items[0]?.id).toBe(board.id);

    const detail = renderHook(() => useDreamBoard(board.id), { wrapper });
    await waitFor(() => {
      expect(detail.result.current.isSuccess).toBe(true);
    });
    expect(detail.result.current.data?.dreams.map((item) => item.id)).toEqual([dream.id]);
  });
});

describe('hooks de Quadros: invalidação', () => {
  it('acrescentar item refaz os quadros', async () => {
    const { api, client, wrapper } = setup();
    const board = api.ensureMainDreamBoard();
    client.setQueryData(dreamKeys.boards, { items: [] });
    client.setQueryData(dreamKeys.board(board.id), await getDreamBoard(board.id));

    const add = renderHook(() => useAddDreamBoardItem(), { wrapper });
    await act(async () => {
      await add.result.current.mutateAsync({
        id: board.id,
        input: { kind: 'text', text: '2027 é o ano da casa' },
      });
    });

    expect(invalidated(client, dreamKeys.board(board.id))).toBe(true);
    expect(invalidated(client, dreamKeys.boards)).toBe(true);
  });

  it('layout só invalida o quadro, com atualização otimista', async () => {
    const { api, client, wrapper } = setup();
    const board = api.ensureMainDreamBoard();
    const dream = api.addDream('Casa de pedra');
    const item = api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });
    client.setQueryData(dreamKeys.board(board.id), await getDreamBoard(board.id));
    client.setQueryData(dreamKeys.boards, { items: [] });
    client.setQueryData(dreamKeys.all, {});

    const save = renderHook(() => useSaveDreamBoardLayout(), { wrapper });
    await act(async () => {
      await save.result.current.mutateAsync({
        id: board.id,
        input: {
          layoutRevision: 1,
          items: [{ id: item.id, x: 200, y: 120, width: 300, height: 400, rotation: 8, z: 2 }],
        },
      });
    });

    const salvo = client.getQueryData<Awaited<ReturnType<typeof getDreamBoard>>>(
      dreamKeys.board(board.id),
    );
    expect(salvo?.items[0]).toMatchObject({ x: 200, y: 120, rotation: 8 });
    expect(invalidated(client, dreamKeys.board(board.id))).toBe(true);
    expect(invalidated(client, dreamKeys.all)).toBe(false);
    expect(invalidated(client, dreamKeys.boards)).toBe(false);
  });

  it('volta o layout otimista quando o servidor recusa', async () => {
    const { api, client, wrapper } = setup();
    const board = api.ensureMainDreamBoard();
    const dream = api.addDream('Casa de pedra');
    const item = api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });
    client.setQueryData(dreamKeys.board(board.id), await getDreamBoard(board.id));
    api.force(`PUT /dreams/boards/${board.id}/layout`, 409, 'conflict');

    const save = renderHook(() => useSaveDreamBoardLayout(), { wrapper });
    await act(async () => {
      await expect(
        save.result.current.mutateAsync({
          id: board.id,
          input: {
            layoutRevision: 1,
            items: [{ id: item.id, x: 200, y: 120, width: 300, height: 400, rotation: 0, z: 1 }],
          },
        }),
      ).rejects.toMatchObject({ status: 409 });
    });

    const voltou = client.getQueryData<Awaited<ReturnType<typeof getDreamBoard>>>(
      dreamKeys.board(board.id),
    );
    expect(voltou?.items[0]).toMatchObject({ x: 80, y: 80 });
  });

  it('trocar o principal refaz os quadros', async () => {
    const { api, client, wrapper } = setup();
    const primeiro = api.addDreamBoard('Primeiro');
    const segundo = api.addDreamBoard('Segundo');
    client.setQueryData(dreamKeys.board(primeiro.id), await getDreamBoard(primeiro.id));
    client.setQueryData(dreamKeys.board(segundo.id), await getDreamBoard(segundo.id));
    client.setQueryData(dreamKeys.boards, { items: [] });

    const main = renderHook(() => useSetDreamBoardMain(), { wrapper });
    await act(async () => {
      await main.result.current.mutateAsync(segundo.id);
    });

    expect(invalidated(client, dreamKeys.boards)).toBe(true);
    expect(invalidated(client, dreamKeys.board(primeiro.id))).toBe(true);
    expect(invalidated(client, dreamKeys.board(segundo.id))).toBe(true);
  });
});
