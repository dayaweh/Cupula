import { describe, expect, it } from 'vitest';
import { LIMITS } from '@cupula/contracts';
import { BUILT_IN_QUOTES } from './quotes.ts';

describe('frases embutidas em domínio público (2.14)', () => {
  it('traz cerca de 60 frases', () => {
    expect(BUILT_IN_QUOTES.length).toBeGreaterThanOrEqual(55);
    expect(BUILT_IN_QUOTES.length).toBeLessThanOrEqual(65);
  });

  it('cada frase tem texto, autor e fonte de obra e ano', () => {
    for (const quote of BUILT_IN_QUOTES) {
      expect(quote.text.trim().length).toBeGreaterThan(0);
      expect(quote.author.trim().length).toBeGreaterThan(0);
      expect(quote.source.trim().length).toBeGreaterThan(0);
      expect(quote.source).toMatch(/\d{3,4}/u);
    }
  });

  it('não repete a mesma frase', () => {
    const texts = BUILT_IN_QUOTES.map((quote) => quote.text);
    expect(new Set(texts).size).toBe(texts.length);
  });

  it('respeita os tetos de texto e autor', () => {
    for (const quote of BUILT_IN_QUOTES) {
      expect(quote.text.length).toBeLessThanOrEqual(LIMITS.quoteText);
      expect(quote.author.length).toBeLessThanOrEqual(LIMITS.quoteAuthor);
      expect(quote.source.length).toBeLessThanOrEqual(LIMITS.quoteText);
    }
  });
});
