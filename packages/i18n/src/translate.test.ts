import { describe, expect, it } from 'vitest';
import { createTranslator, interpolate, t } from './translate.ts';

describe('interpolate', () => {
  it('troca os marcadores pelas variáveis', () => {
    expect(interpolate('Olá, {name}. Hoje é {day}.', { name: 'Ana', day: 'quinta' })).toBe(
      'Olá, Ana. Hoje é quinta.',
    );
  });

  it('formata números em pt-BR', () => {
    expect(interpolate('{value} ml', { value: 2000 })).toBe('2.000 ml');
  });

  it('deixa visível o marcador sem valor', () => {
    expect(interpolate('Olá, {name}.')).toBe('Olá, {name}.');
  });

  it('não lê propriedades herdadas do objeto de variáveis', () => {
    expect(interpolate('{toString}', {})).toBe('{toString}');
  });
});

describe('t', () => {
  it('resolve chaves aninhadas', () => {
    expect(t('app.name')).toBe('Cúpula');
    expect(t('nav.areas.dreams')).toBe('Quadro dos Sonhos');
  });

  it('interpola variáveis', () => {
    expect(t('home.today', { date: '12 de novembro' })).toBe('Hoje é 12 de novembro.');
  });

  it('escolhe a forma de plural pelo count', () => {
    expect(t('styleguide.plural.items', { count: 0 })).toBe('Nenhum item');
    expect(t('styleguide.plural.items', { count: 1 })).toBe('1 item');
    expect(t('styleguide.plural.items', { count: 2 })).toBe('2 itens');
    expect(t('styleguide.plural.items', { count: 1234 })).toBe('1.234 itens');
  });

  it('cai na forma geral quando o plural vem sem count', () => {
    expect(t('styleguide.plural.items')).toBe('{count} itens');
  });

  it('usa a forma plural para zero quando não há forma zero (pt-BR)', () => {
    expect(t('home.habits.count', { count: 0 })).toBe('0 hábitos');
    expect(t('home.habits.count', { count: 1 })).toBe('1 hábito');
    expect(t('home.habits.count', { count: 2 })).toBe('2 hábitos');
  });

  it('mantém a fração na forma singular, sem mudar com o zero inteiro', () => {
    expect(t('home.habits.count', { count: 0.5 })).toBe('0,5 hábito');
    expect(t('home.habits.count', { count: 1.5 })).toBe('1,5 hábito');
  });

  it('recusa chave inexistente em tempo de compilação', () => {
    // @ts-expect-error a chave não existe no dicionário
    expect(t('nav.areas.inexistente')).toBe('nav.areas.inexistente');
    // @ts-expect-error um ramo do dicionário não é mensagem
    expect(t('nav.areas')).toBe('nav.areas');
  });

  it('cria tradutor por idioma', () => {
    expect(createTranslator('pt-BR')('theme.dark')).toBe('Escuro');
  });
});
