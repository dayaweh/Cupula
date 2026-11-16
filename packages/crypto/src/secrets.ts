import { decryptBlob, encryptBlob } from './blob.ts';
import { DecryptionError } from './errors.ts';
import { zeroize } from './zeroize.ts';

/**
 * Segredos de integração em repouso (contrato da fase 3, 2.3 e 6.4). Passa direto por
 * `encryptBlob`/`decryptBlob` com a subchave `tokens`: o que este módulo acrescenta é a
 * base64 da coluna de texto e o AAD amarrado **à linha e ao campo**.
 */

/** Onde o segredo mora: a linha da tabela e o campo dela. */
export interface SecretLocation {
  /** Id da linha dona do segredo. */
  readonly rowId: string;
  /** Nome do campo guardado, sem o sufixo `_cipher` (por exemplo `refresh_token`). */
  readonly field: string;
}

/**
 * AAD do segredo: `"<id da linha>:<campo>"`. Um cipher só abre no par em que foi selado,
 * então o blob de uma conta não serve em outra nem no lugar de outro campo.
 */
export function secretAad(location: SecretLocation): string {
  return `${location.rowId}:${location.field}`;
}

/**
 * Recusa local ambíguo: `:` separa as duas partes do AAD, e o par precisa ser injetivo —
 * `("a:b", "c")` e `("a", "b:c")` não podem virar o mesmo AAD.
 */
function assertLocation(location: SecretLocation): void {
  const { rowId, field } = location;
  if (rowId === '' || field === '' || rowId.includes(':') || field.includes(':')) {
    throw new TypeError('Local do segredo inválido.');
  }
}

function decodeSealed(sealed: string): Buffer {
  const blob = Buffer.from(sealed, 'base64');
  // `Buffer.from` perdoa caractere inválido e ignora o que sobra. Reencodar exige a forma
  // canônica: cipher truncado ou texto qualquer vira erro, não lixo decifrado.
  if (blob.length === 0 || blob.toString('base64') !== sealed) {
    throw new DecryptionError();
  }
  return blob;
}

/**
 * Cifra um segredo e devolve o blob em base64, no formato de `encryptBlob`
 * (`versão(1) | iv(12) | tag(16) | ciphertext`), pronto para a coluna de texto.
 * O AAD é o de `secretAad(location)`; a chave é a subchave `tokens` derivada da mestra.
 */
export function sealSecret(key: Buffer, location: SecretLocation, secret: string): string {
  assertLocation(location);
  const plaintext = Buffer.from(secret, 'utf8');
  try {
    return encryptBlob(key, plaintext, secretAad(location)).toString('base64');
  } finally {
    // O segredo também é buffer na memória até aqui; some junto com a cópia do texto.
    zeroize(plaintext);
  }
}

/**
 * Decifra o que `sealSecret` gravou. Chave diferente, AAD de outra linha ou de outro campo,
 * blob adulterado ou base64 inválido lançam `DecryptionError` — quem chama trata como
 * "precisa reconectar" (2.3), nunca como erro fatal.
 */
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
