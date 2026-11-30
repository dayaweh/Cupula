import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import {
  clearSearchRecents,
  deleteSearchRecent,
  listSearchRecents,
  saveSearchRecent,
  searchAll,
} from './search.ts';

function setup(): FakeApi {
  return new FakeApi().install();
}

function hit(
  api: FakeApi,
  title: string,
  options: {
    entityType?: string;
    lifeAreaId?: string | null;
    cupolaId?: string | null;
    updatedAt?: number;
  } = {},
) {
  api.searchHits.push({
    entityType: options.entityType ?? 'task',
    entityId: api.id(),
    title,
    snippet: `${title} no conteúdo`,
    day: null,
    lifeAreaId: options.lifeAreaId ?? null,
    cupolaId: options.cupolaId ?? null,
    updatedAt: options.updatedAt ?? api.now,
  });
}

describe('cliente da Busca: filtros', () => {
  it('filtra por tipo, área, datas e escopo', async () => {
    const api = setup();
    const area = api.addLifeArea('Trabalho');
    const cupola = api.addCupola('Casa');
    hit(api, 'Proposta da área', { lifeAreaId: area.id, updatedAt: Date.UTC(2026, 10, 5) });
    hit(api, 'Proposta da cúpula', {
      cupolaId: cupola.id,
      updatedAt: Date.UTC(2026, 10, 6),
    });
    hit(api, 'Proposta pessoal', { updatedAt: Date.UTC(2026, 9, 1) });

    expect((await searchAll({ q: 'proposta', entityTypes: ['task'] })).items).toHaveLength(3);
    expect(
      (await searchAll({ q: 'proposta', lifeAreaId: area.id })).items.map((item) => item.title),
    ).toEqual(['Proposta da área']);
    expect(
      (
        await searchAll({
          q: 'proposta',
          from: '2026-11-01',
          to: '2026-11-30',
        })
      ).items.map((item) => item.title),
    ).toEqual(['Proposta da área', 'Proposta da cúpula']);
    expect(
      (await searchAll({ q: 'proposta', scope: 'personal' })).items.map((item) => item.title),
    ).toEqual(['Proposta da área', 'Proposta pessoal']);
    expect(
      (await searchAll({ q: 'proposta', scope: cupola.id })).items.map((item) => item.title),
    ).toEqual(['Proposta da cúpula']);
  });

  it('o filtro de área some com os tipos que não têm área', async () => {
    const api = setup();
    const area = api.addLifeArea('Lar');
    hit(api, 'Com área', { entityType: 'project', lifeAreaId: area.id });
    hit(api, 'Sem área', { entityType: 'event' });

    const result = await searchAll({ q: 'área', lifeAreaId: area.id });

    expect(result.items.map((item) => item.title)).toEqual(['Com área']);
  });

  it('respeita o limite pedido', async () => {
    const api = setup();
    hit(api, 'Proposta um');
    hit(api, 'Proposta dois');

    expect((await searchAll({ q: 'proposta', limit: 1 })).items).toHaveLength(1);
  });

  it('marca as páginas de diário e de revisão como especiais', async () => {
    const api = setup();
    const journal = api.addPage('Diário: 10 de novembro de 2026');
    const review = api.addPage('Revisão: semana 45');
    api.journalDays.push({
      id: api.id(),
      day: '2026-11-10',
      pageId: journal.id,
      mood: null,
      starred: false,
      highlight: null,
      createdAt: api.now,
      updatedAt: api.now,
    });
    api.weeklyReviews.push({
      id: api.id(),
      weekStart: '2026-11-02',
      status: 'done',
      pageId: review.id,
      answers: {},
      highlight: null,
      completedAt: api.now,
      revision: 1,
    });

    const result = await searchAll({ q: 'diário' });
    const reviews = await searchAll({ q: 'revisão' });

    expect(result.items).toEqual([
      expect.objectContaining({ entityType: 'page', entityId: journal.id, special: 'journal' }),
    ]);
    expect(reviews.items).toEqual([
      expect.objectContaining({ entityType: 'page', entityId: review.id, special: 'review' }),
    ]);
  });
});

describe('cliente da Busca: recentes', () => {
  it('normaliza maiúsculas, espaços e acentos, mantendo uma entrada por busca', async () => {
    setup();
    await saveSearchRecent({ query: '  Casa   Nova ' });
    await saveSearchRecent({ query: 'casa nova' });
    await saveSearchRecent({ query: 'São Paulo' });
    await saveSearchRecent({ query: 'sao paulo' });

    const recents = await listSearchRecents();

    expect(recents.items).toHaveLength(2);
    expect(recents.items[0]?.query).toBe('sao paulo');
    expect(recents.items[1]?.query).toBe('casa nova');
  });

  it('guarda no máximo as 10 últimas', async () => {
    setup();
    for (let index = 0; index < 12; index += 1) {
      await saveSearchRecent({ query: `busca ${String(index + 1)}` });
    }

    const recents = await listSearchRecents();

    expect(recents.items).toHaveLength(10);
    expect(recents.items[0]?.query).toBe('busca 12');
    expect(recents.items.at(-1)?.query).toBe('busca 3');
  });

  it('limpar apaga tudo e apagar uma remove só ela', async () => {
    const api = setup();
    await saveSearchRecent({ query: 'primeira' });
    const second = await saveSearchRecent({ query: 'segunda' });

    await deleteSearchRecent(second.id);
    expect((await listSearchRecents()).items.map((item) => item.query)).toEqual(['primeira']);

    await clearSearchRecents();
    expect((await listSearchRecents()).items).toEqual([]);
    expect(api.searchRecents).toEqual([]);
  });
});
