import { describe, expect, it } from 'vitest';
import { WeakPasswordError } from './errors.ts';
import { assertPasswordPolicy, normalizePassword } from './password.ts';
import { generateToken, hashToken, safeEqual } from './tokens.ts';
import { zeroize } from './zeroize.ts';

describe('tokens', () => {
  it('gera 32 bytes em base64url', () => {
    const token = generateToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
  });

  it('gera tokens únicos', () => {
    const tokens = new Set(Array.from({ length: 1000 }, () => generateToken()));
    expect(tokens.size).toBe(1000);
  });

  it('hash é estável, em hexadecimal e diferente por token', () => {
    // Vetor conhecido de SHA-256("abc").
    expect(hashToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    const token = generateToken();
    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).not.toBe(hashToken(generateToken()));
  });

  it('safeEqual compara conteúdo, inclusive com tamanhos diferentes', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('', '')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(safeEqual('abc', '')).toBe(false);
  });
});

describe('zeroize', () => {
  it('preenche o buffer com zeros no lugar', () => {
    const buffer = Buffer.from('chave');
    zeroize(buffer);
    expect(buffer.equals(Buffer.alloc(5))).toBe(true);
  });
});

describe('assertPasswordPolicy', () => {
  it('aceita de 10 a 1024 caracteres', () => {
    expect(() => {
      assertPasswordPolicy('a'.repeat(10));
    }).not.toThrow();
    expect(() => {
      assertPasswordPolicy('a'.repeat(1024));
    }).not.toThrow();
    expect(() => {
      assertPasswordPolicy('frase com espaços e acentuação');
    }).not.toThrow();
  });

  it('recusa senha curta, vazia ou longa demais', () => {
    expect(() => {
      assertPasswordPolicy('a'.repeat(9));
    }).toThrow(WeakPasswordError);
    expect(() => {
      assertPasswordPolicy('');
    }).toThrow(WeakPasswordError);
    expect(() => {
      assertPasswordPolicy('a'.repeat(1025));
    }).toThrow(WeakPasswordError);
  });

  it('conta caracteres, não unidades UTF-16', () => {
    // Cinco emojis são dez unidades UTF-16, mas só cinco caracteres.
    expect(() => {
      assertPasswordPolicy('😀'.repeat(5));
    }).toThrow(WeakPasswordError);
  });

  it('conta o tamanho depois de normalizar (NFKC)', () => {
    const nfd = (count: number): string => 'é'.repeat(count).normalize('NFD');
    // 9 letras acentuadas em NFD são 18 pontos de código, mas 9 caracteres normalizados.
    expect(() => {
      assertPasswordPolicy(nfd(9));
    }).toThrow(WeakPasswordError);
    expect(() => {
      assertPasswordPolicy(nfd(10));
    }).not.toThrow();
    // 1024 letras em NFD são 2048 unidades cruas e cabem; 1025 não.
    expect(() => {
      assertPasswordPolicy(nfd(1024));
    }).not.toThrow();
    expect(() => {
      assertPasswordPolicy(nfd(1025));
    }).toThrow(WeakPasswordError);
    // Entrada crua absurda é recusada antes de normalizar.
    expect(() => {
      assertPasswordPolicy('a'.repeat(1024 * 4 + 1));
    }).toThrow(WeakPasswordError);
  });

  it('normalizePassword é idempotente e converge NFC e NFD', () => {
    const nfc = 'ação'.normalize('NFC');
    expect(normalizePassword(nfc.normalize('NFD'))).toBe(normalizePassword(nfc));
    expect(normalizePassword(normalizePassword(nfc))).toBe(normalizePassword(nfc));
  });

  it('a mensagem não contém a senha', () => {
    const password = 'curta-123';
    const error: unknown = (() => {
      try {
        assertPasswordPolicy(password);
        return undefined;
      } catch (caught) {
        return caught;
      }
    })();
    expect(error).toBeInstanceOf(WeakPasswordError);
    expect(String(error)).not.toContain(password);
  });
});
