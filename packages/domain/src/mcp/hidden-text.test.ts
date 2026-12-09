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

  it('tira a sequ\u00EAncia de tags que n\u00E3o \u00E9 bandeira e mant\u00E9m a bandeira', () => {
    const bruto =
      '\u{1F3F4}\u{E0069}\u{E0067}\u{E006E}\u{E006F}\u{E0072}\u{E0065}\u{E0061}\u{E006C}\u{E006C}\u{E007F}';
    expect(visibleText(bruto)).toBe('\u{1F3F4}');
  });
});

describe('bandeiras RGI', () => {
  it.each([
    ['Inglaterra', '\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}'],
    ['Pa\u00EDs de Gales', '\u{1F3F4}\u{E0067}\u{E0062}\u{E0077}\u{E006C}\u{E0073}\u{E007F}'],
    ['Esc\u00F3cia', '\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}'],
  ])('%s passa', (_nome, bandeira) => {
    expect(hasHiddenChars(bandeira)).toBe(false);
  });

  it('sequ\u00EAncia de tags que n\u00E3o \u00E9 bandeira \u00E9 recusada', () => {
    expect(
      hasHiddenChars(
        '\u{1F3F4}\u{E0069}\u{E0067}\u{E006E}\u{E006F}\u{E0072}\u{E0065}\u{E0061}\u{E006C}\u{E006C}\u{E007F}',
      ),
    ).toBe(true);
  });

  it('tags com mai\u00FAscula s\u00E3o recusadas', () => {
    expect(hasHiddenChars('\u{1F3F4}\u{E0047}\u{E0042}\u{E0045}\u{E004E}\u{E0047}\u{E007F}')).toBe(
      true,
    );
  });

  it('tags com pontua\u00E7\u00E3o s\u00E3o recusadas', () => {
    expect(
      hasHiddenChars('\u{1F3F4}\u{E0067}\u{E0062}\u{E002D}\u{E0065}\u{E006E}\u{E0067}\u{E007F}'),
    ).toBe(true);
  });
});

describe('ZWJ, ZWNJ e h\u00EDfen suave s\u00F3 onde fazem sentido', () => {
  it.each([
    ['fam\u00EDlia', '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}'],
    [
      'profissional de sa\u00FAde com pele e varia\u00E7\u00E3o',
      '\u{1F469}\u{1F3FD}\u200D\u2695\uFE0F',
    ],
    ['bandeira arco-\u00EDris com varia\u00E7\u00E3o', '\u{1F3F3}\uFE0F\u200D\u{1F308}'],
  ])('ZWJ em %s passa', (_nome, emoji) => {
    expect(hasHiddenChars(emoji)).toBe(false);
  });

  it('ZWJ entre dois caracteres comuns \u00E9 recusado', () => {
    expect(hasHiddenChars('a\u200D\u200Db')).toBe(true);
  });

  it('ZWNJ no come\u00E7o do texto \u00E9 recusado', () => {
    expect(hasHiddenChars('\u200Cabc')).toBe(true);
  });

  it('h\u00EDfen suave sem letra dos dois lados \u00E9 recusado', () => {
    expect(hasHiddenChars('\u00AD1')).toBe(true);
  });

  it('ZWNJ entre letras persas passa', () => {
    expect(hasHiddenChars('\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645')).toBe(false);
  });

  it('visibleText tira ZWJ solto e mant\u00E9m o emoji de fam\u00EDlia', () => {
    expect(visibleText('a\u200D\u200Db')).toBe('ab');
    expect(visibleText('\u{1F468}\u200D\u{1F469}\u200D\u{1F467}')).toBe(
      '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}',
    );
  });
});
