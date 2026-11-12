import { createHmac, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptBlob, encryptBlob } from './blob.ts';
import { DecryptionError, InvalidKeyError } from './errors.ts';
import { deriveSubkey } from './subkeys.ts';

const AAD = '0192f0c1-7a3b-7c4d-8e5f-0123456789ab';

describe('deriveSubkey', () => {
  const masterKey = Buffer.alloc(32, 7);

  it('é determinística e tem 32 bytes', () => {
    const a = deriveSubkey(masterKey, 'db');
    const b = deriveSubkey(masterKey, 'db');
    expect(a).toHaveLength(32);
    expect(a.equals(b)).toBe(true);
  });

  it('gera subchaves diferentes por propósito e diferentes da chave mestra', () => {
    const keys = [
      deriveSubkey(masterKey, 'db'),
      deriveSubkey(masterKey, 'files'),
      deriveSubkey(masterKey, 'backup'),
    ];
    const distinct = new Set([...keys, masterKey].map((key) => key.toString('hex')));
    expect(distinct.size).toBe(4);
  });

  it('depende da chave mestra', () => {
    const other = deriveSubkey(Buffer.alloc(32, 8), 'db');
    expect(other.equals(deriveSubkey(masterKey, 'db'))).toBe(false);
  });

  it.each([
    ['db', 'cupula/db/v1'],
    ['files', 'cupula/files/v1'],
    ['backup', 'cupula/backup/v1'],
  ] as const)('segue o HKDF-SHA256 com o info do contrato: %s', (purpose, info) => {
    // HKDF refeito à mão (RFC 5869, sal vazio, um bloco). Trava o formato: mudar sal,
    // info ou tamanho tornaria ilegíveis os dados já gravados.
    const prk = createHmac('sha256', Buffer.alloc(32)).update(masterKey).digest();
    const expected = createHmac('sha256', prk)
      .update(Buffer.concat([Buffer.from(info, 'utf8'), Buffer.from([1])]))
      .digest();
    expect(deriveSubkey(masterKey, purpose).equals(expected)).toBe(true);
  });

  it('recusa chave mestra de tamanho errado', () => {
    expect(() => deriveSubkey(Buffer.alloc(16), 'db')).toThrow(InvalidKeyError);
  });
});

describe('encryptBlob e decryptBlob', () => {
  const key = randomBytes(32);
  const plaintext = Buffer.from('conteúdo secreto do anexo', 'utf8');

  it('faz a ida e a volta', () => {
    const blob = encryptBlob(key, plaintext, AAD);
    expect(blob[0]).toBe(1);
    expect(blob).toHaveLength(1 + 12 + 16 + plaintext.length);
    expect(blob.includes(plaintext)).toBe(false);
    expect(decryptBlob(key, blob, AAD).equals(plaintext)).toBe(true);
  });

  it('aceita conteúdo vazio', () => {
    const blob = encryptBlob(key, Buffer.alloc(0), AAD);
    expect(blob).toHaveLength(29);
    expect(decryptBlob(key, blob, AAD)).toHaveLength(0);
  });

  it('gera blobs diferentes para o mesmo conteúdo', () => {
    const a = encryptBlob(key, plaintext, AAD);
    const b = encryptBlob(key, plaintext, AAD);
    expect(a.equals(b)).toBe(false);
  });

  it('falha se qualquer byte for adulterado', () => {
    const blob = encryptBlob(key, plaintext, AAD);
    // Um byte em cada região: versão, iv, tag e ciphertext.
    for (const index of [0, 1, 13, 29, blob.length - 1]) {
      const tampered = Buffer.from(blob);
      tampered[index] = (tampered[index] ?? 0) ^ 0x01;
      expect(() => decryptBlob(key, tampered, AAD)).toThrow(DecryptionError);
    }
  });

  it('falha com AAD errado', () => {
    const blob = encryptBlob(key, plaintext, AAD);
    expect(() => decryptBlob(key, blob, 'outro-id')).toThrow(DecryptionError);
    expect(() => decryptBlob(key, blob, '')).toThrow(DecryptionError);
  });

  it('falha com chave errada', () => {
    const blob = encryptBlob(key, plaintext, AAD);
    expect(() => decryptBlob(randomBytes(32), blob, AAD)).toThrow(DecryptionError);
  });

  it('falha com blob truncado', () => {
    const blob = encryptBlob(key, plaintext, AAD);
    for (const length of [0, 1, 28, 29, blob.length - 1]) {
      expect(() => decryptBlob(key, blob.subarray(0, length), AAD)).toThrow(DecryptionError);
    }
  });

  it('recusa chave de tamanho errado', () => {
    expect(() => encryptBlob(Buffer.alloc(16), plaintext, AAD)).toThrow(InvalidKeyError);
    expect(() => decryptBlob(Buffer.alloc(31), Buffer.alloc(40), AAD)).toThrow(InvalidKeyError);
  });
});
