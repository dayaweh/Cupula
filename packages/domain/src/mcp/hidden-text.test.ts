import { describe, expect, it } from 'vitest';
import { hasHiddenChars, visibleText } from './hidden-text.ts';

describe('texto invisível: o que passa', () => {
  it.each([
    ['família com ZWJ', '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}'],
    ['profissional de saúde com variação', '\u{1F469}\u200D⚕️'],
    ['bandeira arco-íris com variação', '\u{1F3F3}️\u200D\u{1F308}'],
    [
      'bandeira da Escócia (subdivisão)',
      '\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}',
    ],
    ['hífen suave', 'de\u00ADtalhe'],
    ['ZWNJ', 'ca\u200Cfé'],
    ['quebra de linha do Windows', 'linha\r\nsegunda'],
    ['tabulação', 'um\tdois'],
  ])('%s passa', (_nome, valor) => {
    expect(hasHiddenChars(valor)).toBe(false);
  });
});

describe('texto invisível: o que é recusado', () => {
  it.each([
    ['direção (RLO)', '\u202E'],
    ['direção (LRM)', '\u200E'],
    ['largura zero', '\u200B'],
    ['BOM', '\uFEFF'],
    ['tag solta', '\u{E0041}'],
    ['controle', '\u0007'],
  ])('%s é recusado', (_nome, invisivel) => {
    expect(hasHiddenChars(`a${invisivel}b`)).toBe(true);
  });

  it('a bandeira da Escócia sem o terminador vira tag solta e é recusada', () => {
    expect(hasHiddenChars('\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}')).toBe(true);
  });
});

describe('visibleText', () => {
  it('normaliza quebras de linha e troca tabulação por espaço', () => {
    expect(visibleText('a\r\nb\rc\td')).toBe('a\nb\nc d');
  });

  it('tira o que hasHiddenChars recusa e mantém o que é liberado', () => {
    expect(visibleText('x\u202Ey\u200Bz\uFEFF')).toBe('xyz');
    expect(visibleText('\u{1F468}\u200D\u{1F469}\u200D\u{1F467}')).toBe(
      '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}',
    );
    expect(visibleText('\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}')).toBe(
      '\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}',
    );
  });

  it('o resultado nunca tem caractere recusado', () => {
    const bruto = 'Sala\u202E 4\u200B\uFEFF\u{E0041}\r\nfim';
    expect(hasHiddenChars(visibleText(bruto))).toBe(false);
  });
});
