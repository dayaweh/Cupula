import { hkdfSync } from 'node:crypto';
import { InvalidKeyError } from './errors.ts';

export type SubkeyPurpose = 'db' | 'files' | 'backup' | 'tokens';

const KEY_BYTES = 32;

const SUBKEY_INFO: Record<SubkeyPurpose, string> = {
  db: 'cupula/db/v1',
  files: 'cupula/files/v1',
  backup: 'cupula/backup/v1',
  // O `info` de cada subchave é formato gravado: mudá-lo tornaria ilegíveis os tokens já guardados.
  tokens: 'cupula/tokens/v1',
};

export function deriveSubkey(masterKey: Buffer, purpose: SubkeyPurpose): Buffer {
  if (masterKey.length !== KEY_BYTES) {
    throw new InvalidKeyError();
  }
  if (!Object.hasOwn(SUBKEY_INFO, purpose)) {
    throw new TypeError('Propósito de subchave desconhecido.');
  }
  const derived = hkdfSync('sha256', masterKey, Buffer.alloc(0), SUBKEY_INFO[purpose], KEY_BYTES);
  return Buffer.from(derived);
}
