import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseHandle } from './open.ts';
import { buildMatchExpression, searchIndex } from './search.ts';
import { openMemoryDatabase } from './test-helpers.ts';

describe('searchIndex', () => {
  let handle: DatabaseHandle;
  const alice = 'user-alice';
  const bob = 'user-bob';

  beforeEach(() => {
    handle = openMemoryDatabase();
    searchIndex.upsert(handle, {
      userId: alice,
      entityType: 'note',
      entityId: 'n1',
      title: 'Café da manhã',
      body: 'Pão, manteiga e um café coado bem forte.',
    });
    searchIndex.upsert(handle, {
      userId: alice,
      entityType: 'task',
      entityId: 't1',
      title: 'Comprar passagens',
      body: 'Viagem para Florianópolis em março.',
    });
    searchIndex.upsert(handle, {
      userId: bob,
      entityType: 'note',
      entityId: 'n2',
      title: 'Café secreto do Bob',
      body: 'Ninguém mais pode ver.',
    });
  });

  afterEach(() => {
    handle.close();
  });

  it('encontra sem acento e sem diferenciar maiúsculas', () => {
    const hits = searchIndex.query(handle, { userId: alice, q: 'CAFE', limit: 10 });
    expect(hits.map((hit) => hit.entityId)).toEqual(['n1']);
    expect(hits[0]).toMatchObject({ entityType: 'note', title: 'Café da manhã' });
    expect(hits[0]?.snippet).not.toBe('');
    expect(typeof hits[0]?.rank).toBe('number');
  });

  it('encontra por prefixo e exige todos os termos', () => {
    expect(searchIndex.query(handle, { userId: alice, q: 'florian', limit: 10 })).toHaveLength(1);
    expect(searchIndex.query(handle, { userId: alice, q: 'pass marc', limit: 10 })).toHaveLength(1);
    expect(searchIndex.query(handle, { userId: alice, q: 'pass cafe', limit: 10 })).toHaveLength(0);
  });

  it('isola por usuário', () => {
    const forBob = searchIndex.query(handle, { userId: bob, q: 'cafe', limit: 10 });
    expect(forBob.map((hit) => hit.entityId)).toEqual(['n2']);
    expect(searchIndex.query(handle, { userId: 'ninguem', q: 'cafe', limit: 10 })).toEqual([]);
    expect(searchIndex.query(handle, { userId: alice, q: 'secreto', limit: 10 })).toEqual([]);
  });

  it('filtra por tipo de entidade e respeita o limite', () => {
    searchIndex.upsert(handle, {
      userId: alice,
      entityType: 'task',
      entityId: 't2',
      title: 'Tomar café com a Ana',
      body: '',
    });
    const all = searchIndex.query(handle, { userId: alice, q: 'cafe', limit: 10 });
    expect(all).toHaveLength(2);
    const tasks = searchIndex.query(handle, {
      userId: alice,
      q: 'cafe',
      limit: 10,
      entityTypes: ['task'],
    });
    expect(tasks.map((hit) => hit.entityId)).toEqual(['t2']);
    expect(searchIndex.query(handle, { userId: alice, q: 'cafe', limit: 1 })).toHaveLength(1);
  });

  it('upsert substitui o documento e remove apaga', () => {
    searchIndex.upsert(handle, {
      userId: alice,
      entityType: 'note',
      entityId: 'n1',
      title: 'Chá da tarde',
      body: 'Sem cafeína.',
    });
    expect(searchIndex.query(handle, { userId: alice, q: 'manteiga', limit: 10 })).toEqual([]);
    expect(searchIndex.query(handle, { userId: alice, q: 'cha', limit: 10 })).toHaveLength(1);
    expect(handle.sqlite.prepare('SELECT count(*) FROM search_fts').pluck().get()).toBe(3);

    // Remover com o usuário errado não pode apagar o documento de outra pessoa.
    searchIndex.remove(handle, { userId: bob, entityType: 'note', entityId: 'n1' });
    expect(searchIndex.query(handle, { userId: alice, q: 'cha', limit: 10 })).toHaveLength(1);
    searchIndex.remove(handle, { userId: alice, entityType: 'note', entityId: 'n1' });
    expect(searchIndex.query(handle, { userId: alice, q: 'cha', limit: 10 })).toEqual([]);
  });

  it('não lança nem vaza com entradas hostis', () => {
    const hostile = [
      '',
      '   ',
      '"',
      '""',
      '"cafe',
      '*',
      'cafe*',
      'NEAR(',
      'NEAR(cafe manha, 2)',
      'AND',
      'cafe AND',
      'OR NOT',
      ':',
      'title:cafe',
      'user_id:user-bob',
      '(',
      ')',
      '(cafe OR secreto)',
      '-cafe',
      '^cafe',
      'cafe"; DROP TABLE search_fts; --',
      "' OR 1=1 --",
      '{title body}: cafe',
      '\u0000cafe',
      'a'.repeat(5000),
      Array.from({ length: 200 }, (_, i) => `t${i}`).join(' '),
    ];
    for (const q of hostile) {
      expect(() => searchIndex.query(handle, { userId: alice, q, limit: 10 }), q).not.toThrow();
      const hits = searchIndex.query(handle, { userId: alice, q, limit: 10 });
      expect(
        hits.every((hit) => hit.entityId !== 'n2'),
        q,
      ).toBe(true);
    }
    expect(searchIndex.query(handle, { userId: alice, q: '', limit: 10 })).toEqual([]);
    // Operadores viram termos comuns: "OR" não amplia a busca para o documento do Bob.
    expect(searchIndex.query(handle, { userId: alice, q: 'cafe OR secreto', limit: 10 })).toEqual(
      [],
    );
    expect(handle.sqlite.prepare('SELECT count(*) FROM search_fts').pluck().get()).toBe(3);
  });

  it('tolera limites fora da faixa', () => {
    for (const limit of [0, -5, 1.7, 10_000, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => searchIndex.query(handle, { userId: alice, q: 'cafe', limit })).not.toThrow();
    }
  });
});

describe('buildMatchExpression', () => {
  it('põe cada termo entre aspas com prefixo e duplica aspas', () => {
    expect(buildMatchExpression('café manhã')).toBe('"café"* "manhã"*');
    expect(buildMatchExpression('di"z')).toBe('"di""z"*');
    expect(buildMatchExpression('NEAR(a b)')).toBe('"NEAR(a"* "b)"*');
  });

  it('devolve null quando não há termo pesquisável', () => {
    expect(buildMatchExpression('')).toBeNull();
    expect(buildMatchExpression(' " * ( ) : ')).toBeNull();
  });
});
