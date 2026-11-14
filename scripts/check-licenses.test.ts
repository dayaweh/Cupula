import { describe, expect, it } from 'vitest';
import { licenseAllowed } from './check-licenses.mjs';

describe('expressões de licença', () => {
  it('AND exige todas as licenças permitidas; OR aceita qualquer uma', () => {
    expect(licenseAllowed('MIT')).toBe(true);
    expect(licenseAllowed('MIT AND GPL-3.0')).toBe(false);
    expect(licenseAllowed('MIT AND Apache-2.0')).toBe(true);
    expect(licenseAllowed('MIT OR GPL-3.0')).toBe(true);
    expect(licenseAllowed('GPL-3.0 OR AGPL-3.0')).toBe(false);
  });

  it('respeita parênteses e a precedência de AND sobre OR', () => {
    expect(licenseAllowed('(MIT OR GPL-3.0) AND Apache-2.0')).toBe(true);
    expect(licenseAllowed('MIT AND (GPL-3.0 OR Apache-2.0)')).toBe(true);
    expect(licenseAllowed('(MIT AND GPL-3.0) OR Apache-2.0')).toBe(true);
    expect(licenseAllowed('(GPL-3.0 OR AGPL-3.0) AND MIT')).toBe(false);
    // AND mais forte: MIT OR (GPL AND Apache) é verdadeiro.
    expect(licenseAllowed('MIT OR GPL-3.0 AND Apache-2.0')).toBe(true);
    // Expressão malformada não passa por engano.
    expect(licenseAllowed('MIT AND')).toBe(false);
  });
});
