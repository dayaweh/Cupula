import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { DecryptionError, InvalidKeyError } from './errors.ts';
import { zeroize } from './zeroize.ts';

const BLOB_VERSION = 1;
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = 1 + IV_BYTES + TAG_BYTES;

/**
 * Cifra com AES-256-GCM e IV aleatório.
 * Formato: `versão(1) | iv(12) | tag(16) | ciphertext`.
 */
export function encryptBlob(key: Buffer, plaintext: Buffer, aad: string): Buffer {
  if (key.length !== KEY_BYTES) {
    throw new InvalidKeyError();
  }
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([Buffer.from([BLOB_VERSION]), iv, cipher.getAuthTag(), ciphertext]);
}

/**
 * Decifra um blob de `encryptBlob`.
 * Qualquer falha de formato ou de autenticação lança `DecryptionError`.
 */
export function decryptBlob(key: Buffer, blob: Buffer, aad: string): Buffer {
  if (key.length !== KEY_BYTES) {
    throw new InvalidKeyError();
  }
  if (blob.length < HEADER_BYTES || blob[0] !== BLOB_VERSION) {
    throw new DecryptionError();
  }
  const iv = blob.subarray(1, 1 + IV_BYTES);
  const tag = blob.subarray(1 + IV_BYTES, HEADER_BYTES);
  const ciphertext = blob.subarray(HEADER_BYTES);

  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(tag);
  // `update` devolve texto ainda não autenticado; ele só sai daqui depois do `final`.
  const unverified = decipher.update(ciphertext);
  try {
    return Buffer.concat([unverified, decipher.final()]);
  } catch {
    zeroize(unverified);
    throw new DecryptionError();
  }
}
