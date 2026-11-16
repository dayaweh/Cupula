import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { DecryptionError } from './errors.ts';
import { openSecret, sealSecret, secretAad } from './secrets.ts';
import { deriveSubkey } from './subkeys.ts';

const TOKENS_KEY = deriveSubkey(Buffer.alloc(32, 5), 'tokens');
const ROW_ID = '0192f0c1-7a3b-7c4d-8e5f-0123456789ab';
const REFRESH = '1//0grefresh-token-de-teste-com-acentuação';
const LOCATION = { rowId: ROW_ID, field: 'refresh_token' } as const;

describe('sealSecret e openSecret', () => {
  it('faz a ida e a volta e não deixa o segredo no blob', () => {
    const sealed = sealSecret(TOKENS_KEY, LOCATION, REFRESH);
    expect(sealed).not.toContain('refresh-token');
    // Coluna de texto: base64 do formato de `encryptBlob` (versão 1, iv 12, tag 16).
    const blob = Buffer.from(sealed, 'base64');
    expect(blob[0]).toBe(1);
    expect(blob).toHaveLength(1 + 12 + 16 + Buffer.byteLength(REFRESH, 'utf8'));
    expect(openSecret(TOKENS_KEY, LOCATION, sealed)).toBe(REFRESH);
  });

  it('aceita segredo vazio', () => {
    const sealed = sealSecret(TOKENS_KEY, LOCATION, '');
    expect(openSecret(TOKENS_KEY, LOCATION, sealed)).toBe('');
  });

  it('gera selos diferentes para o mesmo segredo, e todos abrem', () => {
    const a = sealSecret(TOKENS_KEY, LOCATION, REFRESH);
    const b = sealSecret(TOKENS_KEY, LOCATION, REFRESH);
    expect(a).not.toBe(b);
    expect(openSecret(TOKENS_KEY, LOCATION, a)).toBe(REFRESH);
    expect(openSecret(TOKENS_KEY, LOCATION, b)).toBe(REFRESH);
  });

  it('monta o AAD com o id da linha e o campo, como no contrato', () => {
    expect(secretAad(LOCATION)).toBe(`${ROW_ID}:refresh_token`);
    expect(secretAad({ rowId: ROW_ID, field: 'code_verifier' })).toBe(`${ROW_ID}:code_verifier`);
  });

  it('não abre com AAD de outra linha nem de outro campo', () => {
    const sealed = sealSecret(TOKENS_KEY, LOCATION, REFRESH);
    const outraLinha = { rowId: '0192f0c1-7a3b-7c4d-8e5f-0123456789ac', field: 'refresh_token' };
    const outroCampo = { rowId: ROW_ID, field: 'code_verifier' };
    expect(() => openSecret(TOKENS_KEY, outraLinha, sealed)).toThrow(DecryptionError);
    expect(() => openSecret(TOKENS_KEY, outroCampo, sealed)).toThrow(DecryptionError);
  });

  it('não abre o selo de um campo com o selo de outro, mesmo na mesma linha', () => {
    const verifier = sealSecret(TOKENS_KEY, { rowId: ROW_ID, field: 'code_verifier' }, 'verifier');
    expect(() => openSecret(TOKENS_KEY, LOCATION, verifier)).toThrow(DecryptionError);
  });

  it('não abre com outra subchave', () => {
    const sealed = sealSecret(TOKENS_KEY, LOCATION, REFRESH);
    const dbKey = deriveSubkey(Buffer.alloc(32, 5), 'db');
    expect(() => openSecret(dbKey, LOCATION, sealed)).toThrow(DecryptionError);
    expect(() => openSecret(randomBytes(32), LOCATION, sealed)).toThrow(DecryptionError);
  });

  it('recusa local ambíguo ou vazio nos dois sentidos', () => {
    const sealed = sealSecret(TOKENS_KEY, LOCATION, REFRESH);
    for (const location of [
      { rowId: '', field: 'refresh_token' },
      { rowId: ROW_ID, field: '' },
      { rowId: 'a:b', field: 'refresh_token' },
      { rowId: ROW_ID, field: 'refresh:token' },
    ] as const) {
      expect(() => sealSecret(TOKENS_KEY, location, REFRESH)).toThrow(TypeError);
      expect(() => openSecret(TOKENS_KEY, location, sealed)).toThrow(TypeError);
    }
  });

  it('recusa texto que não é o base64 canônico de um selo', () => {
    for (const sealed of ['', 'refresh-token-em-claro', 'não é base64', 'AAAA']) {
      expect(() => openSecret(TOKENS_KEY, LOCATION, sealed)).toThrow(DecryptionError);
    }
  });

  it('recusa selo truncado ou adulterado', () => {
    const sealed = sealSecret(TOKENS_KEY, LOCATION, REFRESH);
    const blob = Buffer.from(sealed, 'base64');
    const shorter = (length: number): string => blob.subarray(0, length).toString('base64');
    for (const length of [0, 1, 28, blob.length - 1]) {
      expect(() => openSecret(TOKENS_KEY, LOCATION, shorter(length))).toThrow(DecryptionError);
    }
    for (const index of [0, 1, 13, 29, blob.length - 1]) {
      const tampered = Buffer.from(blob);
      tampered[index] = (tampered[index] ?? 0) ^ 0x01;
      expect(() => openSecret(TOKENS_KEY, LOCATION, tampered.toString('base64'))).toThrow(
        DecryptionError,
      );
    }
  });

  it('recusa chave de tamanho errado', () => {
    expect(() => sealSecret(Buffer.alloc(16), LOCATION, REFRESH)).toThrow();
    const sealed = sealSecret(TOKENS_KEY, LOCATION, REFRESH);
    expect(() => openSecret(Buffer.alloc(31), LOCATION, sealed)).toThrow();
  });
});
