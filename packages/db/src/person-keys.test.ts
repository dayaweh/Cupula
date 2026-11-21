import { describe, expect, it } from 'vitest';
import { emailKey, personNameKey, phoneDigits } from './person-keys.ts';

describe('personNameKey', () => {
  it('ignora acentos, maiúsculas e espaços nas pontas', () => {
    expect(personNameKey('Família')).toBe('familia');
    expect(personNameKey('HELENA Prado')).toBe('helena prado');
    expect(personNameKey(' ação ')).toBe('acao');
  });

  it('dá a mesma chave para formas Unicode diferentes do mesmo nome', () => {
    expect(personNameKey('café')).toBe(personNameKey('café'));
    expect(personNameKey('ＡＢ')).toBe('ab');
  });

  it('mantém espaços internos e distingue nomes diferentes', () => {
    expect(personNameKey('Helena Prado')).not.toBe(personNameKey('Helena Prada'));
  });
});

describe('emailKey', () => {
  it('tira os espaços das pontas e a caixa', () => {
    expect(emailKey('  Helena@Exemplo.COM  ')).toBe('helena@exemplo.com');
  });

  it('dá a mesma chave para formas Unicode diferentes do mesmo endereço', () => {
    expect(emailKey('josé@exemplo.com')).toBe(emailKey('jose\u0301@exemplo.com'));
  });
});

describe('phoneDigits', () => {
  it('guarda só os dígitos, sem o mais, espaços, parênteses nem hífen', () => {
    expect(phoneDigits('+55 (11) 98765-4321')).toBe('5511987654321');
  });

  it('devolve vazio quando não há dígito', () => {
    expect(phoneDigits('sem número')).toBe('');
  });
});
