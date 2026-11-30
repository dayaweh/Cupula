import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import {
  createQuote,
  deleteQuote,
  getTodayQuote,
  listQuotes,
  reorderQuotes,
  updateQuote,
} from './quotes.ts';

function setup(): FakeApi {
  return new FakeApi().install();
}

describe('cliente das Frases: leitura', () => {
  it('lista as frases próprias na ordem', async () => {
    setup();
    await createQuote({ text: 'Primeira', author: 'Ana' });
    await createQuote({ text: 'Segunda', author: null });

    const list = await listQuotes();

    expect(list.items.map((item) => item.text)).toEqual(['Primeira', 'Segunda']);
    expect(list.items.map((item) => item.position)).toEqual([0, 1]);
    expect(list.items[0]?.author).toBe('Ana');
  });

  it('sem frases e com as embutidas desligadas, a frase do dia é 204', async () => {
    const api = setup();
    api.settings = {
      ...api.settings,
      quotes: { builtIn: false },
    };

    await expect(getTodayQuote()).resolves.toBeNull();
  });

  it('a frase do dia é estável no dia e usa as próprias e as embutidas', async () => {
    const api = setup();
    await createQuote({ text: 'Própria', author: 'Eu' });

    const first = await getTodayQuote();
    const second = await getTodayQuote();

    expect(first).not.toBeNull();
    expect(second).toEqual(first);

    api.now = Date.UTC(2026, 10, 15, 12, 0);
    const other = await getTodayQuote();
    expect(other).not.toBeNull();
  });

  it('com as embutidas desligadas, só as próprias concorrem', async () => {
    const api = setup();
    api.settings = { ...api.settings, quotes: { builtIn: false } };
    const own = await createQuote({ text: 'Única', author: null });

    const today = await getTodayQuote();

    expect(today?.id).toBe(own.id);
    expect(today?.text).toBe('Única');
  });
});

describe('cliente das Frases: escrita', () => {
  it('cria, edita e apaga', async () => {
    setup();
    const created = await createQuote({ text: 'Primeira', author: 'Ana' });

    const updated = await updateQuote(created.id, { text: 'Revista' });
    expect(updated.text).toBe('Revista');
    expect(updated.author).toBe('Ana');

    await deleteQuote(created.id);
    expect((await listQuotes()).items).toEqual([]);
  });

  it('reordena pela lista de ids', async () => {
    const api = setup();
    const first = await createQuote({ text: 'Primeira', author: null });
    const second = await createQuote({ text: 'Segunda', author: null });

    const list = await reorderQuotes([second.id, first.id]);

    expect(list.items.map((item) => item.id)).toEqual([second.id, first.id]);
    expect(list.items.map((item) => item.position)).toEqual([0, 1]);
    expect(api.callsTo('PUT', '/quotes/order')).toHaveLength(1);
  });

  it('teto de 500 frases próprias', async () => {
    const api = setup();
    for (let index = 0; index < 500; index += 1) {
      api.quotes.push({
        id: api.id(),
        text: `Frase ${String(index + 1)}`,
        author: null,
        position: index,
        deletedAt: null,
      });
    }

    await expect(createQuote({ text: 'Excedente', author: null })).rejects.toMatchObject({
      status: 400,
    });
  });

  it('frase vazia é recusada antes da chamada', () => {
    const api = setup();

    expect(() => createQuote({ text: '   ', author: null })).toThrow();
    expect(api.callsTo('POST', '/quotes')).toHaveLength(0);
  });
});
