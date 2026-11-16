import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { deriveSubkey } from './subkeys.ts';
import type { SubkeyPurpose } from './subkeys.ts';
import { zeroize } from './zeroize.ts';

const MASTER = Buffer.alloc(32, 7);

/** HKDF-SHA256 sem sal e um bloco, refeito à mão (RFC 5869), como no `blob.test.ts`. */
function expectedSubkey(info: string): Buffer {
  const prk = createHmac('sha256', Buffer.alloc(32)).update(MASTER).digest();
  return createHmac('sha256', prk)
    .update(Buffer.concat([Buffer.from(info, 'utf8'), Buffer.from([1])]))
    .digest();
}

describe('subchave de tokens (contrato da fase 3, 2.3 e 6.4)', () => {
  it('é determinística e tem 32 bytes', () => {
    const a = deriveSubkey(MASTER, 'tokens');
    const b = deriveSubkey(MASTER, 'tokens');
    expect(a).toHaveLength(32);
    expect(a.equals(b)).toBe(true);
  });

  it('segue o HKDF-SHA256 com o info do contrato', () => {
    // Trava o formato: mudar sal, info ou tamanho tornaria ilegíveis os tokens já gravados.
    expect(deriveSubkey(MASTER, 'tokens').equals(expectedSubkey('cupula/tokens/v1'))).toBe(true);
  });

  it('é diferente das três subchaves anteriores e da chave mestra', () => {
    const tokens = deriveSubkey(MASTER, 'tokens');
    const others = [
      deriveSubkey(MASTER, 'db'),
      deriveSubkey(MASTER, 'files'),
      deriveSubkey(MASTER, 'backup'),
      MASTER,
    ];
    for (const other of others) {
      expect(tokens.equals(other)).toBe(false);
    }
  });

  it('depende da chave mestra', () => {
    expect(deriveSubkey(Buffer.alloc(32, 8), 'tokens').equals(deriveSubkey(MASTER, 'tokens'))).toBe(
      false,
    );
  });

  it('é zerada pelo `zeroize` junto com as outras subchaves', () => {
    const purposes: readonly SubkeyPurpose[] = ['db', 'files', 'backup', 'tokens'];
    const keys = purposes.map((purpose) => deriveSubkey(MASTER, purpose));
    // Antes do `zeroize` todas têm conteúdo — nenhuma subchave nasce zerada, e a de tokens
    // é derivada de verdade, não um alias das outras. (Um byte zero isolado é normal num
    // resultado de HKDF; o que não pode haver é tudo zero.)
    for (const key of keys) {
      expect(key.some((byte) => byte !== 0)).toBe(true);
    }
    for (const key of keys) {
      zeroize(key);
    }
    for (const key of keys) {
      expect(key.every((byte) => byte === 0)).toBe(true);
    }
  });
});
