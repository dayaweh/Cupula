import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import {
  addDreamBoardItem,
  createDreamBoard,
  deleteDreamBoard,
  getDreamBoard,
  listDreamBoards,
  moveDreamBoardItemMosaic,
  reorderDreamBoards,
  saveDreamBoardLayout,
  setDreamBoardBackground,
  setDreamBoardMain,
  updateDreamBoard,
  updateDreamBoardItem,
  removeDreamBoardItem,
} from './dream-boards.ts';

function setup(): FakeApi {
  return new FakeApi().install();
}

describe('cliente de Quadros: leitura', () => {
  it('cria o principal pessoal no primeiro acesso, de forma idempotente', async () => {
    setup();

    const primeiro = await listDreamBoards();
    const segundo = await listDreamBoards();

    expect(primeiro.items).toHaveLength(1);
    expect(primeiro.items[0]?.name).toBe('Meu quadro');
    expect(primeiro.items[0]?.isMain).toBe(true);
    expect(primeiro.items[0]?.cupolaId).toBeNull();
    expect(primeiro.items[0]?.myRole).toBeNull();
    expect(segundo.items).toHaveLength(1);
  });

  it('lê o quadro com itens, sonhos e contagem', async () => {
    const api = setup();
    const board = api.addDreamBoard('Meu quadro');
    const dream = api.addDream('Casa de pedra');
    api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });
    api.addDreamBoardItem(board.id, { kind: 'text', text: '2027 é o ano da casa' });

    const detail = await getDreamBoard(board.id);

    expect(detail.name).toBe('Meu quadro');
    expect(detail.items).toHaveLength(2);
    expect(detail.items[0]?.kind).toBe('dream');
    expect(detail.items[1]?.kind).toBe('text');
    expect(detail.dreams.map((item) => item.id)).toEqual([dream.id]);
    expect(detail.counts).toEqual({ dreams: 1, items: 2 });
    expect(detail.layoutRevision).toBe(1);
  });

  it('quadro desconhecido responde 404', async () => {
    setup();
    await expect(getDreamBoard('00000000-0000-7000-8000-999999999999')).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
    });
  });
});

describe('cliente de Quadros: escrita', () => {
  it('o primeiro quadro do escopo nasce principal e o segundo não', async () => {
    const api = setup();
    const cupola = api.addCupola('Casa');

    const primeiro = await createDreamBoard({
      name: 'Casa',
      cupolaId: cupola.id,
      background: 'paper',
    });
    const segundo = await createDreamBoard({
      name: 'Família',
      cupolaId: cupola.id,
      background: 'paper',
    });

    expect(primeiro.isMain).toBe(true);
    expect(primeiro.myRole).toBe('owner');
    expect(segundo.isMain).toBe(false);
    expect((await listDreamBoards({ cupolaId: cupola.id })).items).toHaveLength(2);
  });

  it('troca o principal numa escrita só', async () => {
    const api = setup();
    const primeiro = api.addDreamBoard('Primeiro');
    const segundo = api.addDreamBoard('Segundo');

    await setDreamBoardMain(segundo.id);

    expect((await getDreamBoard(primeiro.id)).isMain).toBe(false);
    expect((await getDreamBoard(segundo.id)).isMain).toBe(true);
  });

  it('apagar o principal promove o mais antigo', async () => {
    const api = setup();
    const primeiro = api.addDreamBoard('Primeiro');
    const segundo = api.addDreamBoard('Segundo');
    await setDreamBoardMain(segundo.id);

    await deleteDreamBoard(segundo.id);

    expect((await getDreamBoard(primeiro.id)).isMain).toBe(true);
  });

  it('apagar o quadro principal devolve qual quadro virou principal', async () => {
    const api = setup();
    const primeiro = api.addDreamBoard('Primeiro');
    const segundo = api.addDreamBoard('Segundo');

    const result = await deleteDreamBoard(primeiro.id);

    expect(result).toEqual({ ok: true, mainBoardId: segundo.id });
  });

  it('renomeia com revisão e recusa revisão vencida', async () => {
    const api = setup();
    const board = api.addDreamBoard('Antigo');

    const renomeado = await updateDreamBoard(board.id, {
      baseRevision: board.revision,
      name: 'Novo nome',
    });
    expect(renomeado.name).toBe('Novo nome');

    await expect(
      updateDreamBoard(board.id, { baseRevision: board.revision, name: 'Outro' }),
    ).rejects.toMatchObject({ status: 409, code: 'conflict' });
  });

  it('reordena os quadros', async () => {
    const api = setup();
    const primeiro = api.addDreamBoard('Primeiro');
    const segundo = api.addDreamBoard('Segundo');

    await reorderDreamBoards([segundo.id, primeiro.id]);

    expect((await listDreamBoards()).items.map((item) => item.name)).toEqual([
      'Segundo',
      'Primeiro',
    ]);
  });
});

describe('cliente de Quadros: itens', () => {
  it('acrescenta sonho, frase e imagem decorativa', async () => {
    const api = setup();
    const board = api.ensureMainDreamBoard();
    const dream = api.addDream('Casa de pedra');

    const sonho = await addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });
    const frase = await addDreamBoardItem(board.id, {
      kind: 'text',
      text: '2027 é o ano da casa',
      textStyle: 'title',
    });
    const imagem = await addDreamBoardItem(board.id, {
      kind: 'image',
      upload: { fileId: api.id(), thumbFileId: api.id(), source: 'upload' },
    });

    expect(sonho.kind).toBe('dream');
    expect(frase.kind === 'text' && frase.textStyle).toBe('title');
    expect(imagem.kind === 'image' && imagem.image.source).toBe('upload');
    expect((await getDreamBoard(board.id)).items).toHaveLength(3);
  });

  it('sonho de outro escopo responde 400 e repetido responde 409', async () => {
    const api = setup();
    const cupola = api.addCupola('Casa');
    const board = api.ensureMainDreamBoard();
    const alheio = api.addDream('Casa na praia', { cupolaId: cupola.id });
    const proprio = api.addDream('Casa de pedra');

    await expect(
      addDreamBoardItem(board.id, { kind: 'dream', dreamId: alheio.id }),
    ).rejects.toMatchObject({ status: 400, code: 'validation_error' });

    await addDreamBoardItem(board.id, { kind: 'dream', dreamId: proprio.id });
    await expect(
      addDreamBoardItem(board.id, { kind: 'dream', dreamId: proprio.id }),
    ).rejects.toMatchObject({ status: 409, code: 'conflict' });
  });

  it('edita e apaga a frase com revisão', async () => {
    const api = setup();
    const board = api.ensureMainDreamBoard();
    const frase = api.addDreamBoardItem(board.id, { kind: 'text', text: 'Antes' });

    const editada = await updateDreamBoardItem(board.id, frase.id, {
      baseRevision: frase.revision,
      text: 'Depois',
    });
    expect(editada.kind === 'text' && editada.text).toBe('Depois');

    await removeDreamBoardItem(board.id, frase.id);
    expect((await getDreamBoard(board.id)).items).toEqual([]);
  });
});

describe('cliente de Quadros: layout e mosaico', () => {
  it('grava a geometria e sobe a revisão', async () => {
    const api = setup();
    const board = api.ensureMainDreamBoard();
    const dream = api.addDream('Casa de pedra');
    const item = await addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });

    const salvo = await saveDreamBoardLayout(board.id, {
      layoutRevision: 1,
      items: [{ id: item.id, x: 120, y: 80, width: 300, height: 400, rotation: 8, z: 3 }],
    });

    expect(salvo.layoutRevision).toBe(2);
    expect(salvo.items[0]).toMatchObject({
      x: 120,
      y: 80,
      width: 300,
      height: 400,
      rotation: 8,
      z: 3,
    });
  });

  it('recusa layout com revisão vencida e item de outro quadro', async () => {
    const api = setup();
    const board = api.ensureMainDreamBoard();
    const outro = api.addDreamBoard('Outro');
    const item = api.addDreamBoardItem(board.id, { kind: 'text', text: 'Frase' });
    const alheio = api.addDreamBoardItem(outro.id, { kind: 'text', text: 'Alheia' });

    await expect(
      saveDreamBoardLayout(board.id, {
        layoutRevision: 9,
        items: [{ id: item.id, x: 0, y: 0, width: 100, height: 100, rotation: 0, z: 0 }],
      }),
    ).rejects.toMatchObject({ status: 409, code: 'conflict' });

    await expect(
      saveDreamBoardLayout(board.id, {
        layoutRevision: 1,
        items: [{ id: alheio.id, x: 0, y: 0, width: 100, height: 100, rotation: 0, z: 0 }],
      }),
    ).rejects.toMatchObject({ status: 404, code: 'not_found' });
  });

  it('move no mosaico para antes de outro item', async () => {
    const api = setup();
    const board = api.ensureMainDreamBoard();
    const primeiro = api.addDreamBoardItem(board.id, { kind: 'text', text: 'Primeira' });
    const segundo = api.addDreamBoardItem(board.id, { kind: 'text', text: 'Segunda' });
    const terceiro = api.addDreamBoardItem(board.id, { kind: 'text', text: 'Terceira' });

    const movido = await moveDreamBoardItemMosaic(board.id, terceiro.id, {
      beforeId: primeiro.id,
      layoutRevision: 1,
    });

    expect(movido.items.map((item) => item.id)).toEqual([terceiro.id, primeiro.id, segundo.id]);
    expect(movido.layoutRevision).toBe(2);
  });
});

describe('cliente de Quadros: fundo', () => {
  it('troca para fundo pronto e para imagem do usuário', async () => {
    const api = setup();
    const board = api.ensureMainDreamBoard();

    const lavanda = await setDreamBoardBackground(board.id, { background: 'lavender' });
    expect(lavanda.background).toBe('lavender');
    expect(lavanda.backgroundImage).toBeNull();

    const fileId = api.id();
    const thumbFileId = api.id();
    const comImagem = await setDreamBoardBackground(board.id, {
      background: 'image',
      upload: { fileId, thumbFileId },
    });
    expect(comImagem.background).toBe('image');
    expect(comImagem.backgroundImage).toEqual({ fileId, thumbFileId });
  });

  it('fundo com imagem sem arquivo responde 400', async () => {
    const api = setup();
    const board = api.ensureMainDreamBoard();
    const response = await fetch(`/api/v1/dreams/boards/${board.id}/background`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Cupula-Request': '1' },
      body: JSON.stringify({ background: 'image' }),
    });
    expect(response.status).toBe(400);
  });
});
