import { decryptBlob, encryptBlob } from './blob.ts';
import { DecryptionError } from './errors.ts';
import { zeroize } from './zeroize.ts';

export interface SecretLocation {
  readonly rowId: string;
  readonly field: string;
}

export function secretAad(location: SecretLocation): string {
  return `${location.rowId}:${location.field}`;
}

function assertLocation(location: SecretLocation): void {
  const { rowId, field } = location;
  if (rowId === '' || field === '' || rowId.includes(':') || field.includes(':')) {
    throw new TypeError('Local do segredo inválido.');
  }
}

function decodeSealed(sealed: string): Buffer {
  const blob = Buffer.from(sealed, 'base64');
  if (blob.length === 0 || blob.toString('base64') !== sealed) {
    throw new DecryptionError();
  }
  return blob;
}

export function sealSecret(key: Buffer, location: SecretLocation, secret: string): string {
  assertLocation(location);
  const plaintext = Buffer.from(secret, 'utf8');
  try {
    return encryptBlob(key, plaintext, secretAad(location)).toString('base64');
  } finally {
    zeroize(plaintext);
  }
}

export function openSecret(key: Buffer, location: SecretLocation, sealed: string): string {
  assertLocation(location);
  const blob = decodeSealed(sealed);
  const plaintext = decryptBlob(key, blob, secretAad(location));
  try {
    return plaintext.toString('utf8');
  } finally {
    zeroize(plaintext);
  }
}
