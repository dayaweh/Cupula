import { hkdfSync } from 'node:crypto';
import { InvalidKeyError } from './errors.ts';

export type SubkeyPurpose = 'db' | 'files' | 'backup' | 'tokens';

const KEY_BYTES = 32;

const SUBKEY_INFO: Record<SubkeyPurpose, string> = {
  db: 'cupula/db/v1',
  files: 'cupula/files/v1',
  backup: 'cupula/backup/v1',
  // Fase 3 (contrato, 2.3 e 6.4): segredos de integração em repouso, separados do banco e
  // da exportação. O `info` é contrato: mudá-lo tornaria ilegíveis os tokens já gravados.
  tokens: 'cupula/tokens/v1',
};

/** Deriva a subchave de 32 bytes de um propósito com HKDF-SHA256(MK, info). */
export function deriveSubkey(masterKey: Buffer, purpose: SubkeyPurpose): Buffer {
  if (masterKey.length !== KEY_BYTES) {
    throw new InvalidKeyError();
  }
  // O tipo já restringe, mas um valor vindo de JavaScript sem tipos não pode virar `info` vazio.
  if (!Object.hasOwn(SUBKEY_INFO, purpose)) {
    throw new TypeError('Propósito de subchave desconhecido.');
  }
  // Sem sal: a MK já é uniforme e aleatória, então o `info` basta para separar os domínios.
  const derived = hkdfSync('sha256', masterKey, Buffer.alloc(0), SUBKEY_INFO[purpose], KEY_BYTES);
  return Buffer.from(derived);
}
