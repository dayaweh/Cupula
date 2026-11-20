import { describe, expect, it } from 'vitest';
import { tagNameKey } from './tag-name.ts';

describe('tagNameKey', () => {
  it('ignora acentos, maiúsculas e espaços nas pontas', () => {
    expect(tagNameKey('Ação')).toBe('acao');
    expect(tagNameKey('AÇÃO')).toBe('acao');
    expect(tagNameKey(' acao ')).toBe('acao');
  });

  it('dá a mesma chave para formas Unicode diferentes do mesmo nome', () => {
    expect(tagNameKey('café')).toBe(tagNameKey('café'));
    expect(tagNameKey('ＡＢ')).toBe('ab');
  });

  it('mantém espaços internos e distingue nomes diferentes', () => {
    expect(tagNameKey('Casa Nova')).toBe('casa nova');
    expect(tagNameKey('casa')).not.toBe(tagNameKey('caso'));
    expect(tagNameKey('   ')).toBe('');
  });
});
