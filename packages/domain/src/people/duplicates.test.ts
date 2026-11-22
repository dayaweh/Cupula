import { describe, expect, it } from 'vitest';
import {
  emailKey as storedEmailKey,
  personNameKey,
  phoneDigits as storedPhoneDigits,
} from '@cupula/db';
import type { DuplicateCard, DuplicatePerson } from './duplicates.ts';
import { classifyDuplicate, emailKey, nameKey, phoneDigits } from './duplicates.ts';

function person(patch: Partial<DuplicatePerson> = {}): DuplicatePerson {
  return {
    id: 'person-1',
    name: 'Helena Prado',
    emails: ['helena@example.com'],
    phones: ['(11) 98765-4321'],
    ...patch,
  };
}

function card(patch: Partial<DuplicateCard> = {}): DuplicateCard {
  return {
    line: 2,
    name: 'Outra Pessoa',
    emails: [],
    phones: [],
    ...patch,
  };
}

describe('duplicados: chaves normalizadas', () => {
  it('usa a mesma chave que o banco grava', () => {
    for (const value of ['Família', 'HELENA Prado', ' ação ']) {
      expect(nameKey(value)).toBe(personNameKey(value));
    }
    for (const value of ['  Helena@Example.COM ', 'josé@exemplo.com']) {
      expect(emailKey(value)).toBe(storedEmailKey(value));
    }
    for (const value of ['+55 (11) 98765-4321', 'sem número']) {
      expect(phoneDigits(value)).toBe(storedPhoneDigits(value));
    }
  });

  it('e-mail é aparado, normalizado e em minúsculas', () => {
    expect(emailKey('  Helena@Example.COM ')).toBe('helena@example.com');
  });

  it('telefone fica só com os dígitos, sem o +', () => {
    expect(phoneDigits('+55 (11) 98765-4321')).toBe('5511987654321');
  });

  it('nome perde acento, caixa e espaço nas pontas', () => {
    expect(nameKey('  Hélena PRADO ')).toBe('helena prado');
    expect(nameKey('Ｈｅｌｅｎａ')).toBe('helena');
  });

  it('mantém o espaço interno, como a chave do banco', () => {
    expect(nameKey('Helena  Prado')).not.toBe(nameKey('Helena Prado'));
  });
});

describe('duplicados: classifyDuplicate', () => {
  it('casa pelo e-mail normalizado com pessoa existente', () => {
    expect(classifyDuplicate(card({ emails: ['HELENA@example.com'] }), [person()], [])).toEqual({
      kind: 'email',
      source: { kind: 'person', personId: 'person-1', name: 'Helena Prado' },
    });
  });

  it('casa pelo telefone só com os dígitos com pessoa existente', () => {
    expect(classifyDuplicate(card({ phones: ['11987654321'] }), [person()], [])).toEqual({
      kind: 'phone',
      source: { kind: 'person', personId: 'person-1', name: 'Helena Prado' },
    });
  });

  it('casa pelo nome sem acento e sem caixa com pessoa existente', () => {
    expect(classifyDuplicate(card({ name: 'HELENA PRADO' }), [person()], [])).toEqual({
      kind: 'name',
      source: { kind: 'person', personId: 'person-1', name: 'Helena Prado' },
    });
  });

  it('a precedência é e-mail, depois telefone, depois nome', () => {
    const candidate = card({
      name: 'Helena Prado',
      emails: ['helena@example.com'],
      phones: ['11987654321'],
    });
    expect(classifyDuplicate(candidate, [person()], []).kind).toBe('email');
    expect(classifyDuplicate(candidate, [person({ emails: ['outro@example.com'] })], []).kind).toBe(
      'phone',
    );
    expect(
      classifyDuplicate(
        candidate,
        [person({ emails: ['outro@example.com'], phones: ['11900000000'] })],
        [],
      ).kind,
    ).toBe('name');
  });

  it('sem nenhuma coincidência, não é duplicado', () => {
    expect(classifyDuplicate(card(), [person()], [])).toEqual({ kind: 'none', source: null });
  });

  it('detecta duplicado com cartão anterior do mesmo arquivo', () => {
    const previous = card({ line: 2, name: 'Helena Prado', emails: ['helena@example.com'] });
    const current = card({ line: 8, emails: ['  HELENA@example.com '] });
    expect(classifyDuplicate(current, [], [previous])).toEqual({
      kind: 'email',
      source: { kind: 'line', line: 2, name: 'Helena Prado' },
    });
  });

  it('pessoa existente vence cartão anterior do arquivo na mesma chave', () => {
    const previous = card({ line: 2, emails: ['helena@example.com'] });
    expect(
      classifyDuplicate(card({ line: 9, emails: ['helena@example.com'] }), [person()], [previous]),
    ).toEqual({
      kind: 'email',
      source: { kind: 'person', personId: 'person-1', name: 'Helena Prado' },
    });
  });

  it('e-mail existente vence telefone do arquivo', () => {
    const previous = card({ line: 2, phones: ['11987654321'] });
    expect(
      classifyDuplicate(card({ line: 9, emails: ['helena@example.com'] }), [person()], [previous]),
    ).toMatchObject({ kind: 'email' });
  });

  it('ignora telefone com menos de 8 dígitos e e-mail vazio', () => {
    expect(classifyDuplicate(card({ emails: ['   '], phones: ['1234'] }), [person()], [])).toEqual({
      kind: 'none',
      source: null,
    });
  });

  it('não compara nome quando o candidato não tem nome útil', () => {
    expect(classifyDuplicate(card({ name: '   ' }), [person()], [])).toEqual({
      kind: 'none',
      source: null,
    });
  });
});
